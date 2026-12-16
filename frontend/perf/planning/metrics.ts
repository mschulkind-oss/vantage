/**
 * Load-independent Chromium thread CPU-time metrics (`Performance.getMetrics`
 * deltas and CDP `Tracing` per-task `tdur`) and D6/T3 attribution helpers
 * (`docs/design/planning-index-measurement.md` OQ-PM3).
 */
import type { ProbeState } from "./probe.ts";

export interface PerfMetricEntry {
  name: string;
  value: number;
}

export interface PerfMetricsSnapshot {
  TaskDuration: number;
  ScriptDuration: number;
  LayoutDuration: number;
  RecalcStyleDuration: number;
  LayoutCount: number;
  RecalcStyleCount: number;
  Nodes: number;
  JSHeapUsedSize: number;
}

export interface CpuMetrics {
  /** Thread CPU time deltas in ms (`Performance.getMetrics`). */
  taskMs: number;
  scriptMs: number;
  layoutMs: number;
  recalcStyleMs: number;
  /** Deterministic work-count deltas over the measured window. */
  layoutCount: number;
  recalcStyleCount: number;
  /** Point-in-time DOM node count at the end of the window. */
  nodes: number;
  /** Point-in-time JS heap used size in bytes at the end of the window. */
  jsHeapUsedBytes: number;
}

export interface CpuMetricsSummary {
  taskMs: number | null;
  scriptMs: number | null;
  layoutMs: number | null;
  recalcStyleMs: number | null;
  layoutCount: number | null;
  recalcStyleCount: number | null;
  nodes: number | null;
  jsHeapUsedBytes: number | null;
}

export interface TraceEvent {
  name?: string;
  cat?: string;
  ph?: string;
  ts?: number;
  dur?: number;
  tdur?: number;
  pid?: number;
  tid?: number;
}

export interface TracedTask {
  /** Start time in `performance.now()` ms. */
  start: number;
  /** Wall-clock duration in ms. */
  duration: number;
  /** Thread CPU time (`tdur`) in ms. */
  tdur: number;
}

export interface TaskWindow {
  name: "build" | "page" | "typing" | "after";
  start: number;
  end: number;
}

export interface AttributedTask {
  window: TaskWindow["name"];
  planning: boolean;
  heldRender: boolean;
  at: number;
  /** Wall-clock duration in ms (informational). */
  duration: number;
  /** Thread CPU time (`tdur`) in ms from CDP `Tracing`, or `null` if unavailable. */
  cpuMs: number | null;
  scripts: { invoker: string; source: string; fn: string; duration: number }[];
}

export const CPU_LONG_TASK_MS = 50;

export const round1 = (n: number): number => Math.round(n * 10) / 10;

export function parsePerfMetrics(
  entries: readonly PerfMetricEntry[],
): PerfMetricsSnapshot {
  const map = new Map<string, number>();
  for (const entry of entries) map.set(entry.name, entry.value);
  return {
    TaskDuration: map.get("TaskDuration") ?? 0,
    ScriptDuration: map.get("ScriptDuration") ?? 0,
    LayoutDuration: map.get("LayoutDuration") ?? 0,
    RecalcStyleDuration: map.get("RecalcStyleDuration") ?? 0,
    LayoutCount: map.get("LayoutCount") ?? 0,
    RecalcStyleCount: map.get("RecalcStyleCount") ?? 0,
    Nodes: map.get("Nodes") ?? 0,
    JSHeapUsedSize: map.get("JSHeapUsedSize") ?? 0,
  };
}

export function diffPerfMetrics(
  before: PerfMetricsSnapshot,
  after: PerfMetricsSnapshot,
): CpuMetrics {
  return {
    taskMs: round1(
      Math.max(0, (after.TaskDuration - before.TaskDuration) * 1000),
    ),
    scriptMs: round1(
      Math.max(0, (after.ScriptDuration - before.ScriptDuration) * 1000),
    ),
    layoutMs: round1(
      Math.max(0, (after.LayoutDuration - before.LayoutDuration) * 1000),
    ),
    recalcStyleMs: round1(
      Math.max(
        0,
        (after.RecalcStyleDuration - before.RecalcStyleDuration) * 1000,
      ),
    ),
    layoutCount: Math.max(
      0,
      Math.round(after.LayoutCount - before.LayoutCount),
    ),
    recalcStyleCount: Math.max(
      0,
      Math.round(after.RecalcStyleCount - before.RecalcStyleCount),
    ),
    nodes: Math.round(after.Nodes),
    jsHeapUsedBytes: Math.round(after.JSHeapUsedSize),
  };
}

function medianOf(values: (number | null)[]): number | null {
  const sorted = values
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  const m =
    sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return round1(m);
}

export function summarizeCpuMetrics(
  samples: readonly (CpuMetrics | null)[],
): CpuMetricsSummary {
  const valid = samples.filter((s): s is CpuMetrics => s !== null);
  return {
    taskMs: medianOf(valid.map((s) => s.taskMs)),
    scriptMs: medianOf(valid.map((s) => s.scriptMs)),
    layoutMs: medianOf(valid.map((s) => s.layoutMs)),
    recalcStyleMs: medianOf(valid.map((s) => s.recalcStyleMs)),
    layoutCount: medianOf(valid.map((s) => s.layoutCount)),
    recalcStyleCount: medianOf(valid.map((s) => s.recalcStyleCount)),
    nodes: medianOf(valid.map((s) => s.nodes)),
    jsHeapUsedBytes: medianOf(valid.map((s) => s.jsHeapUsedBytes)),
  };
}

/**
 * Extract main-thread `RunTask` events from a CDP `Tracing` buffer, aligned to
 * `performance.now()` using the `blink.user_timing` sync mark.
 */
export function extractTracedTasks(
  events: readonly TraceEvent[],
  markName: string,
  markStartMs: number,
): TracedTask[] {
  const mark = events.find(
    (e) =>
      e.name === markName &&
      typeof e.ts === "number" &&
      typeof e.tid === "number",
  );
  if (mark === undefined || mark.ts === undefined || mark.tid === undefined) {
    return [];
  }
  const offsetMs = mark.ts / 1000 - markStartMs;
  const tasks: TracedTask[] = [];
  for (const e of events) {
    if (
      e.ph === "X" &&
      (e.name === "ThreadControllerImpl::RunTask" || e.name === "RunTask") &&
      e.tid === mark.tid &&
      (mark.pid === undefined || e.pid === undefined || e.pid === mark.pid) &&
      typeof e.ts === "number" &&
      typeof e.tdur === "number"
    ) {
      tasks.push({
        start: e.ts / 1000 - offsetMs,
        duration: (e.dur ?? e.tdur) / 1000,
        tdur: e.tdur / 1000,
      });
    }
  }
  return tasks;
}

/**
 * Match a `PerformanceLongTaskTiming` entry to its corresponding traced
 * `RunTask` by maximum temporal overlap (with 5 ms boundary slack).
 */
export function matchTracedTask(
  task: { start: number; duration: number },
  traced: readonly TracedTask[],
): TracedTask | null {
  const taskEnd = task.start + task.duration;
  let best: TracedTask | null = null;
  let bestOverlap = 0;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const candidate of traced) {
    const candEnd = candidate.start + candidate.duration;
    const overlap =
      Math.min(taskEnd + 5, candEnd) -
      Math.max(task.start - 5, candidate.start);
    if (overlap <= 0) continue;
    const dist = Math.abs(candidate.start - task.start);
    if (overlap > bestOverlap || (overlap === bestOverlap && dist < bestDist)) {
      best = candidate;
      bestOverlap = overlap;
      bestDist = dist;
    }
  }
  return best;
}

export function isCpuLongTask(
  task: Pick<AttributedTask, "duration" | "cpuMs">,
): boolean {
  return task.cpuMs !== null
    ? task.cpuMs >= CPU_LONG_TASK_MS
    : task.duration >= CPU_LONG_TASK_MS;
}

/**
 * Attribute long tasks inside `windows`, attaching `cpuMs` from CDP `Tracing`
 * when available and separating held-document first renders from planning code.
 */
export function attributeLongTasks(
  state: Pick<ProbeState, "longTasks" | "frames" | "documentCommitted">,
  windows: readonly TaskWindow[],
  inlineClient = false,
  tracedTasks?: readonly TracedTask[],
): AttributedTask[] {
  return state.longTasks.flatMap((task) => {
    const end = task.start + task.duration;
    const window = windows.find((w) => task.start < w.end && end > w.start);
    if (window === undefined) return [];
    const scripts = state.frames
      .flatMap((f) => f.scripts)
      .filter((s) => s.start >= task.start - 1 && s.start < end)
      .map((s) => ({
        invoker: s.invoker,
        source: s.source,
        fn: s.fn,
        duration: round1(s.duration),
      }));
    const fromWorker = scripts.some((s) => s.invoker.startsWith("Worker."));
    const docCommitted = state.documentCommitted;
    const heldRender =
      window.name === "build" &&
      !inlineClient &&
      fromWorker &&
      docCommitted !== null &&
      docCommitted >= task.start - 1 &&
      docCommitted <= end + 5;
    const planning =
      window.name !== "build" || inlineClient || (fromWorker && !heldRender);
    const matched =
      tracedTasks === undefined ? null : matchTracedTask(task, tracedTasks);
    return [
      {
        window: window.name,
        planning,
        heldRender,
        at: round1(task.start - window.start),
        duration: round1(task.duration),
        cpuMs: matched === null ? null : round1(matched.tdur),
        scripts,
      },
    ];
  });
}

export function summarizeD6(tasks: readonly AttributedTask[]) {
  const cpuTasks = tasks.filter(isCpuLongTask);
  const planning = cpuTasks.filter((t) => t.planning);
  const heldRender = cpuTasks.filter((t) => t.heldRender);
  const other = cpuTasks.filter((t) => !t.planning && !t.heldRender);

  const wallPlanning = tasks.filter((t) => t.planning);
  const wallHeldRender = tasks.filter((t) => t.heldRender);
  const wallOther = tasks.filter((t) => !t.planning && !t.heldRender);

  const maxCpu = (list: readonly AttributedTask[]) =>
    list.length === 0
      ? null
      : Math.max(...list.map((t) => t.cpuMs ?? t.duration));
  const maxWall = (list: readonly AttributedTask[]) =>
    list.length === 0 ? null : Math.max(...list.map((t) => t.duration));

  return {
    planning: planning.length,
    build: planning.filter((t) => t.window === "build").length,
    page: planning.filter((t) => t.window === "page").length,
    longestCpuMs: maxCpu(planning),
    wallPlanning: wallPlanning.length,
    longestMs: maxWall(wallPlanning),
    heldRender: heldRender.length,
    heldRenderLongestCpuMs: maxCpu(heldRender),
    heldRenderWall: wallHeldRender.length,
    heldRenderLongestMs: maxWall(wallHeldRender),
    other: other.length,
    wallOther: wallOther.length,
  };
}

export function summarizeT3(
  tasks: readonly AttributedTask[],
  frames: readonly { duration: number }[],
) {
  const cpuTasks = tasks.filter(isCpuLongTask);
  const typingCpu = cpuTasks.filter((t) => t.window === "typing");
  const afterCpu = cpuTasks.filter((t) => t.window === "after");
  const typingWall = tasks.filter((t) => t.window === "typing");
  const afterWall = tasks.filter((t) => t.window === "after");

  const maxCpu = (list: readonly AttributedTask[]) =>
    list.length === 0
      ? null
      : Math.max(...list.map((t) => t.cpuMs ?? t.duration));
  const maxWall = (list: readonly AttributedTask[]) =>
    list.length === 0 ? null : Math.max(...list.map((t) => t.duration));

  return {
    longTasks: typingCpu.length,
    longestCpuMs: maxCpu(typingCpu),
    wallLongTasks: typingWall.length,
    longestMs: maxWall(typingWall),
    longFrames: frames.length,
    longestFrameMs:
      frames.length === 0 ? null : Math.max(...frames.map((f) => f.duration)),
    afterTyping: afterCpu.length,
    afterLongestCpuMs: maxCpu(afterCpu),
    afterWallTyping: afterWall.length,
    afterLongestMs: maxWall(afterWall),
  };
}

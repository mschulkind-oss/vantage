import { describe, expect, it } from "vitest";
import {
  attributeLongTasks,
  diffPerfMetrics,
  extractTracedTasks,
  isCpuLongTask,
  parsePerfMetrics,
  summarizeCpuMetrics,
  summarizeD6,
  summarizeT3,
  type TraceEvent,
} from "./metrics.ts";

describe("Performance.getMetrics aggregation", () => {
  it("computes CPU-time deltas in ms and deterministic work counters", () => {
    const before = parsePerfMetrics([
      { name: "TaskDuration", value: 0.125 },
      { name: "ScriptDuration", value: 0.08 },
      { name: "LayoutDuration", value: 0.015 },
      { name: "RecalcStyleDuration", value: 0.01 },
      { name: "LayoutCount", value: 4 },
      { name: "RecalcStyleCount", value: 9 },
      { name: "Nodes", value: 320 },
      { name: "JSHeapUsedSize", value: 10_000_000 },
    ]);
    const after = parsePerfMetrics([
      { name: "TaskDuration", value: 0.2104 },
      { name: "ScriptDuration", value: 0.1326 },
      { name: "LayoutDuration", value: 0.0252 },
      { name: "RecalcStyleDuration", value: 0.0181 },
      { name: "LayoutCount", value: 7 },
      { name: "RecalcStyleCount", value: 15 },
      { name: "Nodes", value: 1450 },
      { name: "JSHeapUsedSize", value: 12_345_678 },
    ]);

    expect(diffPerfMetrics(before, after)).toEqual({
      taskMs: 85.4,
      scriptMs: 52.6,
      layoutMs: 10.2,
      recalcStyleMs: 8.1,
      layoutCount: 3,
      recalcStyleCount: 6,
      nodes: 1450,
      jsHeapUsedBytes: 12_345_678,
    });
  });

  it("summarizes medians across runs and ignores null samples", () => {
    const summary = summarizeCpuMetrics([
      {
        taskMs: 40,
        scriptMs: 25,
        layoutMs: 5,
        recalcStyleMs: 3,
        layoutCount: 2,
        recalcStyleCount: 4,
        nodes: 1000,
        jsHeapUsedBytes: 10_000_000,
      },
      null,
      {
        taskMs: 60,
        scriptMs: 35,
        layoutMs: 7,
        recalcStyleMs: 5,
        layoutCount: 4,
        recalcStyleCount: 8,
        nodes: 1200,
        jsHeapUsedBytes: 12_000_000,
      },
      {
        taskMs: 44,
        scriptMs: 28,
        layoutMs: 6,
        recalcStyleMs: 4,
        layoutCount: 2,
        recalcStyleCount: 5,
        nodes: 1100,
        jsHeapUsedBytes: 11_000_000,
      },
    ]);

    expect(summary).toEqual({
      taskMs: 44,
      scriptMs: 28,
      layoutMs: 6,
      recalcStyleMs: 4,
      layoutCount: 2,
      recalcStyleCount: 5,
      nodes: 1100,
      jsHeapUsedBytes: 11_000_000,
    });
  });
});

describe("CDP Tracing tdur extraction and D6/T3 attribution", () => {
  const traceEvents: TraceEvent[] = [
    {
      name: "__perf_sync",
      cat: "blink.user_timing",
      ph: "I",
      ts: 100_500_000, // 500 ms after trace origin 100_000_000 us
      pid: 10,
      tid: 100,
    },
    // Preempted task on CrRendererMain: 82 ms wall clock, 14 ms CPU tdur
    {
      name: "ThreadControllerImpl::RunTask",
      cat: "toplevel",
      ph: "X",
      ts: 100_100_000, // 100 ms
      dur: 82_000,
      tdur: 14_000,
      pid: 10,
      tid: 100,
    },
    // Genuine CPU long task on CrRendererMain: 70 ms wall clock, 62 ms CPU tdur
    {
      name: "ThreadControllerImpl::RunTask",
      cat: "toplevel",
      ph: "X",
      ts: 100_250_000, // 250 ms
      dur: 70_000,
      tdur: 62_000,
      pid: 10,
      tid: 100,
    },
    // Task on another thread (should be ignored)
    {
      name: "ThreadControllerImpl::RunTask",
      cat: "toplevel",
      ph: "X",
      ts: 100_250_000,
      dur: 90_000,
      tdur: 85_000,
      pid: 10,
      tid: 200,
    },
  ];

  it("aligns traced RunTask events to performance.now() and filters by main tid", () => {
    const traced = extractTracedTasks(traceEvents, "__perf_sync", 500);
    expect(traced).toEqual([
      { start: 100, duration: 82, tdur: 14 },
      { start: 250, duration: 70, tdur: 62 },
    ]);
  });

  it("judges D6 on tdur >= 50 ms while keeping wall-clock counts informational", () => {
    const traced = extractTracedTasks(traceEvents, "__perf_sync", 500);
    const attributed = attributeLongTasks(
      {
        longTasks: [
          { start: 100, duration: 82 }, // preempted page task (tdur 14 ms)
          { start: 250, duration: 70 }, // genuine CPU long task in page (tdur 62 ms)
        ],
        frames: [],
        documentCommitted: null,
      },
      [{ name: "page", start: 50, end: 400 }],
      false,
      traced,
    );

    expect(attributed).toHaveLength(2);
    expect(attributed[0].cpuMs).toBe(14);
    expect(isCpuLongTask(attributed[0])).toBe(false);
    expect(attributed[1].cpuMs).toBe(62);
    expect(isCpuLongTask(attributed[1])).toBe(true);

    expect(summarizeD6(attributed)).toEqual({
      planning: 1,
      build: 0,
      page: 1,
      longestCpuMs: 62,
      wallPlanning: 2,
      longestMs: 82,
      heldRender: 0,
      heldRenderLongestCpuMs: null,
      heldRenderWall: 0,
      heldRenderLongestMs: null,
      other: 0,
      wallOther: 0,
    });
  });

  it("separates held-document first renders from planning tasks in build window", () => {
    const traced = extractTracedTasks(traceEvents, "__perf_sync", 500);
    const attributed = attributeLongTasks(
      {
        longTasks: [{ start: 250, duration: 70 }],
        frames: [
          {
            start: 250,
            duration: 70,
            blocking: 20,
            scripts: [
              {
                invoker: "Worker.onmessage",
                invokerType: "event-listener",
                source: "http://localhost/assets/index.js",
                fn: "onmessage",
                start: 250,
                duration: 65,
                forcedLayout: 0,
              },
            ],
          },
        ],
        documentCommitted: 295,
      },
      [{ name: "build", start: 200, end: 400 }],
      false,
      traced,
    );

    expect(attributed[0].heldRender).toBe(true);
    expect(attributed[0].planning).toBe(false);
    expect(summarizeD6(attributed)).toMatchObject({
      planning: 0,
      heldRender: 1,
      heldRenderLongestCpuMs: 62,
      heldRenderWall: 1,
      heldRenderLongestMs: 70,
    });
  });

  it("judges T3 on tdur >= 50 ms across typing and after windows", () => {
    const traced = extractTracedTasks(traceEvents, "__perf_sync", 500);
    const attributed = attributeLongTasks(
      {
        longTasks: [
          { start: 100, duration: 82 }, // typing window, preempted (tdur 14 ms)
          { start: 250, duration: 70 }, // after window, genuine CPU (tdur 62 ms)
        ],
        frames: [],
        documentCommitted: null,
      },
      [
        { name: "typing", start: 50, end: 200 },
        { name: "after", start: 200, end: 400 },
      ],
      false,
      traced,
    );

    expect(summarizeT3(attributed, [{ duration: 82 }])).toEqual({
      longTasks: 0,
      longestCpuMs: null,
      wallLongTasks: 1,
      longestMs: 82,
      longFrames: 1,
      longestFrameMs: 82,
      afterTyping: 1,
      afterLongestCpuMs: 62,
      afterWallTyping: 1,
      afterLongestMs: 70,
    });
  });
});

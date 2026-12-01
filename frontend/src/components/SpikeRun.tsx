/**
 * SPIKE (throwaway): a run through a set of open questions.
 *
 * - `SpikeRunBar` is a persistent bar in the page's own flow, above the
 *   document (and on the map): how many of the run are answered, a dot per
 *   question to jump to, the answers so far, Copy answers — which ends
 *   nothing — and End.
 * - `SpikeRun`, inside the document view, does the work: it opens every run
 *   document in review mode, so its answer buttons are there; scrolls to the
 *   current question; and once that question is answered, moves on to the
 *   next open one by itself, across documents. With the panel on (mock-up A)
 *   it also shows the current question beside its document.
 */
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { scrollToAnchorElement } from "../lib/anchorScroll";
import { getRun, setRun, useRun, type Run } from "../lib/spikeRun";
import { usePlanningReviews } from "../hooks/usePlanningReviews";
import { usePlanningRepo } from "../stores/usePlanningStore";
import {
  answersPayload,
  isPendingForAgent,
  typedComments,
  useReviewStore,
} from "../stores/useReviewStore";
import {
  commentQuestionKeys,
  pendingAnswers,
  questionKey,
  type PendingGroup,
} from "../lib/planningAnswers";
import { copyTextOrWarn } from "../lib/clipboard";
import { useSpikeQuestionFold } from "../hooks/useSpikeQuestionFold";
import { getVariants, useVariants } from "../lib/spikeVariants";
import type { ReviewComment } from "../types";

const ROW = '[data-vantage-oq-button="row"]';
const QUESTION = "[data-vantage-oq], [data-vantage-question]";
/** How long an answer shows before the run moves on. */
const ADVANCE_MS = 900;

// --- What is answered -------------------------------------------------------

interface RunAnswers {
  /** `questionKey`s of the run's questions with an answer for the agent. */
  answered: ReadonlySet<string>;
  /** What each answered question's answer says, by `questionKey`. */
  text: ReadonlyMap<string, string>;
  groups: PendingGroup[];
}

function useRunAnswers(run: Run | null): RunAnswers | null {
  const repo = usePlanningRepo();
  const paths = useMemo(
    () => (run === null ? [] : [...new Set(run.items.map((i) => i.path))]),
    [run],
  );
  const held = usePlanningReviews(run === null ? null : repo, paths).byPath;
  const items = run?.items;
  const live = run?.live;
  return useMemo(() => {
    if (items === undefined || live === undefined) return null;
    const byPath: Record<string, readonly ReviewComment[]> = {
      ...held,
      ...live,
    };
    const questions = items.map((i) => i.question);
    const p = pendingAnswers(questions, byPath, {});
    const text = new Map<string, string>();
    for (const path of new Set(items.map((i) => i.path))) {
      const comments = byPath[path];
      if (comments === undefined) continue;
      const listed = questions.filter((q) => q.path === path);
      const owner = commentQuestionKeys(listed, comments, {});
      for (const c of comments) {
        const key = owner.get(c.id);
        if (key !== undefined && isPendingForAgent(c) && !text.has(key))
          text.set(key, c.comment);
      }
    }
    return { answered: p.answered, text, groups: p.groups };
  }, [items, live, held]);
}

/** The next unanswered question after `from`, wrapping; null when none is. */
function nextOpen(
  run: Run,
  answered: ReadonlySet<string>,
  from: number,
): number | null {
  const n = run.items.length;
  for (let d = 1; d <= n; d++) {
    const i = (from + d) % n;
    if (i === from) continue;
    if (!answered.has(questionKey(run.items[i].question))) return i;
  }
  return null;
}

function useGoTo(): (at: number) => void {
  const location = useLocation();
  const navigate = useNavigate();
  return useCallback(
    (at: number) => {
      const run = getRun();
      if (run === null || at < 0 || at >= run.items.length) return;
      setRun({ ...run, at });
      const to = run.items[at];
      if (decodeURI(to.href) !== decodeURI(location.pathname)) {
        navigate(`${to.href}#${to.id}`);
      }
    },
    [location.pathname, navigate],
  );
}

// --- The bar ----------------------------------------------------------------

export const SpikeRunBar: React.FC<{ mapHref?: string | null }> = ({
  mapHref = null,
}) => {
  const run = useRun();
  const answers = useRunAnswers(run);
  const goTo = useGoTo();
  const navigate = useNavigate();
  const [listOpen, setListOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  if (run === null || answers === null) return null;
  const { answered } = answers;
  const done = run.items.filter((i) =>
    answered.has(questionKey(i.question)),
  ).length;
  const all = done === run.items.length;
  const item = run.items[run.at];

  const docs: { path: string; title: string; at: number[] }[] = [];
  run.items.forEach((i, at) => {
    const last = docs[docs.length - 1];
    if (last?.path === i.path) last.at.push(at);
    else docs.push({ path: i.path, title: i.docTitle, at: [at] });
  });

  const copy = () => {
    const payload = answersPayload(
      answers.groups.map((g) => ({
        path: g.path,
        comments: typedComments(g.path, g.comments).filter(isPendingForAgent),
        lines: null,
      })),
    );
    if (payload === null) return;
    void copyTextOrWarn(payload).then((ok) => {
      if (!ok) return;
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    });
  };
  const skip = () => {
    const next = nextOpen(run, answered, run.at);
    if (next !== null) goTo(next);
  };

  return (
    <div
      data-spike-bar
      className="relative z-30 flex shrink-0 items-center gap-3 border-b border-amber-300 bg-amber-50 px-4 py-1.5 text-[13px] text-slate-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-slate-100"
    >
      <span className="shrink-0 font-semibold tabular-nums">
        {all
          ? `All ${run.items.length} answered`
          : `${done} of ${run.items.length} answered`}
      </span>
      {/* A dot per question, by document: green once answered. */}
      <span className="flex min-w-0 shrink items-center gap-2 overflow-hidden">
        {docs.map((d) => (
          <span
            key={d.path}
            className="flex shrink-0 items-center gap-0.5"
            title={d.title}
          >
            {d.at.map((at) => {
              const it = run.items[at];
              const isDone = answered.has(questionKey(it.question));
              return (
                <button
                  key={at}
                  type="button"
                  onClick={() => goTo(at)}
                  title={`${it.title} — ${d.title}`}
                  className={[
                    "h-2.5 w-2.5 rounded-full",
                    isDone
                      ? "bg-emerald-500"
                      : "border border-slate-400 bg-white dark:bg-slate-800",
                    at === run.at ? "ring-2 ring-blue-500 ring-offset-1" : "",
                  ].join(" ")}
                />
              );
            })}
          </span>
        ))}
      </span>
      <span className="min-w-0 flex-1 truncate text-slate-600 dark:text-slate-300">
        {all ? (
          "Copy the answers for the agent, or go back to the map."
        ) : (
          <>
            <span className="font-medium text-slate-800 dark:text-slate-100">
              {item.title}
            </span>{" "}
            · {item.docTitle}
          </>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        {!all && (
          <button
            type="button"
            onClick={skip}
            title="Leave this one for later (n)"
            className="rounded px-2 py-0.5 hover:bg-amber-100 dark:hover:bg-amber-900/40"
          >
            Skip ▶
          </button>
        )}
        <span className="relative">
          <button
            type="button"
            onClick={() => setListOpen((o) => !o)}
            aria-expanded={listOpen}
            className="rounded border border-slate-300 bg-white px-2 py-0.5 hover:border-blue-400 dark:border-slate-600 dark:bg-slate-800"
          >
            Answers {done} ▾
          </button>
          {listOpen && (
            <RunList
              run={run}
              answers={answers}
              onPick={(at) => {
                setListOpen(false);
                goTo(at);
              }}
            />
          )}
        </span>
        <button
          type="button"
          onClick={copy}
          disabled={done === 0}
          title="Copy every answer so far for the agent. The run goes on."
          className={[
            "rounded px-2 py-0.5 font-medium disabled:opacity-40",
            all
              ? "bg-blue-600 text-white hover:bg-blue-700"
              : "border border-slate-300 bg-white hover:border-blue-400 dark:border-slate-600 dark:bg-slate-800",
          ].join(" ")}
        >
          {copied ? "Copied" : `Copy answers ${done}`}
        </button>
        <span className="flex overflow-hidden rounded border border-slate-300 dark:border-slate-600">
          {(["document", "questions"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setRun({ ...run, view: v })}
              aria-pressed={run.view === v}
              title={
                v === "questions"
                  ? "Fold each document down to its questions; click a fold to show what is in it"
                  : "The whole document"
              }
              className={
                run.view === v
                  ? "bg-slate-800 px-2 py-0.5 text-white dark:bg-slate-200 dark:text-slate-900"
                  : "bg-white px-2 py-0.5 hover:bg-amber-100 dark:bg-slate-800 dark:hover:bg-amber-900/40"
              }
            >
              {v === "questions" ? "Questions" : "Document"}
            </button>
          ))}
        </span>
        {mapHref !== null && (
          <button
            type="button"
            onClick={() => navigate(mapHref)}
            className="rounded px-2 py-0.5 hover:bg-amber-100 dark:hover:bg-amber-900/40"
          >
            Map
          </button>
        )}
        <button
          type="button"
          onClick={() => setRun(null)}
          title="End the run (Shift+Esc). Your answers stay; only the bar goes."
          className="rounded px-2 py-0.5 hover:bg-amber-100 dark:hover:bg-amber-900/40"
        >
          End ✕
        </button>
      </span>
    </div>
  );
};

const RunList: React.FC<{
  run: Run;
  answers: RunAnswers;
  onPick: (at: number) => void;
}> = ({ run, answers, onPick }) => {
  const docs = [...new Set(run.items.map((i) => i.path))];
  return (
    <div className="absolute top-full right-0 z-50 mt-1 max-h-[70vh] w-[30rem] overflow-y-auto rounded-md border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
      {docs.map((path) => {
        const items = run.items
          .map((it, at) => ({ it, at }))
          .filter(({ it }) => it.path === path);
        const n = items.filter(({ it }) =>
          answers.answered.has(questionKey(it.question)),
        ).length;
        return (
          <div key={path} className="mb-2 last:mb-0">
            <div className="px-1 text-[12px] font-semibold text-slate-500 dark:text-slate-400">
              {items[0].it.docTitle} · {n} of {items.length}
            </div>
            <ul>
              {items.map(({ it, at }) => {
                const key = questionKey(it.question);
                const isDone = answers.answered.has(key);
                const said = answers.text.get(key);
                return (
                  <li key={at}>
                    <button
                      type="button"
                      onClick={() => onPick(at)}
                      className={[
                        "block w-full rounded px-1 py-0.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800",
                        at === run.at ? "bg-blue-50 dark:bg-blue-950/40" : "",
                      ].join(" ")}
                    >
                      <span
                        className={
                          isDone
                            ? "text-emerald-600"
                            : "text-slate-400 dark:text-slate-500"
                        }
                      >
                        {isDone ? "✓" : "○"}
                      </span>{" "}
                      <span className="text-slate-800 dark:text-slate-100">
                        {it.title}
                      </span>
                      {said !== undefined && (
                        <span className="mt-0.5 ml-4 line-clamp-2 block text-[12px] text-slate-500 dark:text-slate-400">
                          {said}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
};

// --- In the document view ---------------------------------------------------

/** The question's whole unit: its list item, or the block its id is on. */
function unitOf(el: HTMLElement): HTMLElement {
  const stamped = el.closest<HTMLElement>(QUESTION) ?? el;
  return stamped.closest<HTMLElement>("li") ?? stamped;
}

/** The document's own answer row for the question at `unit`. */
function rowOf(unit: HTMLElement, root: HTMLElement): HTMLElement | null {
  const inside = unit.querySelector<HTMLElement>(ROW);
  if (inside !== null) return inside;
  for (const row of root.querySelectorAll<HTMLElement>(ROW)) {
    if (unit.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING)
      return row;
  }
  return null;
}

function copyOf(unit: HTMLElement): string {
  const c = unit.cloneNode(true) as HTMLElement;
  for (const el of c.querySelectorAll("[id]")) el.removeAttribute("id");
  c.removeAttribute("id");
  c.classList.remove("spike-oq-flash");
  for (const el of c.querySelectorAll(
    "[data-vantage-oq-button], .heading-anchor, button",
  ))
    el.remove();
  return c.outerHTML;
}

const flash = (el: HTMLElement) => {
  el.classList.add("spike-oq-flash");
  window.setTimeout(() => el.classList.remove("spike-oq-flash"), 1200);
};

export const SpikeRun: React.FC<{
  containerRef: RefObject<HTMLElement | null>;
}> = ({ containerRef }) => {
  const run = useRun();
  const location = useLocation();
  const goTo = useGoTo();
  const answers = useRunAnswers(run);
  const [found, setFound] = useState<{
    key: string;
    unit: HTMLElement;
    root: HTMLElement;
  } | null>(null);

  const item = run?.items[run.at];
  const onPage =
    item !== undefined && decodeURI(location.pathname) === decodeURI(item.href);
  const itemKey = item === undefined ? "" : `${item.path}#${item.id}`;

  // Every run document opens in review mode, and what it loads is kept.
  const filePath = useReviewStore((s) => s.filePath);
  const comments = useReviewStore((s) => s.comments);
  const isLoading = useReviewStore((s) => s.isLoading);
  const isReviewMode = useReviewStore((s) => s.isReviewMode);
  const running = run !== null;
  useEffect(() => {
    const r = getRun();
    if (r === null || filePath === null || isLoading) return;
    if (!r.items.some((i) => i.path === filePath)) return;
    if (!isReviewMode) useReviewStore.setState({ isReviewMode: true });
    if (r.live[filePath] !== comments)
      setRun({ ...r, live: { ...r.live, [filePath]: comments } });
  }, [running, filePath, comments, isLoading, isReviewMode]);

  // Find the current question once its document has rendered, and scroll to it.
  useEffect(() => {
    if (item === undefined || !onPage) return;
    let tries = 0;
    let timer: number | undefined;
    const find = () => {
      const root = containerRef.current;
      const el = document.getElementById(item.id);
      if (root !== null && el !== null && root.contains(el)) {
        const u = unitOf(el);
        setFound({ key: `${item.path}#${item.id}`, unit: u, root });
        scrollToAnchorElement(u, root);
        flash(u);
        return;
      }
      if ((tries += 1) < 50) timer = window.setTimeout(find, 100);
    };
    find();
    return () => window.clearTimeout(timer);
  }, [item, onPage, containerRef]);

  // Questions only: fold the document. The question is brought back into view
  // below, a frame after the fold has landed.
  const variants = useVariants();
  const items = run?.items;
  const runIds = useMemo(() => (items ?? []).map((i) => i.id), [items]);
  const view = run?.view;
  useSpikeQuestionFold(
    containerRef,
    view === "questions",
    variants.fold,
    runIds,
  );
  const fold = variants.fold;
  useEffect(() => {
    if (!onPage || item === undefined) return;
    const bring = () => {
      const el = document.getElementById(item.id);
      if (el !== null) scrollToAnchorElement(unitOf(el), containerRef.current);
    };
    // Once the fold has landed, and again in case the document drew late.
    const timers = [80, 400].map((ms) => window.setTimeout(bring, ms));
    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
  }, [view, fold, item, onPage, containerRef, found]);

  // Once the current question is answered here, move on to the next open one.
  const curKey = item === undefined ? "" : questionKey(item.question);
  const isDone = answers?.answered.has(curKey) ?? false;
  const seenOpen = useRef<string | null>(null);
  useEffect(() => {
    if (curKey === "") return;
    if (!isDone) {
      seenOpen.current = curKey;
      return;
    }
    if (seenOpen.current !== curKey) return;
    if (!getVariants().advance) return;
    const t = window.setTimeout(() => {
      seenOpen.current = null;
      const r = getRun();
      const a = answers?.answered;
      if (r === null || a === undefined) return;
      const next = nextOpen(r, a, r.at);
      if (next !== null) goTo(next);
    }, ADVANCE_MS);
    return () => window.clearTimeout(t);
  }, [curKey, isDone, answers, goTo]);

  useEffect(() => {
    if (!running) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (
        t !== null &&
        (t.closest("input, textarea, select, [contenteditable='true']") !==
          null ||
          t.isContentEditable)
      )
        return;
      const r = getRun();
      if (r === null) return;
      if (e.key === "n") {
        const next = nextOpen(r, answers?.answered ?? new Set(), r.at);
        if (next !== null) goTo(next);
      } else if (e.key === "N") goTo(r.at - 1);
      else if (e.key === "Escape" && e.shiftKey) setRun(null);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [running, answers, goTo]);

  // A: make room beside the document for the panel.
  const panel = run?.panel === true;
  useEffect(() => {
    document.body.classList.toggle("spike-split", panel);
    return () => document.body.classList.remove("spike-split");
  }, [panel]);

  if (run === null || item === undefined || !run.panel) return null;
  const unit = found !== null && found.key === itemKey ? found.unit : null;
  const root = found?.root ?? null;
  const row = unit !== null && root !== null ? rowOf(unit, root) : null;
  const press = (which: "take" | "answer") => {
    if (unit !== null) scrollToAnchorElement(unit, root);
    row
      ?.querySelector<HTMLElement>(`[data-vantage-oq-button="${which}"]`)
      ?.click();
  };
  const canTake = row?.querySelector('[data-vantage-oq-button="take"]') != null;
  const canAnswer =
    row?.querySelector('[data-vantage-oq-button="answer"]') != null;
  const top =
    document.querySelector("[data-spike-bar]")?.getBoundingClientRect()
      .bottom ?? 57;

  return createPortal(
    <aside
      aria-label="Run: the current question"
      style={{ top }}
      className="fixed right-0 bottom-0 z-30 flex w-[440px] flex-col border-l border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {unit === null ? (
          <p className="text-sm text-slate-500">
            {onPage ? "Finding the question…" : "Opening its document…"}
          </p>
        ) : (
          <>
            {isDone && (
              <p className="mb-2 inline-block rounded bg-emerald-100 px-2 py-0.5 text-[12px] font-medium text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">
                Answered — moving on
              </p>
            )}
            <div
              className="prose prose-slate prose-sm max-w-none dark:prose-invert prose-code:before:content-none prose-code:after:content-none prose-code:rounded prose-code:bg-slate-100 prose-code:px-1 prose-code:font-normal dark:prose-code:bg-slate-700 [&>li]:list-none"
              // A copy of this page's own rendered, already-sanitized markup.
              dangerouslySetInnerHTML={{ __html: copyOf(unit) }}
            />
          </>
        )}
      </div>
      <div className="flex items-center gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-700">
        <button
          type="button"
          disabled={!canTake}
          onClick={() => press("take")}
          className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40"
        >
          Take this leaning
        </button>
        <button
          type="button"
          disabled={!canAnswer}
          onClick={() => press("answer")}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium hover:border-blue-400 disabled:opacity-40 dark:border-slate-600"
        >
          Answer…
        </button>
      </div>
    </aside>,
    document.body,
  );
};

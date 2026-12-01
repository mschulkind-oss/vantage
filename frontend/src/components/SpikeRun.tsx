/**
 * SPIKE (throwaway): a run through a set of open questions, drawn in the
 * document view in one of two mock-ups.
 *
 * - **B, `inline`.** A thin bar over the document: which question of the run
 *   this is, in which document, Prev and Next (`n` / `N`). The document is
 *   scrolled to the question, and it is answered with the document's own
 *   Take this leaning and Answer… row.
 * - **A, `split`.** The question in a panel beside its document, with its
 *   answer buttons there, while the document beside it is scrolled to the
 *   question. The panel shows a copy of the question as this page rendered it,
 *   and its buttons press the document's own row, so nothing is answered a
 *   second way.
 *
 * Next past the last question of a document opens the next document.
 */
import React, { useCallback, useEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { scrollToAnchorElement } from "../lib/anchorScroll";
import { setRun, useRun, type Run } from "../lib/spikeRun";
import {
  questionState,
  useQuestionStatesVersion,
} from "../lib/spikeQuestionStates";

const ROW = '[data-vantage-oq-button="row"]';
const QUESTION = "[data-vantage-oq], [data-vantage-question]";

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

/** The answer state the document's answer-row pass recorded. */
function stateNear(unit: HTMLElement): string | undefined {
  const own = questionState(unit);
  if (own !== undefined) return own;
  for (const el of unit.querySelectorAll(`${QUESTION}, p, li`)) {
    const s = questionState(el);
    if (s !== undefined) return s;
  }
  return undefined;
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
  const navigate = useNavigate();
  // Re-renders when the document's answer rows change, so the state is fresh.
  useQuestionStatesVersion();
  // The current question's unit, once found, with the document it is in.
  const [found, setFound] = useState<{
    key: string;
    unit: HTMLElement;
    root: HTMLElement;
  } | null>(null);

  const item = run?.items[run.at];
  const onPage =
    item !== undefined && decodeURI(location.pathname) === decodeURI(item.href);

  // Find the current question once its document has rendered, and scroll to it.
  const itemKey = item === undefined ? "" : `${item.path}#${item.id}`;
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

  const go = useCallback(
    (delta: 1 | -1) => {
      if (run === null) return;
      const at = Math.min(run.items.length - 1, Math.max(0, run.at + delta));
      if (at === run.at) return;
      const next: Run = { ...run, at };
      setRun(next);
      const to = run.items[at];
      if (decodeURI(to.href) !== decodeURI(location.pathname)) {
        navigate(`${to.href}#${to.id}`);
      }
    },
    [run, location.pathname, navigate],
  );

  useEffect(() => {
    if (run === null) return;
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
      if (e.key === "n") go(1);
      else if (e.key === "N") go(-1);
      else if (e.key === "Escape" && e.shiftKey) setRun(null);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [run, go]);

  // A: make room beside the document for the panel.
  const split = run?.mode === "split";
  useEffect(() => {
    document.body.classList.toggle("spike-split", split);
    return () => document.body.classList.remove("spike-split");
  }, [split]);

  if (run === null || item === undefined) return null;
  const unit = found !== null && found.key === itemKey ? found.unit : null;

  const paths = [...new Set(run.items.map((i) => i.path))];
  const docAt = paths.indexOf(item.path) + 1;
  const name = item.path.slice(item.path.lastIndexOf("/") + 1);
  const ofDoc = run.items.filter((i) => i.path === item.path);
  const inDoc = ofDoc.findIndex((i) => i.id === item.id) + 1;
  const state = unit === null ? undefined : stateNear(unit);
  const answered =
    state === "answered" || state === "taken" ? "Answered" : null;

  const nav = (
    <span className="flex shrink-0 items-center gap-1">
      <button
        type="button"
        onClick={() => go(-1)}
        disabled={run.at === 0}
        className="rounded px-2 py-0.5 hover:bg-white/15 disabled:opacity-40"
      >
        ◀ Prev
      </button>
      <button
        type="button"
        onClick={() => go(1)}
        disabled={run.at === run.items.length - 1}
        className="rounded bg-white/15 px-2 py-0.5 font-semibold hover:bg-white/25 disabled:opacity-40"
        title="Next question (n; N for the previous)"
      >
        Next ▶
      </button>
      <button
        type="button"
        onClick={() => setRun(null)}
        aria-label="End the run"
        title="End the run (Shift+Esc)"
        className="ml-1 rounded px-1.5 py-0.5 hover:bg-white/15"
      >
        ✕
      </button>
    </span>
  );

  if (run.mode === "inline") {
    return createPortal(
      <div className="fixed top-14 left-1/2 z-40 flex max-w-[min(56rem,calc(100vw-2rem))] -translate-x-1/2 items-center gap-3 rounded-full bg-slate-900 py-1.5 pr-2 pl-4 text-[13px] text-white shadow-lg dark:bg-slate-100 dark:text-slate-900">
        <span className="shrink-0 tabular-nums font-semibold">
          {run.at + 1} of {run.items.length}
        </span>
        <span className="min-w-0 truncate text-white/80 dark:text-slate-700">
          {name} · {inDoc} of {ofDoc.length} here
          {paths.length > 1 && (
            <>
              {" "}
              · document {docAt} of {paths.length}
            </>
          )}
          {answered !== null && (
            <span className="ml-2 rounded bg-emerald-500/30 px-1.5">
              {answered}
            </span>
          )}
        </span>
        {nav}
      </div>,
      document.body,
    );
  }

  // A: the question beside its document.
  const root = found?.root ?? null;
  const row = unit !== null && root !== null ? rowOf(unit, root) : null;
  const press = (which: "take" | "answer") => {
    const b = row?.querySelector<HTMLElement>(
      `[data-vantage-oq-button="${which}"]`,
    );
    if (b === null || b === undefined) {
      if (unit !== null) scrollToAnchorElement(unit, root);
      return;
    }
    if (unit !== null) scrollToAnchorElement(unit, root);
    b.click();
  };
  const canTake = row?.querySelector('[data-vantage-oq-button="take"]') != null;
  const canAnswer =
    row?.querySelector('[data-vantage-oq-button="answer"]') != null;

  return createPortal(
    <aside
      aria-label="Run: the current question"
      className="fixed top-[57px] right-0 bottom-0 z-30 flex w-[440px] flex-col border-l border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
    >
      <div className="flex items-center gap-2 bg-slate-900 px-3 py-2 text-[13px] text-white dark:bg-slate-100 dark:text-slate-900">
        <span className="tabular-nums font-semibold">
          {run.at + 1} of {run.items.length}
        </span>
        <span className="min-w-0 flex-1 truncate text-white/80 dark:text-slate-700">
          {name}
          {paths.length > 1 && (
            <>
              {" "}
              · {docAt}/{paths.length}
            </>
          )}
        </span>
        {nav}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {unit === null ? (
          <p className="text-sm text-slate-500">
            {onPage ? "Finding the question…" : "Opening its document…"}
          </p>
        ) : (
          <>
            {answered !== null && (
              <p className="mb-2 inline-block rounded bg-emerald-100 px-2 py-0.5 text-[12px] font-medium text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">
                {answered} — Next ▶ when you are ready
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
        <span className="ml-auto text-[12px] text-slate-500">n / N</span>
      </div>
    </aside>,
    document.body,
  );
};

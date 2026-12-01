/**
 * SPIKE (throwaway): the questions page as a map of documents. Every document
 * with questions that need you, in roadmap order, grouped by folder. A
 * document's row unfolds its question titles, each a link to that question;
 * Open goes to the document. A filter leaving only a few documents unfolds
 * them all. Reads the page's live data, so it never needs Update.
 */
import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { setRun, type RunItem } from "../lib/spikeRun";
import { ChevronDown, ChevronRight, FileText } from "lucide-react";
import type { PlanningIndex } from "vantage-md/planning";
import type { QuestionEntry } from "../lib/planningPages";
import { questionKey } from "../lib/planningAnswers";

/** A filter leaving this many documents or fewer unfolds them all. */
const UNFOLD_UNDER_FILTER = 5;

interface DocRow {
  path: string;
  name: string;
  folder: string;
  title: string;
  stage: string | null;
  open: number;
  answered: number;
  /** The first open question's id, for the title link's fragment. */
  firstOpenId: string | null;
  /** Its questions in roadmap order, each drawn as the page's card. */
  entries: { entry: QuestionEntry; answered: boolean }[];
}

interface FolderGroup {
  folder: string;
  docs: DocRow[];
  open: number;
}

export const SpikeQuestionMap: React.FC<{
  index: PlanningIndex;
  /** Every question Needs you lists, answered or not, in roadmap order. */
  entries: readonly QuestionEntry[];
  /** `questionKey`s of the questions answered and waiting on the agent. */
  answered: ReadonlySet<string>;
  blocked: number;
  /** A filter is applied. */
  filtered: boolean;
  href: (path: string) => string;
}> = ({ index, entries, answered, blocked, filtered, href }) => {
  const { groups, open, answeredTotal, docs } = useMemo(() => {
    const byPath = new Map<string, DocRow>();
    const meta = new Map(index.documents.map((d) => [d.path, d] as const));
    for (const entry of entries) {
      const { question } = entry;
      let row = byPath.get(question.path);
      if (row === undefined) {
        const slash = question.path.lastIndexOf("/");
        const doc = meta.get(question.path);
        row = {
          path: question.path,
          name: question.path.slice(slash + 1),
          folder: slash < 0 ? "" : question.path.slice(0, slash + 1),
          title: doc?.title ?? question.path,
          stage: doc?.stage ?? null,
          open: 0,
          answered: 0,
          firstOpenId: null,
          entries: [],
        };
        byPath.set(question.path, row);
      }
      const isAnswered = answered.has(questionKey(question));
      row.entries.push({ entry, answered: isAnswered });
      if (isAnswered) row.answered += 1;
      else {
        row.open += 1;
        if (row.open === 1) row.firstOpenId = question.id;
      }
    }
    const folders = new Map<string, FolderGroup>();
    for (const row of byPath.values()) {
      let g = folders.get(row.folder);
      if (g === undefined) {
        g = { folder: row.folder, docs: [], open: 0 };
        folders.set(row.folder, g);
      }
      g.docs.push(row);
      g.open += row.open;
    }
    const all = [...byPath.values()];
    return {
      groups: [...folders.values()],
      open: all.reduce((n, r) => n + r.open, 0),
      answeredTotal: all.reduce((n, r) => n + r.answered, 0),
      docs: all,
    };
  }, [index, entries, answered]);

  const ready = docs.filter((d) => d.open === 0).length;
  const navigate = useNavigate();
  // SPIKE: start a run through every open question the map lists now.
  const runItems: RunItem[] = docs.flatMap((d) =>
    d.entries.flatMap(({ entry, answered: a }) =>
      a || entry.question.id === null
        ? []
        : [
            {
              path: d.path,
              id: entry.question.id,
              title: entry.question.title,
              href: href(d.path),
              docTitle: d.title,
              question: entry.question,
            },
          ],
    ),
  );
  const start = (
    panel: boolean,
    view: "document" | "questions" = "document",
  ) => {
    if (runItems.length === 0) return;
    setRun({ panel, view, items: runItems, at: 0, live: {} });
    navigate(`${runItems[0].href}#${runItems[0].id}`);
  };
  // Whether a document is unfolded: the default, which a narrow filter turns
  // on and Expand all or Collapse all sets, unless the reader flipped it since.
  const autoOpen = filtered && docs.length <= UNFOLD_UNDER_FILTER;
  const [every, setEveryState] = useState<boolean | null>(null);
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set());
  const base = every ?? autoOpen;
  const isOpen = (path: string) => base !== flipped.has(path);
  const toggle = (path: string) =>
    setFlipped((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  const setEvery = (value: boolean) => {
    setEveryState(value);
    setFlipped(new Set());
  };

  return (
    <section aria-labelledby="spike-map" className="mb-10">
      <div className="flex items-baseline gap-3">
        <h2
          id="spike-map"
          className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
        >
          Needs you <span className="ml-1 font-normal">{open}</span>
        </h2>
        <span className="text-[13px] text-slate-500 dark:text-slate-400">
          in {docs.length - ready} documents
          {answeredTotal > 0 && <> · {answeredTotal} answered</>}
          {blocked > 0 && <> · {blocked} blocked</>}
        </span>
        <span className="ml-auto text-[13px] text-slate-500 dark:text-slate-400">
          <button
            type="button"
            onClick={() => setEvery(true)}
            className="text-blue-600 hover:underline dark:text-blue-400"
          >
            Expand all
          </button>
          {" · "}
          <button
            type="button"
            onClick={() => setEvery(false)}
            className="text-blue-600 hover:underline dark:text-blue-400"
          >
            Collapse all
          </button>
        </span>
      </div>
      <div className="mt-2 mb-2 flex flex-wrap items-center gap-2 rounded-md border border-dashed border-amber-400 bg-amber-50/60 px-3 py-2 text-[13px] text-slate-700 dark:bg-amber-900/10 dark:text-slate-200">
        <span className="font-medium">Mock-up:</span> work through these{" "}
        {runItems.length} questions
        <button
          type="button"
          disabled={runItems.length === 0}
          onClick={() => start(false)}
          className="rounded-md border border-slate-300 bg-white px-2 py-0.5 font-medium shadow-sm hover:border-blue-400 hover:text-blue-700 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800"
        >
          Start ▸
        </button>
        <button
          type="button"
          disabled={runItems.length === 0}
          onClick={() => start(true)}
          className="rounded-md border border-slate-300 bg-white px-2 py-0.5 font-medium shadow-sm hover:border-blue-400 hover:text-blue-700 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800"
        >
          Start with the side panel ▸
        </button>
        <button
          type="button"
          disabled={runItems.length === 0}
          onClick={() => start(false, "questions")}
          className="rounded-md border border-slate-300 bg-white px-2 py-0.5 font-medium shadow-sm hover:border-blue-400 hover:text-blue-700 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800"
        >
          Start with questions only ▸
        </button>
        <span className="text-slate-500 dark:text-slate-400">
          The filter picks the set.
        </span>
      </div>
      <p className="mt-0.5 mb-3 text-[13px] text-slate-500 dark:text-slate-400">
        Click a document to see its questions here; Open goes to the document.
      </p>
      <div className="space-y-4">
        {groups.map((g) => (
          <div key={g.folder}>
            {groups.length > 1 || g.folder !== "" ? (
              <h3 className="mb-0.5 font-mono text-[12px] text-slate-500 dark:text-slate-400">
                {g.folder || "(top level)"}{" "}
                <span className="font-sans">· {g.open}</span>
              </h3>
            ) : null}
            <ul>
              {g.docs.map((d) => (
                <DocLine
                  key={d.path}
                  doc={d}
                  href={href}
                  open={isOpen(d.path)}
                  onToggle={() => toggle(d.path)}
                />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
};

/** `OQ-LC1: When …` split into its id and the question itself. */
function splitTitle(
  title: string,
  id: string | null,
): { id: string | null; text: string } {
  if (id !== null && title.startsWith(id)) {
    return { id, text: title.slice(id.length).replace(/^[\s:—–-]+/, "") };
  }
  const m = /^([A-Z][A-Z0-9]*-[A-Z0-9]+)[\s:—–-]+(.*)$/s.exec(title);
  return m === null ? { id, text: title } : { id: m[1], text: m[2] };
}

const DocLine: React.FC<{
  doc: DocRow;
  href: (path: string) => string;
  open: boolean;
  onToggle: () => void;
}> = ({ doc, href, open, onToggle }) => {
  const done = doc.open === 0;
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <li>
      <div className="group -mx-2 flex min-w-0 items-center gap-x-2 rounded-md px-2 py-1 text-sm whitespace-nowrap hover:bg-slate-100 dark:hover:bg-slate-800">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          title={open ? "Hide its questions" : "Show its questions"}
          className="flex min-w-0 flex-1 cursor-pointer items-baseline gap-x-2 rounded text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          <Chevron
            size={16}
            strokeWidth={2.5}
            aria-hidden="true"
            className="shrink-0 self-center text-slate-500 group-hover:text-slate-800 dark:text-slate-400 dark:group-hover:text-slate-100"
          />
          <span
            className={
              done
                ? "min-w-0 truncate text-slate-500 dark:text-slate-400"
                : "min-w-0 truncate font-medium text-slate-900 dark:text-slate-100"
            }
          >
            {doc.title}
          </span>
          <span className="min-w-0 truncate text-[13px] text-slate-500 dark:text-slate-400">
            {doc.name}
          </span>
          <span className="ml-auto shrink-0 pl-2 text-[13px] tabular-nums text-slate-600 dark:text-slate-300">
            {done ? "answered" : open ? "" : `${doc.open} open`}
          </span>
        </button>
        <a
          href={`${href(doc.path)}${doc.firstOpenId === null ? "" : `#${doc.firstOpenId}`}`}
          title={`Open ${doc.path}`}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[12px] font-medium text-slate-700 no-underline shadow-sm hover:border-blue-400 hover:text-blue-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:text-blue-300"
        >
          <FileText size={13} aria-hidden="true" />
          Open
        </a>
      </div>
      {open && (
        <ol className="mt-0.5 mb-2 ml-[7px] space-y-0.5 border-l border-slate-200 pl-4 dark:border-slate-700">
          {doc.entries.map(({ entry, answered }) => {
            const q = entry.question;
            const { id, text } = splitTitle(q.title, q.id);
            return (
              <li key={questionKey(q)} className="text-sm leading-snug">
                <a
                  href={`${href(doc.path)}${q.id === null ? "" : `#${q.id}`}`}
                  className={
                    answered
                      ? "text-slate-400 no-underline hover:underline dark:text-slate-500"
                      : "text-slate-700 no-underline hover:text-blue-600 hover:underline dark:text-slate-200 dark:hover:text-blue-400"
                  }
                >
                  {id !== null && (
                    <span className="mr-1.5 text-[12px] text-slate-500 dark:text-slate-400">
                      {id}
                    </span>
                  )}
                  {text}
                  {answered && (
                    <span className="ml-1.5 text-[12px]">· answered</span>
                  )}
                </a>
              </li>
            );
          })}
        </ol>
      )}
    </li>
  );
};

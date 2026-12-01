/**
 * SPIKE (throwaway): the questions page as a map of documents, not a stack of
 * cards. Every document with questions that need you, in roadmap order,
 * grouped by folder, each with its open and answered counts. A document's name
 * opens it in the document view at its first open question, where the
 * answering happens. Reads the page's live data, so it never needs Update.
 */
import React, { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { PlanningIndex } from "vantage-md/planning";
import type { QuestionEntry } from "../lib/planningPages";
import { questionKey } from "../lib/planningAnswers";

interface DocRow {
  path: string;
  name: string;
  folder: string;
  title: string;
  stage: string | null;
  open: number;
  answered: number;
  /** The first open question's id, for the link's fragment. */
  firstOpenId: string | null;
  /** Its questions in document order, for the inline list. */
  questions: {
    key: string;
    id: string | null;
    title: string;
    answered: boolean;
  }[];
}

interface FolderGroup {
  folder: string;
  docs: DocRow[];
  open: number;
  answered: number;
}

export const SpikeQuestionMap: React.FC<{
  index: PlanningIndex;
  /** Every question Needs you lists, answered or not, in roadmap order. */
  entries: readonly QuestionEntry[];
  /** `questionKey`s of the questions answered and waiting on the agent. */
  answered: ReadonlySet<string>;
  blocked: number;
  href: (path: string) => string;
}> = ({ index, entries, answered, blocked, href }) => {
  const { groups, open, answeredTotal, docs } = useMemo(() => {
    const byPath = new Map<string, DocRow>();
    const meta = new Map(index.documents.map((d) => [d.path, d] as const));
    for (const { question } of entries) {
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
          questions: [],
        };
        byPath.set(question.path, row);
      }
      const isAnswered = answered.has(questionKey(question));
      row.questions.push({
        key: questionKey(question),
        id: question.id,
        title: question.title,
        answered: isAnswered,
      });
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
        g = { folder: row.folder, docs: [], open: 0, answered: 0 };
        folders.set(row.folder, g);
      }
      g.docs.push(row);
      g.open += row.open;
      g.answered += row.answered;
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
  // Which documents show their questions inline. `all` is Expand all's
  // default; `flipped` is each document toggled away from it since.
  const [all, setAll] = useState(false);
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set());
  const isOpen = (path: string) => all !== flipped.has(path);
  const toggle = (path: string) =>
    setFlipped((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  const setEvery = (open: boolean) => {
    setAll(open);
    setFlipped(new Set());
  };

  return (
    <section aria-labelledby="spike-map" className="mb-10">
      <div className="flex items-baseline gap-3">
        <h2
          id="spike-map"
          className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
        >
          Open questions
        </h2>
        <span className="ml-auto text-[13px] text-slate-400">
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
      <p className="mt-1 mb-4 text-[15px] text-slate-700 dark:text-slate-200">
        <span className="text-2xl font-semibold tabular-nums">{open}</span> open
        in {docs.length - ready} documents
        {answeredTotal > 0 && (
          <span className="text-slate-500 dark:text-slate-400">
            {" "}
            · {answeredTotal} answered, waiting on the agent
          </span>
        )}
        {ready > 0 && (
          <span className="text-emerald-700 dark:text-emerald-400">
            {" "}
            · {ready} fully answered
          </span>
        )}
        {blocked > 0 && (
          <span className="text-slate-500 dark:text-slate-400">
            {" "}
            · {blocked} blocked
          </span>
        )}
      </p>
      <div className="space-y-6">
        {groups.map((g) => (
          <div key={g.folder}>
            <h3 className="mb-1 flex items-baseline gap-2 border-b border-slate-200 pb-1 font-mono text-[13px] text-slate-500 dark:border-slate-700 dark:text-slate-400">
              {g.folder || "(top level)"}
              <span className="ml-auto font-sans tabular-nums">
                {g.open} open
              </span>
            </h3>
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
  // Every open question answered: nothing left for you, only the agent's turn.
  const done = doc.open === 0;
  return (
    <li className="py-1.5">
      <div className="flex items-baseline gap-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-label={open ? "Hide its questions" : "Show its questions"}
          className="-ml-6 w-4 shrink-0 self-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
        >
          <ChevronRight
            size={14}
            className={
              open ? "rotate-90 transition-transform" : "transition-transform"
            }
          />
        </button>
        <a
          href={`${href(doc.path)}${doc.firstOpenId === null ? "" : `#${doc.firstOpenId}`}`}
          title={doc.path}
          className={
            done
              ? "min-w-0 flex-1 truncate text-slate-500 hover:underline dark:text-slate-400"
              : "min-w-0 flex-1 truncate text-blue-600 hover:underline dark:text-blue-400"
          }
        >
          {doc.title}
          <span className="ml-2 font-mono text-[11px] text-slate-400">
            {doc.name}
          </span>
          {doc.stage !== null && (
            <span className="ml-2 text-[11px] uppercase tracking-wide text-slate-400">
              {doc.stage}
            </span>
          )}
        </a>
        <button
          type="button"
          onClick={onToggle}
          className={
            done
              ? "shrink-0 text-right text-[13px] text-slate-500 dark:text-slate-400"
              : "shrink-0 text-right text-[13px] tabular-nums text-slate-700 hover:underline dark:text-slate-200"
          }
        >
          {done ? "answered, waiting on the agent" : `${doc.open} open`}
        </button>
      </div>
      {open && (
        <ol className="mt-1 mb-2 ml-1 space-y-1 border-l-2 border-slate-200 pl-4 dark:border-slate-700">
          {doc.questions.map((q) => {
            const { id, text } = splitTitle(q.title, q.id);
            return (
              <li key={q.key} className="text-[14px] leading-snug">
                <a
                  href={`${href(doc.path)}${q.id === null ? "" : `#${q.id}`}`}
                  className={
                    q.answered
                      ? "text-slate-400 hover:underline dark:text-slate-500"
                      : "text-slate-700 hover:text-blue-600 hover:underline dark:text-slate-200 dark:hover:text-blue-400"
                  }
                >
                  {id !== null && (
                    <span className="mr-2 font-mono text-[12px] text-slate-500 dark:text-slate-400">
                      {id}
                    </span>
                  )}
                  {text}
                  {q.answered && (
                    <span className="ml-2 text-[12px]">· answered</span>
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

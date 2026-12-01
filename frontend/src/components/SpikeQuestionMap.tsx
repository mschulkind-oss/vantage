/**
 * SPIKE (throwaway): the questions page as a map of documents. Every document
 * with questions that need you, in roadmap order, grouped by folder. A
 * document's title opens it; its chevron or count unfolds its questions here,
 * as the page's own full cards, so they can be answered in place. Under a
 * filter that leaves only a few documents, every one comes unfolded: filter to
 * the documents you want to finish, then work down the cards. Reads the page's
 * live data, so it never needs Update.
 */
import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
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
  /** The page's own card, or answered row, for one question. */
  renderQuestion: (entry: QuestionEntry, answered: boolean) => React.ReactNode;
}> = ({
  index,
  entries,
  answered,
  blocked,
  filtered,
  href,
  renderQuestion,
}) => {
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
      <p className="mt-0.5 mb-3 text-[13px] text-slate-500 dark:text-slate-400">
        Unfold a document to answer its questions here, or filter to a few
        documents to answer them one after another.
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
                  renderQuestion={renderQuestion}
                />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
};

const DocLine: React.FC<{
  doc: DocRow;
  href: (path: string) => string;
  open: boolean;
  onToggle: () => void;
  renderQuestion: (entry: QuestionEntry, answered: boolean) => React.ReactNode;
}> = ({ doc, href, open, onToggle, renderQuestion }) => {
  const done = doc.open === 0;
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <li>
      <div className="flex min-w-0 items-baseline gap-x-2 py-0.5 text-sm whitespace-nowrap">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-label={open ? `Fold ${doc.name}` : `Unfold ${doc.name}`}
          className="-ml-1 shrink-0 self-center rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100"
        >
          <Chevron size={16} aria-hidden="true" />
        </button>
        <a
          href={`${href(doc.path)}${doc.firstOpenId === null ? "" : `#${doc.firstOpenId}`}`}
          title={doc.path}
          className={
            done
              ? "min-w-0 truncate text-slate-500 no-underline hover:underline dark:text-slate-400"
              : "min-w-0 truncate font-medium text-blue-600 no-underline hover:underline dark:text-blue-400"
          }
        >
          {doc.title}
        </a>
        <span className="min-w-0 truncate text-[13px] text-slate-500 dark:text-slate-400">
          {doc.name}
        </span>
        <button
          type="button"
          onClick={onToggle}
          tabIndex={-1}
          className="ml-auto shrink-0 pl-2 text-[13px] tabular-nums text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100"
        >
          {done ? "answered" : open ? "" : `${doc.open} open`}
        </button>
      </div>
      {open && (
        <div className="mt-2 mb-5 space-y-3 pl-6">
          {doc.entries.map(({ entry, answered }) => (
            <React.Fragment key={questionKey(entry.question)}>
              {renderQuestion(entry, answered)}
            </React.Fragment>
          ))}
        </div>
      )}
    </li>
  );
};

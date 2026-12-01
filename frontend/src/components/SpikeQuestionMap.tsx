/**
 * SPIKE (throwaway): the questions page as a map of documents, not a stack of
 * cards. Every document with questions that need you, in roadmap order,
 * grouped by folder, each with its open and answered counts. A document's name
 * opens it in the document view at its first open question, where the
 * answering happens. Reads the page's live data, so it never needs Update.
 */
import React, { useMemo } from "react";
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
        };
        byPath.set(question.path, row);
      }
      if (answered.has(questionKey(question))) row.answered += 1;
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

  return (
    <section aria-labelledby="spike-map" className="mb-10">
      <h2
        id="spike-map"
        className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
      >
        Open questions
      </h2>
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
                <DocLine key={d.path} doc={d} href={href} />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
};

const DocLine: React.FC<{ doc: DocRow; href: (path: string) => string }> = ({
  doc,
  href,
}) => {
  const total = doc.open + doc.answered;
  const done = doc.open === 0;
  return (
    <li className="flex items-center gap-3 py-1.5">
      <a
        href={`${href(doc.path)}${doc.firstOpenId === null ? "" : `#${doc.firstOpenId}`}`}
        title={doc.title}
        className={
          done
            ? "min-w-0 flex-1 truncate text-emerald-700 hover:underline dark:text-emerald-400"
            : "min-w-0 flex-1 truncate text-blue-600 hover:underline dark:text-blue-400"
        }
      >
        {done && "✓ "}
        {doc.name}
        {doc.stage !== null && (
          <span className="ml-2 text-[11px] uppercase tracking-wide text-slate-400">
            {doc.stage}
          </span>
        )}
      </a>
      <span
        aria-hidden="true"
        className="flex h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
      >
        <span
          className="bg-emerald-500"
          style={{ width: `${(doc.answered / total) * 100}%` }}
        />
      </span>
      <span className="w-28 shrink-0 text-right text-[13px] tabular-nums text-slate-600 dark:text-slate-300">
        {done
          ? `all ${total} answered`
          : doc.answered > 0
            ? `${doc.open} of ${total} left`
            : `${doc.open} open`}
      </span>
    </li>
  );
};

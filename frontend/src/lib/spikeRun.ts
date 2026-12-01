/**
 * SPIKE (throwaway): a run — a chosen set of open questions worked through
 * across their documents. Kept in memory, so it lasts while the tab moves
 * between documents and ends with End or a reload.
 *
 * `live` holds the comments the document view last loaded for each run
 * document, so what is answered stays right after the reader leaves it
 * without waiting for a push.
 */
import { useSyncExternalStore } from "react";
import type { PlanningQuestion } from "vantage-md/planning";
import type { ReviewComment } from "../types";

export interface RunItem {
  path: string;
  /** The question's `id=`: the fragment its document is scrolled to. */
  id: string;
  title: string;
  /** The document page's URL, without the fragment. */
  href: string;
  /** The document's title, for the bar. */
  docTitle: string;
  question: PlanningQuestion;
}

export interface Run {
  /** Mock-up A: the current question also in a panel beside the document. */
  panel: boolean;
  /** The document whole, or folded down to its questions. */
  view: "document" | "questions";
  items: RunItem[];
  at: number;
  live: Readonly<Record<string, readonly ReviewComment[]>>;
}

const listeners = new Set<() => void>();
let current: Run | null = null;

export function setRun(run: Run | null): void {
  current = run;
  for (const l of listeners) l();
}

export const getRun = (): Run | null => current;

export function useRun(): Run | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

export const runActive = (): boolean => current !== null;

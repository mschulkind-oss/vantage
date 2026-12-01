/**
 * SPIKE (throwaway): a run — a chosen set of open questions worked through
 * one at a time, across their documents. Kept in memory, so it lasts while
 * the tab moves between documents and ends with ✕ or a reload.
 *
 * `inline` is mock-up B, a bar over the document view; `split` is mock-up A,
 * the question in a panel beside its document.
 */
import { useSyncExternalStore } from "react";

export type RunMode = "inline" | "split";

export interface RunItem {
  path: string;
  /** The question's `id=`: the fragment its document is scrolled to. */
  id: string;
  title: string;
  /** The document page's URL, without the fragment. */
  href: string;
}

export interface Run {
  mode: RunMode;
  items: RunItem[];
  at: number;
}

const listeners = new Set<() => void>();
let current: Run | null = null;

export function setRun(run: Run | null): void {
  current = run;
  for (const l of listeners) l();
}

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

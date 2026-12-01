/**
 * SPIKE (throwaway): each open question's state as the document view's
 * answer-row pass last read it (`take`, `taken`, `retake`, `answered`), keyed
 * by the question's block element, so the contents column can count what is
 * left without reading comments a second way.
 */
import { useSyncExternalStore } from "react";

let states = new WeakMap<Element, string>();
let version = 0;
const listeners = new Set<() => void>();

export function publishQuestionStates(
  rows: readonly { question: Element; kind: string }[],
): void {
  const next = new WeakMap<Element, string>();
  let changed = false;
  for (const { question, kind } of rows) {
    next.set(question, kind);
    if (states.get(question) !== kind) changed = true;
  }
  states = next;
  if (!changed) return;
  version += 1;
  for (const l of listeners) l();
}

export function questionState(el: Element): string | undefined {
  return states.get(el);
}

export function useQuestionStatesVersion(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );
}

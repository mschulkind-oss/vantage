/**
 * SPIKE (throwaway): the mock-up variants the 🧪 popup flips between,
 * remembered across reloads.
 */
import { useSyncExternalStore } from "react";
import { readPreference, writePreference } from "./preferences";

export const FOLDS = [
  {
    id: "questions",
    label: "Questions and their headings",
    detail: "Each question, the headings above it, the title. The rest folded.",
  },
  {
    id: "sections",
    label: "Questions with their sections",
    detail: "The whole section each question is in stays open.",
  },
  {
    id: "linked",
    label: "Questions with what they point at",
    detail:
      "The sections a question links to in its own document stay open beside it.",
  },
  {
    id: "outline",
    label: "Outline and questions",
    detail:
      "Every heading stays, so the document's shape is there; only prose folds.",
  },
  {
    id: "run",
    label: "Only the run's questions",
    detail: "Questions not in this run fold away too, answered ones included.",
  },
] as const;

export type FoldVariant = (typeof FOLDS)[number]["id"];

export interface Variants {
  fold: FoldVariant;
  /** Move on to the next open question after an answer. */
  advance: boolean;
}

const read = (): Variants => {
  const f = readPreference("vantage:spikeFold");
  return {
    fold: FOLDS.some((x) => x.id === f) ? (f as FoldVariant) : "questions",
    advance: readPreference("vantage:spikeAdvance") !== "off",
  };
};

let current = read();
const listeners = new Set<() => void>();

export function setVariants(next: Partial<Variants>): void {
  current = { ...current, ...next };
  writePreference("vantage:spikeFold", current.fold);
  writePreference("vantage:spikeAdvance", current.advance ? "on" : "off");
  for (const l of listeners) l();
}

export const getVariants = (): Variants => current;

export function useVariants(): Variants {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

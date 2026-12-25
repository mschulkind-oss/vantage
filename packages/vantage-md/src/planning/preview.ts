/**
 * What a link to an Open Question previews: a pure function of the planning
 * index and the link, with no DOM and no store (`docs/design/oq-hover-preview.md`
 * §1.3). The hover card renders the result; nothing here decides how it looks.
 */
import { VANTAGE_OQ_ID } from "../vantageDirectives.js";
import type {
  BlockedOn,
  PlanningDocument,
  PlanningQuestion,
  QuestionState,
} from "./scan.js";
import { boundedText, type PlanningLedgerEntry } from "./evidence.js";
import { findDocument, type PlanningIndex } from "./model.js";
import { questionState, waitingBlockedOn } from "./sections.js";

/**
 * What one Open Question link previews, a union on `kind`. Precedence is the
 * order of the kinds: a live question, then a ledger row, then a bare mention.
 */
export type OqPreview =
  | {
      kind: "live-question";
      id: string;
      path: string;
      docTitle: string;
      /** The state its referent decides (`questionState`), never its marker's. */
      state: QuestionState;
      marker: string;
      title: string;
      leaning: string | null;
      /** The unit's text without its marker and title, clipped to 600 characters. */
      excerpt: string;
      /** The `blocked-on` entries that still wait. */
      blockedOn: BlockedOn[];
    }
  | {
      kind: "ledger-entry";
      id: string;
      path: string;
      docTitle: string;
      status: PlanningDocument["status"];
      stage: PlanningDocument["stage"];
      fields: PlanningLedgerEntry["fields"];
      line: number;
    }
  | {
      kind: "unstructured-mention";
      id: string;
      path: string;
      docTitle: string;
      status: PlanningDocument["status"];
      stage: PlanningDocument["stage"];
    };

/**
 * The ID a link names. The fragment comes first: an exact-shaped one is used
 * as it is, and one in another case is used when the document holds that ID.
 * Otherwise the link's whole text, trimmed, when all of it is an ID. A
 * well-formed fragment the document does not hold gives no ID and never falls
 * through to the text.
 */
function idOf(
  doc: PlanningDocument,
  fragment: string | null,
  linkText: string,
): string | null {
  if (fragment !== null) {
    if (VANTAGE_OQ_ID.test(fragment)) return fragment;
    const upper = fragment.toUpperCase();
    if (VANTAGE_OQ_ID.test(upper) && doc.ids.includes(upper)) return upper;
  }
  const text = linkText.trim();
  return VANTAGE_OQ_ID.test(text) ? text : null;
}

/**
 * A question's unit text as a reader sees it, without its marker and title:
 * whitespace collapsed, then clipped. The unit is the list item the question
 * sits in, so the leaning paragraph stays with the background.
 */
function excerptOf(question: PlanningQuestion): string {
  let text = question.unitText.replace(/\s+/gu, " ").trim();
  // A heading question's title is the flattened scope and already holds its
  // marker, so the title is tried before the marker is taken off.
  if (question.title !== "" && text.startsWith(question.title)) {
    return boundedText(text.slice(question.title.length));
  }
  if (question.marker !== "" && text.startsWith(question.marker)) {
    text = text.slice(question.marker.length).trimStart();
  }
  if (question.title !== "" && text.startsWith(question.title)) {
    text = text.slice(question.title.length);
  }
  return boundedText(text);
}

/**
 * What a link to `targetPath` with `fragment` and `linkText` previews, or `null`
 * when the target is not an indexed planning document, when no ID is named, or
 * when the ID is in no form the document holds (the `⚠ not found` badge
 * already reports that).
 */
export function resolveOqPreview(
  index: PlanningIndex,
  targetPath: string,
  fragment: string | null,
  linkText: string,
): OqPreview | null {
  const doc = findDocument(index, targetPath);
  if (doc === undefined) return null;
  const id = idOf(doc, fragment, linkText);
  if (id === null) return null;

  const question = doc.questions.find((q) => q.id === id);
  if (question !== undefined) {
    return {
      kind: "live-question",
      id,
      path: doc.path,
      docTitle: doc.title,
      state: questionState(index, question),
      marker: question.marker,
      title: question.title,
      leaning: question.leaning,
      excerpt: excerptOf(question),
      blockedOn: waitingBlockedOn(index, question),
    };
  }

  const entry = doc.ledgerEntries?.find((e) => e.id === id);
  if (entry !== undefined) {
    return {
      kind: "ledger-entry",
      id,
      path: doc.path,
      docTitle: doc.title,
      status: doc.status,
      stage: doc.stage,
      fields: entry.fields,
      line: entry.line,
    };
  }

  if (doc.ids.includes(id)) {
    return {
      kind: "unstructured-mention",
      id,
      path: doc.path,
      docTitle: doc.title,
      status: doc.status,
      stage: doc.stage,
    };
  }
  return null;
}

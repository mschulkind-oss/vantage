/**
 * The movement rule of the planning page, as pure functions
 * (`docs/reference/planning-index.md` §6.4): what *Needs you* lists and how,
 * what the reader changed in place since, and what late data marks and holds
 * back.
 *
 * - A **layout** (a term `docs/reference/planning-index.md` §6.4 defines) is the page's arrangement of items:
 *   which it lists, in what order, as rows or as cards. Only the reader's own
 *   actions and opening the page make one (§6.4). `layoutNeedsYou` makes
 *   *Needs you*'s: the answered rows first, then the first page size of the
 *   questions that need you as cards, then what is left beyond them (§6.4).
 * - **In place** (a term this module coins) is what the reader did to a
 *   layout without making a new one: a card answered here shrinks to a row
 *   where it was and the next question joins the cards; a row shown, or a
 *   take undone, opens into a card where it stands; *… N more answered*
 *   shows the rest (§6.4). `InPlace` holds it.
 * - **Late data** is everything after a layout (§6.4). It never changes an
 *   item's height, position or presence: it marks the item (`marksOf`), and
 *   is counted as a **held update** (§6.4) until the reader's next layout
 *   (`heldUpdates`).
 *
 * An item is known across index versions by `itemKey`, its card's id
 * (`planningCardId`): the question's `id=` where it has one, so a line added
 * above it does not make it another item.
 */
import type { PlanningQuestion } from "vantage-md/planning";
import { isPendingForAgent } from "../stores/useReviewStore";
import type { ReviewComment } from "../types";
import { planningCardId } from "./planningCardId";
import {
  questionKey,
  commentQuestionKeys,
  type QuestionReport,
} from "./planningAnswers";
import {
  type MaintenanceKind,
  type PlanningLayout,
  type QuestionEntry,
} from "./planningPages";

/** An item's key on the page, the same in every index version. */
export const itemKey = (question: {
  path: string;
  id: string | null;
  unitLine: number;
}): string => planningCardId(question.path, question.id, question.unitLine);

/** *Needs you*, laid out (§6.4). */
export interface NeedsYouLayout {
  /** The questions a comment of yours answers, in the roadmap's order. */
  answered: readonly QuestionEntry[];
  /** The first page size of the questions that need you: the full cards. */
  cards: readonly QuestionEntry[];
  /** The questions that need you past the page size, in order. */
  more: readonly QuestionEntry[];
}

/**
 * Lay *Needs you* out from its open questions in the roadmap's order,
 * `answered` saying which a pending comment answers (`questionKey`s).
 */
export function layoutNeedsYou(
  entries: readonly QuestionEntry[],
  answered: ReadonlySet<string>,
  pageSize: number,
): NeedsYouLayout {
  const rows: QuestionEntry[] = [];
  const needing: QuestionEntry[] = [];
  for (const entry of entries) {
    if (answered.has(questionKey(entry.question))) rows.push(entry);
    else needing.push(entry);
  }
  return {
    answered: rows,
    cards: needing.slice(0, pageSize),
    more: needing.slice(pageSize),
  };
}

/** What the reader changed in place since the layout (§6.4). */
export interface InPlace {
  /** Cards answered here, now rows where they were. */
  shrunk: ReadonlySet<string>;
  /** Rows opened into their cards where they stand: Show, Undo, New reply. */
  opened: ReadonlySet<string>;
  /** How many of the layout's `more` joined the end of the cards. */
  joined: number;
  /** *… N more answered · Show* was pressed. */
  allAnswered: boolean;
}

export const NOTHING_IN_PLACE: InPlace = Object.freeze({
  shrunk: new Set<string>(),
  opened: new Set<string>(),
  joined: 0,
  allAnswered: false,
});

/**
 * A card answered here: it shrinks to a row where it is, and the first
 * question beyond the cards, if any, joins their end (§6.4). A card already a
 * row changes nothing. A row the reader opened into its card, by Show, Undo
 * or New reply, that is answered again shrinks back to its row, and nothing
 * joins for it: the card that joined when it first shrank is still there.
 */
export function shrinkCard(
  inPlace: InPlace,
  layout: NeedsYouLayout,
  key: string,
): InPlace {
  if (inPlace.opened.has(key)) {
    const opened = new Set(inPlace.opened);
    opened.delete(key);
    const isRow = layout.answered.some((e) => itemKey(e.question) === key);
    return {
      ...inPlace,
      opened,
      shrunk: isRow ? inPlace.shrunk : new Set(inPlace.shrunk).add(key),
    };
  }
  const isCard =
    layout.cards.some((e) => itemKey(e.question) === key) ||
    layout.more
      .slice(0, inPlace.joined)
      .some((e) => itemKey(e.question) === key);
  if (!isCard || inPlace.shrunk.has(key)) return inPlace;
  return {
    ...inPlace,
    shrunk: new Set(inPlace.shrunk).add(key),
    joined: Math.min(layout.more.length, inPlace.joined + 1),
  };
}

/**
 * A row opened into its card where it stands: Show, Undo on a take, or a
 * mark's own control. The card that joined for it stays (§6.4).
 */
export function openRow(inPlace: InPlace, key: string): InPlace {
  if (inPlace.opened.has(key)) return inPlace;
  return { ...inPlace, opened: new Set(inPlace.opened).add(key) };
}

/** One item of *Needs you* as it is drawn. */
export interface NeedsYouItem {
  key: string;
  entry: QuestionEntry;
  as: "row" | "card";
  /** Where the layout put it: an answered row, a card, or one that joined. */
  from: "answered" | "card" | "joined";
}

/** *Needs you* as it is drawn: the layout, with what the reader did to it. */
export interface NeedsYouView {
  /** The answered rows at the top that are drawn. */
  top: NeedsYouItem[];
  /** Answered rows behind *… N more answered · Show*. */
  hiddenAnswered: number;
  /** The cards, and the rows answered in place where their cards were. */
  list: NeedsYouItem[];
  /** Questions that need you past the list: the end line's *M more*. */
  more: number;
  /** Rows drawn or behind *… N more answered*: the heading's *N answered*. */
  rows: number;
}

export function viewNeedsYou(
  layout: NeedsYouLayout,
  inPlace: InPlace,
  rowsShown: number,
): NeedsYouView {
  const top = layout.answered.map((entry): NeedsYouItem => {
    const key = itemKey(entry.question);
    return {
      key,
      entry,
      as: inPlace.opened.has(key) ? "card" : "row",
      from: "answered",
    };
  });
  const shown = inPlace.allAnswered ? top : top.slice(0, rowsShown);
  const list = [
    ...layout.cards.map((entry) => ({ entry, from: "card" as const })),
    ...layout.more
      .slice(0, inPlace.joined)
      .map((entry) => ({ entry, from: "joined" as const })),
  ].map(({ entry, from }): NeedsYouItem => {
    const key = itemKey(entry.question);
    return {
      key,
      entry,
      as: inPlace.shrunk.has(key) && !inPlace.opened.has(key) ? "row" : "card",
      from,
    };
  });
  const rows =
    top.filter((item) => item.as === "row").length +
    list.filter((item) => item.as === "row").length;
  return {
    top: shown,
    hiddenAnswered: top.length - shown.length,
    list,
    more: layout.more.length - inPlace.joined,
    rows,
  };
}

/**
 * Every comment of `byPath` on one of `questions`, by `questionKey`, owned as
 * Copy answers owns it: a fresh exact card report first, otherwise its bound
 * question id. Stale reports and comments without an owner claim nothing.
 */
export function commentsByQuestion(
  questions: readonly PlanningQuestion[],
  byPath: Readonly<Record<string, readonly ReviewComment[]>>,
  allByPath?: Readonly<Record<string, readonly PlanningQuestion[]>>,
  reports: Readonly<Record<string, QuestionReport>> = {},
): Map<string, ReviewComment[]> {
  const byDocument = new Map<string, PlanningQuestion[]>();
  for (const question of questions) {
    const list = byDocument.get(question.path);
    if (list === undefined) byDocument.set(question.path, [question]);
    else list.push(question);
  }
  const out = new Map<string, ReviewComment[]>();
  for (const [path, listed] of byDocument) {
    const comments = byPath[path] ?? [];
    const owners = commentQuestionKeys(
      listed,
      comments,
      reports,
      allByPath?.[path],
    );
    for (const comment of comments) {
      const key = owners.get(comment.id);
      if (key === undefined) continue;
      const list = out.get(key);
      if (list === undefined) out.set(key, [comment]);
      else list.push(comment);
    }
  }
  return out;
}

/** How many replies the agent has made on `comments`. */
export const agentReplies = (
  comments: readonly ReviewComment[] | undefined,
): number =>
  (comments ?? []).reduce(
    (n, c) => n + (c.reactions ?? []).filter((r) => r.actor === "agent").length,
    0,
  );

/**
 * What an answered row shows (§6.4): the leaning filed on the question, with
 * whether it still waits on the agent, and the comments on it. The row draws
 * the leaning apart from the comments — italic, behind a *Leaning:* label —
 * because the reader did not write it.
 */
export interface RowAnswers {
  /** The take filed on the question, and whether it still waits. */
  leaning: { comment: ReviewComment; pending: boolean } | null;
  /** Every other comment on the question, in their order. */
  comments: readonly ReviewComment[];
}

/**
 * The answers of an answered row, from the comments placed on its question:
 * `take` is the text Take this leaning files for it. A row has no rendered
 * block to read the take's anchor from, so a take is the comment on it that
 * selects nothing and says `take`. `null` when nothing answers the question.
 */
export function rowAnswers(
  comments: readonly ReviewComment[] | undefined,
  take: string,
): RowAnswers | null {
  const on = comments ?? [];
  if (on.length === 0) return null;
  const taken = on.find(
    (c) => c.comment === take && (c.anchor?.selection_length ?? 0) === 0,
  );
  return {
    leaning:
      taken === undefined
        ? null
        : { comment: taken, pending: isPendingForAgent(taken) },
    comments: on.filter((c) => c !== taken),
  };
}

/** A mark late data puts on an item (§6.4). */
export type Mark =
  "ruled" | "gone" | "answered-elsewhere" | "changed" | "duplicate-id";

/** What a mark says, in the item's own line. */
export const MARK_LABELS: Readonly<Record<Mark, string>> = {
  ruled: "Ruling recorded",
  gone: "Question removed from document",
  "answered-elsewhere": "Answered elsewhere",
  changed: "Newer than shown",
  "duplicate-id": "duplicate id",
};

/** The New reply mark's words (§6.4). */
export const NEW_REPLY_LABEL = "New reply";

/** What the page knows of one question at the layout and now. */
export interface QuestionFacts {
  /** The question as the layout painted it. */
  painted: PlanningQuestion;
  /** The question in the index in hand, by `itemKey`, if it is still there. */
  now: PlanningQuestion | undefined;
  /** A pending comment answered it when the layout was made. */
  answeredThen: boolean;
  /** A pending comment answers it now. */
  answeredNow: boolean;
  /** The agent's replies on it as the layout painted them, or as last opened. */
  repliesSeen: number;
  /** The agent's replies on it now. */
  repliesNow: number;
  /**
   * How many questions its root-level block held at the layout and now: a
   * block is cut whole for its card, so a sibling added or removed changes
   * its length without changing this question's text.
   */
  siblingsThen?: number;
  siblingsNow?: number;
}

/**
 * How many questions share each root-level block, by `blockKeyOf`: counted
 * once per index, so each question's count is a lookup (§6.4).
 */
export function blockSizes(
  questions: Iterable<PlanningQuestion>,
): ReadonlyMap<string, number> {
  const out = new Map<string, number>();
  for (const q of questions) {
    const key = blockKeyOf(q);
    out.set(key, (out.get(key) ?? 0) + 1);
  }
  return out;
}

/** A question's root-level block, as `blockSizes` keys it. */
export const blockKeyOf = (q: PlanningQuestion): string =>
  `${q.path}\n${q.block.startLine}`;

/** How many of `questions` share `question`'s root-level block. */
export function blockSiblings(
  questions: Iterable<PlanningQuestion>,
  question: PlanningQuestion,
): number {
  let n = 0;
  for (const other of questions) {
    if (
      other.path === question.path &&
      other.block.startLine === question.block.startLine
    ) {
      n++;
    }
  }
  return n;
}

/**
 * The parts of a question its card shows, to tell a changed one: its title,
 * leaning, marker and state, its unit's length, and its block's length while
 * the block holds the same questions. The index holds no text of a
 * question's own, so an edit inside its unit that keeps all of these is not
 * seen until the next layout renders it.
 */
const textOf = (q: PlanningQuestion, withBlock: boolean): string =>
  [
    q.title,
    q.leaning ?? "",
    q.marker,
    q.state,
    q.unitEndLine - q.unitLine,
    ...(withBlock ? [q.cardChars, q.block.endLine - q.block.startLine] : []),
  ].join("\n");

/**
 * Whether the scanner's fingerprint of the unit's source lines differs from
 * the one the card was painted with. Empty when the scanner could not hash
 * the unit, which is no evidence either way.
 */
export const unitChanged = (
  painted: PlanningQuestion,
  now: PlanningQuestion,
): boolean =>
  painted.unitFingerprint !== "" &&
  now.unitFingerprint !== "" &&
  painted.unitFingerprint !== now.unitFingerprint;

/** Whether a question is ✅ (ruling recorded). */
const isRuled = (facts: QuestionFacts): boolean =>
  facts.now !== undefined && facts.now.state === "answered";

/**
 * The marks on one item of *Needs you* drawn `as` a row or a card (§6.4):
 * *Ruling recorded* when it became ✅, *Question removed from document* when
 * it left the index; *Answered elsewhere* on a card a comment now answers
 * that this page did not file; *Changed in the document* when the text its
 * card painted is not the document's now. And whether it carries the New
 * reply mark: the agent replied since it painted.
 */
export function marksOf(
  facts: QuestionFacts,
  as: "row" | "card",
): { marks: Mark[]; newReply: boolean } {
  const marks: Mark[] = [];
  if (facts.now === undefined) marks.push("gone");
  else if (isRuled(facts)) marks.push("ruled");
  else {
    if (as === "card" && facts.answeredNow && !facts.answeredThen) {
      marks.push("answered-elsewhere");
    }
    const withBlock = facts.siblingsThen === facts.siblingsNow;
    if (
      facts.now !== undefined &&
      (unitChanged(facts.painted, facts.now) ||
        textOf(facts.now, withBlock) !== textOf(facts.painted, withBlock))
    ) {
      marks.push("changed");
    }
  }
  return { marks, newReply: facts.repliesNow > facts.repliesSeen };
}

/** The kinds of held update, as Refresh's title lists them (§6.4). */
export type UpdateKind =
  | "new reply"
  | "new question"
  | "answered elsewhere"
  | "ruling recorded"
  | "question removed from document"
  | "changed"
  | "needs you again"
  | "moved"
  | "roadmap reordered"
  | "new under Blocked"
  | "gone from Blocked"
  | "new under Maintenance"
  | "gone from Maintenance";

/** Held updates, counted by kind. */
export type HeldUpdates = ReadonlyMap<UpdateKind, number>;

/** The held updates' total: the *N* of *N updates*. */
export const updatesTotal = (updates: HeldUpdates): number =>
  [...updates.values()].reduce((n, k) => n + k, 0);

const PLURALS: Partial<Record<UpdateKind, string>> = {
  "new reply": "new replies",
  "new question": "new questions",
  "ruling recorded": "rulings recorded",
  "question removed from document": "questions removed from document",
};

/** The updates slot's title: *2 new replies, 1 new question, 1 ruling recorded*. */
export function updatesTitle(updates: HeldUpdates): string {
  return [...updates]
    .filter(([, n]) => n > 0)
    .map(
      ([kind, n]) =>
        `${n.toLocaleString("en-US")} ${n === 1 ? kind : (PLURALS[kind] ?? kind)}`,
    )
    .join(", ");
}

/** The keys of a *Blocked* list or a *Maintenance* kind, for the diff. */
export function groupKeys(entries: readonly QuestionEntry[]): string[] {
  return entries.map((entry) => itemKey(entry.question));
}

/** A *Duplicate or stray id* row's key: one per id, not per document. */
export const idProblemKey = (path: string, id: string): string =>
  `fix-ids\n${path}\n${id}`;

/** The keys of every *Maintenance* item, kind by kind. */
export function maintenanceKeys(kinds: readonly MaintenanceKind[]): string[] {
  return kinds.flatMap((kind) =>
    kind.kind === "questions"
      ? kind.items.map((e) => `${kind.id}\n${itemKey(e.question)}`)
      : kind.kind === "documents"
        ? kind.items.map((path) => `${kind.id}\n${path}`)
        : kind.kind === "ids"
          ? kind.items.map(({ path, id }) => idProblemKey(path, id))
          : kind.items.map(({ path }) => `${kind.id}\n${path}`),
  );
}

/** What the held-update count compares: the page as drawn, and fresh data. */
export interface UpdatesInput {
  /** The layout on screen, and its *Needs you*. */
  layout: PlanningLayout;
  needsYou: NeedsYouLayout;
  inPlace: InPlace;
  /** *Needs you* as a new layout would make it from the data in hand. */
  fresh: NeedsYouLayout;
  /** *Needs you*'s open questions in hand, in the roadmap's order. */
  freshOrder: readonly QuestionEntry[];
  /** *Blocked* and *Maintenance* in hand. */
  freshBlocked: readonly QuestionEntry[];
  freshMaintenance: readonly MaintenanceKind[];
  /** Each item's facts, by `itemKey`, for every item of either. */
  facts: (key: string) => QuestionFacts | undefined;
  /**
   * The items a box of this page is answering, or answered this visit, by
   * `itemKey`: the reader's own answers, which a card shows once its box
   * closes, so a new layout making them rows is no held update.
   */
  own?: ReadonlySet<string>;
}

type Role = "row" | "card" | null;

/**
 * The held updates (§6.4): one per item a new layout would bring in, take
 * out, change between row and card, or render again, and one for a reordered
 * roadmap, counted by kind. A row the reader opened compares as whatever the
 * data in hand makes it, since opening it was their own action.
 */
export function heldUpdates(input: UpdatesInput): HeldUpdates {
  const { layout, needsYou, fresh, facts } = input;
  const counts = new Map<UpdateKind, number>();
  const add = (kind: UpdateKind) =>
    counts.set(kind, (counts.get(kind) ?? 0) + 1);

  const freshRoles = new Map<string, Role>();
  for (const e of fresh.answered) freshRoles.set(itemKey(e.question), "row");
  for (const e of fresh.cards) freshRoles.set(itemKey(e.question), "card");

  // The reader's own answers, as their boxes will leave them once closed: a
  // card answered by its own box compares as the row it becomes (§6.4).
  let inPlace = input.inPlace;
  if (input.own !== undefined && input.own.size > 0) {
    const asDrawn = viewNeedsYou(
      needsYou,
      { ...inPlace, allAnswered: true },
      0,
    );
    for (const item of asDrawn.list) {
      if (
        item.as === "card" &&
        input.own.has(item.key) &&
        freshRoles.get(item.key) === "row"
      ) {
        inPlace = shrinkCard(inPlace, needsYou, item.key);
      }
    }
  }

  const drawn = new Map<string, Role>();
  const joined = new Set<string>();
  const view = viewNeedsYou(needsYou, { ...inPlace, allAnswered: true }, 0);
  for (const item of [...view.top, ...view.list]) {
    drawn.set(item.key, item.as);
    if (item.from === "joined") joined.add(item.key);
  }
  const opened = new Set(
    [...view.top, ...view.list]
      .filter((item) => inPlace.opened.has(item.key))
      .map((item) => item.key),
  );
  const known = new Set(layout.needsYou.map((e) => itemKey(e.question)));

  // The roadmap's order, over the questions both hold: a reorder counts
  // once, and not again for each question it moves in or out of the cards.
  const before = layout.needsYou.map((e) => itemKey(e.question));
  const after = input.freshOrder.map((e) => itemKey(e.question));
  const beforeSet = new Set(before);
  const afterSet = new Set(after);
  const a = before.filter((key) => afterSet.has(key));
  const b = after.filter((key) => beforeSet.has(key));
  const reordered = a.some((key, i) => b[i] !== key);
  if (reordered) add("roadmap reordered");

  for (const key of new Set([...drawn.keys(), ...freshRoles.keys()])) {
    const was = drawn.get(key) ?? null;
    const will = freshRoles.get(key) ?? null;
    const f = facts(key);
    const marks = f && was !== null ? marksOf(f, was) : null;
    // A row the reader opened compares by its marks alone, and so do a
    // card that joined for one they answered and a row their own box made,
    // whose save may not have landed yet: all are their own doing.
    const own =
      opened.has(key) ||
      (joined.has(key) && will === null) ||
      (was === "row" && input.own?.has(key) === true);
    if (was !== will && !own) {
      const ruled = marks?.marks.includes("ruled") === true;
      const gone = marks?.marks.includes("gone") === true;
      if (was === null) {
        if (!known.has(key)) add("new question");
        else if (!reordered) add("moved");
      } else if (will === null) {
        if (ruled) add("ruling recorded");
        else if (gone) add("question removed from document");
        else if (!reordered) add("moved");
      } else if (will === "card") {
        add(marks?.newReply ? "new reply" : "needs you again");
      } else add("answered elsewhere");
    } else if (was !== null && marks !== null) {
      if (marks.marks.includes("ruled") && was !== will) {
        add("ruling recorded");
      } else if (marks.marks.includes("gone") && was !== will) {
        add("question removed from document");
      } else if (marks.newReply) add("new reply");
      else if (marks.marks.includes("changed")) add("changed");
    }
  }

  const diff = (
    was: readonly string[],
    now: readonly string[],
    came: UpdateKind,
    went: UpdateKind,
  ) => {
    const had = new Set(was);
    const has = new Set(now);
    for (const key of has) if (!had.has(key)) add(came);
    for (const key of had) if (!has.has(key)) add(went);
  };
  diff(
    groupKeys(layout.blocked),
    groupKeys(input.freshBlocked),
    "new under Blocked",
    "gone from Blocked",
  );
  diff(
    maintenanceKeys(layout.maintenance),
    maintenanceKeys(input.freshMaintenance),
    "new under Maintenance",
    "gone from Maintenance",
  );
  return counts;
}

/**
 * Every *item* a layout lists (`docs/reference/planning-index.md` §6.18,
 * coined there): one question or one document row, counted once even where
 * two groups list it, so a document in both *Ready to graduate* and
 * *Blocked* is one item. Items in folded groups count, and so do *Needs
 * you*'s questions past the page size. What the filter line's *N match · M
 * hidden* counts.
 */
export function layoutItemKeys(layout: PlanningLayout): Set<string> {
  const out = new Set<string>();
  for (const entry of layout.needsYou) out.add(itemKey(entry.question));
  for (const key of groupKeys(layout.blocked)) out.add(key);
  for (const kind of layout.maintenance) {
    if (kind.kind === "questions") {
      for (const entry of kind.items) out.add(itemKey(entry.question));
    } else if (kind.kind === "documents") {
      for (const path of kind.items) out.add(`doc\n${path}`);
    } else if (kind.kind === "ids") {
      for (const { path, id } of kind.items) out.add(idProblemKey(path, id));
    } else {
      for (const { path } of kind.items) out.add(`doc\n${path}`);
    }
  }
  return out;
}

/**
 * The filter line's counts (§6.18): the items `filtered` lists, and those of
 * `all`, the same page unfiltered, that it does not.
 */
export function filterItemCounts(
  filtered: PlanningLayout,
  all: PlanningLayout,
): { match: number; hidden: number } {
  const kept = layoutItemKeys(filtered);
  let hidden = 0;
  for (const key of layoutItemKeys(all)) if (!kept.has(key)) hidden++;
  return { match: kept.size, hidden };
}

/** `18 match`, `1 matches`: the filter line's counts, first part (§6.18). */
export const matchText = (match: number): string =>
  `${match.toLocaleString("en-US")} ${match === 1 ? "matches" : "match"}`;

/** `379 hidden`: the part of the filter line's counts that clears it. */
export const hiddenText = (hidden: number): string =>
  `${hidden.toLocaleString("en-US")} hidden`;

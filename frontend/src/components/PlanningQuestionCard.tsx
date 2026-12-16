/**
 * One question on the planning page (`docs/reference/planning-index.md` §6.6).
 *
 * The question is rendered by the viewer's own pipeline: an embedded
 * `MarkdownViewer` over its card block, the root-level block that holds it as
 * the scan cut it (`docs/reference/planning-index.md` §10.4), at the
 * document's own source lines. That block usually holds the question's
 * siblings too — an Open Questions list is one block — so once it renders,
 * everything outside the question's own unit (its `<li>`, or its host block
 * outside a list) is hidden, and every list item on the way keeps the number
 * it has in the document, which a card shows when it has no headline.
 *
 * The card then lays the unit out to be read (`planningCardParts.ts`): the
 * question's bold title becomes the card's headline, its leaning a block of
 * its own, an empty `Answer:` placeholder is not shown, and the rest of the
 * question is cut to `CARD_CLAMP_LINES` lines. All of it is decided in the
 * same layout pass that isolates the unit, before the card paints, so nothing
 * the card paints moves later (§12).
 *
 * **The fold.** A question that hides something while folded — its first
 * block runs past its lines, or later blocks are folded away — fades at the
 * cut, the last line shown, and offers Show full question directly under it,
 * in an element the card keeps at the cut inside the rendered question
 * (`cutSlot`); unfolded, it offers Show less after the question instead. A
 * question that fits shows neither. Whether it hides anything is measured
 * before the card paints, as the fold it opens with is chosen: the page's
 * Expand all / Collapse all preference (`unfoldedByDefault`), unless the
 * reader set this card's own fold earlier in the visit (`folds`). Folding and
 * unfolding are the reader's own action, so they may move what is below the
 * card, and they keep the card's top where it was on screen — unless folding
 * would leave all of the card above the pane, when its top comes into view.
 * The focus a control had goes to what its press revealed: unfolding, the
 * question itself, where reading goes on into what was hidden; folding, Show
 * full question at the cut. A link the folded card cuts off that the reader
 * tabs to unfolds the card, so the focus is never on text it hides.
 *
 * Answering files a comment that is indistinguishable from one filed with the
 * in-page button: the anchor is built from the card's own rendered host with
 * `buildWholeBlockAnchor`, and a take's text is `leaningComment` over the
 * stamped element — the two calls the in-page pass makes, over the same
 * rendered block. Nothing comes from the index's `leaning`, which only says
 * whether there is one.
 *
 * Its controls follow its state (Plan Q5): an open question offers Take this
 * leaning, Answer… and Open document; an answered one (✅) Answer… and Open
 * document; a blocked one, which only Blocked lists, Open document alone.
 * Whichever name declared it: the state is the marker's. Take this leaning
 * files the directive's leaning, or the in-page row's default text when the
 * question states none, exactly as the row does.
 *
 * **A comment on the question is its answer.** What the question offers next
 * is the in-page row's own rule (`questionOffer`), over the comments the row
 * reads as on it (`commentsOnQuestions`), so the card and the row never offer
 * different controls for one question: while its take is pending for the
 * agent, *Leaning taken* and Undo (while the take is the whole thread); while
 * any other comment on it is, *Answered — waiting on the agent* alone; once a
 * take is no longer pending, a chip saying what became of it, with Answer…
 * and, while it is the whole thread, Undo.
 *
 * Open document opens the document in a new tab, as its icon says, so the
 * planning page stays where it is in its own and saves nothing on the way
 * out. The document's name above the question is the way to open it in this
 * tab: it calls `onOpenHere` first, so the page saves its place for Back.
 *
 * Every card keeps a fixed-width *N comments* count in its control row
 * (`docs/reference/planning-index.md` §12.2), which toggles the list of
 * comments on the question. Comments in hand when the page painted are listed
 * at once; comments that came later go only into the count until the reader
 * opens it, so their arrival moves nothing. A Mermaid diagram that was not
 * drawn when the card painted draws into a fixed frame, scaled to fit.
 *
 * A question whose block is too large to render unasked is a **preview card**
 * (`docs/reference/planning-index.md` §6.6): its file name and badge,
 * the question's marker, title, state and leaning, and Show question and Open
 * document. Take this leaning and Answer… need the rendered host block for
 * their anchor, so they appear once Show question has rendered the whole card
 * in place — the reader's own action, so the page may grow. Show question goes
 * with it, so the focus it had goes to the card.
 */
import {
  commentReplyState,
  isRestoredComment,
  questionQuote,
  type CardStatus,
} from "../lib/questionOwnership";
import { ownershipCue, replyCoverageLabel } from "../lib/replyCoverage";
import React, {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronUp, Eye } from "lucide-react";
import { PlanningLifecycleBanner } from "./PlanningLifecycleBanner";
import type {
  CardBlock,
  PlanningBadge,
  PlanningQuestion,
} from "vantage-md/planning";
import { ExternalLink, MessageSquarePlus, Pencil, Trash2 } from "lucide-react";
import { MarkdownViewer } from "./MarkdownViewer";
import { PlanningBadgeChip, type PlanningMark } from "./PlanningBadge";
import { ReviewCommentPopover } from "./ReviewCommentPopover";
import type { CommentBox, ReviewTarget } from "../lib/commentAutosave";
import {
  editCommentBox,
  newCommentBox,
  type OnSaved,
} from "../lib/reviewBoxes";
import { AppLink } from "./AppLink";
import {
  OQ_ANSWERED_HINT,
  OQ_ANSWERED_LABEL,
  OQ_ANSWERED_TITLE,
  OQ_ANSWER_LABEL,
  OQ_LABEL,
  OQ_TAKEN_DISMISSED_HINT,
  OQ_TAKEN_DISMISSED_LABEL,
  OQ_TAKEN_LABEL,
  OQ_TAKEN_REPLIED_LABEL,
  OQ_UNDO_LABEL,
  commentsOnQuestions,
  documentQuestions,
  leaningComment,
  questionOffer,
  questionUnitBlocks,
  takeUndoable,
  type DocumentQuestion,
  type QuestionOffer,
} from "../hooks/useOpenQuestionButtons";
import { deleteAnswer, type AnswerDeletion } from "../lib/answerDelete";
import { buildWholeBlockAnchor, indexBlocks } from "../lib/reviewAnchor";
import { anchorFromHeadline, anchorFromRange } from "../lib/selectionAnchor";
import { isStaticMode } from "../lib/staticMode";
import { usePlanningDocument } from "../stores/usePlanningStore";
import {
  CARD_CLAMP_LINES,
  CARD_PART_ATTR,
  CARD_OVERFLOW_ATTR,
  cutSlot,
  cutState,
  headlineMarker,
  markCardParts,
  measureClampSoon,
  overflowsClamp,
  unmarkCardParts,
} from "../lib/planningCardParts";
import { focusIsIdle } from "../hooks/useShellPage";
import { planningCardId } from "../lib/planningCardId";
import { copyCardForCollapse } from "../lib/copyCardForCollapse";
import { ForcedMotion } from "../lib/forcedMotion";
import { reducedMotion } from "../lib/reducedMotion";
import { planningLimits } from "../planningScan/limits";
import {
  commandErrorMessage,
  isPendingForAgent,
  latestAgentReaction,
  newReviewComment,
  reviewTarget,
} from "../stores/useReviewStore";
import type { CommentAnchor, ReviewComment } from "../types";
import type { Mark } from "../lib/planningLayout";
import { ItemMarks, NewReplyBar } from "./PlanningNeedsYou";

/** No marks: one object, so a card's props stay equal render to render. */
const NO_MARKS: readonly Mark[] = Object.freeze([]);

/** The *Not on a roadmap* mark (§6.2), one object for the same reason. */
const NOT_ON_A_ROADMAP: PlanningMark = Object.freeze({
  kind: "not-on-a-roadmap",
});

/** Marks the elements between the card and the question's unit. */
export const CARD_PATH_ATTR = "data-planning-card-path";
/** Marks the question's unit, which is shown whole. */
export const CARD_UNIT_ATTR = "data-planning-card-unit";
/** Marks a list item whose `value` the card set, so a later pass can undo it. */
const CARD_VALUE_ATTR = "data-planning-card-value";

/** Marks a card, with its question's `path` and `line`. */
export const CARD_ATTR = "data-planning-question";

/** The text shown beside a comment the agent has not answered yet. */
export const WAITING_LABEL = "waiting on the agent";

/**
 * The folds the reader set on this visit's cards, by card key, so a card that
 * mounts again — its page flipped away and back — opens as it was left. The
 * page replaces it on each Expand all and Collapse all, which is what tells
 * every card on screen to drop its own fold for the page's.
 */
export type CardFolds = Map<string, boolean>;

/**
 * Which of a document's comments are on one question, as its card read them
 * from the rendered question, and what it read them from: the question and
 * the document's comments, as the card was given them. The report stands for
 * the rest of the visit, after the card has left the page too, and is true
 * while both are still the page's (`docs/reference/planning-index.md`
 * §6.7).
 */
export interface ScopedReport {
  /** The ids of the comments on the question, in the document's order. */
  ids: readonly string[];
  question: PlanningQuestion;
  comments: readonly ReviewComment[] | undefined;
}

interface PlanningQuestionCardProps {
  question: PlanningQuestion;
  /**
   * The question's card block, from the scanner client: `null` when the
   * document no longer has it. A preview card has none until Show question
   * fetches it.
   */
  card: CardBlock | null;
  /** The block is past the size a card renders unasked (§6.6). */
  preview?: boolean;
  /**
   * Fetch the whole block of a preview card's question, for Show question;
   * `null` when it could not be had.
   */
  onShowQuestion?: (question: PlanningQuestion) => Promise<CardBlock | null>;
  /** The document's own badge, or `null` when it has nothing to show. */
  badge: PlanningBadge | null;
  /**
   * No roadmap routes this question: the card carries the *Not on a roadmap*
   * mark (§6.2), so the reader can see it has no place in the order.
   */
  notOnRoadmap?: boolean;
  /** The document's review comments, or `undefined` until they load. */
  comments: readonly ReviewComment[] | undefined;
  /** The document's editing sessions, when loaded. */
  sessions?: readonly import("../types").CommentSession[];
  /**
   * The question's factual lifecycle (`lifecycleFor`), drawn in a band at the
   * card's top of one fixed height so a status that changes moves nothing;
   * `null` for a question with no id, which owns no comments.
   */
  lifecycle?: CardStatus | null;
  /**
   * The band's status is the last one read, and its document is being read
   * again: the band adds _· checking_.
   */
  checking?: boolean;
  /**
   * The comments were not in hand when the card painted, so they are listed
   * only once the reader opens the count.
   */
  commentsLate?: boolean;
  /** The viewer URL of the document, without a fragment. */
  href: string;
  /**
   * Called before the document's name opens the document in this tab, so the
   * page can save its place for Back. Open document, which opens a new tab,
   * never calls it.
   */
  onOpenHere?: () => void;
  /** File a comment on `path`, as a take does; rejects when it could not be saved. */
  onFile: (path: string, comment: ReviewComment) => Promise<void>;
  /**
   * Told of the answer to every save of the box **Answer…** opens, which
   * saves as the reader types to the document and repository it was opened
   * on (`lib/reviewBoxes.ts`), wherever the page is by then: the page adopts
   * the review the server answered with when it is the page's own.
   */
  onBoxSaved?: OnSaved;
  /**
   * The box **Answer…** opened closed holding text: what this card answered
   * with is filed, or on its way. Called once per box, after the card has
   * drawn what the box's saves did to it.
   */
  onAnswerClosed?: (path: string, commentId: string) => void;
  /**
   * Delete the comment `id` from `path`'s review: Undo on a take this card's
   * question still holds. Rejects when it could not be deleted. Without it
   * the card offers no Undo.
   */
  onUndo?: (path: string, id: string) => Promise<void>;
  /** The card's key on its page, which `onScoped` reports it by. */
  cardKey?: string;
  /**
   * The comments on this question, by the card's key, read from the rendered
   * question, each time the question or its document's comments change;
   * `null` while the card has no rendered question to read them from (a
   * preview, a block without its host, a document gone from the index), so
   * the page places them by line instead (§6.7). A card that leaves the page
   * says nothing: what it reported last is still true of what it read. One
   * callback for every card, so a card's props stay equal from one render of
   * its page to the next.
   */
  onScoped?: (key: string, report: ScopedReport | null) => void;
  /**
   * The comments its list shows until the reader opens or toggles it: the
   * document's comments as the layout painted them, so a reply arriving
   * later changes no card's height (`docs/reference/planning-index.md`
   * §12.1). Its count, its chip and the page's scoping read `comments`, live.
   * Without it, the list shows `comments`.
   */
  listComments?: readonly ReviewComment[];
  /**
   * Short revision of the document that painted this card's body, shown as
   * "as of <revision>" when the card carries the Newer than shown mark (§6).
   */
  paintedRevision?: string;
  /** Late data's marks on it, as text in its top line (§6.4). */
  marks?: readonly Mark[];
  /**
   * Told when the reader unfolds this card (its own Show full question): the
   * page then refreshes this card's body alone from the live scan.
   */
  onExpand?: (cardKey: string) => void;
  /** The agent replied since it painted: the New reply mark (§6.4). */
  newReply?: boolean;
  /** New reply pressed: the list opens on the reply, and the page is told. */
  onNewReply?: (key: string) => void;
  /** Hide a card opened from an answered row, returning it to that row. */
  onCollapse?: () => void;
  /**
   * A comment filed from this card landed, its box closed holding text or a
   * leaning taken: the page shrinks the card to a row (§6.4), from `height`,
   * the card's own as it was answered.
   */
  onAnswered?: (
    key: string,
    height: number,
    paintedCard: HTMLElement | null,
  ) => void;
  /**
   * A question that joined the end of the cards when the reader answered
   * another: this card grows from no height at all to its own, so what is
   * below the shrink moves once rather than jumping
   * (`docs/reference/planning-index.md` §6.4). Read as the card mounts.
   */
  growing?: boolean;
  /** `growing` has been read, so the page can forget it. */
  onGrown?: (key: string) => void;
  /**
   * Its **Answer…** box opened (`true`), or closed (`true` holding text,
   * `false` empty): while it is open, and once it has answered, what its
   * saves file is the reader's own answer here, never late data
   * (`docs/reference/planning-index.md` §12.1).
   */
  onAnswering?: (key: string, answering: boolean) => void;
  /**
   * Whether a card opens unfolded: the page's remembered Expand all /
   * Collapse all. Read as the card mounts, and again only when `folds` is
   * replaced, so a change from another tab opens later cards its way and
   * moves none on screen.
   */
  unfoldedByDefault?: boolean;
  /** This visit's per-card folds; replaced to bring every card to the page's. */
  folds?: CardFolds;
}

/** Where a fold left the card's top on screen, and what it was asked from. */
interface FoldAnchor {
  /** The card's top in the viewport, before the fold. */
  top: number;
  /** What scrolls the card: the app shell's pane. */
  pane: HTMLElement | null;
  /** The control that was pressed had the focus. */
  focused: boolean;
}

/** Room left above a card that folding brings back into view. */
const FOLD_TOP_MARGIN_PX = 16;

/**
 * Put the card's top back where the fold found it: the browser's own scroll
 * anchoring would keep the first block on screen instead, which, from a cut
 * near the top of the viewport, is a block below the card's top. Folding a
 * card read far down, which would leave the card — Show full question and all
 * — above the pane, brings its top into view instead.
 */
function keepCardTop(
  article: HTMLElement | null,
  before: FoldAnchor,
  unfolded: boolean,
): void {
  const pane = before.pane;
  if (pane === null) return;
  if (article !== null) {
    const top = article.getBoundingClientRect().top;
    let by = top - before.top;
    if (!unfolded) {
      const paneTop = pane.getBoundingClientRect().top;
      const control = article.querySelector("[data-planning-card-fold]");
      const controlTop =
        control === null ? null : control.getBoundingClientRect().top - by;
      if (controlTop !== null && controlTop < paneTop) {
        by = top - (paneTop + FOLD_TOP_MARGIN_PX);
      }
    }
    if (by !== 0) pane.scrollTop += by;
  }
  // The browser anchors again once the fold has painted.
  const resume = () => {
    pane.style.removeProperty("overflow-anchor");
  };
  if (typeof requestAnimationFrame !== "function") resume();
  else requestAnimationFrame(() => requestAnimationFrame(resume));
}

/** How long a card joining the end of the cards takes to grow to its height. */
const CARD_GROW_MS = 320;

/**
 * Grow `article` from no height at all to its own: the mirror of the answered
 * row's shrink (`shrinkToRow` in `PlanningNeedsYou.tsx`), for the question that
 * joins the end of the cards when the reader answers one. Appearing at its
 * height in a single frame is a jump of that whole height — everything below
 * it moves at once — where growing carries them down in one movement, over the
 * same time and curve the row above collapses in.
 *
 * Measured rather than animated blindly: the card's own height is what it
 * grows to, whatever the fold, the preview or the comments make it. A reader
 * who asked for less motion gets it at that height at once, which moves
 * nothing that a shrink did not move anyway.
 */
function growCard(
  article: HTMLElement,
  done: () => void,
  forcedMotion: boolean,
): void {
  const from = article.style.height;
  article.style.height = "auto";
  const to = article.getBoundingClientRect().height;
  article.style.height = from;
  if (
    typeof article.animate !== "function" ||
    (reducedMotion() && !forcedMotion)
  ) {
    done();
    return;
  }
  const growing = article.animate([{ height: "0px" }, { height: `${to}px` }], {
    duration: CARD_GROW_MS,
    easing: "cubic-bezier(0.2, 0, 0, 1)",
  });
  // `onfinish`, not a `finish` listener: a test's stand-in for `animate`
  // returns an object of its own, and this is the one property every stand-in
  // and every browser shares.
  growing.onfinish = done;
}

/** A card's height on screen, which its answered row shrinks from. */
function heightOf(article: HTMLElement | null): number {
  return article?.getBoundingClientRect().height ?? 0;
}

/** Whether any of `el` is inside the pane's visible rows. */
function inPane(el: Element, pane: HTMLElement): boolean {
  const box = el.getBoundingClientRect();
  const view = pane.getBoundingClientRect();
  return box.bottom > view.top && box.top < view.bottom;
}

/**
 * Give the focus the pressed control had to what the fold revealed. Unfolded,
 * that is the question, `body`: the control at the cut went with the cut, and
 * Show less at the end of the question would put reading on past the text it
 * just showed — and, with the card's top kept, often below the pane. It takes
 * the focus for as long as it holds it, and no longer, so a click in it does
 * not. Folded, it is Show full question, at the cut. Either one is kept in
 * the pane: brought into it, the nearest way, if the fold left all of it out.
 */
function focusAfterFold(
  article: HTMLElement | null,
  body: HTMLElement | null,
  unfolded: boolean,
  pane: HTMLElement | null,
): void {
  let target: HTMLElement | null | undefined;
  if (unfolded && body !== null) {
    target = body;
    body.setAttribute("tabindex", "-1");
    body.addEventListener("blur", () => body.removeAttribute("tabindex"), {
      once: true,
    });
  } else {
    target = article?.querySelector<HTMLElement>("[data-planning-card-fold]");
  }
  if (target == null) return;
  target.focus({ preventScroll: true });
  if (pane !== null && !inPane(target, pane)) {
    target.scrollIntoView?.({ block: "nearest" });
  }
}

/**
 * The fold's control, at the cut while folded and after the question while
 * not. Every card's has the same name, so it is described by its card's
 * headline, which a list of the page's buttons tells them apart by.
 */
const FoldButton: React.FC<{
  unfolded: boolean;
  controls: string;
  describedBy: string | undefined;
  onToggle: (e: React.MouseEvent<HTMLButtonElement>) => void;
}> = ({ unfolded, controls, describedBy, onToggle }) => (
  <button
    type="button"
    aria-expanded={unfolded}
    aria-controls={controls}
    aria-describedby={describedBy}
    data-planning-card-fold
    onClick={onToggle}
    className="inline-flex items-center gap-0.5 rounded text-[13px] leading-5 font-medium text-blue-600 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 dark:text-blue-400"
  >
    {unfolded ? "Show less" : "Show full question"}
    {unfolded ? (
      <ChevronUp size={14} aria-hidden="true" />
    ) : (
      <ChevronDown size={14} aria-hidden="true" />
    )}
  </button>
);

const lineOf = (el: Element): number =>
  Number.parseInt(el.getAttribute("data-source-line") ?? "", 10);

/**
 * The question's host among `questions`, every question in the card's block:
 * the block the in-page button anchors on.
 */
function hostIn(
  questions: readonly DocumentQuestion[],
  question: PlanningQuestion,
): DocumentQuestion | undefined {
  return questions.find(({ block }) => lineOf(block) === question.line);
}

/**
 * Undo what `isolate` and `markCardParts` did: every mark, every list number
 * and every text node they set, so the card reads its question as its
 * document has it.
 */
function sweep(root: HTMLElement): void {
  unmarkCardParts(root);
  for (const el of root.querySelectorAll(`[${CARD_PATH_ATTR}]`)) {
    el.removeAttribute(CARD_PATH_ATTR);
  }
  for (const el of root.querySelectorAll(`[${CARD_UNIT_ATTR}]`)) {
    el.removeAttribute(CARD_UNIT_ATTR);
  }
  for (const el of root.querySelectorAll(`[${CARD_VALUE_ATTR}]`)) {
    el.removeAttribute("value");
    el.removeAttribute(CARD_VALUE_ATTR);
  }
}

/**
 * Show only the question's unit: mark each of its blocks and every element
 * between them and `root`, and let the stylesheet hide every child of a
 * marked element that is neither. A rule rather than a hidden attribute on
 * each sibling, so a node another pass adds later (a link badge) is hidden or
 * shown by where it is, not by when. A unit of several blocks — a question
 * outside a list, with its context, leaning and Answer after its title — marks
 * each one `block`, which the stylesheet spaces as the blocks of one unit.
 *
 * A hidden list item does not advance its list's counter, so the third item
 * would read `1.` alone. Each list item on the way gets its number in the
 * document as an explicit `value` first.
 */
function isolate(root: HTMLElement, blocks: readonly HTMLElement[]): void {
  const unit = blocks[0];
  if (unit === undefined) return;
  for (const block of blocks) {
    block.setAttribute(CARD_UNIT_ATTR, blocks.length > 1 ? "block" : "");
  }
  for (let el: HTMLElement | null = unit; el && el !== root;) {
    const parent: HTMLElement | null = el.parentElement;
    if (el.tagName === "LI" && parent?.tagName === "OL") {
      const list = parent as HTMLOListElement;
      const items = Array.from(list.children).filter((c) => c.tagName === "LI");
      el.setAttribute("value", String(list.start + items.indexOf(el)));
      el.setAttribute(CARD_VALUE_ATTR, "");
    }
    if (parent === null || parent === root) break;
    parent.setAttribute(CARD_PATH_ATTR, "");
    el = parent;
  }
}

interface CardState {
  /** Whether the question's host is in the card: without it, nothing files. */
  found: boolean;
  /** The ids of the comments on this question, in the document's order. */
  scoped: readonly string[];
  /**
   * What the question offers (`questionOffer`), from the comments on it, or
   * `null` while it has no host to anchor on.
   */
  offer: QuestionOffer | null;
  /**
   * What it offered by the comments the layout painted (`listComments`),
   * which it goes on showing until the reader acts on the card: a late
   * comment or reply changes no control under them
   * (`docs/reference/planning-index.md` §12.1), it marks the card instead.
   */
  paintedOffer: QuestionOffer | null;
  /** The unit was laid out (`markCardParts`): false leaves it as rendered. */
  laidOut: boolean;
  /** The bold title is hidden in the unit, for the headline to show. */
  titled: boolean;
  /** The unit has a leaning block of its own. */
  leaning: boolean;
  /** Some of the unit is hidden while the card is folded. */
  more: boolean;
}

const EMPTY_STATE: CardState = {
  found: false,
  scoped: [],
  offer: null,
  paintedOffer: null,
  laidOut: false,
  titled: false,
  leaning: false,
  more: false,
};

const sameState = (a: CardState, b: CardState): boolean =>
  a.found === b.found &&
  sameOffer(a.offer, b.offer) &&
  sameOffer(a.paintedOffer, b.paintedOffer) &&
  a.laidOut === b.laidOut &&
  a.titled === b.titled &&
  a.leaning === b.leaning &&
  a.more === b.more &&
  a.scoped.length === b.scoped.length &&
  a.scoped.every((id, i) => b.scoped[i] === id);

const sameOffer = (a: QuestionOffer | null, b: QuestionOffer | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.kind === b.kind &&
    ("comment" in a ? a.comment : null) ===
      ("comment" in b ? b.comment : null) &&
    ("replied" in a ? a.replied : null) ===
      ("replied" in b ? b.replied : null));

/** Marks a Mermaid diagram that was not drawn when its card painted. */
const LATE_DIAGRAM_ATTR = "data-planning-mermaid-frame";
/** Marks one that was, so it keeps its own size. */
const DRAWN_DIAGRAM_ATTR = "data-planning-mermaid-drawn";

/**
 * Mark each diagram in `root` the first time it is seen: drawn, or late. A
 * late one is laid out in a fixed frame by the stylesheet, so what it draws
 * into, or the error it becomes, moves nothing.
 */
function markDiagrams(root: HTMLElement): void {
  for (const el of root.querySelectorAll<HTMLElement>(
    '[data-testid="mermaid-container"]',
  )) {
    if (
      el.hasAttribute(LATE_DIAGRAM_ATTR) ||
      el.hasAttribute(DRAWN_DIAGRAM_ATTR)
    ) {
      continue;
    }
    el.setAttribute(
      el.querySelector("svg") === null ? LATE_DIAGRAM_ATTR : DRAWN_DIAGRAM_ATTR,
      "",
    );
  }
}

/** How a question's state reads on a preview card. */
const STATE_LABEL: Record<PlanningQuestion["state"], string> = {
  open: "Open",
  answered: "Answered",
  blocked: "Blocked",
};

/**
 * The card's headline: the question's status marker and its bold title, as
 * the planning index read them, so it is there at first paint.
 */
const Headline: React.FC<{ question: PlanningQuestion; id: string }> = ({
  question,
  id,
}) => {
  const marker = headlineMarker(question.marker);
  return (
    <h3
      id={id}
      // Where the focus goes when a row opens into this card (§6.4).
      tabIndex={-1}
      data-planning-card-headline
      className="mt-0 mb-1.5 text-[17px] leading-snug font-semibold text-slate-900 dark:text-slate-100"
    >
      {marker !== "" && <span aria-hidden="true">{marker} </span>}
      {question.title}
    </h3>
  );
};

/** A preview card's body: the question as the index knows it, and no more. */
const PreviewBody: React.FC<{ question: PlanningQuestion }> = ({
  question,
}) => (
  <div data-planning-preview className="text-sm">
    <p className="text-[13px] text-slate-600 dark:text-slate-400">
      {STATE_LABEL[question.state]}
      {question.leaning !== null && <> · Leaning: {question.leaning}</>}
    </p>
    <p className="mt-1 text-[12px] text-slate-500 dark:text-slate-400">
      Too long to show here unasked:{" "}
      {question.cardChars.toLocaleString("en-US")} characters.
    </p>
  </div>
);

/**
 * Memoized: a card renders again only when its own question, block, badge or
 * document's comments change (§6.6), so a review answer for one document
 * renders none of another's cards. Every prop its page passes is stable for
 * that reason.
 */
export const PlanningQuestionCard = React.memo(function PlanningQuestionCard({
  question,
  card: given,
  preview = false,
  onShowQuestion,
  badge,
  notOnRoadmap = false,
  comments,
  sessions,
  lifecycle,
  checking = false,
  commentsLate = false,
  href,
  onOpenHere,
  onFile,
  onBoxSaved,
  onAnswerClosed,
  onUndo,
  cardKey = "",
  onScoped,
  unfoldedByDefault = false,
  onExpand,
  folds,
  listComments,
  paintedRevision,
  marks = NO_MARKS,
  newReply = false,
  onNewReply,
  onAnswered,
  onCollapse,
  onAnswering,
  growing = false,
  onGrown,
}: PlanningQuestionCardProps) {
  // Show question's answer, for the question it was fetched for.
  const [shown, setShown] = useState<{
    question: PlanningQuestion;
    block: CardBlock | null | "loading";
  } | null>(null);
  const full = shown?.question === question ? shown.block : null;
  const previewing = preview && (full === null || full === "loading");
  const card: CardBlock | null | undefined = previewing
    ? undefined
    : preview
      ? (full as CardBlock)
      : given;
  const [showFailed, setShowFailed] = useState(false);
  // The fold it opens with: the reader's own from earlier in the visit, else
  // the page's. Replaced `folds` is an Expand all or a Collapse all, which
  // every card takes, in the render that brings it, before anything paints.
  const foldFor = () => folds?.get(cardKey) ?? unfoldedByDefault;
  const [fold, setFold] = useState(() => ({ folds, unfolded: foldFor() }));
  let unfolded = fold.unfolded;
  if (fold.folds !== folds) {
    unfolded = foldFor();
    setFold({ folds, unfolded });
  }
  const showQuestion = useCallback(() => {
    if (onShowQuestion === undefined) return;
    setShowFailed(false);
    setShown({ question, block: "loading" });
    void onShowQuestion(question).then(
      (block) => {
        setShown((prev) =>
          prev?.question === question ? { question, block } : prev,
        );
        // Asked for whole, so it arrives unfolded.
        if (block === null) setShowFailed(true);
        else setFold((prev) => ({ ...prev, unfolded: true }));
      },
      () => {
        setShown(null);
        setShowFailed(true);
      },
    );
  }, [onShowQuestion, question]);

  const articleRef = useRef<HTMLElement>(null);
  // The card that joined the end of the cards just now: drawn from no height
  // at all and grown to its own on the first paint, so what is below it moves
  // once rather than appearing at its height in one frame. Read at mount, and
  // the page told as that happens so it stops asking (`onGrown`).
  const forcedMotion = useContext(ForcedMotion);
  const [grow] = useState(() => growing);
  const [grown, setGrown] = useState(grow);
  const growthStarted = useRef(false);
  useLayoutEffect(() => {
    const article = articleRef.current;
    if (!grow || article === null || growthStarted.current) return;
    // StrictMode replays layout setup. One mounted card owns one growth
    // effect, including when the inspector has paused that real effect.
    growthStarted.current = true;
    growCard(article, () => setGrown(false), forcedMotion);
  }, [grow, forcedMotion]);
  useEffect(() => {
    if (growing) onGrown?.(cardKey);
  }, [cardKey, growing, onGrown]);
  /** Show question had the focus, which the card takes once it is shown. */
  const refocusRef = useRef(false);
  useLayoutEffect(() => {
    if (previewing || !refocusRef.current) return;
    refocusRef.current = false;
    if (focusIsIdle(document.activeElement)) {
      articleRef.current?.focus({ preventScroll: true });
    }
  }, [previewing]);

  const bodyRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<CardState>(EMPTY_STATE);
  /** The block `markCardParts` cut short, which Show full question measures. */
  const clampRef = useRef<HTMLElement | null>(null);
  /** Blocks after it are folded away (`CardParts.more`). */
  const moreRef = useRef(false);
  const [overflowing, setOverflowing] = useState(false);
  /** The element at the cut, which Show full question is rendered into. */
  const [cut] = useState(cutSlot);
  /** A fold the reader just asked for, which the next layout settles. */
  const foldAnchorRef = useRef<FoldAnchor | null>(null);
  /** What the reader tabbed to past the cut, which unfolded the card. */
  const revealRef = useRef<HTMLElement | null>(null);
  const [answering, setAnswering] = useState<{
    rect: DOMRect;
    text: string;
    anchor: CommentAnchor;
    target: ReviewTarget;
  } | null>(null);
  // The settled selection in the card the reader may comment on: an anchor in
  // the question's body, or, for text the body cannot anchor (the headline),
  // only a way to the document. `left`/`top` place it in the card.
  const [picked, setPicked] = useState<{
    anchor: CommentAnchor | null;
    text: string;
    left: number;
    top: number;
  } | null>(null);
  // The comment a press on Edit opened, with the button's rect it is drawn by.
  const [editing, setEditing] = useState<{
    rect: DOMRect;
    comment: ReviewComment;
  } | null>(null);
  /**
   * What the card showed when **Answer…** opened its box, which it goes on
   * showing until the box closes: the box saves as the reader types, and its
   * own saves must not change the card under them
   * (`docs/reference/comment-autosave.md` §7). The page still hears of every
   * save (`onScoped`), so the numbers it shows stay live.
   */
  const [held, setHeld] = useState<{
    offer: QuestionOffer | null;
    listed: readonly ReviewComment[];
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Delete on an answer row: the comment awaiting the reader's confirmation,
  // the deletions in flight, and the ids the server has confirmed gone.
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletions, setDeletions] = useState<Record<string, AnswerDeletion>>(
    {},
  );
  // A deletion the server refused: kept apart from `deletions` so the row
  // offers Edit and Delete again, with the reason and Retry now beside them.
  const [refused, setRefused] = useState<
    Record<string, { deletion: AnswerDeletion; reason: string }>
  >({});
  const [deletedIds, setDeletedIds] = useState<readonly string[]>([]);
  // The comment list is open unless its comments came late; the reader's own
  // toggle, or an answer filed here, wins.
  const [open, setOpen] = useState<boolean | null>(null);

  const markdown = card?.markdown ?? null;

  // After the embedded viewer has rendered and its own passes have run — a
  // child's effects run before its parent's. Layout, so the question's
  // siblings are never painted, and the page hears the scoping before it
  // paints its count.
  useLayoutEffect(() => {
    const root = bodyRef.current;
    clampRef.current = null;
    moreRef.current = false;
    // Out of the question before anything reads it.
    cut.remove();
    if (!root || markdown === null) {
      setState((prev) => (sameState(prev, EMPTY_STATE) ? prev : EMPTY_STATE));
      onScoped?.(cardKey, null);
      return;
    }
    sweep(root);
    const questions = documentQuestions(root);
    const host = hostIn(questions, question);
    if (host === undefined) {
      setState((prev) => (sameState(prev, EMPTY_STATE) ? prev : EMPTY_STATE));
      onScoped?.(cardKey, null);
      return;
    }
    const unit = questionUnitBlocks(host.stamped, root, questions);

    // Before the siblings are hidden, so every block hashes as it does in its
    // document, where nothing is. Every question in the block, so a comment
    // on a question nested in this one's item is that question's.
    const index = indexBlocks(root);
    const onIt =
      (comments?.length ?? 0) > 0
        ? (commentsOnQuestions(root, questions, comments!, index).get(host) ??
          [])
        : [];
    const scoped = onIt.map((c) => c.id);
    const paintedOnIt =
      listComments === undefined || listComments === comments
        ? onIt
        : listComments.length > 0
          ? (commentsOnQuestions(root, questions, listComments, index).get(
              host,
            ) ?? [])
          : [];

    isolate(root, unit);

    const built = buildWholeBlockAnchor(host.block);
    // Last, once everything above has read the unit as its document has it.
    const parts = markCardParts(
      root,
      unit,
      host.block,
      question.title,
      question.marker,
    );
    clampRef.current = parts.clamp;
    moreRef.current = parts.more;
    // The cut is the end of the block cut short. A rule of the stylesheet
    // keeps it shown where the card hides its unit's siblings.
    parts.clamp?.after(cut);
    const next: CardState = {
      found: built !== null,
      scoped,
      offer:
        built === null
          ? null
          : questionOffer(built.anchor, leaningComment(host.stamped), onIt),
      paintedOffer:
        built === null
          ? null
          : questionOffer(
              built.anchor,
              leaningComment(host.stamped),
              paintedOnIt,
            ),
      laidOut: true,
      titled: parts.titled,
      leaning: parts.leaning,
      more: parts.more,
    };
    setState((prev) => (sameState(prev, next) ? prev : next));
    // Without an anchor the card has nothing exact to say.
    onScoped?.(
      cardKey,
      built === null ? null : { ids: scoped, question, comments },
    );
  }, [markdown, question, comments, listComments, cardKey, onScoped, cut]);

  // Every diagram as the card first painted it, and every one it becomes: a
  // diagram MarkdownViewer draws late replaces its element's content, and one
  // that cannot be drawn replaces the element itself.
  useLayoutEffect(() => {
    const root = bodyRef.current;
    if (!root || markdown === null) return;
    markDiagrams(root);
    if (typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(() => markDiagrams(root));
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [markdown]);

  // Whether the cut-short block runs past its lines, which with the blocks
  // folded after it decides whether the card fades at the cut and offers Show
  // full question there: measured before the card paints, and again whenever
  // the block's size changes, which a reader's resize does.
  //
  // The first measurement waits for the end of the task, with every other
  // card committed alongside (`measureClampSoon`), so a page of cards is laid
  // out once rather than once a card; it is still made before the paint.
  useLayoutEffect(() => {
    const el = clampRef.current;
    if (el === null || !el.isConnected) {
      setOverflowing(false);
      return;
    }
    if (moreRef.current) {
      if (!unfolded && el.scrollTop !== 0) el.scrollTop = 0;
      el.toggleAttribute(CARD_OVERFLOW_ATTR, !unfolded);
      setOverflowing((prev) => (prev ? false : prev));
      const unscroll = () => {
        if (el.scrollTop !== 0) el.scrollTop = 0;
      };
      el.addEventListener("scroll", unscroll);
      return () => {
        el.removeEventListener("scroll", unscroll);
      };
    }
    let live = true;
    const read = () => {
      if (!live || !el.isConnected) return false;
      // Folded again, the block takes back the scroll it had as the clamp,
      // with no scroll event to say so (`unscroll`, below).
      if (!unfolded && el.scrollTop !== 0) el.scrollTop = 0;
      return overflowsClamp(el, !unfolded);
    };
    const write = (over: boolean) => {
      if (!live) return;
      const { fade } = cutState(
        { more: moreRef.current, overflows: over },
        unfolded,
      );
      el.toggleAttribute(CARD_OVERFLOW_ATTR, fade);
      setOverflowing(over);
    };
    measureClampSoon({ read, write });
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => write(read()));
    observer?.observe(el);
    // The clamp clips what it cuts off, and nothing scrolls it there — not
    // the focus, not a search — so a folded card always opens on the start
    // of its question.
    const unscroll = () => {
      if (el.scrollTop !== 0) el.scrollTop = 0;
    };
    el.addEventListener("scroll", unscroll);
    return () => {
      live = false;
      observer?.disconnect();
      el.removeEventListener("scroll", unscroll);
    };
    // The layout pass's own inputs, since each run of it marks the block anew.
  }, [markdown, question, comments, cardKey, onScoped, unfolded]);

  // A fold the reader asked for, once it is laid out: the card's top back
  // where it was, and the focus the pressed control had on what the fold
  // revealed (`focusAfterFold`). Or, unfolded by a link tabbed to past the
  // cut, that link, whole, in view.
  useLayoutEffect(() => {
    const revealed = revealRef.current;
    revealRef.current = null;
    if (revealed !== null && unfolded && document.activeElement === revealed) {
      revealed.scrollIntoView?.({ block: "nearest" });
    }
    const anchor = foldAnchorRef.current;
    if (anchor === null) return;
    foldAnchorRef.current = null;
    const article = articleRef.current;
    keepCardTop(article, anchor, unfolded);
    if (anchor.focused) {
      focusAfterFold(article, bodyRef.current, unfolded, anchor.pane);
    }
  }, [unfolded]);

  // One box per card: while an answer or edit box is open, no selection offers
  // a second one.
  const boxOpenRef = useRef(false);
  // What the scan holds of this question's document: the block hashes it
  // proves at their lines, which a headline selection's anchor must match.
  const scanned = usePlanningDocument(question.path);
  const blockLinesRef = useRef<Readonly<Record<string, number>>>({});
  const questionLineRef = useRef(question.unitLine);
  const questionMarkerRef = useRef(question.marker);
  useEffect(() => {
    blockLinesRef.current = scanned?.blockLines ?? {};
    questionLineRef.current = question.unitLine;
    questionMarkerRef.current = question.marker;
  }, [scanned, question.unitLine, question.marker]);
  const boxOpen = answering !== null || editing !== null;
  useEffect(() => {
    boxOpenRef.current = boxOpen;
  }, [boxOpen]);
  // A selection settles on mouse-up, or, made from the keyboard, once 300 ms
  // pass after a Shift or arrow key with the selection quiet. Only a
  // selection with both ends in the question's body anchors; one in the
  // headline or the leaning aside offers Open document; any other is ignored,
  // never clipped. It is kept past a loss of focus and dropped by a new
  // selection, a click that collapses it in the body, or the card folding.
  useEffect(() => {
    const article = articleRef.current;
    const body = bodyRef.current;
    if (article === null || body === null || previewing) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let keyboard = false;
    const schedule = (ms: number) => {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(settle, ms);
    };
    function settle() {
      timer = null;
      keyboard = false;
      if (boxOpenRef.current) {
        setPicked(null);
        return;
      }
      const sel = window.getSelection();
      if (sel === null || sel.rangeCount === 0) return;
      if (sel.isCollapsed) {
        if (body!.contains(sel.anchorNode)) setPicked(null);
        return;
      }
      const range = sel.getRangeAt(0);
      const within = (el: Element | null) =>
        el !== null &&
        el.contains(range.startContainer) &&
        el.contains(range.endContainer);
      const inBody = within(body);
      const inHeadline =
        within(article!.querySelector("[data-planning-card-headline]")) ||
        within(article!.querySelector("[data-planning-card-leaning-aside]"));
      if (!inBody && !(inHeadline && range.toString().trim().length >= 3)) {
        setPicked(null);
        return;
      }
      const box = article!.getBoundingClientRect();
      const end = range.getBoundingClientRect();
      // At most 160px short of the card's right edge, so the button fits.
      const place = {
        left: Math.max(0, Math.min(end.right - box.left, box.width - 160)),
        top: end.bottom - box.top + 4,
      };
      if (inBody) {
        const got = anchorFromRange(body!, range);
        setPicked(
          got === null
            ? null
            : { anchor: got.anchor, text: got.displayText, ...place },
        );
      } else {
        // The headline's words are the question's title: anchored in the
        // block the scan puts it in, where the scan proves that block, else
        // Open document. The leaning aside is the directive's text, which no
        // block of the document holds, so it never anchors.
        const headline = article!.querySelector<HTMLElement>(
          "[data-planning-card-headline]",
        );
        const got =
          headline !== null && within(headline)
            ? anchorFromHeadline(
                headline,
                body!,
                body!.querySelector<HTMLElement>(`[${CARD_PART_ATTR}="title"]`),
                range,
                questionLineRef.current,
                blockLinesRef.current,
                headlineMarker(questionMarkerRef.current).trim(),
              )
            : null;
        setPicked(
          got === null
            ? { anchor: null, text: "", ...place }
            : { anchor: got.anchor, text: got.displayText, ...place },
        );
      }
    }
    const onMouseUp = () => schedule(10);
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Shift" || e.key.startsWith("Arrow")) {
        keyboard = true;
        schedule(300);
      }
    };
    const onSelectionChange = () => {
      if (keyboard) schedule(300);
    };
    document.addEventListener("mouseup", onMouseUp);
    document.addEventListener("selectionchange", onSelectionChange);
    article.addEventListener("keyup", onKeyUp);
    return () => {
      if (timer !== null) clearTimeout(timer);
      document.removeEventListener("mouseup", onMouseUp);
      document.removeEventListener("selectionchange", onSelectionChange);
      article.removeEventListener("keyup", onKeyUp);
    };
  }, [previewing, markdown]);

  // The focus on something the folded card cuts off — a link in its first
  // block, below its last line — unfolds it: the reader tabbed to text they
  // cannot see. Unfolding moves only what is below the card, and the focus
  // was their own. Where it lies is read as the block lays it out: the
  // browser may already have scrolled the clamp to it, which unfolding undoes.
  const revealFocused = (e: React.FocusEvent<HTMLDivElement>) => {
    const clamp = clampRef.current;
    const target = e.target;
    if (unfolded || clamp === null || target === clamp) return;
    if (!clamp.contains(target)) return;
    const cut = clamp.getBoundingClientRect().bottom;
    const bottom = target.getBoundingClientRect().bottom + clamp.scrollTop;
    if (bottom <= cut + 1) return;
    revealRef.current = target;
    folds?.set(cardKey, true);
    setFold({ folds, unfolded: true });
  };

  const toggleFold = (e: React.MouseEvent<HTMLButtonElement>) => {
    const next = !unfolded;
    setPicked(null);
    const article = articleRef.current;
    const pane = article?.closest<HTMLElement>("[data-content-scroll]") ?? null;
    foldAnchorRef.current = {
      top: article?.getBoundingClientRect().top ?? 0,
      pane,
      focused: document.activeElement === e.currentTarget,
    };
    // Until the fold has painted: `keepCardTop` places the card.
    pane?.style.setProperty("overflow-anchor", "none");
    folds?.set(cardKey, next);
    setFold({ folds, unfolded: next });
    if (next) {
      if (open === null && listComments !== undefined) setOpen(listOpen);
      onExpand?.(cardKey);
    }
  };

  /** The anchor and fallback text the in-page button would send, from the card. */
  const anchorNow = useCallback(() => {
    const root = bodyRef.current;
    if (!root) return null;
    const host = hostIn(documentQuestions(root), question);
    if (host === undefined) return null;
    const built = buildWholeBlockAnchor(host.block);
    return built === null ? null : { host, ...built };
  }, [question]);

  const file = useCallback(
    async (text: (host: DocumentQuestion) => string) => {
      const now = anchorNow();
      if (now === null) return;
      setBusy(true);
      setError(null);
      try {
        await onFile(
          question.path,
          newReviewComment(
            now.anchor,
            text(now.host),
            now.fallbackText,
            question.id,
            questionQuote(question),
            question.unitFingerprint,
          ),
        );
        setOpen(true);
        onAnswered?.(
          cardKey,
          heightOf(articleRef.current),
          copyCardForCollapse(articleRef.current),
        );
      } catch (e) {
        setError(commandErrorMessage(e, "Could not save the comment"));
      } finally {
        setBusy(false);
      }
    },
    [anchorNow, onFile, question, onAnswered, cardKey],
  );

  const writable = !isStaticMode() && state.found;
  // What the question offers is the in-page row's rule (`questionOffer`): an
  // open question, whichever name declared it, as the row offers the take
  // (`offersTake`), and Answer… on an open or an answered one; once a comment
  // answers it, the chip instead (`docs/reference/planning-index.md` §6.7).
  const answerable =
    writable && (question.state === "open" || question.state === "answered");
  // Until the reader acts on the card, the controls the layout painted.
  const painted = open === null && listComments !== undefined;
  const offer = answerable
    ? held
      ? held.offer
      : painted
        ? state.paintedOffer
        : state.offer
    : null;
  const canTake = offer?.kind === "take" && question.state === "open";
  const canAnswer =
    answerable && offer?.kind !== "taken" && offer?.kind !== "answered";
  const take =
    offer?.kind === "taken" || offer?.kind === "retake" ? offer : null;
  const canUndo =
    take !== null && onUndo !== undefined && takeUndoable(take.comment);
  const undo = useCallback(async () => {
    if (take === null || onUndo === undefined) return;
    setBusy(true);
    setError(null);
    try {
      await onUndo(question.path, take.comment.id);
    } catch (e) {
      setError(commandErrorMessage(e, "Could not undo the take"));
    } finally {
      setBusy(false);
    }
  }, [take, onUndo, question.path]);

  // The count is the comments in hand. The list is what the box held while
  // it is open, and otherwise, until the reader opens or toggles it, the
  // comments the layout painted (planning-index.md §12.1).
  const stillThere = (c: ReviewComment) => !deletedIds.includes(c.id);
  const liveListed = (comments ?? []).filter(
    (c) => state.scoped.includes(c.id) && stillThere(c),
  );
  const counted = held ? held.listed.filter(stillThere) : liveListed;
  const listed = held
    ? held.listed.filter(stillThere)
    : open === null && listComments !== undefined
      ? listComments.filter((c) => state.scoped.includes(c.id) && stillThere(c))
      : liveListed;
  const countsDisagree =
    held === null &&
    open === null &&
    listComments !== undefined &&
    !commentsLate &&
    listed.length !== counted.length;
  const deferredObstacles =
    lifecycle === "Waiting on the agent"
      ? (comments ?? [])
          .filter(
            (c) =>
              stillThere(c) &&
              (state.scoped.includes(c.id) ||
                (question.id !== null && c.question_id === question.id)),
          )
          .flatMap((c) => {
            const reply = commentReplyState(c);
            return reply.kind === "replied" &&
              reply.outcome === "deferred" &&
              reply.reaction.summary.trim() !== ""
              ? [reply.reaction.summary.trim()]
              : [];
          })
      : [];
  // Moves a deletion the server refused from `deletions` to `refused`.
  const watchDeletion = (id: string, deletion: AnswerDeletion) => {
    const stop = deletion.subscribe(() => {
      const now = deletion.getState();
      if (now.phase === "failed") {
        stop();
        setDeletions(({ [id]: _failed, ...rest }) => rest);
        setRefused((prev) => ({
          ...prev,
          [id]: { deletion, reason: now.reason },
        }));
      } else if (now.phase === "done") {
        stop();
      }
    });
  };
  const startDelete = (id: string) => {
    const target = reviewTarget(question.path);
    if (target === null) return;
    setConfirmDeleteId(null);
    setRefused(({ [id]: _old, ...rest }) => rest);
    const deletion: AnswerDeletion = deleteAnswer(target, id, {
      onDone: (data) => {
        setDeletedIds((prev) => [...prev, id]);
        setDeletions(({ [id]: _gone, ...rest }) => rest);
        if (data !== null) onBoxSaved?.(target, data);
      },
    });
    setDeletions((prev) => ({ ...prev, [id]: deletion }));
    watchDeletion(id, deletion);
  };
  const retryRefused = (id: string) => {
    const entry = refused[id];
    if (entry === undefined) return;
    setRefused(({ [id]: _old, ...rest }) => rest);
    setDeletions((prev) => ({ ...prev, [id]: entry.deletion }));
    watchDeletion(id, entry.deletion);
    entry.deletion.retryNow();
  };

  // The box **Answer…** opens, made once when it opens: its first save files
  // the comment as the take does, its later ones edit it, and closing it empty
  // deletes what it filed. Saves go on after the card has gone, until they land.
  const boxRef = useRef<CommentBox | null>(null);
  const makeAnswerBox = (
    target: ReviewTarget,
    anchor: CommentAnchor,
    fallbackText: string,
  ) => {
    const box = newCommentBox(
      target,
      newReviewComment(
        anchor,
        "",
        fallbackText,
        question.id,
        questionQuote(question),
        question.unitFingerprint,
      ),
      { label: `Answer to ${question.title}`, onSaved: onBoxSaved },
    );
    boxRef.current = box;
    return box;
  };
  const closeAnswer = (box: CommentBox) => {
    if (boxRef.current !== box) return;
    boxRef.current = null;
    setAnswering(null);
    setHeld(null);
    onAnswering?.(cardKey, box.typed !== "");
    // As after a take: the list opens on what was filed, and the page
    // shrinks the card to an answered row (planning-index.md §6.4).
    if (box.typed !== "") {
      setOpen(true);
      onAnswerClosed?.(question.path, box.subject.commentId);
      onAnswered?.(
        cardKey,
        heightOf(articleRef.current),
        copyCardForCollapse(articleRef.current),
      );
    }
  };
  // A box closed from outside the popover, as Refresh closes every open box
  // first (§6.4): the card stops drawing it, as its own Close does.
  const closeAnswerRef = useRef(closeAnswer);
  useLayoutEffect(() => {
    closeAnswerRef.current = closeAnswer;
  });
  const answeringOpen = answering !== null;
  useEffect(() => {
    const box = boxRef.current;
    if (!answeringOpen || box === null) return;
    return box.subscribe(() => {
      if (!box.getState().open) closeAnswerRef.current(box);
    });
  }, [answeringOpen]);
  const listOpen = open ?? !commentsLate;
  const pressNewReply = () => {
    setOpen(true);
    onNewReply?.(cardKey);
  };

  const id = planningCardId(question.path, question.id, question.unitLine);
  const bodyId = `${id}-body`;
  const headlineId = `${id}-title`;
  // The rendered question leads with its title only once the layout pass has
  // taken it out of the unit; the index's question is all a card without a
  // rendered question has.
  const headed = card === undefined || card === null || state.titled;
  // Take this leaning files the directive's leaning, so a question whose unit
  // writes none out shows the one it would file.
  const leaningAside =
    state.laidOut && !state.leaning && question.leaning !== null
      ? question.leaning
      : null;
  const { control } = state.laidOut
    ? cutState({ more: state.more, overflows: overflowing }, unfolded)
    : { control: null };

  return (
    <article
      ref={articleRef}
      id={id}
      {...{ [CARD_ATTR]: `${question.path}#${question.line}` }}
      aria-label={question.title}
      // Where Show question's focus goes once the card is shown.
      tabIndex={preview ? -1 : undefined}
      data-planning-item={id}
      className="relative rounded-xl border border-slate-200 bg-white px-5 pt-3 pb-4 shadow-sm dark:border-slate-700 dark:bg-slate-800"
      // Clipped while it grows: what the animation has not reached yet is not
      // drawn over the content below it. The style goes entirely when it
      // lands, so the card's own height is the height it settles at.
      style={grown ? { height: 0, overflow: "hidden" } : undefined}
    >
      {newReply && <NewReplyBar />}
      <div className="mb-1 flex h-5 flex-nowrap items-center gap-x-2 overflow-hidden whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">
        {/* This tab, which the page saves its place in first. */}
        <AppLink
          to={href}
          onBeforeNavigate={() => {
            onOpenHere?.();
          }}
          className="min-w-0 truncate font-medium text-blue-600 no-underline hover:underline dark:text-blue-400"
        >
          {question.path}
        </AppLink>
        {badge !== null && <PlanningBadgeChip badge={badge} />}
        {notOnRoadmap && <PlanningBadgeChip badge={NOT_ON_A_ROADMAP} />}
        <ItemMarks
          marks={marks}
          newReply={newReply}
          onNewReply={pressNewReply}
        />
        {marks.includes("changed") &&
          paintedRevision !== undefined &&
          paintedRevision !== "" && (
            <span
              data-planning-as-of
              className="shrink-0 text-[11px] font-medium text-slate-500 dark:text-slate-400"
            >
              as of {paintedRevision}
            </span>
          )}
        {onCollapse !== undefined && (
          <button
            type="button"
            aria-label={`Hide ${question.title}`}
            disabled={answering !== null || editing !== null}
            onClick={onCollapse}
            className="ml-auto shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            Hide
          </button>
        )}
      </div>

      {lifecycle !== undefined && lifecycle !== null && (
        <PlanningLifecycleBanner status={lifecycle} checking={checking} />
      )}
      {deferredObstacles.length > 0 && (
        <div
          data-testid="deferred-obstacle"
          className="mb-2 rounded-md border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-xs text-slate-700 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-slate-200"
        >
          <span className="font-semibold">Obstacle:</span>{" "}
          {deferredObstacles.join(" · ")}
        </div>
      )}

      {headed && <Headline question={question} id={headlineId} />}

      <div
        ref={bodyRef}
        id={bodyId}
        className="planning-card-body rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-500"
        onFocus={revealFocused}
        data-planning-card-headed={state.titled ? "" : undefined}
        data-planning-card-unfolded={unfolded ? "" : undefined}
        style={
          {
            "--planning-mermaid-frame": `${planningLimits.mermaidFramePx}px`,
            "--planning-card-clamp-lines": CARD_CLAMP_LINES,
          } as React.CSSProperties
        }
      >
        {previewing ? (
          <PreviewBody question={question} />
        ) : card === undefined ? null : card === null ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            This question's document is not in the planning index any more.
          </p>
        ) : (
          <MarkdownViewer
            content={card.markdown}
            currentPath={question.path}
            sourceLineOffset={card.lineOffset}
            embedded
          />
        )}
      </div>

      {picked !== null &&
        answering === null &&
        editing === null &&
        (picked.anchor === null || writable) && (
          <div
            data-planning-selection-affordance
            className="absolute z-10 print:hidden"
            style={{ left: picked.left, top: picked.top }}
          >
            {picked.anchor === null ? (
              <AppLink
                to={href}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 no-underline shadow-sm dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
              >
                Open document{" "}
                <span className="sr-only">(opens in a new tab)</span>
              </AppLink>
            ) : (
              <button
                type="button"
                className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 shadow-sm dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
                // The press must not collapse the selection it comments on.
                onMouseDown={(e) => e.preventDefault()}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setPicked(null);
                }}
                onClick={(e) => {
                  const target = reviewTarget(question.path);
                  if (target === null || picked.anchor === null) return;
                  setHeld({ offer: state.offer, listed: liveListed });
                  onAnswering?.(cardKey, true);
                  setAnswering({
                    rect: e.currentTarget.getBoundingClientRect(),
                    text: picked.text,
                    anchor: picked.anchor,
                    target,
                  });
                  setPicked(null);
                }}
              >
                Comment on selection
              </button>
            )}
          </div>
        )}

      {leaningAside !== null && (
        <p
          data-planning-card-leaning-aside
          className="planning-card-leaning mt-2 mb-0 text-sm text-slate-700 dark:text-slate-300"
        >
          <em>Leaning:</em> {leaningAside}
        </p>
      )}

      {/* At the cut, inside the rendered question, while folded. */}
      {createPortal(
        control === "expand" ? (
          <FoldButton
            unfolded={false}
            controls={bodyId}
            describedBy={headed ? headlineId : undefined}
            onToggle={toggleFold}
          />
        ) : null,
        cut,
      )}
      {/* After the question, while unfolded. */}
      {control === "collapse" && (
        <div data-planning-card-fold-end className="mt-1.5 flex print:hidden">
          <FoldButton
            unfolded
            controls={bodyId}
            describedBy={headed ? headlineId : undefined}
            onToggle={toggleFold}
          />
        </div>
      )}

      {/* Screen controls, which paper has no use for. */}
      <div
        data-planning-card-controls
        className="mt-2 flex flex-wrap items-center gap-2 print:hidden"
      >
        {previewing && onShowQuestion !== undefined && (
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-100 aria-disabled:opacity-50 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700"
            // Inert while it loads, not disabled, which would drop the focus.
            aria-disabled={full === "loading" ? "true" : undefined}
            onClick={(e) => {
              if (full === "loading") return;
              refocusRef.current = document.activeElement === e.currentTarget;
              showQuestion();
            }}
          >
            <Eye size={12} aria-hidden="true" />
            Show question
          </button>
        )}
        {offer?.kind === "answered" && (
          <span className="review-oq-answered" title={OQ_ANSWERED_HINT}>
            {OQ_ANSWERED_LABEL}
          </span>
        )}
        {take !== null && (
          <span
            className={
              take.kind === "taken"
                ? "review-oq-taken"
                : "review-oq-taken review-oq-taken--past"
            }
            title={
              !takeUndoable(take.comment)
                ? OQ_ANSWERED_TITLE
                : take.kind === "retake"
                  ? OQ_TAKEN_DISMISSED_HINT
                  : undefined
            }
          >
            {take.kind === "taken"
              ? OQ_TAKEN_LABEL
              : take.replied
                ? OQ_TAKEN_REPLIED_LABEL
                : OQ_TAKEN_DISMISSED_LABEL}
          </span>
        )}
        {canUndo && (
          <button
            type="button"
            className="review-oq-undo"
            title="Delete the review comment the take filed"
            disabled={busy}
            onClick={() => {
              if (busy) return;
              void undo();
            }}
          >
            {OQ_UNDO_LABEL}
          </button>
        )}
        {canTake && (
          <button
            type="button"
            className="review-oq-take"
            disabled={busy}
            onClick={() => {
              if (busy) return;
              void file((host) => leaningComment(host.stamped));
            }}
          >
            {OQ_LABEL}
          </button>
        )}
        {canAnswer && (
          <button
            type="button"
            className="review-oq-answer"
            disabled={busy}
            onClick={(e) => {
              const now = anchorNow();
              const target = reviewTarget(question.path);
              if (now === null || target === null) return;
              setHeld({ offer: state.offer, listed: liveListed });
              onAnswering?.(cardKey, true);
              setAnswering({
                rect: e.currentTarget.getBoundingClientRect(),
                text: now.fallbackText,
                anchor: now.anchor,
                target,
              });
            }}
          >
            <MessageSquarePlus size={12} aria-hidden="true" />
            {OQ_ANSWER_LABEL}
          </button>
        )}
        {/* A new tab, as its icon says: the page stays where it is. */}
        <AppLink
          to={href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 no-underline transition-colors hover:bg-slate-100 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700"
        >
          {/* The icon says where it opens to the eye; the hidden text, to a
              screen reader. */}
          <ExternalLink size={12} aria-hidden="true" />
          Open document <span className="sr-only">(opens in a new tab)</span>
        </AppLink>
        {error !== null && (
          <span
            role="alert"
            className="text-[11px] text-red-600 dark:text-red-400"
          >
            Not saved: {error}
          </span>
        )}
        {showFailed && (
          <span
            role="alert"
            className="text-[11px] text-red-600 dark:text-red-400"
          >
            Could not load the question.
          </span>
        )}
        {/* Always there, at a fixed width, so a count that arrives late
            moves nothing (§12.2). */}
        <span
          data-planning-comment-slot
          className="ml-auto inline-flex w-28 justify-end"
        >
          {(counted.length > 0 || countsDisagree) && (
            <button
              type="button"
              aria-expanded={listOpen}
              data-planning-comment-count
              onClick={() => setOpen(!listOpen)}
              className="whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-600 tabular-nums transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              {countsDisagree
                ? `${listed.length} shown of current ${counted.length}`
                : counted.length === 1
                  ? "1 comment"
                  : `${counted.length} comments`}
            </button>
          )}
        </span>
      </div>

      {listOpen && listed.length > 0 && (
        <ul
          aria-label="Comments on this question"
          className="mt-3 space-y-1.5 border-t border-slate-100 pt-2 text-[13px] dark:border-slate-700"
        >
          {listed.map((c) => {
            const reply = latestAgentReaction(c);
            return (
              <li
                key={c.id}
                className={
                  c.resolved
                    ? "text-slate-500 dark:text-slate-400"
                    : "text-slate-700 dark:text-slate-300"
                }
              >
                <span className="whitespace-pre-wrap">{c.comment}</span>
                {ownershipCue(c) !== null && (
                  <span
                    data-testid="ownership-cue"
                    className="ml-2 text-[11px] text-slate-500 dark:text-slate-400"
                    title={c.ownership_reason}
                  >
                    ({ownershipCue(c)})
                  </span>
                )}
                {isPendingForAgent(c) ? (
                  <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
                    {WAITING_LABEL}
                  </span>
                ) : c.resolved ? (
                  <span className="ml-2 text-[11px]">dismissed</span>
                ) : null}
                {isPendingForAgent(c) &&
                  writable &&
                  deletions[c.id] === undefined && (
                    <button
                      type="button"
                      data-planning-comment-edit
                      className="review-oq-edit ml-2"
                      title="Edit comment"
                      onClick={(e) => {
                        if (reviewTarget(question.path) === null) return;
                        // The list goes on the live comments, so the edit shows
                        // as it is typed rather than from what the layout
                        // painted (planning-index.md §6.4).
                        setOpen(true);
                        setEditing({
                          rect: e.currentTarget.getBoundingClientRect(),
                          comment: c,
                        });
                      }}
                    >
                      <Pencil
                        size={12}
                        aria-hidden="true"
                        className="mr-0.5 inline"
                      />
                      Edit
                    </button>
                  )}
                {writable && deletions[c.id] === undefined && (
                  <button
                    type="button"
                    data-planning-comment-delete
                    className="review-oq-edit ml-2"
                    title="Delete this answer and its replies"
                    onClick={() => setConfirmDeleteId(c.id)}
                  >
                    <Trash2
                      size={12}
                      aria-hidden="true"
                      className="mr-0.5 inline"
                    />
                    Delete answer
                  </button>
                )}
                {deletions[c.id] !== undefined && (
                  <DeletionStatus deletion={deletions[c.id]!} />
                )}
                {refused[c.id] !== undefined && (
                  <span className="ml-2 text-[11px] text-red-600 dark:text-red-400">
                    Delete failed — {refused[c.id]!.reason}{" "}
                    <button
                      type="button"
                      className="underline"
                      onClick={() => retryRefused(c.id)}
                    >
                      Retry now
                    </button>
                  </span>
                )}
                {confirmDeleteId === c.id && (
                  <DeleteConfirm
                    replies={(c.reactions ?? []).length}
                    onKeep={() => setConfirmDeleteId(null)}
                    onDelete={() => startDelete(c.id)}
                  />
                )}
                {reply !== undefined && !c.resolved && (
                  <div className="mt-0.5 pl-3 text-[12px] text-slate-500 dark:text-slate-400">
                    Agent: {reply.summary}{" "}
                    <span data-testid="reply-coverage">
                      (
                      {replyCoverageLabel(
                        c,
                        (c.reactions ?? []).lastIndexOf(reply),
                        isRestoredComment(c.id, sessions),
                      )}
                      )
                    </span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {answering !== null && (
        <ReviewCommentPopover
          key={answering.anchor.block_text_hash + answering.rect.top}
          selectedText={answering.text}
          rect={answering.rect}
          makeBox={() =>
            makeAnswerBox(answering.target, answering.anchor, answering.text)
          }
          onClose={closeAnswer}
        />
      )}
      {editing !== null && (
        <ReviewCommentPopover
          label="Edit Comment"
          selectedText={
            editing.comment.fallback_text ?? editing.comment.comment
          }
          rect={editing.rect}
          makeBox={() =>
            editCommentBox(reviewTarget(question.path)!, editing.comment, {
              onSaved: onBoxSaved,
            })
          }
          onClose={() => setEditing(null)}
        />
      )}
    </article>
  );
});

/** The confirmation Delete on an answer asks, focused on the safe choice. */
function DeleteConfirm({
  replies,
  onKeep,
  onDelete,
}: {
  replies: number;
  onKeep: () => void;
  onDelete: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const outside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onKeep();
    };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [onKeep]);
  return (
    <div
      ref={ref}
      role="alertdialog"
      aria-label="Delete answer"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onKeep();
        }
      }}
      className="mt-1 rounded border border-slate-200 bg-slate-50 p-2 text-[12px] dark:border-slate-600 dark:bg-slate-800"
    >
      <p>
        Delete this answer and its {replies}{" "}
        {replies === 1 ? "reply" : "replies"}?
      </p>
      <div className="mt-1.5 flex gap-2">
        <button
          type="button"
          autoFocus
          onClick={onKeep}
          className="rounded border border-slate-300 px-2 py-0.5 dark:border-slate-600"
        >
          Keep answer
        </button>
        <button
          type="button"
          onClick={onDelete}
          className="rounded border border-slate-300 px-2 py-0.5 text-red-600 dark:border-slate-600 dark:text-red-400"
        >
          Delete
        </button>
      </div>
    </div>
  );
}

/** What a deletion in progress shows in the answer's row. */
function DeletionStatus({ deletion }: { deletion: AnswerDeletion }) {
  const state = useSyncExternalStore(
    (listener) => deletion.subscribe(listener),
    () => deletion.getState(),
  );
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (state.phase !== "retrying") return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [state.phase]);
  if (state.phase === "deleting") {
    return (
      <span className="ml-2 text-[11px] text-slate-600 dark:text-slate-300">
        Deleting…
      </span>
    );
  }
  if (state.phase === "retrying") {
    const seconds = Math.max(0, Math.ceil((state.nextAt - now) / 1000));
    return (
      <span className="ml-2 text-[11px] text-slate-600 dark:text-slate-300">
        Delete failed — retrying in {seconds}s{" "}
        <button
          type="button"
          className="underline"
          onClick={() => deletion.retryNow()}
        >
          Retry now
        </button>
      </span>
    );
  }
  return null;
}

import { create } from "zustand";
import axios from "axios";
import { useRepoStore } from "./useRepoStore";
import { copyTextOrWarn } from "../lib/clipboard";
import {
  clearPreference,
  readPreference,
  reviewModePreferenceKey,
  writePreference,
  type PreferenceName,
} from "../lib/preferences";
import { isStaticMode } from "../lib/staticMode";
import type { SessionApi, SessionReply } from "../lib/commentSession";
import {
  retargetBoxes,
  withTypedText,
  type ReviewTarget,
} from "../lib/commentAutosave";
import { VIEWER_RELEASE } from "../lib/viewerRelease";
import { ANSWER_PROCESSING_GUIDE } from "vantage-md";
import type {
  CommentAnchor,
  CommentReaction,
  ReviewComment,
  DocumentEvidence,
  ReviewData,
} from "../types";

const beforeModeChange = new Set<() => void>();

/** Register a UI measurement before a review-mode change mutates layout. */
export function subscribeBeforeReviewModeChange(
  capture: () => void,
): () => void {
  beforeModeChange.add(capture);
  return () => {
    beforeModeChange.delete(capture);
  };
}

function captureBeforeModeChange(): void {
  for (const capture of beforeModeChange) capture();
}

const getApiBase = (): string | null => {
  const { currentRepo, isMultiRepo } = useRepoStore.getState();
  if (isMultiRepo) {
    if (!currentRepo) return null;
    return `/api/r/${encodeURIComponent(currentRepo)}`;
  }
  return "/api";
};

// Per-file review-mode toggle is persisted to localStorage so refreshing a
// file where the user has turned review mode ON but hasn't added any
// comments yet doesn't silently drop the toggle.  (Files with saved
// comments auto-enable review mode from server data.)
//
// One key per document, so this is a registered *family* in `lib/preferences`
// rather than a key — the accessor there is what keeps a per-file key from being
// the one place an ad-hoc `localStorage` write could still live. Whether it
// follows the reader between tabs is argued in `UNSYNCED_PREFERENCES`: it does
// not, because the two tabs are usually on two different documents and the
// second one adopts the toggle when it opens the same file anyway.
const reviewModeKey = (filePath: string): PreferenceName => {
  const { currentRepo, isMultiRepo } = useRepoStore.getState();
  const prefix = isMultiRepo && currentRepo ? `${currentRepo}:` : "";
  return reviewModePreferenceKey(`${prefix}${filePath}`);
};

const readReviewModePref = (filePath: string): boolean =>
  readPreference(reviewModeKey(filePath)) === "on";

const writeReviewModePref = (filePath: string, on: boolean): void => {
  // Off is stored as absence rather than as `"off"`, which is the format this
  // preference has always had: a reader who turns review mode off should look
  // exactly like one who never turned it on.
  if (on) writePreference(reviewModeKey(filePath), "on");
  else clearPreference(reviewModeKey(filePath));
};

/**
 * Whether review mode can be entered at all.
 *
 * A static export (`vantage build`) ships this same SPA with no backend behind
 * it: `internal/static/scheme.go` emits no `review` path, and
 * `lib/staticMode.ts` rewrites every `/api/*` URL and forces the method to
 * `get`. So every review write there resolves to a GET of a file that was
 * never written — the comment appears optimistically and is gone on reload,
 * and the reviewer believes they answered.
 *
 * The toolbar toggle is hidden for the same reason (ViewerPage), but hiding a
 * button is not a gate while `loadReview` can restore `isReviewMode: true`
 * from `localStorage` — which is keyed by origin, not by server, so a live
 * vantage on a port hands its persisted toggle to any export later served from
 * the same one. Both halves are needed.
 */
const canEnterReviewMode = (): boolean => !isStaticMode();

/**
 * The canonical comment-state predicates.  Every surface (inline document,
 * sidebar panel, toolbar, minimap stripe) must derive button visibility from
 * these rather than re-deriving the rules locally — divergent local copies are
 * how the Copy button silently stopped re-lighting after a reply.
 */

/**
 * A comment is "pending" (still needs to go back to the agent) when it's
 * unresolved AND the agent has not answered its current wording — i.e. either
 * the agent hasn't responded yet, or the reviewer has posted a follow-up reply
 * or edited the comment since the agent's last response. This is what gates
 * every Copy affordance and what gets included in the clipboard payload.
 */
export function isPendingForAgent(c: ReviewComment): boolean {
  if (c.resolved) return false;
  const reactions = c.reactions ?? [];
  if (answeredAnOlderRound(reactions)) return true;
  // "noted" is legacy: it was written by an accept action that no longer
  // exists, because dismissing is a flag on the comment and not a turn in the
  // conversation. Nothing produces it now, but review files written before that
  // change still carry it, so it is skipped rather than counted as the
  // reviewer having spoken last.
  let i = reactions.length - 1;
  while (i >= 0 && reactions[i].kind === "noted") i--;
  const last = i >= 0 ? reactions[i] : undefined;
  // Declining is an answer too: the agent has responded, so the ball is back
  // with the reviewer. Treating only "addressed" as an answer left a declined
  // comment pending forever — re-sent on every Copy, and stuck under
  // "Needs agent" with no way out but dismissing it.
  const answered =
    !!last &&
    last.actor === "agent" &&
    (last.kind === "addressed" || last.kind === "wont_fix");
  if (!answered) return true;
  const coverage = (c.reply_coverage ?? []).find(
    (entry) => entry.reaction_index === i,
  );
  if (
    coverage !== undefined &&
    (coverage.covers === "other" || coverage.covers === "unknown")
  ) {
    return true;
  }
  // The agent answered the *previous* wording; a later edit re-queues it,
  // whether of the comment or of one of the reviewer's replies, which a
  // comment box goes on editing in place as the reviewer types.
  return lastReviewerEdit(c) > last.timestamp;
}

/**
 * When the reviewer last reworded anything in the thread: the comment, or any
 * of their replies. 0 when nothing was ever edited.
 */
function lastReviewerEdit(c: ReviewComment): number {
  let at = c.edited_at ?? 0;
  for (const r of c.reactions ?? []) {
    if (r.actor === "reviewer" && (r.edited_at ?? 0) > at) at = r.edited_at!;
  }
  return at;
}

/**
 * Whether the agent last read an older wording of a turn edited at
 * `editedAt`: some answer of the agent's that could have read the turn is
 * older than the edit, and none is newer. `answers` are the agent's reactions
 * that came after the turn — every one for the comment itself, and only those
 * placed after it for a reply, since an answer before a reply never read it.
 *
 * An edit no answer preceded is only the reviewer still writing, which a box
 * that saves as it is typed does all the time; and an edit some later answer
 * followed was read by that answer. Marking either would tell the agent it
 * missed a rewording it did not miss.
 */
function editedAfterAnAnswer(
  answers: readonly CommentReaction[],
  editedAt: number | undefined,
): boolean {
  if (!editedAt) return false;
  return (
    answers.some((r) => r.timestamp < editedAt) &&
    !answers.some((r) => r.timestamp > editedAt)
  );
}

/** The agent's reactions in `c` placed after position `after` (-1 for all). */
function agentAnswersAfter(c: ReviewComment, after: number): CommentReaction[] {
  return (c.reactions ?? []).filter((r, i) => i > after && r.actor === "agent");
}

/** Whether the payload marks `c`'s own text as edited since the agent read it. */
function commentEdited(c: ReviewComment): boolean {
  return editedAfterAnAnswer(agentAnswersAfter(c, -1), c.edited_at);
}

/** Whether the payload marks the reviewer's reply at index `i` as edited. */
function replyEdited(c: ReviewComment, i: number): boolean {
  const r = (c.reactions ?? [])[i];
  return (
    r?.actor === "reviewer" &&
    editedAfterAnAnswer(agentAnswersAfter(c, i), r.edited_at)
  );
}

/**
 * Whether the newest agent turn answered a round the reviewer has since moved
 * past — an answer written before a follow-up that landed while the agent was
 * working.
 *
 * A reaction's position in the array implies which turn it answers, and that
 * implication is wrong for a delivery that arrives after the reviewer replied:
 * the answer sits last, so the thread reads as "agent had the last word" and
 * the follow-up drops out of the agent queue having never been seen. The
 * delivery is the only party that knows which turn it was written against, so
 * it carries `answers_round` (the thread length as of the payload it read) and
 * this compares that against where the reviewer's follow-ups actually sit.
 *
 * A delivery that names no round — any payload predating the field — yields
 * false, which is exactly the old behavior.
 */
function answeredAnOlderRound(reactions: CommentReaction[]): boolean {
  const last = reactions[reactions.length - 1];
  if (!last || last.actor !== "agent" || last.answers_round == null) {
    return false;
  }
  const round = last.answers_round;
  return reactions.some(
    (r, i) =>
      i >= round && r.actor === "reviewer" && r.kind === "needs_clarification",
  );
}

/** Whether the agent has ever responded to this comment. */
export function hasAgentReaction(c: ReviewComment): boolean {
  return (c.reactions ?? []).some((r) => r.actor === "agent");
}

/** The agent's most recent response, or undefined if it has never replied. */
export function latestAgentReaction(
  c: ReviewComment,
): CommentReaction | undefined {
  const reactions = c.reactions ?? [];
  for (let i = reactions.length - 1; i >= 0; i--) {
    if (reactions[i].actor === "agent") return reactions[i];
  }
  return undefined;
}

/** Unresolved and never yet answered by the agent — the first-round state. */
export function isAwaitingFirstResponse(c: ReviewComment): boolean {
  return !c.resolved && !hasAgentReaction(c);
}

/**
 * Unresolved, answered by the agent, and not re-queued since — the state where
 * the ball is in the reviewer's court (dismiss it, or reply for another round).
 */
export function isAnsweredByAgent(c: ReviewComment): boolean {
  return !c.resolved && hasAgentReaction(c) && !isPendingForAgent(c);
}

/**
 * `crypto.randomUUID` only exists in a secure context, so it is undefined when
 * Vantage is served over plain HTTP to another machine on the LAN — the common
 * `vantage serve` setup.  Without the fallback, creating a comment throws and
 * the popover silently does nothing.
 */
export function newReviewId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  // RFC 4122 version 4 / variant 10xx bits.
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * A comment the reviewer is about to file, with its client-side id and stamp:
 * what the popover, the one-click take and the planning page each create, so a
 * comment filed from any of them is indistinguishable from the others
 * (`docs/reference/planning-index.md` §6.7).
 */
export function newReviewComment(
  anchor: CommentAnchor,
  comment: string,
  fallbackText: string,
  questionId?: string | null,
  selectedQuote?: string,
  unitFingerprint?: string,
): ReviewComment {
  return {
    id: newReviewId(),
    anchor,
    fallback_text: fallbackText,
    ...(questionId ? { question_id: questionId } : {}),
    ...(questionId && selectedQuote
      ? {
          question_evidence: {
            selected_quote: selectedQuote,
            ...(unitFingerprint ? { unit_fingerprint: unitFingerprint } : {}),
          },
        }
      : {}),
    reactions: [],
    comment,
    created_at: Date.now() / 1000,
  };
}

/**
 * The body `POST /review/comments` takes. A dedicated shape: the server owns
 * `captured_block`, `reactions` and `resolved`, and captures the anchored
 * block's text itself.
 */
function createCommentBody(c: ReviewComment, sessionId?: string) {
  return {
    ...(sessionId ? { session_id: sessionId } : {}),
    id: c.id,
    comment: c.comment,
    anchor: c.anchor,
    fallback_text: c.fallback_text,
    question_id: c.question_id,
    created_at: c.created_at,
  };
}

/**
 * The create body for a comment filed on a question: the plain body, plus the
 * evidence the server proves the binding with. The document's evidence is read
 * fresh (`GET /review/evidence`) so the preconditions name the reading the
 * client's question came from; the selected quote is the question's rendered
 * text from the shared scan. When the evidence cannot be read, the bare id
 * goes alone and the server stores the comment unbound unless it can prove it
 * itself (A3). The unit fingerprint is the scanner's (`unitFingerprint`, the
 * hash of the unit's source lines that the server computes too): a mismatch
 * means the client's scan is of other text, and the server stores the comment
 * unbound.
 */
function postCreate(
  base: string,
  path: string,
  c: ReviewComment,
  sessionId?: string,
): Promise<{ data: ReviewData | null }> {
  const post = (body: unknown) =>
    axios.post<ReviewData | null>(`${base}/review/comments`, body, {
      params: { path },
    });
  // A comment on no question has nothing to prove: posted at once, as ever.
  if (!c.question_id) return post(createCommentBody(c, sessionId));
  return questionCreateBody(base, path, c, sessionId).then(post);
}

async function questionCreateBody(
  base: string,
  path: string,
  c: ReviewComment,
  sessionId?: string,
) {
  const body: Record<string, unknown> = createCommentBody(c, sessionId);
  try {
    const { data } = await axios.get<DocumentEvidence>(
      `${base}/review/evidence`,
      { params: { path } },
    );
    body.preconditions = {
      boot_id: data.boot_id,
      document_generation: data.document_generation,
      mutation_revision: data.mutation_revision,
      content_hash: data.content_hash,
    };
    if (c.question_evidence?.selected_quote) {
      body.question_evidence = {
        document_generation: data.document_generation,
        document_content_hash: data.content_hash,
        selected_quote: c.question_evidence.selected_quote,
        ...(c.question_evidence.unit_fingerprint
          ? { unit_fingerprint: c.question_evidence.unit_fingerprint }
          : {}),
      };
    }
  } catch {
    // Unproven: the server binds only what its own scan proves.
  }
  return body;
}

/**
 * File `comment` on the document at `path`, which need not be the one on
 * screen: the planning page answers questions in many documents from one page,
 * where `runCommand` posts only for the store's own `filePath`. The same
 * request `addComment` sends; the handler takes any path in the repository and
 * broadcasts `review_changed` for it. Resolves to the review the server
 * persisted, and rejects on failure and in a static export, which has no
 * server to save to.
 */
export async function postCommentTo(
  path: string,
  comment: ReviewComment,
): Promise<ReviewData | null> {
  const base = getApiBase();
  if (!base) throw new Error("no repository is selected");
  if (isStaticMode()) {
    throw new Error("this is a static export, with no server to save to");
  }
  const { data } = await postCreate(base, path, comment);
  return data ?? null;
}

/** The evidence a bind is preconditioned on: one coherent reading. */
export interface BindReading {
  boot_id: string;
  document_generation: number;
  content_hash: string;
  mutation_revision: number;
}

/** What the scanner proved about the unit a comment is to be bound to. */
export interface BindTarget {
  questionId: string;
  unitFingerprint: string;
  selectedQuote: string;
}

/**
 * Bind the existing comment `commentId` of the document at `path` to a
 * question (`POST /review/bind-comment-question`), carrying the reading its
 * proof came from as the server's preconditions. `allowRebind` is the explicit
 * Attach path. Rejects with the server's 409 `reason` readable through
 * {@link bindRefusal}; nothing here retries.
 */
export async function bindCommentQuestion(
  path: string,
  commentId: string,
  target: BindTarget,
  reading: BindReading,
  allowRebind = false,
): Promise<ReviewData | null> {
  const base = getApiBase();
  if (!base) throw new Error("no repository is selected");
  if (isStaticMode()) {
    throw new Error("this is a static export, with no server to save to");
  }
  const { data } = await axios.post<ReviewData | null>(
    `${base}/review/bind-comment-question`,
    {
      comment_id: commentId,
      question_id: target.questionId,
      evidence: {
        document_generation: reading.document_generation,
        document_content_hash: reading.content_hash,
        unit_fingerprint: target.unitFingerprint,
        selected_quote: target.selectedQuote,
      },
      preconditions: {
        boot_id: reading.boot_id,
        document_generation: reading.document_generation,
        mutation_revision: reading.mutation_revision,
        content_hash: reading.content_hash,
      },
      allow_rebind: allowRebind,
    },
    { params: { path } },
  );
  return data ?? null;
}

const BIND_REFUSALS: Readonly<Record<string, string>> = {
  boot_id: "the server restarted since this was read",
  document_generation: "the document changed since this was read",
  content_hash: "the document changed since this was read",
  mutation_revision: "the comments changed since this was read",
  document_unreadable: "the server cannot read the document",
  scanner_unavailable: "the checker is not installed on the server",
  scanner_failed: "the checker failed on the server",
  scan_raced: "the document changed while it was checked",
  scan_refused: "the checker refused the scan (too many documents)",
  question_id: "the document no longer has exactly one question with that id",
  unit_fingerprint: "the question's text is not what was checked",
  selected_quote: "the quoted text is not in that question",
  already_bound: "the comment is already attached to a question",
};

/**
 * Why a bind was refused, in plain words, or `null` when `e` is not a refusal
 * (a network failure reads as its own message). A refusal is final for this
 * reading: the next coherent read maps again, nothing retries on its own.
 */
export function bindRefusal(e: unknown): string | null {
  const response = (
    e as { response?: { status?: number; data?: { reason?: unknown } } } | null
  )?.response;
  if (response?.status !== 409) return null;
  const reason = response.data?.reason;
  const words =
    typeof reason === "string" ? (BIND_REFUSALS[reason] ?? reason) : "refused";
  return `Not attached: ${words}.`;
}

/**
 * Delete the comment `id` from the review of the document at `path`, which
 * need not be the one on screen: the planning card's Undo on a take, the
 * request `deleteComment` sends. Resolves to the review the server persisted,
 * and rejects as `postCommentTo` does.
 */
export async function deleteCommentFrom(
  path: string,
  id: string,
): Promise<ReviewData | null> {
  const base = getApiBase();
  if (!base) throw new Error("no repository is selected");
  if (isStaticMode()) {
    throw new Error("this is a static export, with no server to save to");
  }
  const { data } = await axios.delete<ReviewData | null>(
    `${base}/review/comments/${encodeURIComponent(id)}`,
    { params: { path } },
  );
  return data ?? null;
}

/**
 * Mark the comment `id` resolved in the review of the document at `path`,
 * without requiring that document to be open in the viewer (used by the
 * planning page to dismiss compacted comments whose ruling is already in the
 * Decision Ledger). Resolves to the review the server persisted.
 */
export async function resolveCommentIn(
  path: string,
  id: string,
): Promise<ReviewData | null> {
  const base = getApiBase();
  if (!base) throw new Error("no repository is selected");
  if (isStaticMode()) {
    throw new Error("this is a static export, with no server to save to");
  }
  const { data } = await axios.patch<ReviewData | null>(
    `${base}/review/comments/${encodeURIComponent(id)}`,
    { resolved: true },
    { params: { path } },
  );
  return data ?? null;
}

/**
 * Where a comment box opened on the document at `path` saves, for the
 * repository on screen now: kept by the box for its life, so its saves land
 * on that document even once the page has moved on. `null` when no repository
 * is selected.
 */
export function reviewTarget(path: string): ReviewTarget | null {
  const base = getApiBase();
  return base === null ? null : { base, path };
}

/**
 * One request of a comment box's, against `target` rather than the document
 * on screen (`docs/reference/comment-autosave.md`). It rejects on failure,
 * so the box keeps its text and retries, and changes nothing here then: no
 * banner, and no resync, since nothing was put on screen before the server
 * said so. On success the review the server answered with is adopted, as
 * `runCommand` adopts it, when it is the document on screen and nothing newer
 * has landed meanwhile; the answer is returned for a page that keeps reviews
 * of its own, as the planning page does.
 */
async function boxWrite(
  target: ReviewTarget,
  send: (base: string, path: string) => Promise<{ data: ReviewData | null }>,
): Promise<ReviewData | null> {
  if (isStaticMode()) {
    throw new Error("this is a static export, with no server to save to");
  }
  const seq = ++saveSeq;
  const loadSeqAtStart = loadSeq;
  const moving = moveSettled(target.base, target.path);
  if (moving) await moving;
  const path = target.path;
  const { data } = await send(target.base, path);
  const saved = data ?? null;
  if (
    saved?.comments &&
    seq === saveSeq &&
    loadSeq === loadSeqAtStart &&
    useReviewStore.getState().filePath === path &&
    getApiBase() === target.base
  ) {
    useReviewStore.setState({ comments: saved.comments });
  }
  return saved;
}

/**
 * A new-comment box's first save. Creating is safe to repeat: the server
 * edits a comment whose id it already holds, so a retry after a lost answer
 * cannot duplicate it.
 */
export function saveNewComment(
  target: ReviewTarget,
  comment: ReviewComment,
  sessionId?: string,
): Promise<ReviewData | null> {
  return boxWrite(target, (base, path) =>
    postCreate(base, path, comment, sessionId),
  );
}

/** Rewrite comment `id`'s text: every later save of a box, and an edit box's every save. */
export function saveCommentText(
  target: ReviewTarget,
  id: string,
  text: string,
  sessionId?: string,
): Promise<ReviewData | null> {
  return boxWrite(target, (base, path) =>
    axios.patch<ReviewData | null>(
      `${base}/review/comments/${encodeURIComponent(id)}`,
      sessionId ? { comment: text, session_id: sessionId } : { comment: text },
      { params: { path } },
    ),
  );
}

/** Delete comment `id`: a box that created it, closed empty. */
export function removeComment(
  target: ReviewTarget,
  id: string,
): Promise<ReviewData | null> {
  return boxWrite(target, (base, path) =>
    axios.delete<ReviewData | null>(
      `${base}/review/comments/${encodeURIComponent(id)}`,
      { params: { path } },
    ),
  );
}

/**
 * A reply box's first save: the reply `replyId` on comment `id`, reopening the
 * comment too when it was dismissed. Safe to repeat, as creating a comment is.
 */
export function saveNewReply(
  target: ReviewTarget,
  id: string,
  replyId: string,
  text: string,
  reopen: boolean,
): Promise<ReviewData | null> {
  const route = reopen ? "reopen-reply" : "replies";
  return boxWrite(target, (base, path) =>
    axios.post<ReviewData | null>(
      `${base}/review/comments/${encodeURIComponent(id)}/${route}`,
      { id: replyId, text },
      { params: { path } },
    ),
  );
}

/** Rewrite the reviewer's reply `replyId` on comment `id`: a reply box's later saves. */
export function saveReplyText(
  target: ReviewTarget,
  id: string,
  replyId: string,
  text: string,
): Promise<ReviewData | null> {
  return boxWrite(target, (base, path) =>
    axios.patch<ReviewData | null>(
      `${base}/review/comments/${encodeURIComponent(id)}/replies/${encodeURIComponent(replyId)}`,
      { text },
      { params: { path } },
    ),
  );
}

/**
 * The comments of the document at `path` as this tab's comment boxes have
 * them typed, which is what Copy answers copies here (§7 of
 * `docs/reference/comment-autosave.md`). `comments` unchanged when `path` is null.
 */
export function typedComments(
  path: string | null,
  comments: readonly ReviewComment[],
): ReviewComment[] {
  if (path === null) return [...comments];
  return withTypedText(getApiBase(), path, comments);
}

/**
 * Monotonic counters that make the review round-trip safe against races.
 * `loadSeq` discards a GET whose response lost the race to a newer one;
 * `saveSeq` discards a GET that started before a local write, so a
 * websocket-triggered reload can't revert a reply the reviewer just made.
 * Together they also gate command-echo adoption in `runCommand`: an echo is
 * only adopted when nothing newer — write, reload, or file switch — landed
 * while it was in flight.
 */
let loadSeq = 0;
let saveSeq = 0;

/**
 * The review moves `followDocument` has asked the server for and not yet heard
 * back from, as one chain: each waits for the one before, so a folder renamed
 * twice in quick succession carries its review from the first new name to the
 * second in that order. `to` is the path the last of them files it under.
 * `loadReview` and `runCommand` for that path wait for the chain, or they read
 * the new path's review before the move landed and found none, or wrote one
 * that the move then had to merge into.
 */
let pendingMove: {
  base: string | null;
  to: string;
  done: Promise<void>;
} | null = null;

/** The moves in flight, waited for by what reads or writes the review at `path` in `base`. */
const moveSettled = (
  base: string | null,
  path: string,
): Promise<void> | null =>
  pendingMove && pendingMove.base === base && pendingMove.to === path
    ? pendingMove.done
    : null;

export interface PendingSelection {
  anchor: CommentAnchor;
  rect: DOMRect;
  /** Visible text for the popover preview. */
  displayText: string;
  /** True when the selection's start and end blocks differed and we clamped. */
  clamped?: boolean;
  /** The question the comment is filed under (`questionIdAt`), if any. */
  questionId?: string;
}

interface ReviewState {
  // Mode
  isReviewMode: boolean;
  toggleReviewMode: () => void;

  // Current file
  filePath: string | null;
  repoBase: string | null;
  lastContent: string | null;

  // Comments
  comments: ReviewComment[];
  pendingSelection: PendingSelection | null;

  /**
   * Whether the document has changed under any comment still waiting on the
   * agent — i.e. some pending comment's anchored block no longer holds the text
   * the reviewer commented on. Published by useReviewHighlights, which already
   * resolves every anchor against the rendered document; recomputing it from the
   * source here would be a second implementation of the same hash comparison,
   * free to drift from the one that draws the highlights.
   *
   * This is deliberately a claim about *text*, not about time or authorship. It
   * asks "is this comment still about what's on screen?", which is answerable by
   * comparing the anchor's block hash against the block's current hash — false
   * when they match, true when they don't, checkable either way.
   *
   * Two earlier attempts made a claim the available signals could not support. A
   * warning fired whenever a saved document contained a retired-protocol
   * changelog marker, asserting the agent's response had been lost — the marker
   * read identically whether the turn vanished or arrived through the inbox
   * seconds later. Its replacement said "an agent is working here" on the
   * strength of a `files_changed` push, which reports that a document changed and
   * never why: the reviewer's own editor, a formatter, or an agent editing an
   * untouched section all read the same. Drift avoids the whole class by
   * comparing content to content.
   */
  commentsDrifted: boolean;
  setCommentsDrifted: (drifted: boolean) => void;

  /**
   * The last review command that failed, so the failure is visible instead of
   * living only in the console. A failed command is that operation lost —
   * unlike the retired whole-state PUT, no later write retransmits it — and
   * `draft` carries the text the reviewer typed so a reply whose surface has
   * since unmounted is still recoverable from the banner.
   */
  commandError: { message: string; draft?: string } | null;
  clearCommandError: () => void;

  // Loading
  isLoading: boolean;

  // Actions
  loadReview: (filePath: string) => Promise<void>;
  /**
   * The document at `from` is at `to` now: a directory it was in was renamed,
   * and the viewer follows it there (useWebSocket's `onMoved`). It is the same
   * document, so nothing about its review is switched: the comments, a comment
   * being written, and review mode all stay as they are, and only the path the
   * store files them under changes. `loadReview(to)` is then a reload of the
   * same file rather than a switch to another, and review mode is written for
   * `to` as the toggle would write it.
   *
   * The server keeps a review by its document's path, so it is asked to file
   * this one under `to` (`POST /review/move`), which it does only once no
   * document is left at `from`. Asked whether or not this store holds the
   * review: the reader may have followed the document before its review had
   * loaded.
   */
  followDocument: (from: string, to: string) => void;
  /**
   * Shared plumbing for the review command endpoints: fires the request
   * against the current repo base + file, adopts the comments the server
   * persisted (captured blocks, server-stamped edits, reactions another
   * writer added) unless something newer landed while it was in flight, and
   * resyncs from the server on failure so the optimistic mutation can't
   * stand as a lie — unlike the old whole-state PUT, no later write
   * retransmits a lost command.
   */
  runCommand: (
    fn: (base: string, path: string) => Promise<{ data: ReviewData | null }>,
    draft?: string,
  ) => Promise<void>;
  setPendingSelection: (sel: PendingSelection) => void;
  clearPendingSelection: () => void;
  addComment: (
    anchor: CommentAnchor,
    comment: string,
    fallbackText: string,
    questionId?: string,
  ) => Promise<void>;
  deleteComment: (id: string) => void;
  editComment: (id: string, newComment: string) => Promise<void>;
  /** Dismiss: mark the comment done. Not a turn — no reaction is written. */
  dismissComment: (id: string) => void;
  /** Reopen a dismissed comment without writing a follow-up reply. */
  unresolveComment: (id: string) => void;
  /** Dismiss all open comments at once. */
  dismissAll: () => void;
  /** Dismiss every comment the agent has answered. */
  dismissAnswered: () => void;
  /**
   * Reply to an agent-addressed comment (keeps it unresolved for another
   * round). Resolves once the command has landed or failed; callers that clear
   * a textarea must await it, or a failure discards what the reviewer typed.
   */
  replyToComment: (id: string, replyText: string) => Promise<void>;
  /** Reopen a resolved comment and add a follow-up reply. */
  reopenAndReply: (id: string, replyText: string) => Promise<void>;
  setLastContent: (content: string) => void;
  copyAllToClipboard: () => Promise<boolean>;
  /** Copy a single comment's thread to the clipboard for the agent. */
  copyCommentToClipboard: (id: string) => Promise<boolean>;
  deleteReview: () => Promise<void>;
  /** End review mode and clear all data (comments). */
  endReview: () => Promise<void>;
  /** Whether ending review mode needs confirmation (has data to lose). */
  hasReviewData: () => boolean;
}

export const useReviewStore = create<ReviewState>((set, get) => ({
  isReviewMode: false,
  filePath: null,
  repoBase: null,
  lastContent: null,
  comments: [],
  pendingSelection: null,
  commentsDrifted: false,
  commandError: null,
  isLoading: false,

  toggleReviewMode: () => {
    // Turning it ON is refused where its writes cannot land; turning it OFF
    // never is, so a session that somehow got in is not trapped there.
    if (!get().isReviewMode && !canEnterReviewMode()) return;
    captureBeforeModeChange();
    set((s) => {
      const next = !s.isReviewMode;
      if (s.filePath) writeReviewModePref(s.filePath, next);
      return { isReviewMode: next, pendingSelection: null };
    });
  },

  loadReview: async (filePath: string) => {
    const base = getApiBase();
    if (!base) return;

    // Review state is per-file: when switching files, reset the transient
    // state (comments, pending selection, and *review mode itself*).  The
    // new file's mode is then re-derived below from whether it has saved
    // review data.  This prevents review mode from bleeding from one file
    // to another just because it was enabled on the previous.  A file the
    // reader turned it on for starts in it: its toggle is its own, and
    // waiting for the server to confirm it took review mode's bar away and
    // back, moving the document twice.
    const switchingFile =
      get().filePath !== filePath ||
      (get().repoBase !== null && get().repoBase !== base);
    if (switchingFile) {
      const nextMode = canEnterReviewMode() && readReviewModePref(filePath);
      if (get().isReviewMode !== nextMode) captureBeforeModeChange();
      set({
        filePath,
        repoBase: base,
        comments: [],
        pendingSelection: null,
        isReviewMode: nextMode,
        // A command failure belongs to the document it happened on. It is
        // deliberately NOT cleared on a same-file reload: runCommand's error
        // path resyncs through here, and clearing there would erase the
        // failure a moment after setting it.
        commandError: null,
        // Belongs to the document being left: the new file's anchors have not
        // been resolved yet, and until they are, "unchanged" is the honest
        // default. useReviewHighlights republishes on its first render.
        commentsDrifted: false,
      });
    } else if (get().repoBase === null) {
      set({ repoBase: base });
    }

    const seq = ++loadSeq;
    const saveSeqAtStart = saveSeq;
    // The review may be on its way here from the path the document was
    // followed from, and until it lands the server has none to give.
    const moving = moveSettled(base, filePath);
    if (moving) await moving;
    // A response is stale if a newer load started, if a local write happened
    // while it was in flight, or if the user has since moved to a different
    // file or repo.  Applying it would resurrect the previous file's comments,
    // revert a reply the reviewer just made, or leave filePath pointing at the
    // wrong document.
    const isStale = () =>
      seq !== loadSeq ||
      saveSeq !== saveSeqAtStart ||
      get().filePath !== filePath ||
      getApiBase() !== base;

    set({ isLoading: true });
    try {
      const { data } = await axios.get<ReviewData | null>(`${base}/review`, {
        params: { path: filePath },
      });
      if (isStale()) return;
      // Both auto-enable routes below are refused where review mode cannot
      // work: a persisted preference is per-origin rather than per-server, and
      // review data could only reach a static export by being hand-placed.
      const canReview = canEnterReviewMode();
      const persistedOn = canReview && readReviewModePref(filePath);
      if (data) {
        const hasData = data.comments.length > 0;
        const nextMode = canReview && (hasData || persistedOn);
        if (get().isReviewMode !== nextMode) captureBeforeModeChange();
        set({
          comments: data.comments,
          filePath: data.file_path,
          repoBase: base,
          // Auto-enable review mode if the file has saved review data OR if
          // the user explicitly toggled it on for this file (persisted in
          // localStorage).  Without the persistence, refreshing a fresh
          // file where review mode was turned on but no comments exist
          // would silently revert to off.
          isReviewMode: nextMode,
        });
      } else {
        // Null at 200 means specifically "no review file" — deleting every
        // comment still persists an empty review. So the review was removed
        // out of band (another tab's End review, a branch switch, git clean),
        // or this is runCommand's resync after a command 404'd. Either way the
        // local comments are gone server-side and must go here too: the resync
        // exists so an optimistic mutation cannot stand as a lie, and leaving
        // them would do exactly that, with every later command 404ing and no
        // path back to truth short of a reload.
        //
        // isStale() above already guarantees this response matches the current
        // file and that no local write landed while the GET was in flight, so
        // this cannot clobber a fresh reviewer action.
        const nextMode = persistedOn;
        if (get().isReviewMode !== nextMode) captureBeforeModeChange();
        set({ comments: [], isReviewMode: nextMode });
      }
    } catch {
      // No review data yet — still honor the persisted toggle if present.
      if (!isStale() && canEnterReviewMode() && readReviewModePref(filePath)) {
        if (!get().isReviewMode) captureBeforeModeChange();
        set({ isReviewMode: true });
      }
    } finally {
      if (seq === loadSeq) set({ isLoading: false });
    }
  },

  followDocument: (from, to) => {
    const base = getApiBase();
    const { filePath, repoBase, isReviewMode } = get();
    if (filePath === from && (repoBase === null || repoBase === base)) {
      if (isReviewMode && canEnterReviewMode()) writeReviewModePref(to, true);
      set({ filePath: to, repoBase: base });
    }

    if (!base || isStaticMode()) return;
    // A comment box open on the document goes on saving to it where it is now.
    retargetBoxes(base, from, to);
    // A write, so a reload of the review that started before it is stale, and
    // a command sent after it is newer than its answer.
    const seq = ++saveSeq;
    const before = pendingMove?.done ?? Promise.resolve();
    const done = before.then(async () => {
      try {
        const { data } = await axios.post<ReviewData | null>(
          `${base}/review/move`,
          { to },
          { params: { path: from } },
        );
        // What the server filed under `to`, which is what this store holds
        // unless a review was there already and the two were merged.
        if (
          data?.comments &&
          seq === saveSeq &&
          get().filePath === to &&
          getApiBase() === base
        ) {
          set({ comments: data.comments });
        }
      } catch {
        // Refused because the document is back at `from`, or failed: the
        // review stays where it is, and the reload of `to` that waited for
        // this shows what is filed there.
      }
    });
    const move = { base, to, done };
    pendingMove = move;
    void done.then(() => {
      if (pendingMove === move) pendingMove = null;
    });
  },

  clearCommandError: () => {
    set({ commandError: null });
  },

  runCommand: async (fn, draft) => {
    const base = getApiBase();
    const filePath = get().filePath;
    if (!base || !filePath) return;

    // Defense in depth behind the two gates above: reaching here in a static
    // export means one of them failed, and the failure mode is the worst one
    // available — staticMode.ts would turn this POST into a GET, which either
    // 404s or, on a host with an SPA fallback, 200s with index.html, and the
    // optimistic mutation would stand as a lie until the next reload. Refuse
    // and say so; a "Not saved" banner is recoverable, silence is not.
    if (isStaticMode()) {
      set({
        commandError: {
          message: "this is a static export, with no server to save to",
          draft,
        },
      });
      return;
    }

    const seq = ++saveSeq;
    const loadSeqAtStart = loadSeq;
    set({ commandError: null });
    try {
      // A comment saved just after its document was followed is written where
      // the review has been moved to, not beside it while the move is still on
      // its way.
      const moving = moveSettled(base, filePath);
      if (moving) await moving;
      const res = await fn(base, filePath);
      // Adopt what the server actually persisted. Skipped if anything newer
      // has landed meanwhile: another write, a file switch, or a reload — a
      // reload that completed after this command was sent carries the
      // server's own newer state, which this echo would undo.
      const saved = res.data;
      if (
        saved?.comments &&
        seq === saveSeq &&
        loadSeq === loadSeqAtStart &&
        get().filePath === filePath &&
        getApiBase() === base
      ) {
        set({ comments: saved.comments });
      }
    } catch (e) {
      // A failed command is that operation lost — no later write retransmits
      // it, the way the retired whole-state PUT did. Resync so the UI doesn't
      // keep showing a mutation that never happened, and surface the failure:
      // resyncing silently just deletes the reviewer's turn from the screen
      // with no explanation, which is the same silent loss in a new place.
      console.error("Review command failed", e);
      if (get().filePath === filePath && getApiBase() === base) {
        set({ commandError: { message: commandErrorMessage(e), draft } });
        get().loadReview(filePath);
      }
    }
  },

  setPendingSelection: (sel: PendingSelection) => {
    set({ pendingSelection: sel });
  },

  clearPendingSelection: () => {
    set({ pendingSelection: null });
  },

  setCommentsDrifted: (drifted: boolean) => {
    // Guarded so the highlighter can publish unconditionally on every render
    // without a no-op write waking every subscriber to this slice.
    if (get().commentsDrifted !== drifted) set({ commentsDrifted: drifted });
  },

  addComment: (
    anchor: CommentAnchor,
    comment: string,
    fallbackText: string,
    questionId?: string,
  ) => {
    const newComment = newReviewComment(
      anchor,
      comment,
      fallbackText,
      questionId,
    );
    set((s) => ({
      comments: [...s.comments, newComment],
      pendingSelection: null,
    }));
    // The server captures captured_block from the document at the anchor.
    return get().runCommand(
      (base, path) => postCreate(base, path, newComment),
      comment,
    );
  },

  deleteComment: (id: string) => {
    set((s) => ({
      comments: s.comments.filter((c) => c.id !== id),
    }));
    get().runCommand((base, path) =>
      axios.delete<ReviewData | null>(
        `${base}/review/comments/${encodeURIComponent(id)}`,
        { params: { path } },
      ),
    );
  },

  editComment: (id: string, newComment: string) => {
    // Stamping edited_at re-queues a comment the agent had already addressed:
    // it answered the old wording, so the new wording still needs a response.
    // The optimistic stamp keeps the UI honest immediately; the server sets
    // its own edited_at and the adopted echo replaces this one.
    const now = Date.now() / 1000;
    set((s) => ({
      comments: s.comments.map((c) =>
        c.id === id ? { ...c, comment: newComment, edited_at: now } : c,
      ),
    }));
    return get().runCommand(
      (base, path) =>
        axios.patch<ReviewData | null>(
          `${base}/review/comments/${encodeURIComponent(id)}`,
          { comment: newComment },
          { params: { path } },
        ),
      newComment,
    );
  },

  dismissComment: (id: string) => {
    set((s) => ({
      comments: s.comments.map((c) =>
        c.id === id ? { ...c, resolved: true } : c,
      ),
    }));
    get().runCommand((base, path) =>
      axios.patch<ReviewData | null>(
        `${base}/review/comments/${encodeURIComponent(id)}`,
        { resolved: true },
        { params: { path } },
      ),
    );
  },

  dismissAll: () => {
    set((s) => ({
      comments: s.comments.map((c) =>
        c.resolved ? c : { ...c, resolved: true },
      ),
    }));
    get().runCommand((base, path) =>
      axios.post<ReviewData | null>(
        `${base}/review/dismissals`,
        { scope: "all" },
        { params: { path } },
      ),
    );
  },

  dismissAnswered: () => {
    // Answered — not outdated. These are two different facts: "the agent has
    // replied and the ball is back with you" versus "the text this was
    // anchored to is gone". Bulk-dismissing the former is the useful action;
    // the two were conflated when this button dismissed by anchor state.
    const ids = get()
      .comments.filter(isAnsweredByAgent)
      .map((c) => c.id);
    if (ids.length === 0) return;
    const target = new Set(ids);
    set((s) => ({
      comments: s.comments.map((c) =>
        target.has(c.id) ? { ...c, resolved: true } : c,
      ),
    }));
    get().runCommand((base, path) =>
      axios.post<ReviewData | null>(
        `${base}/review/dismissals`,
        { scope: "ids", ids },
        { params: { path } },
      ),
    );
  },

  replyToComment: (id: string, replyText: string) => {
    const reaction: CommentReaction = {
      actor: "reviewer",
      kind: "needs_clarification",
      summary: replyText,
      before_text: "",
      after_text: "",
      timestamp: Date.now() / 1000,
    };
    set((s) => ({
      comments: s.comments.map((c) =>
        c.id === id
          ? { ...c, reactions: [...(c.reactions ?? []), reaction] }
          : c,
      ),
    }));
    return get().runCommand(
      (base, path) =>
        axios.post<ReviewData | null>(
          `${base}/review/comments/${encodeURIComponent(id)}/replies`,
          { text: replyText },
          { params: { path } },
        ),
      replyText,
    );
  },

  unresolveComment: (id: string) => {
    set((s) => ({
      comments: s.comments.map((c) =>
        c.id === id ? { ...c, resolved: false } : c,
      ),
    }));
    get().runCommand((base, path) =>
      axios.patch<ReviewData | null>(
        `${base}/review/comments/${encodeURIComponent(id)}`,
        { resolved: false },
        { params: { path } },
      ),
    );
  },

  reopenAndReply: (id: string, replyText: string) => {
    const reaction: CommentReaction = {
      actor: "reviewer",
      kind: "needs_clarification",
      summary: replyText,
      before_text: "",
      after_text: "",
      timestamp: Date.now() / 1000,
    };
    set((s) => ({
      comments: s.comments.map((c) =>
        c.id === id
          ? {
              ...c,
              resolved: false,
              reactions: [...(c.reactions ?? []), reaction],
            }
          : c,
      ),
    }));
    return get().runCommand(
      (base, path) =>
        axios.post<ReviewData | null>(
          `${base}/review/comments/${encodeURIComponent(id)}/reopen-reply`,
          { text: replyText },
          { params: { path } },
        ),
      replyText,
    );
  },

  setLastContent: (content: string) => {
    set({ lastContent: content });
  },

  copyAllToClipboard: async () => {
    const { filePath, lastContent, comments } = get();
    const active = typedComments(filePath, comments).filter(isPendingForAgent);
    if (!filePath || active.length === 0) return false;

    const output = reviewCommentsBlock(filePath, active, lastContent);
    output.push(
      ...respondingInstructions(
        [{ path: filePath, example: active[0] }],
        active,
      ),
    );

    return copyTextOrWarn(output.join("\n"));
  },

  copyCommentToClipboard: async (id: string) => {
    const { filePath, lastContent, comments } = get();
    const c = typedComments(filePath, comments).find((x) => x.id === id);
    if (!filePath || !c) return false;

    const pathPrefix = clipboardPathPrefix(filePath);

    const output = [`## Review Comment for \`${filePath}\``, ""];
    output.push(...commentBlock(c, linesOfText(lastContent), pathPrefix));
    output.push(
      ...respondingInstructions([{ path: filePath, example: c }], [c]),
    );

    return copyTextOrWarn(output.join("\n"));
  },

  deleteReview: async () => {
    const { filePath } = get();
    const base = getApiBase();
    if (!base || !filePath) return;

    try {
      await axios.delete(`${base}/review`, { params: { path: filePath } });
    } catch (e) {
      console.error("Review command failed", e);
      if (get().filePath === filePath && getApiBase() === base) {
        set({ commandError: { message: commandErrorMessage(e) } });
        get().loadReview(filePath);
      }
      return;
    }

    if (get().filePath !== filePath || getApiBase() !== base) return;
    // Invalidate any write still in flight: its echo would otherwise be
    // adopted after this clear and resurrect the review that was just deleted.
    saveSeq++;
    set({
      comments: [],
      pendingSelection: null,
      commandError: null,
    });
  },

  endReview: async () => {
    const { filePath } = get();
    const base = getApiBase();

    // Delete server-side review data if it exists
    if (base && filePath) {
      try {
        await axios.delete(`${base}/review`, { params: { path: filePath } });
      } catch (e) {
        console.error("Review command failed", e);
        if (get().filePath === filePath && getApiBase() === base) {
          set({ commandError: { message: commandErrorMessage(e) } });
          get().loadReview(filePath);
        }
        return;
      }

      if (get().filePath !== filePath || getApiBase() !== base) return;
      writeReviewModePref(filePath, false);
    }

    // Invalidate any write still in flight: its echo would otherwise be
    // adopted after this clear and resurrect the review that was just deleted.
    saveSeq++;
    // The request can take time; measure the reader's position now, not when
    // they clicked Exit. They may have scrolled while deletion was in flight.
    if (get().isReviewMode) captureBeforeModeChange();
    set({
      isReviewMode: false,
      comments: [],
      pendingSelection: null,
      lastContent: null,
      commandError: null,
    });
  },

  hasReviewData: () => {
    return get().comments.length > 0;
  },
}));

/**
 * Human-readable text for a failed review command. Prefers the server's own
 * {"error":…} envelope — "No comment found" is far more actionable than a
 * status code — and falls back to `fallback` for a transport failure that
 * carries no body. Duck-typed rather than axios.isAxiosError so a non-HTTP
 * failure (network down) falls through instead of throwing here.
 */
export function commandErrorMessage(
  e: unknown,
  fallback = "Review command failed",
): string {
  const data = (e as { response?: { data?: { error?: unknown } } } | null)
    ?.response?.data;
  if (data && typeof data.error === "string" && data.error) return data.error;
  return fallback;
}

/** Repo-aware path prefix for clipboard anchor links. */
function clipboardPathPrefix(filePath: string): string {
  const { currentRepo, isMultiRepo } = useRepoStore.getState();
  return isMultiRepo && currentRepo
    ? `/${currentRepo}/${filePath}`
    : `/${filePath}`;
}

/**
 * One document's block of a clipboard payload: its heading, then each comment
 * in `comments`, in order. It is what that document's own Copy puts before the
 * instructions, so a payload built from several of these reads, per document,
 * exactly as each document's Copy would.
 */
export function reviewCommentsBlock(
  filePath: string,
  comments: readonly ReviewComment[],
  content: string | null,
): string[] {
  return commentsBlockOf(filePath, comments, linesOfText(content));
}

/** {@link reviewCommentsBlock}, quoting from a line lookup. */
function commentsBlockOf(
  filePath: string,
  comments: readonly ReviewComment[],
  lineAt: LineLookup,
): string[] {
  const pathPrefix = clipboardPathPrefix(filePath);
  const output = [`## Review Comments for \`${filePath}\``, ""];
  for (const c of comments) {
    output.push(...commentBlock(c, lineAt, pathPrefix));
  }
  return output;
}

/**
 * A document's text, one line at a time: the text of 1-based line `line`, or
 * `undefined` past the document's end. What a payload quotes a comment's
 * context from — each anchor line and the lines either side of it — so a
 * caller holding only those lines quotes exactly what the whole text would.
 */
export type LineLookup = (line: number) => string | undefined;

/**
 * The line lookup over a whole text. `null` reads as one empty line, as the
 * single-document Copy always has for a document it holds no text of.
 */
export function linesOfText(content: string | null): LineLookup {
  const lines = (content || "").split("\n");
  return (line) => (line >= 1 ? lines[line - 1] : undefined);
}

/** A lookup that has no line at all, so nothing is quoted. */
const NO_LINES: LineLookup = () => undefined;

/** One document's comments for a combined payload, and the lines they quote. */
export interface AnswerGroup {
  path: string;
  comments: readonly ReviewComment[];
  /**
   * The document's lines, for the quoted context; `null` quotes none. The
   * planning page holds no document's text (`planning-index.md`
   * §6.7), only the lines its pending comments quote.
   */
  lines: LineLookup | null;
}

/**
 * The planning page's Copy answers (`docs/reference/planning-index.md` §6.7): one
 * payload handing every group's comments to the agent in one trip. Each group
 * is the block that document's own Copy produces, and one set of responding
 * instructions, naming every document, closes it. With one group it is
 * byte-identical to that document's Copy of the same comments. `null` when no
 * group holds a comment.
 */
export function answersPayload(groups: readonly AnswerGroup[]): string | null {
  const live = groups.filter((g) => g.comments.length > 0);
  if (live.length === 0) return null;
  const output: string[] = [];
  for (const g of live) {
    output.push(...commentsBlockOf(g.path, g.comments, g.lines ?? NO_LINES));
  }
  output.push(
    ...respondingInstructions(
      live.map((g) => ({ path: g.path, example: g.comments[0] })),
      live.flatMap((g) => g.comments),
    ),
  );
  return output.join("\n");
}

/** Human label for one turn in a comment thread, used in the clipboard payload. */
function turnLabel(r: CommentReaction): string {
  if (r.actor === "agent") {
    const base = r.kind === "wont_fix" ? "Agent declined" : "Agent response";
    return r.outcome ? `${base} (${r.outcome})` : base;
  }
  return "Follow-up";
}

/** Marks a comment whose wording changed after the agent answered it. */
const COMMENT_EDITED_MARK = "_(the reviewer edited this comment)_";
/** Marks a follow-up whose wording changed after the agent answered it. */
const REPLY_EDITED_MARK = "_(the reviewer edited this follow-up)_";

/** Whether the payload marks any of the reviewer's replies in `c` as edited. */
function hasEditedReply(c: ReviewComment): boolean {
  return (c.reactions ?? []).some((_r, i) => replyEdited(c, i));
}

/**
 * Whether what re-queued `c` is an edited follow-up alone, with the comment's
 * own wording unchanged since the agent answered it.
 */
function onlyAReplyEdited(c: ReviewComment): boolean {
  return hasEditedReply(c) && !commentEdited(c);
}

/** Render one comment (heading, quote, comment, agent response, follow-ups). */
function commentBlock(
  c: ReviewComment,
  lineAt: LineLookup,
  pathPrefix: string,
): string[] {
  const out: string[] = [];
  const shortId = c.id.slice(0, 8);
  const anchorLine = c.anchor?.source_line ?? null;
  const quoted = quotedFor(c, lineAt);
  // The round is this thread's turn count right now. The agent echoes it back
  // on its delivery so a follow-up the reviewer posts while the agent works is
  // not mistaken for something that answer addressed.
  const round = (c.reactions ?? []).length;
  // Beside the id, the wording's version, so the agent can echo which wording
  // it read; absent on a root that predates versions.
  const version = c.root_text_version
    ? ` \`root_text_version:${c.root_text_version}\``
    : "";
  const idToken = `\`[${shortId}]\` \`round:${round}\`${version}`;
  out.push(
    anchorLine !== null
      ? `### [Line ${anchorLine}](${pathPrefix}#L${anchorLine}) ${idToken}`
      : `### Comment ${idToken}`,
  );
  out.push("");
  if (quoted.text) {
    out.push(`**Selected text:** "${quoted.text}"`);
    out.push("");
  }
  if (quoted.contextBlock) {
    out.push("```");
    out.push(quoted.contextBlock);
    out.push("```");
  }
  out.push("");
  out.push(`**Comment:** ${c.comment}`);
  if (commentEdited(c)) out.push(COMMENT_EDITED_MARK);
  out.push("");
  // Interleave every turn in chronological order so a back-and-forth thread
  // reads correctly.  Only legacy "noted" is skipped: it recorded a dismissal
  // by a since-removed accept action, and dismissing is not something the
  // agent needs to read — labeling it as a turn would put words in the
  // reviewer's mouth.  `round` above stays the raw count so it keeps agreeing
  // with the positional comparison in [answeredAnOlderRound].
  for (const [i, r] of (c.reactions ?? []).entries()) {
    if (r.kind === "noted") continue;
    out.push(`**${turnLabel(r)}:** ${r.summary}`);
    if (replyEdited(c, i)) {
      out.push(REPLY_EDITED_MARK);
    }
    out.push("");
  }
  out.push("---");
  out.push("");
  return out;
}

/**
 * Whether `c` is an agent-owned `recorded`-disagreement or `deferred` thread
 * (no newer reviewer follow-up or edit, coverage not `"other"`, and the
 * latest agent reaction carries `outcome` `"recorded"` or `"deferred"`).
 */
export function isUnrecordedRulingThread(c: ReviewComment): boolean {
  if (c.resolved) return false;
  const reactions = c.reactions ?? [];
  if (answeredAnOlderRound(reactions)) return false;
  let i = reactions.length - 1;
  while (i >= 0 && reactions[i].kind === "noted") i--;
  const last = i >= 0 ? reactions[i] : undefined;
  if (
    !last ||
    last.actor !== "agent" ||
    (last.kind !== "addressed" && last.kind !== "wont_fix")
  ) {
    return false;
  }
  if (lastReviewerEdit(c) > last.timestamp) return false;
  const coverage = (c.reply_coverage ?? []).find(
    (entry) => entry.reaction_index === i,
  );
  if (coverage?.covers === "other") return false;
  return last.outcome === "recorded" || last.outcome === "deferred";
}

/**
 * Whether the thread carries a reviewer turn the agent has not answered — a
 * reaction sitting after the agent's last one, ignoring legacy "noted". This
 * is exactly what [turnLabel] renders as "Follow-up", so a note referring the
 * agent to that label is only accurate when this holds.
 */
function hasTrueFollowUp(c: ReviewComment): boolean {
  const reactions = c.reactions ?? [];
  let lastAgent = -1;
  for (let i = reactions.length - 1; i >= 0; i--) {
    if (reactions[i].actor === "agent") {
      lastAgent = i;
      break;
    }
  }
  if (lastAgent < 0) return false;
  return reactions.some(
    (r, i) => i > lastAgent && r.actor === "reviewer" && r.kind !== "noted",
  );
}

/** A document the instructions deliver to, and a comment to show in its example. */
interface DeliveryTarget {
  path: string;
  example?: ReviewComment;
}

/**
 * The inbox file stem for a payload covering several documents. The filename
 * is advisory — the consumer reads meaning only from each line's own `path` —
 * so one fixed stem serves any set of them.
 */
const MULTI_DOCUMENT_STEM = "planning";

/**
 * The example nonce for the `i`th example line. Distinct per line, so an agent
 * that copies the examples literally does not send one nonce twice, which the
 * consumer would drop as a redelivery.
 */
const exampleNonce = (i: number): string =>
  i === 0 ? "k7f29qd1x4" : `k7f29qd1x4-${i + 1}`;

/**
 * The agent-facing delivery instructions appended after the comment(s).
 *
 * Each path in `targets` appears three times: on the `uvx vantage-check`
 * line, in an example line of its own, and — for one document — in the inbox
 * file's stem. With one target the text is exactly what a document's own Copy
 * has always said; with several, the check line names them all, each gets an
 * example line, and the stem is fixed.
 */
/**
 * `word` as one shell word. A path is whatever the repository's file names
 * are, and the payload is a shell block an agent runs as written, so a name
 * holding `$(…)`, a backtick or a space must reach the command as the literal
 * name. A name of only ordinary characters is left as it is, so the text for
 * every ordinary path is unchanged.
 */
function shellWord(word: string): string {
  if (/^[A-Za-z0-9._/@%+=:,-]+$/.test(word)) return word;
  return `'${word.replace(/'/g, `'\\''`)}'`;
}

/**
 * The checker command the payload asks the agent to run on `paths`.
 *
 * A release viewer puts `VANTAGE_VIEWER=<its release>` in front of it, so the
 * checker that runs knows which release the reader's viewer renders with
 * (docs/reference/checker-version-skew.md §5). No 0.8.0 checker reads the
 * variable; it is here because a payload is frozen into every viewer that
 * ships it, so a later checker that can write for an older viewer would have
 * nothing to read from one that shipped without it. An environment variable,
 * and not a flag, because a checker that does not know a flag exits 2, while
 * one that does not read a variable never notices it. A development build
 * names no release and keeps the bare command, which is right for it: it is
 * at or ahead of every release.
 *
 * It is a constant of the build, not a probe of any state, so the payload is
 * still a pure function of the document and the build (agent-bootstrap.md P6).
 */
export function checkCommand(
  paths: readonly string[],
  release: string | undefined = VIEWER_RELEASE,
): string {
  const viewer = release === undefined ? "" : `VANTAGE_VIEWER=${release} `;
  return `${viewer}uvx vantage-check ${paths.map(shellWord).join(" ")}`;
}

function respondingInstructions(
  targets: readonly DeliveryTarget[],
  batch: readonly ReviewComment[] = [],
): string[] {
  const single = targets.length === 1;
  const paths = targets.map((t) => t.path);
  // Two different reasons a thread can come back, and they need different
  // instructions. A "Follow-up" turn is a reviewer reaction that lands AFTER
  // the agent's last one — the same rule turnLabel uses to print that label, so
  // pointing the agent at it is guaranteed to find something. A comment
  // re-queued purely by an edit has no such turn: telling the agent to read the
  // reviewer's Follow-up sends it looking for text that is not there.
  const unrecordedRulings = batch.filter(isUnrecordedRulingThread);
  const trueFollowUps = batch.filter(
    (c) => !isUnrecordedRulingThread(c) && hasTrueFollowUp(c),
  );
  const editRequeued = batch.filter(
    (c) =>
      !isUnrecordedRulingThread(c) &&
      hasAgentReaction(c) &&
      !hasTrueFollowUp(c),
  );
  const returning = trueFollowUps.length + editRequeued.length;
  const plural = returning !== 1;
  const subject =
    returning === batch.length
      ? plural
        ? "These are follow-up rounds."
        : "This is a follow-up round."
      : `${returning} of these are follow-up round${plural ? "s" : ""}.`;
  const unrecordedNote =
    unrecordedRulings.length > 0
      ? [
          `> **Finish recording the ruling.**`,
          ...(unrecordedRulings.some(
            (c) => latestAgentReaction(c)?.outcome === "recorded",
          )
            ? [
                `> A thread above shows the original answer and an agent reply claiming \`recorded\`, while the document still shows the question open. Finish recording the ruling in the saved document (\`✅\` or compacted into the \`Decision Ledger\`), then deliver your response.`,
              ]
            : []),
          ...(unrecordedRulings.some(
            (c) => latestAgentReaction(c)?.outcome === "deferred",
          )
            ? [
                `> A thread above shows the original answer and a \`deferred\` reply stating an obstacle. Resolve the obstacle and finish recording the ruling in the saved document, then deliver your response.`,
              ]
            : []),
          "",
        ]
      : [];
  const followUpNote = [
    ...unrecordedNote,
    ...(returning
      ? [
          `> **${subject}**`,
          ...(trueFollowUps.length
            ? [
                `> A thread above that already shows an _Agent response_ followed by a **Follow-up** means your earlier answer did not satisfy the reviewer — address *that*, rather than restating what you already did.`,
              ]
            : []),
          ...(editRequeued.some((c) => !onlyAReplyEdited(c))
            ? [
                `> A thread marked ${COMMENT_EDITED_MARK} means the reviewer rewrote the request itself. Re-read the comment text as it now stands and answer that, rather than restating what you already did.`,
              ]
            : []),
          // Only when one is marked, so a payload without an edited follow-up
          // reads exactly as it always has.
          ...(editRequeued.some(hasEditedReply)
            ? [
                `> A follow-up marked ${REPLY_EDITED_MARK} was rewritten after you answered it. Re-read it as it now stands and answer that.`,
              ]
            : []),
          "",
        ]
      : []),
  ];
  // Same flattening scheme as the server-side review store: both separators
  // become "__". The filename is advisory (the consumer reads meaning only from
  // each line's own `path`), so a per-delivery suffix keeps two turns for the
  // same document from ever colliding on the committed name.
  const inboxDir = ".vantage/inbox";
  // The stem is unquoted in the command, so anything outside a plain file
  // name's characters becomes `_`: the name is advisory, and no path may run.
  const fileStem = single
    ? paths[0].replace(/[/\\]/g, "__").replace(/[^A-Za-z0-9._-]/g, "_")
    : MULTI_DOCUMENT_STEM;
  const exampleLines = targets.map(({ path, example }, i) => {
    const exampleId = example?.id.slice(0, 8) ?? "<short-id>";
    const exampleRound = example ? (example.reactions ?? []).length : 0;
    // JSON.stringify, so a quote or a newline in a path stays inside its
    // string: a raw newline would let a line reading `EOF` end the heredoc.
    const exampleVersion = example?.root_text_version
      ? `,"root_text_version":"${example.root_text_version}"`
      : "";
    return `{"path":${JSON.stringify(path)},"id":"${exampleId}","round":${exampleRound}${exampleVersion},"outcome":"recorded","summary":"Reworded the paragraph for clarity","nonce":"${exampleNonce(i)}"}`;
  });
  const fieldsPath = single ? paths[0] : "<the document's path>";
  return [
    "## Responding to Comments",
    "",
    ...followUpNote,
    ANSWER_PROCESSING_GUIDE,
    "",
    // The pointer to the checker rides here rather than in anyone's AGENTS.md:
    // this block is copied into the agent's context on every single review
    // turn, so it reaches whatever environment the agent has, needs no setup
    // from the user, and arrives at the one moment it is useful — just before
    // the work goes back (P3 of docs/reference/agent-cli.md).
    //
    // Exit 2 is named because the checker did run there: a configuration error,
    // or a refusal from a checker older than the repository's `target`
    // (docs/reference/checker-version-skew.md §5). An agent told only "fix what it
    // reports" would otherwise "fix" a refusal by editing `.vantage.toml`, and
    // this sentence is frozen into every viewer that ships it, so it is here
    // before any release relies on a refusal.
    `**Before delivering, check the ${single ? "document" : "documents"}.** From the root of this repository run \`${checkCommand(paths)}\` — no install, no server — and fix what it reports. A broken link or a diagram that does not parse is cheaper to find here than in the next review round. If the command cannot run, or exits 2 (a configuration error or a refusal), deliver anyway and leave \`.vantage.toml\` as it is — this is a quality gate, not a delivery dependency.`,
    "",
    "For future documents, `uvx vantage-check init` prints a reusable setup pointer to stdout without modifying repository files.",
    "",
    single
      ? "After addressing your comments: **save the document first**, then deliver your responses with a single command from the root of this document's repository:"
      : "After addressing your comments: **save the documents first**, then deliver your responses with a single command from the root of these documents' repository:",
    "",
    "```bash",
    `mkdir -p ${inboxDir} && f=${inboxDir}/${fileStem}.$RANDOM.jsonl && cat > "$f.writing" <<'EOF'`,
    ...exampleLines,
    "EOF",
    'mv "$f.writing" "$f"',
    "# Vantage consumes and deletes the file; its disappearance is the receipt.",
    'n=0; while [ -e "$f" ] && [ "$n" -lt 50 ]; do sleep 0.1; n=$((n + 1)); done',
    '[ -e "$f" ] && echo "queued: consumption is unconfirmed; check the server logs and inbox path" || echo "delivered: Vantage consumed $f"',
    "```",
    "",
    // The wait loop above turns the confusing signal into a printed one, and
    // this says the same thing in words for the agent that composed its own
    // delivery command instead of running this one. Both are needed: the file
    // vanishing looks exactly like a failed write, and an agent that reads it
    // that way either re-delivers (recording its answer twice) or reports a
    // delivery failure that never happened.
    "> **The file is meant to vanish.** Vantage consumes the delivery and deletes it, usually within a second of the rename — that disappearance *is* the receipt, which is what the wait loop above reports as `delivered:`. A later `cat` or `ls` of that path saying `No such file or directory` is therefore success, not a lost delivery: do not re-send it.",
    "",
    "One JSON object per line, one line per comment you acted on. The fields:",
    "",
    "```",
    `{"path":${JSON.stringify(fieldsPath)},"id":"<short-id>","round":<round>,"root_text_version":"<the root_text_version shown beside that id; omit when none>","outcome":"<optional: recorded | clarification | deferred>","summary":"<one sentence: what you changed>","nonce":"<fresh random string>"}`,
    "```",
    "",
    "The command writes to a `.writing` scratch name, then `mv`s it onto the `.jsonl` name. That rename is the completion signal: Vantage ignores every non-`.jsonl` name, so it never reads the file until the whole delivery is in place. **Do not write directly to the `.jsonl` name** (`cat > x.jsonl`) — that creates the file empty before the write lands, and Vantage can consume the empty file and drop your response. (If your shell has no `$RANDOM`, substitute any unique token for the suffix. Never append line-by-line.)",
    "",
    "Any .jsonl filename is accepted: `planning.<token>.jsonl` and document-named files work alike. Each line's `path` chooses the document; the filename never does. A `queued:` result means consumption is unconfirmed, not that Vantage is stopped. Keep the file and check the server logs and served checkout's inbox path; do not resend it under another name.",
    "",
    "### Delivery rules",
    "",
    "- **Save the document before delivering.** Vantage reads the document from disk at delivery time to record what changed; delivering first records a stale version.",
    "- **One line per comment you acted on.** Skip the rest — a line claiming work you did not do reads to the reviewer as an answered comment.",
    "- **Copy `id` and `round` from the heading of the comment you are answering** (they are shown there as `` `[id]` `` and `` `round:N` ``). The round says which turn you answered, so a follow-up the reviewer writes while you work is not mistaken for something your answer already covered.",
    '- **Optional `outcome` field (for planning questions):** `"recorded"` when the ruling is saved in the document, `"clarification"` when another human decision is needed (asking the narrower question in `summary`), or `"deferred"` when the ruling is not yet recorded (stating the obstacle in `summary`). Omit `outcome` for ordinary prose comments.',
    "- **Generate a fresh random nonce for every line**, and **do not re-deliver a line you have already delivered**. The nonce is how Vantage tells a new response from a redelivered one; a line with a reused nonce is silently dropped.",
    "- **A fresh `.jsonl` file per delivery.** The `$RANDOM` suffix ensures this; each file is consumed and deleted whole, so a new delivery never overwrites one still waiting.",
    "",
    "### How your summary is displayed",
    "",
    "The summary is rendered **inline in the document**, directly below the commented paragraph — the reviewer sees it right next to the original text and their comment. This means:",
    "- **Do NOT restate context.** The reviewer already sees the paragraph and their comment. Your summary should say *what you did*, not re-explain what the paragraph says.",
    "- **Keep it short.** One sentence is ideal. The summary shares a narrow column with the comment text and a before/after diff.",
    '- **Be specific about your action.** Good: "Split into two paragraphs and added the exception case." Bad: "The substrate is a typed-dataflow graph so I updated the text to reflect..."',
    "",
  ];
}

/**
 * Build a quoted/contextualized chunk for the clipboard prompt.  Uses the
 * comment's anchor.source_line when available, falling back to a text
 * search against `selected_text`/`fallback_text` for legacy comments.
 *
 * For a comment with a `question_id` (bound to a named directive), the ±2
 * current-line context is suppressed: the question may have moved, so the
 * current line may hold an entirely different block.  The original fallback
 * quote is kept, and a label names the bound question and the original line
 * instead.
 */
function quotedFor(
  c: ReviewComment,
  lineAt: LineLookup,
): { text: string; contextBlock: string } {
  const fallback = c.fallback_text || c.selected_text || "";
  const anchorLine = c.anchor?.source_line;
  if (c.question_id && anchorLine) {
    // Bound comment: suppress current-line context to avoid quoting an
    // unrelated block that replaced the original one at the old line.
    return {
      text: fallback,
      contextBlock: `Question: ${c.question_id}, originally at line ${anchorLine}`,
    };
  }
  if (anchorLine && lineAt(anchorLine) !== undefined) {
    const CONTEXT = 2;
    const lines: string[] = [];
    // Past the document's end a line reads `undefined`, so the quote stops at
    // the end of the text, as it always has.
    for (
      let n = Math.max(1, anchorLine - CONTEXT);
      n <= anchorLine + CONTEXT;
      n++
    ) {
      const text = lineAt(n);
      if (text === undefined) continue;
      const marker = n === anchorLine ? ">" : " ";
      lines.push(`${marker} ${String(n).padStart(4)} | ${text}`);
    }
    return { text: fallback, contextBlock: lines.join("\n") };
  }
  return { text: fallback, contextBlock: "" };
}

/**
 * The requests of a server-held editing session on comment `commentId` of the
 * document `target` names (`lib/commentSession.ts`). Each rejects with the
 * `axios` error on failure, whose `response.status` the session reads.
 */
export function sessionApiFor(
  target: ReviewTarget,
  commentId: string,
): SessionApi {
  const post = async (route: string, body: Record<string, unknown>) => {
    if (isStaticMode()) {
      throw new Error("this is a static export, with no server to save to");
    }
    const { data } = await axios.post<{
      session: SessionReply["session"];
      review: ReviewData | null;
    }>(
      `${target.base}/review/${route}`,
      { comment_id: commentId, ...body },
      { params: { path: target.path } },
    );
    return { session: data.session, review: data.review ?? null };
  };
  return {
    begin: (sessionId, shownVersion) =>
      post("begin-comment-session", {
        session_id: sessionId,
        shown_root_version: shownVersion,
      }),
    finish: (sessionId) =>
      post("finish-comment-session", { session_id: sessionId }),
    restore: async (sessionId) => {
      let reply!: SessionReply;
      // Restore changes root text (or deletes a new root). Adopt its echo
      // with the same file/repo/write-order guards as an ordinary box save.
      await boxWrite(target, async () => {
        reply = await post("restore-comment-session", {
          session_id: sessionId,
        });
        return { data: reply.review };
      });
      return reply;
    },
    readComment: async () => {
      const { data } = await axios.get<ReviewData | null>(
        `${target.base}/review`,
        { params: { path: target.path } },
      );
      return data?.comments?.find((c) => c.id === commentId) ?? null;
    },
    writeText: async (sessionId, text) => {
      const { data } = await axios.patch<ReviewData | null>(
        `${target.base}/review/comments/${encodeURIComponent(commentId)}`,
        { comment: text, session_id: sessionId },
        { params: { path: target.path } },
      );
      return data ?? null;
    },
    newId: newReviewId,
  };
}

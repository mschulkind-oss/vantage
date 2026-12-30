/**
 * The ownership map of the planning page (`docs/reference/planning-ownership.md`
 * §4, §5): for one reading of the reviews against one scan, which question each
 * comment belongs to, and for the comments that belong to none, why not.
 *
 * It is computed over **every** question of every scanned document — never a
 * filtered or listed subset — so a filter narrows what is shown and never
 * changes who owns a comment. Counts, badges, Copy answers and the unassigned
 * groups all read this one map. It is a pure function of the held scan and the
 * held reviews, memoised on their identity, so a card never rescans.
 *
 * Identity is a directive id that the scan assigns to exactly one question of
 * the document (`PlanningQuestion.id`; a repeated id is assigned to none). A
 * line, a quote or a likeness of words is never identity.
 */
import type { PlanningIndex, PlanningQuestion } from "vantage-md/planning";
import { isPendingForAgent } from "../stores/useReviewStore";
import type {
  CommentReaction,
  CommentSession,
  ReplyOutcome,
  ReviewComment,
} from "../types";
import type {
  EvidenceByPath,
  ReviewEvidence,
} from "../hooks/usePlanningReviews";

/** Where a comment sits against the scan. */
export type OwnershipKind =
  /** Its id names exactly one question of its document. */
  | "bound"
  /** It carries no question id (a legacy comment, an unproven bind). */
  | "unassigned"
  /**
   * It carries no id, and the server placed it on text outside every question
   * (`ownership: "unowned"`): a note on the document, not a lost answer.
   */
  | "note"
  /** Its id is declared more than once, so it names no single question. */
  | "ambiguous"
  /** Its id is in no directive and nowhere in the document. */
  | "removed"
  /** Its document was not scanned (or the id's fate cannot be read from it). */
  | "unknown"
  /** Its id is in the Decision Ledger's first column and in no directive. */
  | "compacted";

export interface CommentOwnership {
  path: string;
  comment: ReviewComment;
  kind: OwnershipKind;
  /** The question, for `bound`. */
  question?: PlanningQuestion;
  /** Why it is not bound, in plain words; absent for `bound`. */
  reason?: string;
  /**
   * For an unassigned legacy comment: the one question whose unit holds the
   * comment's block, when that block's hash is unique in the whole document
   * and the question's id is unique (`legacyBindCandidate`); or, for an
   * answer the server could not prove at create, the one question named by
   * the id it was filed under (`requested_question_id`). The only things that
   * may be bound automatically; never set for a comment that already names a
   * question.
   */
  candidate?: PlanningQuestion;
  /** The reading the classification rests on, when the map was keyed on one. */
  reading?: ReviewEvidence;
}

export interface OwnershipMap {
  /** Every comment of every scanned-or-held document, by comment id within path. */
  entries: readonly CommentOwnership[];
  /** The pending comments (isPendingForAgent) that are bound, by path. */
  boundPending: ReadonlyMap<string, readonly ReviewComment[]>;
  /** Every comment bound to a question, by `path\nid`. */
  boundBy: ReadonlyMap<string, readonly ReviewComment[]>;
  /**
   * The paths whose reviews and scan are not one reading (no evidence, the
   * document changed while read, or another version than the scan's): their
   * comments are Unknown, and their questions' lifecycle is Unknown. Those
   * comments are in no unresolved group: what is unread is not unowned.
   */
  unpaired: ReadonlySet<string>;
  /** The comments whose ownership is unresolved, pending ones only. */
  unresolved: Readonly<Record<UnresolvedKind, readonly CommentOwnership[]>>;
}

export type UnresolvedKind =
  "unassigned" | "note" | "ambiguous" | "removed" | "unknown" | "compacted";

const UNRESOLVED: readonly UnresolvedKind[] = [
  "unassigned",
  "note",
  "ambiguous",
  "removed",
  "unknown",
  "compacted",
];

/** Words for a group of unresolved comments. */
export const UNRESOLVED_TITLES: Readonly<Record<UnresolvedKind, string>> = {
  unassigned: "Unassigned",
  note: "Notes",
  ambiguous: "Ambiguous",
  removed: "Removed questions",
  unknown: "Unknown",
  compacted: "Compacted",
};

/** One comment, placed against its document's scan. */
export function classifyComment(
  path: string,
  comment: ReviewComment,
  document: PlanningIndex["documents"][number] | undefined,
  /** Why the reviews and the scan are not one reading, when they are not. */
  incoherent?: string,
): CommentOwnership {
  const id = comment.question_id;
  if (!id) {
    const requested = comment.requested_question_id;
    if (requested) {
      // The reader filed it under this id and the server could not prove it
      // then: the id is their choice, not a guess, so it is what the
      // automatic bind tries again — still proved by the server each time.
      const named = document?.questions.filter((q) => q.id === requested);
      const candidate =
        incoherent === undefined && named?.length === 1 ? named[0] : undefined;
      return {
        path,
        comment,
        kind: "unassigned",
        reason: `filed under ${requested}, which the server could not confirm then; it is tried again`,
        ...(candidate ? { candidate } : {}),
      };
    }
    const candidate =
      document === undefined || incoherent !== undefined
        ? undefined
        : legacyBindCandidate(comment, document);
    if (comment.ownership === "unowned" && candidate === undefined) {
      return {
        path,
        comment,
        kind: "note",
        reason: "on text outside every question",
      };
    }
    return {
      path,
      comment,
      kind: "unassigned",
      reason:
        comment.ownership_reason === "scanner_unavailable"
          ? "the checker is not installed on the server, so ownership is unknown"
          : comment.ownership_reason === "scan_refused"
            ? "the checker refused the scan (too many documents), so ownership is unknown"
            : comment.ownership_reason === "scanner_failed"
              ? "the checker failed on the server, so ownership is unknown"
              : comment.ownership_reason === "scan_raced"
                ? "the document changed while it was checked, so ownership is unknown"
                : "filed without a question id",
      ...(candidate ? { candidate } : {}),
    };
  }
  if (document === undefined) {
    return { path, comment, kind: "unknown", reason: "document not scanned" };
  }
  if (incoherent !== undefined) {
    return { path, comment, kind: "unknown", reason: incoherent };
  }
  const named = document.questions.filter((q) => q.id === id);
  if (named.length === 1) {
    // Only an id the server saw absent is compared by fingerprint: a question
    // edited in place keeps its comments, whatever its stored fingerprint.
    if (comment.question_absent) {
      const stored = comment.question_evidence?.unit_fingerprint;
      if (!stored || stored !== named[0].unitFingerprint) {
        return {
          path,
          comment,
          kind: "ambiguous",
          reason: `id ${id} was removed and now names a question whose text differs; attach it to a question`,
        };
      }
    }
    return { path, comment, kind: "bound", question: named[0] };
  }
  if (document.directiveIds.includes(id)) {
    const claims = document.directiveClaims?.[id];
    return {
      path,
      comment,
      kind: "ambiguous",
      reason: `id ${id} appears ${
        claims !== undefined ? `${claims} times` : "more than once"
      }`,
    };
  }
  if (document.ledgerIds.includes(id)) {
    return {
      path,
      comment,
      kind: "compacted",
      reason: `id ${id} is in the Decision Ledger and has no question left`,
    };
  }
  if (document.ids.includes(id)) {
    // Still written in the text, outside any question directive: a ruling
    // recorded elsewhere, which the scan does not parse. Not "removed".
    return {
      path,
      comment,
      kind: "unknown",
      reason: `id ${id} is written in the document but declares no question`,
    };
  }
  return {
    path,
    comment,
    kind: "removed",
    reason: `id ${id} is no longer in the document`,
  };
}

/**
 * The question a legacy comment (no `question_id`) can be bound to without a
 * guess: its anchor's block hash is one block of the whole document (not
 * repeated anywhere), that block lies in exactly one question's unit, and that
 * question's id is unique (`PlanningQuestion.id`, null for a repeated id).
 * Anything else, the usual case after an edit, is undecided and stays
 * Unassigned for a person to attach.
 */
export function legacyBindCandidate(
  comment: ReviewComment,
  document: PlanningIndex["documents"][number],
): PlanningQuestion | undefined {
  const hash = comment.anchor?.block_text_hash;
  if (!hash || !Object.hasOwn(document.blockLines, hash)) return undefined;
  const line = document.blockLines[hash];
  if (line === undefined || line <= 0) return undefined;
  const holding = document.questions.filter(
    (q) => q.unitLine <= line && line <= q.unitEndLine,
  );
  const only = holding.length === 1 ? holding[0] : undefined;
  return only?.id ? only : undefined;
}

/** Why `evidence` and the scan's `hash` are not one reading, or undefined. */
export function readingIncoherence(
  evidence: ReviewEvidence | undefined,
  hash: string | undefined,
): string | undefined {
  if (evidence === undefined) return "the reviews carry no reading evidence";
  if (evidence.sample_changed) {
    return "the document changed while its reviews were read";
  }
  if (hash !== undefined && evidence.content_hash !== hash) {
    return "the reviews were read against another version of the document";
  }
  return undefined;
}

/** What keys an ownership map besides the scan and the reviews. */
export interface OwnershipPairing {
  /** The reading each path's reviews came with. */
  evidence: EvidenceByPath;
  /** The content hash of each scanned document (`usePlanningStore` hashes). */
  hashes: Readonly<Record<string, string>>;
}

const memo = new WeakMap<
  object,
  WeakMap<object, WeakMap<object, WeakMap<object, OwnershipMap>>>
>();
const UNPAIRED: object = {};

/**
 * The map for one scan and one set of held reviews. Memoised on the identity
 * of both, so the push-sequence cache that replaces `byPath` on a change is
 * the only thing that recomputes it.
 */
export function ownershipMap(
  index: PlanningIndex,
  byPath: Readonly<Record<string, readonly ReviewComment[]>>,
  pairing?: OwnershipPairing,
): OwnershipMap {
  let byReviews = memo.get(index);
  if (byReviews === undefined) {
    byReviews = new WeakMap();
    memo.set(index, byReviews);
  }
  let byEvidence = byReviews.get(byPath);
  if (byEvidence === undefined) {
    byEvidence = new WeakMap();
    byReviews.set(byPath, byEvidence);
  }
  const evidenceKey = pairing?.evidence ?? UNPAIRED;
  let byHashes = byEvidence.get(evidenceKey);
  if (byHashes === undefined) {
    byHashes = new WeakMap();
    byEvidence.set(evidenceKey, byHashes);
  }
  const hashesKey = pairing?.hashes ?? UNPAIRED;
  const held = byHashes.get(hashesKey);
  if (held !== undefined) return held;
  const documents = new Map(index.documents.map((d) => [d.path, d]));
  const entries: CommentOwnership[] = [];
  const boundPending = new Map<string, ReviewComment[]>();
  const boundBy = new Map<string, ReviewComment[]>();
  const unpaired = new Set<string>();
  const unresolved: Record<UnresolvedKind, CommentOwnership[]> = {
    unassigned: [],
    note: [],
    ambiguous: [],
    removed: [],
    unknown: [],
    compacted: [],
  };
  for (const path of Object.keys(byPath).sort()) {
    const incoherent =
      pairing === undefined
        ? undefined
        : (readingIncoherence(pairing.evidence[path], pairing.hashes[path]) ??
          undefined);
    // A document with no comments and no evidence has no review file: there
    // is nothing to pair with its scan.
    if (
      incoherent !== undefined &&
      !(byPath[path].length === 0 && !pairing?.evidence[path])
    ) {
      unpaired.add(path);
    }
    for (const comment of byPath[path]) {
      const entry = classifyComment(
        path,
        comment,
        documents.get(path),
        incoherent,
      );
      if (pairing?.evidence[path]) entry.reading = pairing.evidence[path];
      entries.push(entry);
      if (entry.kind === "bound" && comment.question_id) {
        const key = `${path}\n${comment.question_id}`;
        const list = boundBy.get(key);
        if (list === undefined) boundBy.set(key, [comment]);
        else list.push(comment);
      }
      if (!isPendingForAgent(comment)) continue;
      // A document held as an older reading says nothing yet about who owns
      // its comments: their ids have not changed, and the next read of the
      // pair replaces this one. Listing them as without a question made every
      // answer on a document an agent had just edited look lost.
      if (unpaired.has(path)) continue;
      if (entry.kind === "bound") {
        const list = boundPending.get(path);
        if (list === undefined) boundPending.set(path, [comment]);
        else list.push(comment);
      } else {
        unresolved[entry.kind].push(entry);
      }
    }
  }
  const built: OwnershipMap = {
    entries,
    boundPending,
    boundBy,
    unpaired,
    unresolved,
  };
  byHashes.set(hashesKey, built);
  return built;
}

/** How many pending comments have unresolved ownership, across all groups. */
export function unresolvedCount(map: OwnershipMap): number {
  return UNRESOLVED.reduce((n, k) => n + map.unresolved[k].length, 0);
}

/** A question's factual lifecycle label (§5). */
export type Lifecycle =
  | "Open"
  | "Response saved, waiting for agent"
  | "Agent replied — document still open"
  | "Waiting on the agent"
  | "Agent replied, question still open"
  | "Restored — agent replied to discarded wording"
  | "Restored — reply coverage unknown"
  | "Ruling recorded"
  | "Compacted"
  | "Question removed from document";

/**
 * A fact about a question's document that stops the page from reading the
 * question as the checker would (`docs/reference/planning-ownership.md`
 * §5, §8): the browser's scan refused the repository, skipped the document
 * as too large, or could not read it; or the card's id is declared more than
 * once, or written in the text outside any directive. Not a freshness state:
 * it stays until a person changes the document or the server.
 */
export type DocumentCondition =
  | "Not checked — scan refused"
  | "Not checked — too large to scan"
  | "Not checked — scan failed"
  | "Id appears more than once"
  | "Id outside a directive";

/**
 * What a card's band says: the question's lifecycle, its document's
 * condition, or _Checking_ while its reviews have no reading to show yet (a
 * first read still under way). Never _Unknown_.
 */
export type CardStatus = Lifecycle | DocumentCondition | "Checking";

/**
 * The label for `question` from its bound comments and the scan. "Compacted"
 * and "Question removed from document" are about ids the scan no longer
 * holds, so `lifecycleFor` says them, not this, which is for a question that
 * is still here.
 */
/**
 * Whether `commentId` was restored by a closed editing session whose latest
 * closed outcome for that comment is `"restored"`.
 */
export function isRestoredComment(
  commentId: string,
  sessions: readonly CommentSession[] | undefined,
): boolean {
  if (!sessions || sessions.length === 0) return false;
  for (let i = sessions.length - 1; i >= 0; i--) {
    const s = sessions[i];
    if (s.comment_id === commentId && s.state === "closed") {
      return s.outcome === "restored";
    }
  }
  return false;
}

export type CommentReplyState =
  | { kind: "resolved" }
  | { kind: "pending" }
  | {
      kind: "replied";
      reaction: CommentReaction;
      outcome: ReplyOutcome | undefined;
    };

/**
 * Pure round-aware reply-outcome state for one comment:
 * - Only the latest non-`noted` agent reaction for the current round governs.
 * - A newer reviewer edit or follow-up (`needs_clarification` / `answers_round`)
 *   remains `pending`.
 * - `reply_coverage` with `covers === "other"` never settles or governs newer
 *   wording regardless of outcome.
 * - `covers === "unknown"` still applies an explicit `outcome` for its round
 *   (preserving the "coverage unknown" cue elsewhere), while an absent-outcome
 *   `unknown` reply remains `pending`.
 */
export function commentReplyState(comment: ReviewComment): CommentReplyState {
  if (comment.resolved) return { kind: "resolved" };
  const reactions = comment.reactions ?? [];
  const lastReaction = reactions[reactions.length - 1];
  if (
    lastReaction &&
    lastReaction.actor === "agent" &&
    lastReaction.answers_round != null
  ) {
    const round = lastReaction.answers_round;
    if (
      reactions.some(
        (r, idx) =>
          idx >= round &&
          r.actor === "reviewer" &&
          r.kind === "needs_clarification",
      )
    ) {
      return { kind: "pending" };
    }
  }
  let i = reactions.length - 1;
  while (i >= 0 && reactions[i].kind === "noted") i--;
  const last = i >= 0 ? reactions[i] : undefined;
  const answered =
    !!last &&
    last.actor === "agent" &&
    (last.kind === "addressed" || last.kind === "wont_fix");
  if (!answered) return { kind: "pending" };

  let lastEdit = comment.edited_at ?? 0;
  for (const r of reactions) {
    if (r.actor === "reviewer" && (r.edited_at ?? 0) > lastEdit) {
      lastEdit = r.edited_at!;
    }
  }
  if (lastEdit > last.timestamp) return { kind: "pending" };

  const coverage = (comment.reply_coverage ?? []).find(
    (entry) => entry.reaction_index === i,
  )?.covers;
  if (coverage === "other") return { kind: "pending" };
  if (coverage === "unknown" && last.outcome === undefined) {
    return { kind: "pending" };
  }
  return { kind: "replied", reaction: last, outcome: last.outcome };
}

export function lifecycleOf(
  question: PlanningQuestion,
  bound: readonly ReviewComment[],
  sessions?: readonly CommentSession[],
): Lifecycle {
  if (question.state === "answered") return "Ruling recorded";
  if (sessions && sessions.length > 0) {
    for (const c of bound) {
      if (c.resolved || !isRestoredComment(c.id, sessions)) continue;
      const reactions = c.reactions ?? [];
      let lastAgentIdx = -1;
      for (let i = reactions.length - 1; i >= 0; i--) {
        const r = reactions[i];
        if (
          r.actor === "agent" &&
          (r.kind === "addressed" || r.kind === "wont_fix")
        ) {
          lastAgentIdx = i;
          break;
        }
      }
      if (lastAgentIdx >= 0) {
        const covers = (c.reply_coverage ?? []).find(
          (entry) => entry.reaction_index === lastAgentIdx,
        )?.covers;
        if (covers === "other") {
          return "Restored — agent replied to discarded wording";
        }
        if (covers === undefined || covers === "unknown") {
          return "Restored — reply coverage unknown";
        }
      }
    }
  }
  const states = bound.map(commentReplyState);
  if (states.some((s) => s.kind === "pending")) {
    return "Response saved, waiting for agent";
  }
  if (
    states.some((s) => s.kind === "replied" && s.outcome === "clarification")
  ) {
    return "Agent replied, question still open";
  }
  if (states.some((s) => s.kind === "replied" && s.outcome === "recorded")) {
    return "Agent replied — document still open";
  }
  if (states.some((s) => s.kind === "replied" && s.outcome === "deferred")) {
    return "Waiting on the agent";
  }
  if (states.some((s) => s.kind === "replied")) {
    return "Agent replied, question still open";
  }
  return "Open";
}

/**
 * The pending comments whose ownership is unresolved and that Copy answers
 * does not carry: the ownership map's unresolved groups, less the comments the
 * answers already placed (`placed`: ids of the comments in Copy answers). A
 * comment is therefore in Copy answers or in a group here, never both.
 */
export function unresolvedGroups(
  map: OwnershipMap,
  placed: ReadonlySet<string>,
): Readonly<Record<UnresolvedKind, readonly CommentOwnership[]>> {
  const out = {} as Record<UnresolvedKind, readonly CommentOwnership[]>;
  for (const kind of UNRESOLVED) {
    out[kind] = map.unresolved[kind].filter((e) => !placed.has(e.comment.id));
  }
  return out;
}

/**
 * The text of Copy unassigned requests: each comment with the original quote
 * it was filed on (never rewritten), its document and why it has no question.
 * Separate from Copy answers by design: these are not answers to a question.
 */
export function unassignedRequestsText(
  groups: Readonly<Record<UnresolvedKind, readonly CommentOwnership[]>>,
): string | null {
  const blocks: string[] = [];
  for (const kind of UNRESOLVED) {
    for (const { path, comment, reason } of groups[kind]) {
      const quote = (comment.fallback_text ?? "").trim();
      blocks.push(
        [
          `## ${UNRESOLVED_TITLES[kind]}: ${path}`,
          reason ? `(${reason})` : "",
          kind === "compacted"
            ? "This ID is already recorded in the Decision Ledger. Check the saved ruling against this comment: if it satisfies the comment, acknowledge the existing comment; otherwise report the remaining work. Do not treat the ledger ID as a new unanswered question or re-ask the recorded decision. The ledger entry does not prove a reply was delivered."
            : "",
          quote ? `> ${quote.replace(/\n/g, "\n> ")}` : "",
          `comment_id: ${comment.id}`,
          comment.comment,
        ]
          .filter((l) => l !== "")
          .join("\n"),
      );
    }
  }
  if (blocks.length === 0) return null;
  return `Unassigned requests (not answers to any question):\n\n${blocks.join("\n\n")}`;
}

/**
 * The text a comment filed on `question` quotes as its evidence: the start of
 * the unit as the rendered page reads it (`unitText`, the scanner's), with
 * whitespace collapsed. The server checks it is contained in that same unit.
 */
export function questionQuote(question: PlanningQuestion): string {
  const text = question.unitText.replace(/\s+/g, " ").trim();
  return Array.from(text).slice(0, 200).join("");
}

/**
 * The status a card draws for `painted`, read from the **live** scan: the
 * card's id looked up in the document `index` holds now (the same scan `map`
 * was made from), never the question as the card was painted, so a ruling, a
 * removal or a compaction made elsewhere shows at once. `null` for a question
 * with no id, which owns no comments.
 *
 * What the scan alone says — a document it did not check, an id declared
 * twice or written outside a directive, compacted, removed — is said whatever
 * the reviews. A question still here needs its reviews read as one reading
 * with the scan; until they are (`reviewsRead` false, or the path unpaired)
 * it is _Checking_, never _Open_.
 */
export function lifecycleFor(
  map: OwnershipMap,
  index: PlanningIndex | null,
  painted: PlanningQuestion,
  reviewsRead: boolean,
  sessions?: readonly CommentSession[],
): CardStatus | null {
  const id = painted.id;
  if (!id) return null;
  if (index === null) return "Checking";
  const document = index.documents.find((d) => d.path === painted.path);
  if (document === undefined) {
    if (index.refused) return "Not checked — scan refused";
    if (index.skipped.some((s) => s.path === painted.path)) {
      return "Not checked — too large to scan";
    }
    if (index.unreadable.some((u) => u.path === painted.path)) {
      return "Not checked — scan failed";
    }
    // Gone from the project, or no longer a planning document: the question
    // is not there to read.
    return "Question removed from document";
  }
  const named = document.questions.filter((q) => q.id === id);
  if (named.length === 1) {
    if (!reviewsRead || map.unpaired.has(painted.path)) return "Checking";
    return lifecycleOf(
      named[0],
      map.boundBy.get(`${painted.path}\n${id}`) ?? [],
      sessions,
    );
  }
  if (document.directiveIds.includes(id)) return "Id appears more than once";
  if (document.ledgerIds.includes(id)) return "Compacted";
  if (document.ids.includes(id)) return "Id outside a directive";
  return "Question removed from document";
}

/**
 * Whether `painted` is a unit that carries a repeated directive id in the live
 * scan: either `painted` was painted with a unique `id` that is now claimed
 * more than once in `document.directiveClaims`, or `painted` was painted with
 * `id: null` and its live unit in the scan carries `duplicateId: true`.
 */
export function carriesDuplicateId(
  index: PlanningIndex | null,
  painted: PlanningQuestion,
): boolean {
  const document = index?.documents.find((d) => d.path === painted.path);
  if (document === undefined) return false;
  if (painted.id !== null) {
    return document.directiveClaims?.[painted.id] !== undefined;
  }
  const live =
    document.questions.find(
      (q) =>
        q.unitLine === painted.unitLine &&
        q.unitEndLine === painted.unitEndLine,
    ) ??
    (painted.unitFingerprint !== ""
      ? document.questions.find(
          (q) => q.unitFingerprint === painted.unitFingerprint,
        )
      : undefined);
  return live?.duplicateId === true;
}

/**
 * Canonicalization + hashing for review-mode block anchors.
 *
 * The same algorithm runs server-side in `vantage/services/review_anchor.py`.
 * Both sides MUST produce byte-identical output, otherwise the per-block
 * hash check (used to detect drift between the captured block and the
 * currently-rendered block) will spuriously fail.
 *
 * Canonical form: lowercase the text, collapse runs of whitespace to a
 * single space, and trim.  This matches what the agent's edits look like
 * after re-rendering: minor whitespace shuffling shouldn't invalidate an
 * anchor, but a substantive content change should.
 *
 * Hash: FNV-1a 32-bit, hex-encoded.  Sync, no Web Crypto, fits the
 * synchronous render pass.  Collisions are vanishingly rare for our
 * purpose (uniqueness within a single document, ~hundreds of blocks).
 */

import type { CommentAnchor } from "../types";

/**
 * Review UI injected into the prose container, as one selector.
 *
 * Every text-reading helper here excludes it: a block's hash must describe the
 * *document*, not the affordances review mode hangs off it. jsdom has no
 * `innerText`, so `blockVisibleText` falls back to `textContent` and an
 * unstripped injected node changes the hash of its block — which reads
 * downstream as "the document changed under this comment". Add a new kind of
 * injected element without adding it here and every anchor on its block
 * silently drifts.
 *
 * A planning badge is the sharpest case of that rule
 * (`docs/reference/planning-index.md` §5.3): its text is its target's live state, so
 * a count changing in another document would move every anchor on a roadmap
 * line that links to it.
 *
 * A planning card's cut (`CARD_CUT_ATTR` in `planningCardParts.ts`) holds Show
 * full question inside the rendered question, beside the block it folds, so it
 * is listed like the rest: a card's answer must hash its question as its
 * document does.
 *
 * The collapse caret is listed even though it carries no text of its own — its
 * glyph is drawn by CSS `content`, precisely so a heading's hash cannot depend on
 * whether the toggle JS ran — because "injected UI is not document" is the rule,
 * and a caret that later gained a visible label should not have to rediscover it.
 */
/**
 * Max ±`source_line` distance at which two anchors are still "the same block".
 *
 * Lives here, not in a hook, because two surfaces ask the question and they must
 * not answer it differently. `useReviewHighlights` walks this radius to re-anchor
 * a comment whose block moved (`findHashNeighbor`), and
 * `useOpenQuestionButtons` needs the same tolerance to decide whether a leaning
 * has already been taken. While the hook used exact line equality and the
 * highlighter used this walk, inserting a line above an `oq` block rendered the
 * "Leaning taken" chip *and* a live "Take this leaning" button on the same
 * paragraph — one surface saying the comment was still attached, the other
 * saying it had never existed.
 */
export const NEIGHBOR_RADIUS = 10;

export const REVIEW_UI_SELECTOR =
  "[data-review-inline-comment], .review-revision-badge, .review-addressed-badge, [data-vantage-oq-button], [data-vantage-collapse-caret], [data-vantage-planning-badge], [data-planning-card-cut]";

/**
 * Tags a comment may anchor to, as a selector that also requires
 * `data-source-line`. The container-only tags `rehypeSourceLines` stamps
 * (`ul`, `ol`, `tr`, `div`, `hr`) are deliberately absent: "an item in a list"
 * anchors on the `<li>`, not on the `<ul>` holding it. `useReviewHighlights`
 * indexes blocks with this selector, so anything resolving an anchor must use
 * the same one or it will name a block the highlighter never looks at.
 *
 * `td`/`th` are here and `tr` is not, for the same reason: a reviewer points at
 * one cell, never at "the row". Cells are the one anchorable kind that does not
 * own a unique `data-source-line` — every cell in a row carries the row's line —
 * so a line can name several blocks and the tie is broken by hash. They are also
 * the one kind that cannot hold the comment card that answers them; see
 * {@link commentCardHost}.
 */
export const ANCHORABLE_BLOCK_SELECTOR =
  "p[data-source-line], h1[data-source-line], h2[data-source-line], h3[data-source-line], h4[data-source-line], h5[data-source-line], h6[data-source-line], li[data-source-line], blockquote[data-source-line], pre[data-source-line], table[data-source-line], td[data-source-line], th[data-source-line]";

/**
 * The element a comment card for `block` is inserted after.
 *
 * For everything but a table cell that is `block` itself. A card placed after a
 * `<td>` would be a `<div>` between two cells of a `<tr>`, which HTML parsing
 * rules hoist straight out of the table — the card renders *above* the table,
 * detached from the row it belongs to, and the table's own layout shifts. So a
 * cell's card goes after the whole table instead: the nearest legal position
 * that still reads as "about this table".
 */
export function commentCardHost(block: HTMLElement): HTMLElement {
  if (!block.matches("td, th")) return block;
  return block.closest("table") ?? block;
}

const lineOf = (el: Element): number =>
  Number.parseInt(el.getAttribute("data-source-line") ?? "", 10);

export function stripBlockText(input: string): string {
  return input.replace(/\s+/gu, " ").trim().toLowerCase();
}

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** FNV-1a 32-bit hash of a string, returned as 8-char lowercase hex. */
export function fnv1a(input: string): string {
  let hash = FNV_OFFSET;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i) & 0xff;
    // The standard 32-bit multiply, kept inside JS's safe integer range
    // by Math.imul (which performs C-style 32-bit signed multiplication).
    hash = Math.imul(hash, FNV_PRIME);
  }
  // Convert to unsigned 32-bit, then 8-char hex.
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** Canonicalize then hash — what gets stored in CommentAnchor.block_text_hash. */
export function hashBlockText(input: string): string {
  return fnv1a(stripBlockText(input));
}

/**
 * Visible text of a block element, normalized for hashing.  Uses
 * innerText (which respects block structure / whitespace collapsing the
 * way the user sees it) and strips review-injected UI text (revision
 * badges, inline comment blocks) before canonicalization.
 */
export function blockVisibleText(block: HTMLElement): string {
  // Clone so we can strip review UI without mutating the live DOM.
  const clone = block.cloneNode(true) as HTMLElement;
  for (const el of clone.querySelectorAll(REVIEW_UI_SELECTOR)) {
    el.remove();
  }
  return clone.innerText || clone.textContent || "";
}

/**
 * The block a review comment would anchor to for `scope` — `scope` itself when
 * it is anchorable, otherwise the anchorable block inside it.
 *
 * The tie-break is load-bearing, not cosmetic. `useReviewHighlights` indexes
 * blocks by source line into a Map with last-write-wins in document order, and
 * a block that contains another (a `blockquote` and its first `<p>`, an `<li>`
 * and its first `<p>`) gives both the SAME `data-source-line` — so the block it
 * resolves for that line is the LAST candidate in document order, the inner
 * one. Anchoring on any other candidate stores a hash of different text than
 * the highlighter will compute, and the comment renders outdated (and trips
 * `commentsDrifted`) the instant it is created.
 */
export function anchorBlockWithin(scope: HTMLElement): HTMLElement | null {
  const candidates: HTMLElement[] = [];
  if (scope.matches(ANCHORABLE_BLOCK_SELECTOR)) candidates.push(scope);
  candidates.push(
    ...scope.querySelectorAll<HTMLElement>(ANCHORABLE_BLOCK_SELECTOR),
  );
  const withLine = candidates.filter((el) => Number.isFinite(lineOf(el)));
  if (withLine.length === 0) return null;
  const firstLine = Math.min(...withLine.map(lineOf));
  const atFirstLine = withLine.filter((el) => lineOf(el) === firstLine);
  return atFirstLine[atFirstLine.length - 1];
}

/**
 * Every anchorable block under a root, by source line and by hash.
 *
 * Built once per pass and read many times: the highlighter resolves each
 * comment against it, and the planning page asks it whether a comment lands
 * inside one question's card. Both must resolve an anchor to the same block, so
 * both build the index here rather than each keeping a loop of its own.
 */
export interface BlockIndex {
  /** Every block at a source line, in document order. */
  byLine: Map<number, HTMLElement[]>;
  /** Every block with a hash, in document order. */
  byHash: Map<string, HTMLElement[]>;
}

/**
 * Index every anchorable block under `root`, stamping each with the
 * `data-block-hash` that `blockAtLine` compares against. Skips the container
 * tags no comment anchors on (`ANCHORABLE_BLOCK_SELECTOR`).
 */
export function indexBlocks(root: HTMLElement): BlockIndex {
  const byLine = new Map<number, HTMLElement[]>();
  const byHash = new Map<string, HTMLElement[]>();
  for (const block of root.querySelectorAll<HTMLElement>(
    ANCHORABLE_BLOCK_SELECTOR,
  )) {
    const line = lineOf(block);
    if (!Number.isFinite(line)) continue;
    const hash = hashBlockText(blockVisibleText(block));
    block.setAttribute("data-block-hash", hash);
    const atLine = byLine.get(line) ?? [];
    atLine.push(block);
    byLine.set(line, atLine);
    const withHash = byHash.get(hash) ?? [];
    withHash.push(block);
    byHash.set(hash, withHash);
  }
  return { byLine, byHash };
}

/**
 * The block at `line` an anchor carrying `hash` means.
 *
 * A source line used to name at most one anchorable block, so the index could be
 * a plain line→block map and the tie between a container and its first child (a
 * `blockquote` and its `<p>`, an `<li>` and its `<p>` — both stamped with the
 * same line) was settled by last-write-wins in document order, the inner one.
 * Table cells broke that: every cell in a row carries the *row's* line, and they
 * are siblings rather than nested, so document order alone picks the last cell in
 * the row and there is no sense in which that is "the" block for the line.
 *
 * So the hash decides first and document order only breaks what the hash cannot.
 * The fallback is still the last candidate, which keeps the container/child
 * tie-break exactly as it was — and as `anchorBlockWithin` documents and relies
 * on when it captures an anchor.
 *
 * Residual, in two parts, both from the same root — a cell's line does not
 * identify it, so when the hash cannot either, nothing can:
 *
 * - Two cells in one row holding the *same* text are indistinguishable, and a
 *   comment on the first renders on the last. They read identically, so the
 *   misplacement is invisible in every way but position.
 *  - Once a commented cell is *rewritten*, its hash is gone from the row;
 *   `resolveCommentBlock` then discards this function's hash-mismatched
 *   fallback, so the comment is shown outdated and no cell is tinted.
 *
 * Closing either means putting a column index in the anchor — a schema change
 * shared with the Go side and the stored comments, for a cosmetic gain.
 */
export function blockAtLine(
  index: BlockIndex,
  line: number,
  hash: string,
): HTMLElement | null {
  const candidates = index.byLine.get(line);
  if (!candidates || candidates.length === 0) return null;
  for (const candidate of candidates) {
    if (candidate.getAttribute("data-block-hash") === hash) return candidate;
  }
  return candidates[candidates.length - 1];
}

/** Walk neighbors by source line, find one whose hash matches. */
export function findHashNeighbor(
  index: BlockIndex,
  targetHash: string,
  centerLine: number,
  radius: number,
): HTMLElement | null {
  const candidates = index.byHash.get(targetHash);
  if (!candidates) return null;
  let best: HTMLElement | null = null;
  const lines = new Set<number>();
  for (const cand of candidates) {
    const lineAttr = cand.getAttribute("data-source-line");
    if (!lineAttr) continue;
    const line = Number.parseInt(lineAttr, 10);
    if (!Number.isFinite(line)) continue;
    if (Math.abs(line - centerLine) > radius) continue;
    lines.add(line);
    best = cand;
  }
  // Blocks sharing a line (a container and its first child) are one place.
  return lines.size === 1 ? best : null;
}

/**
 * Whether blocks at more than one source line carry `hash`. Blocks sharing a
 * line — a container and its first child, cells of one row — are one place, so
 * a `<li>` and its only `<p>` do not make their own text ambiguous.
 */
function hashOccursAtSeveralLines(index: BlockIndex, hash: string): boolean {
  const lines = new Set<number>();
  for (const block of index.byHash.get(hash) ?? []) lines.add(lineOf(block));
  return lines.size > 1;
}

/**
 * The block an anchor resolves to, as the highlighter resolves it: the block
 * at its line when the hash agrees, else the one block with its hash within
 * `NEIGHBOR_RADIUS` lines — and only when that hash occurs once in the whole
 * document. A hash that occurs elsewhere too is no proof of the block at the
 * old line: an identical block may have taken the place of the commented one,
 * so the anchor is ambiguous. `null` without an anchor, on a mismatch, or when
 * the match is ambiguous; never a block whose hash differs.
 *
 * A comment bound to a question (`question_id`) does not rely on this: the
 * ownership layer gives it to that question alone (`commentsOnQuestions`).
 *
 * Shared by the two passes that ask which Open Question a comment is on — the
 * in-page row and the planning card — and by the highlighter, so they place a
 * comment alike.
 */
export function resolveCommentBlock(
  index: BlockIndex,
  anchor: CommentAnchor | null | undefined,
): HTMLElement | null {
  if (!anchor) return null;
  if (hashOccursAtSeveralLines(index, anchor.block_text_hash)) return null;
  const atLine = blockAtLine(index, anchor.source_line, anchor.block_text_hash);
  if (atLine?.getAttribute("data-block-hash") === anchor.block_text_hash) {
    return atLine;
  }
  return findHashNeighbor(
    index,
    anchor.block_text_hash,
    anchor.source_line,
    NEIGHBOR_RADIUS,
  );
}

/**
 * The whole-block anchor for `block`, identical in shape to what a click on it
 * in review mode produces — `MarkdownViewer`'s `buildCapturedSelection` with no
 * selection: offset 0, length 0, and the canonicalized block text as the
 * comment's `fallback_text`.
 */
export function buildWholeBlockAnchor(
  block: HTMLElement,
): { anchor: CommentAnchor; fallbackText: string } | null {
  const line = lineOf(block);
  if (!Number.isFinite(line)) return null;
  const text = blockVisibleText(block);
  return {
    anchor: {
      source_line: line,
      block_text_hash: hashBlockText(text),
      selection_offset: 0,
      selection_length: 0,
    },
    fallbackText: stripBlockText(text),
  };
}

/**
 * Walk the text nodes inside `block` and find the [start, end) character
 * range — within stripBlockText-canonicalized space — that corresponds
 * to the substring of length `length` starting at `offset`.  Returns a
 * DOM Range, or null if the offset/length is out of bounds.
 *
 * "Canonicalized space" means: lowercase, whitespace collapsed.  We map
 * canonical positions back to raw text-node positions on the fly.
 */
export function rangeFromCanonicalOffsets(
  block: HTMLElement,
  offset: number,
  length: number,
): Range | null {
  if (length <= 0) return null;
  const target = offset + length;

  // Build a map: canonicalIndex -> { node, rawIndex }
  type Entry = { node: Text; rawIdx: number };
  const map: Entry[] = [];
  let inSpace = true; // leading whitespace collapses away (matches trim())
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = (node as Text).parentElement;
      if (parent?.closest(REVIEW_UI_SELECTOR)) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let n: Node | null;
  while ((n = walker.nextNode())) {
    const text = (n as Text).data;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (/\s/u.test(ch)) {
        if (!inSpace && map.length > 0) {
          map.push({ node: n as Text, rawIdx: i });
          inSpace = true;
        }
      } else {
        map.push({ node: n as Text, rawIdx: i });
        inSpace = false;
      }
    }
  }
  // Trim trailing space from the canonical map (matches String.trim()).
  while (map.length > 0) {
    const last = map[map.length - 1];
    const ch = last.node.data[last.rawIdx];
    if (/\s/u.test(ch)) map.pop();
    else break;
  }

  if (offset >= map.length || target > map.length) return null;
  const startEntry = map[offset];
  const endEntry = map[target - 1];
  const range = document.createRange();
  range.setStart(startEntry.node, startEntry.rawIdx);
  range.setEnd(endEntry.node, endEntry.rawIdx + 1);
  return range;
}

/**
 * Whether `textNode` lies at or after the DOM boundary `(container, offset)`
 * when `container` is not a Text node (e.g. an Element boundary from
 * triple-click or inline-formatting selection).
 */
function isNodeAtOrAfterBoundary(
  textNode: Text,
  container: Node,
  offset: number,
): boolean {
  if (offset < container.childNodes.length) {
    const target = container.childNodes[offset];
    if (textNode === target) return true;
    const pos = target.compareDocumentPosition(textNode);
    return Boolean(
      pos &
      (Node.DOCUMENT_POSITION_CONTAINED_BY | Node.DOCUMENT_POSITION_FOLLOWING),
    );
  }
  const pos = container.compareDocumentPosition(textNode);
  return (
    Boolean(pos & Node.DOCUMENT_POSITION_FOLLOWING) &&
    !(pos & Node.DOCUMENT_POSITION_CONTAINED_BY)
  );
}

/**
 * Compute a canonical-space offset/length describing the user's selection
 * within the given block.  Returns null if the selection's start isn't
 * inside the block.
 */
export function canonicalOffsetsFromRange(
  block: HTMLElement,
  range: Range,
): { offset: number; length: number } | null {
  if (!block.contains(range.startContainer)) return null;
  const startEl =
    range.startContainer instanceof Element
      ? range.startContainer
      : range.startContainer.parentElement;
  if (startEl?.closest(REVIEW_UI_SELECTOR)) return null;

  const startIsText = range.startContainer.nodeType === Node.TEXT_NODE;
  const endIsText = range.endContainer.nodeType === Node.TEXT_NODE;

  const map: { node: Text; rawIdx: number }[] = [];
  let inSpace = true;
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = (node as Text).parentElement;
      if (parent?.closest(REVIEW_UI_SELECTOR)) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let startCanonical = -1;
  let endCanonical = -1;
  let n: Node | null;
  while ((n = walker.nextNode())) {
    const textNode = n as Text;
    const text = textNode.data;
    if (
      !startIsText &&
      startCanonical < 0 &&
      isNodeAtOrAfterBoundary(textNode, range.startContainer, range.startOffset)
    ) {
      startCanonical = map.length;
    }
    if (
      !endIsText &&
      endCanonical < 0 &&
      isNodeAtOrAfterBoundary(textNode, range.endContainer, range.endOffset)
    ) {
      endCanonical = map.length;
    }
    for (let i = 0; i < text.length; i++) {
      if (
        startIsText &&
        n === range.startContainer &&
        i === range.startOffset
      ) {
        startCanonical = map.length;
      }
      if (endIsText && n === range.endContainer && i === range.endOffset) {
        endCanonical = map.length;
      }
      const ch = text[i];
      if (/\s/u.test(ch)) {
        if (!inSpace && map.length > 0) {
          map.push({ node: textNode, rawIdx: i });
          inSpace = true;
        }
      } else {
        map.push({ node: textNode, rawIdx: i });
        inSpace = false;
      }
    }
    if (
      startIsText &&
      n === range.startContainer &&
      range.startOffset === text.length
    ) {
      startCanonical = map.length;
    }
    if (
      endIsText &&
      n === range.endContainer &&
      range.endOffset === text.length
    ) {
      endCanonical = map.length;
    }
  }

  if (startCanonical < 0) {
    if (startIsText) return null;
    startCanonical = map.length;
  }
  if (endCanonical < 0) endCanonical = map.length;

  // Trim trailing whitespace from canonical map (matches trim()).
  while (map.length > 0) {
    const last = map[map.length - 1];
    const ch = last.node.data[last.rawIdx];
    if (/\s/u.test(ch)) {
      map.pop();
      if (startCanonical > map.length) startCanonical = map.length;
      if (endCanonical > map.length) endCanonical = map.length;
    } else break;
  }

  const length = Math.max(0, endCanonical - startCanonical);
  return { offset: startCanonical, length };
}

/**
 * Subset of the block's canonical text given offset/length — useful when
 * we want to preview what was selected without going back to the DOM.
 */
export function sliceCanonical(
  blockCanonical: string,
  offset: number,
  length: number,
): string {
  if (length <= 0) return blockCanonical;
  return blockCanonical.slice(offset, offset + length);
}

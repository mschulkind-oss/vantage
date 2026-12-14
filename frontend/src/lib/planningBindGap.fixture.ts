import type { ReviewComment } from "../types";

export type BindGapBlockKind = "math" | "raw-html" | "hidden-content";

export interface BindGapPair {
  id: string;
  kind: BindGapBlockKind;
  path: string;
  source: string;
  /**
   * Line number (1-based) of the target block inside the question unit.
   */
  targetLine: number;
  /**
   * Rendered visible text (what `blockVisibleText` / `innerText` hashes in the
   * browser when creating the legacy comment anchor).
   */
  renderedBlockText: string;
  comment: ReviewComment;
}

function makeLegacyComment(
  id: string,
  sourceLine: number,
  blockTextHash: string,
  fallbackText: string,
): ReviewComment {
  return {
    id,
    anchor: {
      source_line: sourceLine,
      block_text_hash: blockTextHash,
      selection_offset: 0,
      selection_length: 0,
    },
    fallback_text: fallbackText,
    comment: `Legacy comment on ${id}`,
    created_at: 1700000000,
    resolved: false,
  };
}

/**
 * Pinned representative synthetic fixture of (document, legacy-comment) pairs
 * covering the three block kinds where `blockLines` hashes parsed mdast text
 * rather than rendered `innerText`: math, raw-HTML, and hidden-content blocks.
 *
 * Each `block_text_hash` is the FNV-1a hash of `renderedBlockText` as produced
 * by the browser's `blockVisibleText` (`hashBlockText`).
 */
export const BIND_GAP_FIXTURE: readonly BindGapPair[] = [
  {
    id: "gap-math-1",
    kind: "math",
    path: "docs/design/math-gap.md",
    source: [
      "---",
      "status: in-review",
      "---",
      "# Math Gap",
      "",
      "1. 💬 **OQ-1: Does the identity hold?**",
      "",
      '   <!-- vantage: question id=OQ-1 leaning="Yes." -->',
      "",
      "   _Leaning:_ Yes.",
      "",
      "   $$",
      "   x^2 + y^2 = z^2",
      "   $$",
      "",
    ].join("\n"),
    targetLine: 12,
    // KaTeX replaces the `$$…$$` block with `<span class="katex-display">`
    // containing both MathML and KaTeX HTML spans.
    renderedBlockText: "x^2 + y^2 = z^2x2+y2=z2",
    comment: makeLegacyComment(
      "c-math-1",
      12,
      "a1d3804f",
      "x^2 + y^2 = z^2x2+y2=z2",
    ),
  },
  {
    id: "gap-raw-html-1",
    kind: "raw-html",
    path: "docs/design/raw-html-gap.md",
    source: [
      "---",
      "status: in-review",
      "---",
      "# Raw HTML Gap",
      "",
      "1. 💬 **OQ-2: Is the note accurate?**",
      "",
      '   <!-- vantage: question id=OQ-2 leaning="Yes." -->',
      "",
      "   _Leaning:_ Yes.",
      "",
      '   <div class="callout">Raw HTML explanation inside the question unit.</div>',
      "",
    ].join("\n"),
    targetLine: 12,
    renderedBlockText: "Raw HTML explanation inside the question unit.",
    comment: makeLegacyComment(
      "c-raw-html-1",
      12,
      "c50e5f40",
      "raw html explanation inside the question unit.",
    ),
  },
  {
    id: "gap-hidden-content-1",
    kind: "hidden-content",
    path: "docs/design/hidden-content-gap.md",
    source: [
      "---",
      "status: in-review",
      "---",
      "# Hidden Content Gap",
      "",
      "1. 💬 **OQ-3: Should we keep the hidden note?**",
      "",
      '   <!-- vantage: question id=OQ-3 leaning="Yes." -->',
      "",
      "   _Leaning:_ Yes.",
      "",
      "   Visible question detail <span hidden>internal reviewer note</span>.",
      "",
    ].join("\n"),
    targetLine: 12,
    // In a browser, `innerText` omits `<span hidden>`, whereas `textContentOf`
    // in `evidence.ts` includes `"internal reviewer note"`.
    renderedBlockText: "Visible question detail .",
    comment: makeLegacyComment(
      "c-hidden-1",
      12,
      "0a6e1496",
      "visible question detail .",
    ),
  },
];

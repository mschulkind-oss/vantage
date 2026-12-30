import type { Nodes, Root } from "mdast";
import type { PlanningQuestion } from "../../../vantage-md/src/planning/index.js";
import { ANSWER, textOf, unitBlocks } from "./questionLength.js";

/**
 * Placeholder phrases that authors and templates leave inside an `**Answer:**`
 * block before a question has been ruled. Checked after stripping surrounding
 * punctuation/whitespace and collapsing internal spaces to single spaces.
 */
const PLACEHOLDER =
  /^(?:empty(?:\s*[—–-]\s*fill in when decided)?|fill in(?:\s+when decided)?|to be (?:filled in|decided|determined)|tbd|todo|pending|none(?: yet)?|n\/a|unanswered|not yet (?:answered|decided)|open|awaiting (?:ruling|decision|owner|input)|leave blank)$/i;

const EDGE_NOISE =
  /^[\s()[\]{}—–\-_*~:`"'.,;…]+|[\s()[\]{}—–\-_*~:`"'.,;…]+$/gu;

/** Whether `text` is empty or one of the convention's empty-answer placeholders. */
export function isPlaceholderAnswer(text: string): boolean {
  const normalized = text.replace(EDGE_NOISE, "").replace(/\s+/g, " ").trim();
  if (normalized === "") return true;
  return PLACEHOLDER.test(normalized);
}

/**
 * If `block` opens an `**Answer:**` section — either a paragraph starting with
 * `Answer:` or a blockquote whose first child paragraph starts with `Answer:` —
 * return the text after `Answer:` within that block; otherwise `null`.
 */
function answerBlockRemainder(block: Nodes): string | null {
  if (block.type === "paragraph") {
    const raw = textOf(block);
    if (!ANSWER.test(raw)) return null;
    return raw.replace(ANSWER, "");
  }
  if (block.type === "blockquote" && block.children.length > 0) {
    const [first, ...rest] = block.children;
    if (first?.type !== "paragraph") return null;
    const rawFirst = textOf(first);
    if (!ANSWER.test(rawFirst)) return null;
    const afterLabel = rawFirst.replace(ANSWER, "");
    const tail = rest.map(textOf).join("\n");
    return tail === "" ? afterLabel : `${afterLabel}\n${tail}`;
  }
  return null;
}

/**
 * Find a populated, non-placeholder `**Answer:**` block inside `question`'s
 * unit. Returns the 1-based file line number of the `Answer:` block, or `null`
 * when the question has no `Answer:` block or only an empty/placeholder one.
 */
export function findPopulatedAnswer(
  root: Root,
  question: Pick<PlanningQuestion, "unitLine" | "unitEndLine">,
  bodyLineOffset: number,
): number | null {
  const blocks = unitBlocks(root, question, bodyLineOffset);
  if (blocks === undefined) return null;
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]!;
    const head = answerBlockRemainder(block);
    if (head === null) continue;
    const tail = blocks
      .slice(i + 1)
      .map(textOf)
      .join("\n");
    const combined = tail === "" ? head : `${head}\n${tail}`;
    if (isPlaceholderAnswer(combined)) return null;
    return (block.position?.start.line ?? 1) + bodyLineOffset;
  }
  return null;
}

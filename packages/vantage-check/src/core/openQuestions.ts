import type { Heading, Html, List, Parents, Root, RootContent } from "mdast";
import { visit } from "unist-util-visit";
import { scanComments } from "./comments.js";
import {
  VANTAGE_SENTINEL,
  VANTAGE_OQ_ID,
  VANTAGE_ANCHOR_TARGETS,
  hasVantageSentinel,
  isQuestionDirective,
  mergeQuestionRun,
  parseVantageDirective,
  type ParsedDirective,
} from "../../../vantage-md/src/vantageDirectives.js";
import {
  BLOCK_PARENTS,
  isCommentOnly,
  isFallbackTarget,
  isRawFallbackTarget,
  listIsLoose,
  rawOpeningTag,
  targetTag,
} from "../../../vantage-md/src/directiveTargets.js";

/**
 * One question directive's declared id, `oq` or `question` alike, and the node
 * that declared it.
 */
export interface DeclaredOq {
  /** The id exactly as written. */
  id: string;
  /** The `html` node holding the directive, for a position to report at. */
  node: Html;
  /** Whether the id satisfies `VANTAGE_OQ_ID`. */
  wellFormed: boolean;
  /**
   * The first `html` node of the run of directives this one is in. A run
   * merges onto one block, so two directives in it declare one question, and
   * an id they share is that question's, not a duplicate.
   */
  run: Html;
}

/**
 * Every id a question directive declares in this document, in document order.
 * `oq` and `question` share the id grammar and the anchor, so they share the
 * namespace too: the same id on one of each is a duplicate.
 *
 * Read from the *comments*, not from the rendered tree: the checker has an
 * mdast and no hast, so it sees `<!-- vantage: oq id=OQ-4 -->` the way the
 * renderer's plugin does, through the same parser. A second parser here is how
 * the checker starts disagreeing with the page about which anchors exist.
 *
 * Malformed ids are returned too, flagged rather than dropped — `documentAnchors`
 * wants only the ones that reach the DOM, while `vantage/oq-id-format` wants
 * precisely the ones that do not.
 */
export function collectOqIds(mdast: Root): DeclaredOq[] {
  const declared: DeclaredOq[] = [];

  visit(mdast, "html", (node: Html, index, parent) => {
    // The cheap prefix test first, as the render pass does: nearly every html
    // node in a document carries no directive at all.
    if (!node.value.includes(VANTAGE_SENTINEL)) return;
    const run =
      parent === undefined || index === undefined
        ? node
        : runStart(parent.children, index);

    for (const segment of scanComments(node.value)) {
      if (segment.kind !== "comment" || segment.terminator === null) continue;
      if (!hasVantageSentinel(segment.value)) continue;

      const parsed = parseVantageDirective(segment.value);
      if (parsed?.kind !== "directive" || !isQuestionDirective(parsed.name)) {
        continue;
      }

      // Written order, last one wins — the same resolution the renderer makes,
      // so a directive with a duplicate `id=` key anchors on the same value the
      // page does.
      let id: string | undefined;
      for (const pair of parsed.pairs) {
        if (pair.key === "id") id = pair.value;
      }
      if (id === undefined || id === "") continue;

      declared.push({ id, node, wellFormed: VANTAGE_OQ_ID.test(id), run });
    }
  });

  return declared;
}

/**
 * The first node of the run the `html` node at `index` is in: consecutive
 * comment-only nodes, past the definitions that render nothing between them,
 * as the renderer gathers a run on its way to the block it lands on.
 */
function runStart(children: RootContent[], index: number): Html {
  let first = children[index] as Html;
  for (let i = index - 1; i >= 0; i--) {
    const sibling = children[i];
    if (sibling === undefined) break;
    if (sibling.type === "definition") continue;
    if (sibling.type === "footnoteDefinition") continue;
    if (sibling.type !== "html" || !isCommentOnly(sibling.value)) break;
    first = sibling;
  }
  return first;
}

const ANCHOR_TARGET_TAGS = new Set<string>(VANTAGE_ANCHOR_TARGETS);

export interface ResolvedOqAnchors {
  /** Well-formed question ids that actually reach the rendered page. */
  anchors: string[];
  /** Headings whose `id` is claimed by a question anchor (so `rehype-slug` skips them). */
  headingIds: Map<Heading, string>;
}

type Token =
  | { kind: "directive"; directive: ParsedDirective }
  | { kind: "comment" }
  | { kind: "block"; node: RootContent }
  | { kind: "raw"; raw: string }
  | { kind: "text" };

function rawHasOwnId(raw: string): boolean {
  const tagMatch = /^<[A-Za-z][A-Za-z0-9-]*([^>]*)>/.exec(raw.trim());
  if (!tagMatch) return false;
  const attrs = tagMatch[1] ?? "";
  const idMatch =
    /(?:\s|^)id\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(attrs);
  if (!idMatch) return false;
  const value = idMatch[1] ?? idMatch[2] ?? idMatch[3] ?? "";
  return value !== "";
}

function tokenizeChildren(children: RootContent[]): Token[] {
  const tokens: Token[] = [];
  for (const child of children) {
    if (child.type === "definition" || child.type === "footnoteDefinition") {
      continue;
    }
    if (child.type !== "html") {
      tokens.push({ kind: "block", node: child });
      continue;
    }
    for (const segment of scanComments(child.value)) {
      if (segment.kind === "comment") {
        if (segment.terminator !== null && hasVantageSentinel(segment.value)) {
          const parsed = parseVantageDirective(segment.value);
          if (parsed?.kind === "directive") {
            tokens.push({ kind: "directive", directive: parsed });
            continue;
          }
        }
        tokens.push({ kind: "comment" });
        continue;
      }
      const rest = segment.value.trim();
      if (rest === "") continue;
      tokens.push(
        rest.startsWith("<") ? { kind: "raw", raw: rest } : { kind: "text" },
      );
    }
  }
  return tokens;
}

/**
 * Resolve question anchors the way the renderer does: per directive run,
 * last value wins (via `mergeQuestionRun`), and only when the run lands on a
 * block that can carry a question anchor (`VANTAGE_ANCHOR_TARGETS`, which
 * excludes lists and `$$` display math), is not withheld by `fallback`, and
 * has no `id` of its own.
 */
export function resolveOqAnchors(mdast: Root): ResolvedOqAnchors {
  const anchors: string[] = [];
  const headingIds = new Map<Heading, string>();

  function walk(parent: Parents, enclosingList?: List): void {
    if (parent.type === "list") {
      for (const item of parent.children) {
        walk(item, parent);
      }
      return;
    }

    if (BLOCK_PARENTS.has(parent.type)) {
      const tokens = tokenizeChildren(parent.children as RootContent[]);
      let i = 0;
      while (i < tokens.length) {
        const token = tokens[i];
        if (token?.kind !== "directive") {
          i++;
          continue;
        }

        const run: ParsedDirective[] = [token.directive];
        let j = i + 1;
        while (j < tokens.length) {
          const next = tokens[j];
          if (next?.kind === "directive") {
            run.push(next.directive);
            j++;
          } else if (next?.kind === "comment") {
            j++;
          } else {
            break;
          }
        }

        const target = tokens[j];
        const hasFallback = run.some((d) => d.name === "fallback");
        const merged = mergeQuestionRun(run);
        const id = merged?.keys.get("id");
        const validId =
          id !== undefined && id !== "" && VANTAGE_OQ_ID.test(id)
            ? id
            : undefined;

        if (target?.kind === "block") {
          const tag = targetTag(target.node);
          if (hasFallback && isFallbackTarget(tag)) {
            i = j + 1;
            continue;
          }
          const unwrappedTightParagraph =
            target.node.type === "paragraph" &&
            parent.type === "listItem" &&
            enclosingList !== undefined &&
            !listIsLoose(enclosingList);
          if (
            !unwrappedTightParagraph &&
            tag !== undefined &&
            ANCHOR_TARGET_TAGS.has(tag) &&
            validId !== undefined
          ) {
            anchors.push(validId);
            if (target.node.type === "heading") {
              headingIds.set(target.node, validId);
            }
          }
        } else if (target?.kind === "raw") {
          const tag = rawOpeningTag(target.raw);
          if (hasFallback && isRawFallbackTarget(tag)) {
            i = j + 1;
            continue;
          }
          if (
            tag !== undefined &&
            ANCHOR_TARGET_TAGS.has(tag) &&
            !rawHasOwnId(target.raw) &&
            validId !== undefined
          ) {
            anchors.push(validId);
          }
        }

        i = j;
      }
    }

    for (const child of parent.children) {
      if (
        child.type === "blockquote" ||
        child.type === "list" ||
        child.type === "footnoteDefinition"
      ) {
        walk(child);
      }
    }
  }

  walk(mdast);
  return { anchors, headingIds };
}

/**
 * The subset of declared ids that actually become anchors in the page.
 *
 * A malformed id is stamped by the plugin and then refused by the sanitizer's
 * value allowlist, so it reaches no `id` attribute and cannot be linked to. The
 * checker has to agree: counting one here would accept `#OQ-nope` as a live
 * target for a fragment that navigates nowhere.
 */
export function oqAnchors(mdast: Root): string[] {
  return resolveOqAnchors(mdast).anchors;
}

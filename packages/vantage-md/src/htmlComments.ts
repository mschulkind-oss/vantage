/**
 * Comments inside one mdast html node.
 *
 * mdast keeps raw HTML as opaque text, so the question "where does this comment
 * end" has to be answered by hand wherever a caller holds an mdast tree rather
 * than a hast one. Three callers do: the checker's directive rules, the Open
 * Question ids the checker counts among a document's anchors, and the planning
 * index's scan (`planning/scan.ts`). They share this one scanner, because a
 * second one would be a second answer to that question.
 *
 * It lives in `vantage-md` rather than in the checker so the planning scan,
 * which the viewer runs too, can reach it. The checker imports it by relative
 * path, as it does the rest of this package.
 */

export const COMMENT_OPEN = "<!--";
/**
 * The terminators parse5 honors. `--!>` really does close a comment for the
 * HTML parser — measured through `rehype-raw` — which is why a scanner that
 * looks only for `-->` both misses the directive after one and calls a closed
 * comment unterminated.
 */
const COMMENT_CLOSE = /--!?>/;

export interface CommentSegment {
  kind: "comment";
  /** Inner text: `<!--` and the terminator stripped, verbatim otherwise. */
  value: string;
  /** Offset of `<!--` within the html node's value. */
  offset: number;
  /** Offset of the first character after `<!--`. */
  innerOffset: number;
  /** Offset of the first character after the terminator. */
  endOffset: number;
  terminator: "-->" | "--!>" | ">" | "->" | null;
}

export interface TextSegment {
  kind: "text";
  value: string;
  offset: number;
}

export type Segment = CommentSegment | TextSegment;

/**
 * Split an mdast `html` node's raw text into comments and the text between
 * them.
 *
 * mdast keeps raw HTML as opaque text, so one node is not one comment:
 * `<!-- a --><!-- vantage: b -->` is a single node, and so is a whole
 * `<div>…</div>` with a directive inside it. hast, after `rehype-raw`, has
 * already split those into separate `comment` nodes with their own positions —
 * so this is the one place the checker does by hand what parse5 does for the
 * viewer, and it is kept deliberately narrow.
 */
/**
 * Find the next `<!--` outside of quoted HTML tag attributes.
 */
function findCommentOpen(raw: string, from: number): number {
  let inTag = false;
  for (let i = from; i < raw.length; i++) {
    if (!inTag) {
      if (raw.startsWith(COMMENT_OPEN, i)) return i;
      if (
        raw[i] === "<" &&
        i + 1 < raw.length &&
        /[A-Za-z/?!]/.test(raw[i + 1])
      ) {
        inTag = true;
      }
      continue;
    }
    const ch = raw[i];
    if (ch === '"' || ch === "'") {
      const endQuote = raw.indexOf(ch, i + 1);
      if (endQuote === -1) return -1;
      i = endQuote;
    } else if (ch === ">") {
      inTag = false;
    }
  }
  return -1;
}

export function scanComments(raw: string): Segment[] {
  const segments: Segment[] = [];
  let cursor = 0;

  for (;;) {
    const open = findCommentOpen(raw, cursor);
    if (open === -1) {
      if (cursor < raw.length) {
        segments.push({
          kind: "text",
          value: raw.slice(cursor),
          offset: cursor,
        });
      }
      return segments;
    }
    if (open > cursor) {
      segments.push({
        kind: "text",
        value: raw.slice(cursor, open),
        offset: cursor,
      });
    }

    const innerOffset = open + COMMENT_OPEN.length;
    // HTML5 abrupt-closing-of-empty-comment: `<!-->` and `<!--->`.
    if (raw[innerOffset] === ">") {
      const endOffset = innerOffset + 1;
      segments.push({
        kind: "comment",
        value: "",
        offset: open,
        innerOffset,
        endOffset,
        terminator: ">",
      });
      cursor = endOffset;
      continue;
    }
    if (raw.startsWith("->", innerOffset)) {
      const endOffset = innerOffset + 2;
      segments.push({
        kind: "comment",
        value: "",
        offset: open,
        innerOffset,
        endOffset,
        terminator: "->",
      });
      cursor = endOffset;
      continue;
    }

    const close = COMMENT_CLOSE.exec(raw.slice(innerOffset));
    if (close === null) {
      segments.push({
        kind: "comment",
        value: raw.slice(innerOffset),
        offset: open,
        innerOffset,
        endOffset: raw.length,
        terminator: null,
      });
      return segments;
    }

    const terminator = close[0] as "-->" | "--!>";
    const endOffset = innerOffset + close.index + terminator.length;
    segments.push({
      kind: "comment",
      value: raw.slice(innerOffset, innerOffset + close.index),
      offset: open,
      innerOffset,
      endOffset,
      terminator,
    });
    cursor = endOffset;
  }
}

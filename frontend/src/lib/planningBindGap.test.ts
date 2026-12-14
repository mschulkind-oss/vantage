/**
 * Measures how many legacy comments (no `question_id`) stay Unassigned under
 * the auto-binding rule (`classifyComment` / `legacyBindCandidate`) across a
 * small, pinned representative synthetic fixture covering math, raw-HTML, and
 * hidden-content blocks (`docs/design/planning-question-state-plan.md` q1).
 */
import { describe, expect, it } from "vitest";
import { renderMarkdown } from "vantage-md";
import { scanPlanningDocument } from "vantage-md/planning";
import { BIND_GAP_FIXTURE } from "./planningBindGap.fixture";
import { classifyComment, legacyBindCandidate } from "./questionOwnership";
import { blockVisibleText, hashBlockText } from "./reviewAnchor";

function scan(path: string, source: string) {
  const result = scanPlanningDocument(path, source, false);
  if (result.kind !== "planning") {
    throw new Error(
      `Expected planning document for ${path}, got ${result.kind}`,
    );
  }
  return result.document;
}

describe("planningBindGap", () => {
  it("pins each fixture hash to its rendered block text", () => {
    for (const pair of BIND_GAP_FIXTURE) {
      expect(pair.comment.anchor?.block_text_hash).toBe(
        hashBlockText(pair.renderedBlockText),
      );
    }
  });

  it("shows rendered DOM text diverges from blockLines for math and raw-HTML", async () => {
    for (const pair of BIND_GAP_FIXTURE) {
      if (pair.kind === "hidden-content") continue;
      const doc = scan(pair.path, pair.source);
      const { html } = await renderMarkdown(pair.source);
      const root = document.createElement("div");
      root.innerHTML = html;
      const block = root.querySelector<HTMLElement>(
        `[data-source-line="${pair.targetLine}"]`,
      );
      expect(block).not.toBeNull();
      const renderedHash = hashBlockText(blockVisibleText(block!));
      expect(Object.hasOwn(doc.blockLines, renderedHash)).toBe(false);
    }
  });

  it("measures how many fixture comments stay Unassigned under auto-binding", () => {
    let unassignedCount = 0;

    for (const pair of BIND_GAP_FIXTURE) {
      const doc = scan(pair.path, pair.source);
      expect(doc.questions).toHaveLength(1);

      const candidate = legacyBindCandidate(pair.comment, doc);
      const ownership = classifyComment(pair.path, pair.comment, doc);

      expect(candidate).toBeUndefined();
      expect(ownership.kind).toBe("unassigned");
      expect(ownership.candidate).toBeUndefined();
      unassignedCount += 1;
    }

    expect(unassignedCount).toBe(3);
  });

  it("auto-binds a plain-text control block in the same question shape", () => {
    const path = "docs/design/plain-control.md";
    const source = [
      "---",
      "status: in-review",
      "---",
      "# Control",
      "",
      "1. 💬 **OQ-P1: Plain text block?**",
      "",
      "   <!-- vantage: question id=OQ-P1 -->",
      "",
      "   Plain text explanation inside the question unit.",
      "",
    ].join("\n");

    const doc = scan(path, source);
    const comment = {
      id: "c-plain-1",
      anchor: {
        source_line: 10,
        block_text_hash: hashBlockText(
          "Plain text explanation inside the question unit.",
        ),
        selection_offset: 0,
        selection_length: 0,
      },
      fallback_text: "plain text explanation inside the question unit.",
      comment: "Legacy comment on plain block",
      created_at: 1700000000,
      resolved: false,
    };

    const ownership = classifyComment(path, comment, doc);
    expect(ownership.kind).toBe("unassigned");
    expect(ownership.candidate?.id).toBe("OQ-P1");
  });
});

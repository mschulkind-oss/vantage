/** What a link to an Open Question previews (`docs/design/oq-hover-preview.md` §1.3). */
import { describe, expect, it } from "vitest";
import { resolveOqPreview } from "vantage-md/planning";
import { indexOf, questionDirective } from "../test/planning";

const PATH = "docs/design/a.md";
const index = indexOf({
  [PATH]: [
    "---",
    "title: Design A",
    "status: accepted",
    "stage: DECIDED",
    "---",
    "",
    "1. \u{1F4AC} **OQ-1: Which way?**",
    "",
    "   Some background.",
    "",
    `   ${questionDirective("\u{1F4AC}", "OQ-1", "Left.")}`,
    "",
    "   _Leaning:_ left.",
    "",
    "2. \u{1F512} **OQ-2: Still blocked?**",
    "",
    `   ${questionDirective("\u{1F512}", "OQ-2")}`,
    "",
    "   More.",
    "",
    "3. ✅ **OQ-3: Long?**",
    "",
    `   ${questionDirective("✅", "OQ-3")}`,
    "",
    `   ${"x".repeat(700)}`,
    "",
    "## Decision Log",
    "",
    "| ID | Decision |",
    "| --- | --- |",
    "| OQ-1 | A stale row |",
    "| OQ-9 | Keep it |",
    "| OQ-8 |  |",
    "",
    "OQ-7 was dropped.",
    "",
  ].join("\n"),
  "docs/plain.md": "# Plain\n\nOQ-1\n",
  "docs/heading.md": [
    "---",
    "title: Heading",
    "status: accepted",
    "stage: DECIDED",
    "---",
    "",
    "<!-- vantage: question id=OQ-3 -->",
    "### \u{1F4AC} OQ-3: Heading?",
    "",
    "Body three.",
    "",
  ].join("\n"),
});
const at = (fragment: string | null, text = "a link", path = PATH) =>
  resolveOqPreview(index, path, fragment, text);

describe("resolveOqPreview", () => {
  it("prefers a live question to a ledger row of the same ID", () => {
    expect(at("OQ-1")).toEqual({
      kind: "live-question",
      id: "OQ-1",
      path: PATH,
      docTitle: "Design A",
      state: "open",
      marker: "\u{1F4AC}",
      title: "OQ-1: Which way?",
      leaning: "Left.",
      excerpt: "Some background. Leaning: left.",
      blockedOn: [],
    });
  });

  it("takes the state from the referent, not the marker", () => {
    // 🔒 with nothing to wait on is open, as its badge says.
    expect(at("OQ-2")).toMatchObject({ kind: "live-question", state: "open" });
  });

  it("caps the excerpt at 600 characters", () => {
    const preview = at("OQ-3");
    expect(preview).toMatchObject({ state: "answered" });
    expect(preview?.kind === "live-question" && preview.excerpt).toBe(
      `${"x".repeat(599)}…`,
    );
  });

  it("drops a heading question's title from its excerpt", () => {
    expect(at("OQ-3", "a link", "docs/heading.md")).toMatchObject({
      kind: "live-question",
      title: "\u{1F4AC} OQ-3: Heading?",
      excerpt: "Body three.",
    });
  });

  it("returns a compacted question's ledger row", () => {
    expect(at("OQ-9")).toEqual({
      kind: "ledger-entry",
      id: "OQ-9",
      path: PATH,
      docTitle: "Design A",
      status: "accepted",
      stage: "DECIDED",
      fields: [{ label: "Decision", value: "Keep it" }],
      line: 32,
    });
  });

  it.each(["OQ-7", "OQ-8"])("falls back to a mention for %s", (id) => {
    expect(at(id)).toEqual({
      kind: "unstructured-mention",
      id,
      path: PATH,
      docTitle: "Design A",
      status: "accepted",
      stage: "DECIDED",
    });
  });

  it.each([
    ["a fragment in another case", "oq-9", "a link", "OQ-9"],
    ["the fragment before the text", "OQ-9", "OQ-1", "OQ-9"],
    ["the text of a heading link", "decision-log", " OQ-9 ", "OQ-9"],
    ["the text of a file link", null, "OQ-9", "OQ-9"],
  ])("reads the ID from %s", (_, fragment, text, id) => {
    expect(at(fragment, text)?.id).toBe(id);
  });

  it.each([
    ["an ID the document does not hold", "OQ-404", "OQ-9", PATH],
    ["text that only contains an ID", null, "see OQ-9", PATH],
    ["a document outside the index", "OQ-1", "OQ-1", "docs/plain.md"],
    ["a missing document", "OQ-1", "OQ-1", "docs/none.md"],
  ])("is null for %s", (_, fragment, text, path) => {
    expect(at(fragment, text, path)).toBeNull();
  });
});

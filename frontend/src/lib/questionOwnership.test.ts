/**
 * The ownership map against the real planning scan
 * (`docs/reference/planning-ownership.md` §4, §5).
 */
import { describe, expect, it } from "vitest";
import { indexOf, questionDirective } from "../test/planning";
import {
  carriesDuplicateId,
  lifecycleFor,
  lifecycleOf,
  ownershipMap,
  questionQuote,
  unassignedRequestsText,
  UNRESOLVED_TITLES,
  unresolvedGroups,
  unresolvedCount,
} from "./questionOwnership";
import { blockTextHash } from "../../../packages/vantage-md/src/planning/evidence";
import { replyCoverageLabel } from "./replyCoverage";
import type { ReviewEvidence } from "../hooks/usePlanningReviews";
import type { PlanningQuestion } from "vantage-md/planning";
import type { CommentReaction, ReviewComment } from "../types";

const OPEN = "\u{1F4AC}";
const q = (id: string, marker = OPEN) =>
  [
    `1. ${marker} **${id}: Question ${id}?**`,
    "",
    "   Context for it.",
    "",
    `   ${questionDirective(marker, id, "Yes.")}`,
    "",
    "   _Leaning:_ yes.",
    "",
  ].join("\n");
const doc = (...body: string[]) =>
  ["---\nstage: DESIGN\n---", "", "# Doc", "", ...body].join("\n");
const STAGES = { stages: { DESIGN: "open" as const } };

let n = 0;
const comment = (patch: Partial<ReviewComment> = {}): ReviewComment => ({
  id: `c${++n}`,
  comment: "Answer.",
  created_at: 0,
  reactions: [],
  fallback_text: "the original quote",
  ...patch,
});
const agent = {
  actor: "agent" as const,
  kind: "addressed" as const,
  summary: "s",
  before_text: "",
  after_text: "",
  timestamp: 1,
};

describe("an answer the server could not confirm when it was saved", () => {
  it("proposes the id it was filed under, and says so", () => {
    const index = indexOf({ "a.md": doc(q("OQ-A1"), "", q("OQ-B1")) }, STAGES);
    const c = comment({ requested_question_id: "OQ-B1" });
    const [entry] = ownershipMap(index, { "a.md": [c] }).unresolved.unassigned;
    expect(entry.candidate?.id).toBe("OQ-B1");
    expect(entry.reason).toBe(
      "filed under OQ-B1, which the server could not confirm then; it is tried again",
    );
  });

  it("proposes nothing when that id no longer names one question", () => {
    const index = indexOf({ "a.md": doc(q("OQ-A1"), "", q("OQ-A1")) }, STAGES);
    const c = comment({ requested_question_id: "OQ-A1", ownership: "unowned" });
    const [entry] = ownershipMap(index, { "a.md": [c] }).unresolved.unassigned;
    expect(entry.candidate).toBeUndefined();
  });
});

describe("a note outside every question", () => {
  it("is a note, not an unassigned answer, when the server placed it outside every question", () => {
    const index = indexOf({ "a.md": doc(q("OQ-A1")) }, STAGES);
    const note = comment({ ownership: "unowned" });
    const lost = comment();
    const map = ownershipMap(index, { "a.md": [note, lost] });
    expect(map.unresolved.note.map((e) => e.comment)).toEqual([note]);
    expect(map.unresolved.note[0].reason).toBe(
      "on text outside every question",
    );
    expect(map.unresolved.unassigned.map((e) => e.comment)).toEqual([lost]);
  });
});

describe("unassigned reasons and the quote", () => {
  it("says apart that the checker is not installed and that it refused the scan", () => {
    const index = indexOf({ "a.md": doc(q("OQ-A1")) }, STAGES);
    const reasonOf = (ownership_reason: string) =>
      ownershipMap(index, {
        "a.md": [comment({ ownership: "unknown", ownership_reason })],
      }).unresolved.unassigned[0].reason;
    expect(reasonOf("scanner_unavailable")).toMatch(
      /not installed on the server/,
    );
    expect(reasonOf("scan_refused")).toMatch(/refused the scan/);
    expect(reasonOf("scan_refused")).not.toMatch(/not installed/);
    // A checker that crashed or raced is never called not installed.
    expect(reasonOf("scanner_failed")).toMatch(/checker failed/);
    expect(reasonOf("scan_raced")).toMatch(/changed while/);
    for (const r of ["scanner_failed", "scan_raced"]) {
      expect(reasonOf(r)).not.toMatch(/not installed/);
    }
  });

  it("cuts a quote on code points, never inside a surrogate pair", () => {
    const text = "x".repeat(199) + "\u{1F4AC}" + "tail";
    const quote = questionQuote({ unitText: text } as PlanningQuestion);
    expect(Array.from(quote)).toHaveLength(200);
    expect(quote.endsWith("\u{1F4AC}")).toBe(true);
    expect(quote).not.toMatch(/[\ud800-\udbff]$/);
  });
});

describe("ownershipMap", () => {
  it("credits a comment to its id's question wherever that question moved, never to the line", () => {
    const index = indexOf({ "a.md": doc(q("OQ-B1"), q("OQ-A1")) }, STAGES);
    const c = comment({ question_id: "OQ-A1" });
    const map = ownershipMap(index, { "a.md": [c] });
    expect(map.entries[0]).toMatchObject({ kind: "bound" });
    expect(map.entries[0].question?.id).toBe("OQ-A1");
    expect(map.boundPending.get("a.md")).toEqual([c]);
  });

  it("puts a comment with no id in Unassigned with its quote, counted apart", () => {
    const index = indexOf({ "a.md": doc(q("OQ-A1")) }, STAGES);
    const c = comment();
    const map = ownershipMap(index, { "a.md": [c] });
    expect(map.unresolved.unassigned.map((e) => e.comment)).toEqual([c]);
    expect(map.boundPending.size).toBe(0);
    expect(unresolvedCount(map)).toBe(1);
  });

  it("puts threads on a repeated id in Ambiguous, credited to no card", () => {
    const index = indexOf(
      { "a.md": doc(q("OQ-A1"), "", q("OQ-A1"), "", q("OQ-Z1")) },
      STAGES,
    );
    const c = comment({ question_id: "OQ-A1" });
    const map = ownershipMap(index, { "a.md": [c] });
    expect(map.unresolved.ambiguous.map((e) => e.comment)).toEqual([c]);
    expect(map.boundPending.size).toBe(0);
    expect(map.unresolved.ambiguous[0].reason).toBe("id OQ-A1 appears 2 times");
  });

  it("keeps the count out of the wording when the scan carries none", () => {
    const index = indexOf({ "a.md": doc(q("OQ-A1"), "", q("OQ-A1")) }, STAGES);
    for (const d of Object.values(index.documents ?? {}))
      delete (d as { directiveClaims?: unknown }).directiveClaims;
    const map = ownershipMap(index, {
      "a.md": [comment({ question_id: "OQ-A1" })],
    });
    expect(map.unresolved.ambiguous[0].reason).toBe(
      "id OQ-A1 appears more than once",
    );
  });

  it("keeps a comment on a deleted question as Removed questions, readable", () => {
    expect(UNRESOLVED_TITLES.removed).toBe("Removed questions");
    const index = indexOf({ "a.md": doc(q("OQ-Z1")) }, STAGES);
    const c = comment({ question_id: "OQ-G1" });
    const map = ownershipMap(index, { "a.md": [c] });
    expect(map.unresolved.removed[0].comment).toBe(c);
    expect(map.unresolved.removed[0].comment.fallback_text).toBe(
      "the original quote",
    );
  });

  it("reads a comment in an unscanned document as Unknown, not Removed", () => {
    const index = indexOf({ "a.md": doc(q("OQ-Z1")) }, STAGES);
    const c = comment({ question_id: "OQ-A1" });
    const map = ownershipMap(index, { "elsewhere.md": [c] });
    expect(map.unresolved.unknown).toHaveLength(1);
    expect(map.unresolved.removed).toHaveLength(0);
  });

  it("is one map per scan and review identity", () => {
    const index = indexOf({ "a.md": doc(q("OQ-A1")) }, STAGES);
    const byPath = { "a.md": [comment({ question_id: "OQ-A1" })] };
    expect(ownershipMap(index, byPath)).toBe(ownershipMap(index, byPath));
  });

  it("leaves placed comments to Copy answers and keeps unassigned requests apart", () => {
    const index = indexOf({ "a.md": doc(q("OQ-A1")) }, STAGES);
    const placed = comment();
    const loose = comment({ comment: "loose request" });
    const map = ownershipMap(index, { "a.md": [placed, loose] });
    const groups = unresolvedGroups(map, new Set([placed.id]));
    expect(groups.unassigned.map((e) => e.comment)).toEqual([loose]);
    const text = unassignedRequestsText(groups)!;
    expect(text).toContain("> the original quote");
    expect(text).toContain("loose request");
    expect(text).not.toContain(placed.id);
  });
});

describe("lifecycleOf", () => {
  const index = indexOf(
    { "a.md": doc(q("OQ-A1"), "", q("OQ-R1", "✅")) },
    STAGES,
  );
  const [open, ruled] = index.documents[0].questions;
  it("never claims more than the evidence", () => {
    expect(lifecycleOf(open, [])).toBe("Open");
    expect(lifecycleOf(ruled, [])).toBe("Ruling recorded");
    expect(lifecycleOf(open, [comment()])).toBe(
      "Response saved, waiting for agent",
    );
    expect(lifecycleOf(open, [comment({ reactions: [agent] })])).toBe(
      "Agent replied, question still open",
    );
  });
});

/** A question whose detail line is its own, so its block hash is unique. */
const own = (id: string, detail = `Detail for ${id} only.`) =>
  [
    `1. ${OPEN} **${id}: Question ${id}?**`,
    "",
    `   ${detail}`,
    "",
    `   ${questionDirective(OPEN, id, "Yes.")}`,
    "",
    "   _Leaning:_ yes.",
    "",
  ].join("\n");

const legacy = (detail: string, patch: Partial<ReviewComment> = {}) =>
  comment({
    anchor: {
      source_line: 10,
      block_text_hash: blockTextHash(detail),
      selection_offset: 0,
      selection_length: 0,
    },
    ...patch,
  });

describe("legacy auto-bind candidates (real scan output)", () => {
  it("follows a legacy comment's block to the question that holds it after A and B swap, never the line", () => {
    const detailA = "Detail for OQ-A1 only.";
    const before = indexOf({ "a.md": doc(own("OQ-A1"), own("OQ-B1")) }, STAGES);
    const after = indexOf({ "a.md": doc(own("OQ-B1"), own("OQ-A1")) }, STAGES);
    const c = legacy(detailA);
    const beforeMap = ownershipMap(before, { "a.md": [c] });
    const afterMap = ownershipMap(after, { "a.md": [c] });
    expect(beforeMap.entries[0].candidate?.id).toBe("OQ-A1");
    // Question B now sits on the line A had; the comment still goes to A.
    expect(afterMap.entries[0].candidate?.id).toBe("OQ-A1");
    expect(afterMap.entries[0].kind).toBe("unassigned");
  });

  it("proposes nothing when the same text appears twice in the document", () => {
    const index = indexOf(
      { "a.md": doc(own("OQ-A1"), own("OQ-B1", "Detail for OQ-A1 only.")) },
      STAGES,
    );
    const map = ownershipMap(index, {
      "a.md": [legacy("Detail for OQ-A1 only.")],
    });
    expect(map.entries[0].kind).toBe("unassigned");
    expect(map.entries[0].candidate).toBeUndefined();
  });

  it("stays Unassigned when the block spans more than one unit", () => {
    const nested = [
      `1. ${OPEN} **OQ-A1: Outer question?**`,
      "",
      `   ${questionDirective(OPEN, "OQ-A1", "Yes.")}`,
      "",
      "   Outer detail.",
      "",
      `   1. ${OPEN} **OQ-B1: Inner question?**`,
      "",
      `      ${questionDirective(OPEN, "OQ-B1", "Yes.")}`,
      "",
      "      Detail inside both units.",
      "",
    ].join("\n");
    const index = indexOf({ "a.md": doc(nested) }, STAGES);
    const questions = index.documents[0].questions;
    expect(questions).toHaveLength(2);
    const c = legacy("Detail inside both units.");
    const line = index.documents[0].blockLines[c.anchor!.block_text_hash];
    expect(line).toBeGreaterThan(0);
    expect(
      questions.filter((qu) => qu.unitLine <= line && line <= qu.unitEndLine),
    ).toHaveLength(2);

    const map = ownershipMap(index, { "a.md": [c] });
    expect(map.entries[0].kind).toBe("unassigned");
    expect(map.entries[0].candidate).toBeUndefined();
  });

  it("proposes nothing when the block's question id is repeated", () => {
    const index = indexOf(
      { "a.md": doc(own("OQ-A1"), own("OQ-A1", "Other detail.")) },
      STAGES,
    );
    const map = ownershipMap(index, {
      "a.md": [legacy("Detail for OQ-A1 only.")],
    });
    expect(map.entries[0].kind).toBe("unassigned");
    expect(map.entries[0].candidate).toBeUndefined();
  });

  it("proposes nothing for a comment that already names a question, or whose hash is not in the document", () => {
    const index = indexOf({ "a.md": doc(own("OQ-A1")) }, STAGES);
    const named = legacy("Detail for OQ-A1 only.", { question_id: "OQ-A1" });
    const gone = legacy("text that was edited away");
    const map = ownershipMap(index, { "a.md": [named, gone] });
    expect(map.entries.map((e) => e.candidate)).toEqual([undefined, undefined]);
  });
});

describe("ownership keyed on the reviews' reading", () => {
  const index = () => indexOf({ "a.md": doc(own("OQ-A1")) }, STAGES);
  const reading = (patch: Partial<ReviewEvidence> = {}): ReviewEvidence => ({
    boot_id: "b",
    document_generation: 1,
    content_hash: "h1",
    mutation_revision: 1,
    sample_changed: false,
    ...patch,
  });

  it("reads a comment as bound only against a reading of the scanned version", () => {
    const idx = index();
    const c = comment({ question_id: "OQ-A1" });
    const byPath = { "a.md": [c] };
    const ok = ownershipMap(idx, byPath, {
      evidence: { "a.md": reading() },
      hashes: { "a.md": "h1" },
    });
    expect(ok.entries[0].kind).toBe("bound");
    expect(ok.entries[0].reading?.mutation_revision).toBe(1);
  });

  it("reads Unknown when the sample changed, the hash differs, or there is no evidence", () => {
    const idx = index();
    const c = comment({ question_id: "OQ-A1" });
    const kinds = [
      { "a.md": reading({ sample_changed: true }) },
      { "a.md": reading({ content_hash: "other" }) },
      {},
    ].map(
      (evidence) =>
        ownershipMap(
          idx,
          { "a.md": [c] },
          { evidence, hashes: { "a.md": "h1" } },
        ).entries[0],
    );
    expect(kinds.map((e) => e.kind)).toEqual(["unknown", "unknown", "unknown"]);
    expect(kinds[0].reason).toMatch(/changed while/);
    expect(kinds[1].reason).toMatch(/another version/);
    // Never credited to a card, and never listed as without a question: its
    // id has not changed, the page only holds an older reading of its
    // document, which the next read replaces.
    for (const evidence of [
      {},
      { "a.md": reading({ content_hash: "other" }) },
    ]) {
      const map = ownershipMap(
        idx,
        { "a.md": [c, legacy("Detail for OQ-A1 only.")] },
        { evidence, hashes: { "a.md": "h1" } },
      );
      expect(map.unpaired.has("a.md")).toBe(true);
      expect(unresolvedCount(map)).toBe(0);
      expect(map.boundPending.size).toBe(0);
    }
  });

  it("does not propose a bind from an unpaired reading", () => {
    const idx = index();
    const c = legacy("Detail for OQ-A1 only.");
    const map = ownershipMap(
      idx,
      { "a.md": [c] },
      {
        evidence: { "a.md": reading({ sample_changed: true }) },
        hashes: { "a.md": "h1" },
      },
    );
    expect(map.entries[0].candidate).toBeUndefined();
  });

  it("is a new map for a new reading of the same reviews", () => {
    const idx = index();
    const byPath = { "a.md": [comment({ question_id: "OQ-A1" })] };
    const first = ownershipMap(idx, byPath, {
      evidence: { "a.md": reading() },
      hashes: { "a.md": "h1" },
    });
    const evidence = { "a.md": reading({ sample_changed: true }) };
    const second = ownershipMap(idx, byPath, {
      evidence,
      hashes: { "a.md": "h1" },
    });
    expect(second).not.toBe(first);
    expect(second.entries[0].kind).toBe("unknown");
  });

  it("is a new map when pairing.hashes changes for the same index, reviews, and evidence", () => {
    const idx = index();
    const byPath = { "a.md": [comment({ question_id: "OQ-A1" })] };
    const evidence = { "a.md": reading() };
    const hashes1 = { "a.md": "h1" };
    const first = ownershipMap(idx, byPath, { evidence, hashes: hashes1 });
    expect(ownershipMap(idx, byPath, { evidence, hashes: hashes1 })).toBe(
      first,
    );
    expect(first.entries[0].kind).toBe("bound");

    const second = ownershipMap(idx, byPath, {
      evidence,
      hashes: { "a.md": "h2" },
    });
    expect(second).not.toBe(first);
    expect(second.entries[0].kind).toBe("unknown");
  });
});

describe("Compacted", () => {
  const ledger = [
    "",
    "## Decision Ledger",
    "",
    "| ID | Decision |",
    "| --- | --- |",
    "| OQ-C1 | Ruled |",
    "",
  ].join("\n");

  it("asks for a real reply on a compacted comment without re-asking the recorded decision", () => {
    const index = indexOf({ "a.md": doc(own("OQ-B1"), ledger) }, STAGES);
    const pending = comment({ question_id: "OQ-C1", comment: "My ruling" });
    const map = ownershipMap(index, { "a.md": [pending] });
    const groups = unresolvedGroups(map, new Set());
    const text = unassignedRequestsText(groups)!;
    expect(text).toContain(`comment_id: ${pending.id}`);
    expect(text).toContain("My ruling");
    expect(text).toContain(
      "This ID is already recorded in the Decision Ledger",
    );
    expect(text).toContain("acknowledge the existing comment");
    expect(text).toContain(
      "Do not treat the ledger ID as a new unanswered question or re-ask the recorded decision",
    );
    expect(pending.reactions).toEqual([]);
    expect(map.unresolved.compacted).toHaveLength(1);
  });

  it("reads a comment on an id only the ledger holds as Compacted, and one on an id written elsewhere as Unknown", () => {
    const index = indexOf(
      { "a.md": doc(own("OQ-A1"), ledger, "", "See OQ-Z9 for context.") },
      STAGES,
    );
    const map = ownershipMap(index, {
      "a.md": [
        comment({ question_id: "OQ-C1" }),
        comment({ question_id: "OQ-Z9" }),
        comment({ question_id: "OQ-Y9" }),
      ],
    });
    expect(map.entries.map((e) => e.kind)).toEqual([
      "compacted",
      "unknown",
      "removed",
    ]);
  });
});

describe("lifecycleFor", () => {
  const ledgerOf = (id: string) =>
    [
      "",
      "## Decision Ledger",
      "",
      "| ID | Decision |",
      "| --- | --- |",
      `| ${id} | Ruled |`,
      "",
    ].join("\n");
  const painted = indexOf(
    { "a.md": doc(own("OQ-A1"), "", own("OQ-B1")) },
    STAGES,
  ).documents[0].questions[0];
  /** The status the card painted from `painted` reads in the live scan. */
  const statusIn = (
    live: Record<string, string>,
    comments: ReviewComment[] = [],
    reviewsRead = true,
  ) => {
    const index = indexOf(live, STAGES);
    return lifecycleFor(
      ownershipMap(index, { "a.md": comments }),
      index,
      painted,
      reviewsRead,
    );
  };
  const here = (extra = "") => doc(own("OQ-A1"), "", own("OQ-B1"), extra);

  it("reads the live question, not the one the card painted", () => {
    expect(statusIn({ "a.md": here() })).toBe("Open");
    expect(
      statusIn({ "a.md": doc(q("OQ-A1", "\u2705"), "", own("OQ-B1")) }),
    ).toBe("Ruling recorded");
  });

  it("shows a response saved elsewhere as waiting for the agent", () => {
    expect(
      statusIn({ "a.md": here() }, [comment({ question_id: "OQ-A1" })]),
    ).toBe("Response saved, waiting for agent");
  });

  it("reads a removed directive as removed, a ledger id as compacted", () => {
    expect(statusIn({ "a.md": doc(own("OQ-B1")) })).toBe(
      "Question removed from document",
    );
    expect(statusIn({ "a.md": doc(own("OQ-B1"), ledgerOf("OQ-A1")) })).toBe(
      "Compacted",
    );
  });

  it("names a document condition instead of Unknown: an id declared twice, or written outside a directive", () => {
    expect(statusIn({ "a.md": doc(q("OQ-A1"), "", q("OQ-A1")) })).toBe(
      "Id appears more than once",
    );
    expect(statusIn({ "a.md": doc(own("OQ-B1"), "", "See OQ-A1 here.") })).toBe(
      "Id outside a directive",
    );
  });

  it("says why a document the scan does not hold was not checked, and a document gone is a question removed", () => {
    const live = indexOf({ "other.md": doc(own("OQ-B1")) }, STAGES);
    const status = (index: typeof live) =>
      lifecycleFor(ownershipMap(index, {}), index, painted, true);
    expect(status({ ...live, refused: true })).toBe(
      "Not checked — scan refused",
    );
    expect(status({ ...live, skipped: [{ path: "a.md", size: 1 }] })).toBe(
      "Not checked — too large to scan",
    );
    expect(
      status({ ...live, unreadable: [{ path: "a.md", reason: "bad" }] }),
    ).toBe("Not checked — scan failed");
    expect(status(live)).toBe("Question removed from document");
  });

  it("is Checking, never Open, while a question's reviews have no reading to show", () => {
    expect(statusIn({ "a.md": here() }, [], false)).toBe("Checking");
    expect(
      statusIn({ "a.md": doc(own("OQ-B1"), ledgerOf("OQ-A1")) }, [], false),
    ).toBe("Compacted");
  });

  it("is null for a question with no id", () => {
    const index = indexOf({ "a.md": here() }, STAGES);
    expect(
      lifecycleFor(
        ownershipMap(index, {}),
        index,
        { ...painted, id: null },
        true,
      ),
    ).toBeNull();
  });
});

describe("a reappearing id (the server's absent mark)", () => {
  const index = () => indexOf({ "a.md": doc(q("OQ-A1")) }, STAGES);
  const fingerprint = (i: ReturnType<typeof index>) =>
    i.documents[0].questions[0].unitFingerprint;

  it("rebinds a marked comment whose stored fingerprint equals the current one", () => {
    const i = index();
    const c = comment({
      question_id: "OQ-A1",
      question_absent: true,
      question_evidence: { unit_fingerprint: fingerprint(i) },
    });
    const map = ownershipMap(i, { "a.md": [c] });
    expect(map.entries[0]).toMatchObject({ kind: "bound" });
    expect(map.boundPending.get("a.md")).toEqual([c]);
  });

  it("holds a marked comment with another fingerprint in Ambiguous, credited to no card", () => {
    const c = comment({
      question_id: "OQ-A1",
      question_absent: true,
      question_evidence: { unit_fingerprint: "an-older-unit" },
    });
    const map = ownershipMap(index(), { "a.md": [c] });
    expect(map.unresolved.ambiguous.map((e) => e.comment)).toEqual([c]);
    expect(map.boundPending.size).toBe(0);
  });

  it("keeps an unmarked comment bound whatever its stored fingerprint", () => {
    const c = comment({
      question_id: "OQ-A1",
      question_evidence: { unit_fingerprint: "edited-in-place" },
    });
    const map = ownershipMap(index(), { "a.md": [c] });
    expect(map.entries[0]).toMatchObject({ kind: "bound" });
    expect(map.unresolved.ambiguous).toEqual([]);
  });
});

describe("carriesDuplicateId", () => {
  it("flags every unit carrying a repeated directive id even when the title omits it, and never flags id-less or prefix-matched units", () => {
    const body = [
      "---",
      "title: Doc",
      "stage: DESIGN",
      "---",
      "",
      questionDirective("", "OQ-1"),
      "",
      "First question without id in title?",
      "",
      questionDirective("", "OQ-1"),
      "",
      "Second question without id in title?",
      "",
      questionDirective("", "OQ-10"),
      "",
      "About OQ-1 vs OQ-10?",
      "",
      "<!-- vantage: question -->",
      "",
      "Id-less question mentioning OQ-1?",
      "",
    ].join("\n");
    const index = indexOf({ "a.md": body }, STAGES);
    const questions = index.documents[0].questions;
    expect(questions.map((q) => carriesDuplicateId(index, q))).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });

  it("reads duplication from the live scan for a unit painted before the duplication, and clears when fixed", () => {
    const single = indexOf({ "a.md": doc(own("OQ-A1")) }, STAGES);
    const paintedBefore = single.documents[0].questions[0];
    const duplicated = indexOf(
      { "a.md": doc(own("OQ-A1"), "", own("OQ-A1")) },
      STAGES,
    );
    expect(carriesDuplicateId(duplicated, paintedBefore)).toBe(true);
    const paintedTwin = duplicated.documents[0].questions[0];
    expect(carriesDuplicateId(single, paintedTwin)).toBe(false);
  });
});

describe("reply outcomes and document evidence (answer-publication §3.3)", () => {
  const BLOCKED = "\u{1F512}";
  const index = indexOf(
    {
      "a.md": doc(
        q("OQ-A1"),
        "",
        q("OQ-B1", BLOCKED),
        "",
        q("OQ-R1", "\u2705"),
      ),
    },
    STAGES,
  );
  const [open, blocked, ruled] = index.documents[0].questions;
  const reply = (patch: Partial<CommentReaction> = {}): CommentReaction => ({
    actor: "agent",
    kind: "addressed",
    summary: "s",
    before_text: "",
    after_text: "",
    timestamp: 10,
    ...patch,
  });

  it("evaluates all reply outcomes on open and blocked questions", () => {
    expect(
      lifecycleOf(open, [
        comment({ reactions: [reply({ outcome: "recorded" })] }),
      ]),
    ).toBe("Agent replied — document still open");
    expect(
      lifecycleOf(blocked, [
        comment({ reactions: [reply({ outcome: "recorded" })] }),
      ]),
    ).toBe("Agent replied — document still open");
    expect(
      lifecycleOf(open, [
        comment({ reactions: [reply({ outcome: "deferred" })] }),
      ]),
    ).toBe("Waiting on the agent");
    expect(
      lifecycleOf(open, [
        comment({ reactions: [reply({ outcome: "clarification" })] }),
      ]),
    ).toBe("Agent replied, question still open");
    expect(lifecycleOf(open, [comment({ reactions: [reply()] })])).toBe(
      "Agent replied, question still open",
    );
    expect(
      lifecycleOf(ruled, [
        comment({ reactions: [reply({ outcome: "recorded" })] }),
      ]),
    ).toBe("Ruling recorded");
  });

  it("uses only the latest agent reaction for the current round, superseding earlier outcomes", () => {
    // Later absent-outcome reaction supersedes earlier deferred or recorded
    expect(
      lifecycleOf(open, [
        comment({
          reactions: [
            reply({ outcome: "deferred", timestamp: 10 }),
            reply({ timestamp: 20 }),
          ],
        }),
      ]),
    ).toBe("Agent replied, question still open");

    expect(
      lifecycleOf(open, [
        comment({
          reactions: [
            reply({ outcome: "recorded", timestamp: 10 }),
            reply({ timestamp: 20 }),
          ],
        }),
      ]),
    ).toBe("Agent replied, question still open");

    // Later recorded supersedes earlier deferred
    expect(
      lifecycleOf(open, [
        comment({
          reactions: [
            reply({ outcome: "deferred", timestamp: 10 }),
            reply({ outcome: "recorded", timestamp: 20 }),
          ],
        }),
      ]),
    ).toBe("Agent replied — document still open");
  });

  it("keeps newer reviewer follow-ups and edits pending via round-aware rules", () => {
    // Reviewer follow-up after recorded reply
    expect(
      lifecycleOf(open, [
        comment({
          reactions: [
            reply({ outcome: "recorded", timestamp: 10 }),
            {
              actor: "reviewer",
              kind: "needs_clarification",
              summary: "follow-up",
              before_text: "",
              after_text: "",
              timestamp: 20,
            },
          ],
        }),
      ]),
    ).toBe("Response saved, waiting for agent");

    // Out-of-order agent recorded reply for an older round
    expect(
      lifecycleOf(open, [
        comment({
          reactions: [
            {
              actor: "reviewer",
              kind: "needs_clarification",
              summary: "follow-up",
              before_text: "",
              after_text: "",
              timestamp: 20,
            },
            reply({ outcome: "recorded", timestamp: 30, answers_round: 0 }),
          ],
        }),
      ]),
    ).toBe("Response saved, waiting for agent");

    // Reviewer edit after recorded reply
    expect(
      lifecycleOf(open, [
        comment({
          edited_at: 25,
          reactions: [reply({ outcome: "recorded", timestamp: 10 })],
        }),
      ]),
    ).toBe("Response saved, waiting for agent");
  });

  it("composes with reply_coverage: current applies outcome, other never settles, unknown still applies outcome while preserving cue", () => {
    const currentRecorded = comment({
      reactions: [reply({ outcome: "recorded" })],
      reply_coverage: [{ reaction_index: 0, covers: "current" }],
    });
    expect(lifecycleOf(open, [currentRecorded])).toBe(
      "Agent replied — document still open",
    );
    expect(replyCoverageLabel(currentRecorded, 0)).toBe(
      "reply to the current wording",
    );

    const currentDeferred = comment({
      reactions: [reply({ outcome: "deferred" })],
      reply_coverage: [{ reaction_index: 0, covers: "current" }],
    });
    expect(lifecycleOf(open, [currentDeferred])).toBe("Waiting on the agent");
    expect(replyCoverageLabel(currentDeferred, 0)).toBe(
      "reply to the current wording",
    );

    const currentClarification = comment({
      reactions: [reply({ outcome: "clarification" })],
      reply_coverage: [{ reaction_index: 0, covers: "current" }],
    });
    expect(lifecycleOf(open, [currentClarification])).toBe(
      "Agent replied, question still open",
    );
    expect(replyCoverageLabel(currentClarification, 0)).toBe(
      "reply to the current wording",
    );

    const currentAbsent = comment({
      reactions: [reply()],
      reply_coverage: [{ reaction_index: 0, covers: "current" }],
    });
    expect(lifecycleOf(open, [currentAbsent])).toBe(
      "Agent replied, question still open",
    );
    expect(replyCoverageLabel(currentAbsent, 0)).toBe(
      "reply to the current wording",
    );

    for (const outcome of ["recorded", "deferred", "clarification"] as const) {
      expect(
        lifecycleOf(open, [
          comment({
            reactions: [reply({ outcome })],
            reply_coverage: [{ reaction_index: 0, covers: "other" }],
          }),
        ]),
      ).toBe("Response saved, waiting for agent");
    }

    const unknownRecorded = comment({
      reactions: [reply({ outcome: "recorded" })],
      reply_coverage: [{ reaction_index: 0, covers: "unknown" }],
    });
    expect(lifecycleOf(open, [unknownRecorded])).toBe(
      "Agent replied — document still open",
    );
    expect(replyCoverageLabel(unknownRecorded, 0)).toBe("coverage unknown");

    const unknownDeferred = comment({
      reactions: [reply({ outcome: "deferred" })],
      reply_coverage: [{ reaction_index: 0, covers: "unknown" }],
    });
    expect(lifecycleOf(open, [unknownDeferred])).toBe("Waiting on the agent");
    expect(replyCoverageLabel(unknownDeferred, 0)).toBe("coverage unknown");

    const unknownClarification = comment({
      reactions: [reply({ outcome: "clarification" })],
      reply_coverage: [{ reaction_index: 0, covers: "unknown" }],
    });
    expect(lifecycleOf(open, [unknownClarification])).toBe(
      "Agent replied, question still open",
    );
    expect(replyCoverageLabel(unknownClarification, 0)).toBe(
      "coverage unknown",
    );
  });

  it("follows multi-comment precedence in exact §3.3 order", () => {
    const pendingC = comment();
    const clarificationC = comment({
      reactions: [reply({ outcome: "clarification" })],
    });
    const recordedC = comment({
      reactions: [reply({ outcome: "recorded" })],
    });
    const deferredC = comment({
      reactions: [reply({ outcome: "deferred" })],
    });
    const absentC = comment({
      reactions: [reply()],
    });

    // 1. Any pending beats clarification, recorded, deferred, absent
    expect(
      lifecycleOf(open, [clarificationC, recordedC, deferredC, pendingC]),
    ).toBe("Response saved, waiting for agent");
    // 2. Any clarification beats recorded, deferred, absent
    expect(lifecycleOf(open, [recordedC, deferredC, clarificationC])).toBe(
      "Agent replied, question still open",
    );
    // 3. Recorded beats deferred and absent; deferred beats absent
    expect(lifecycleOf(open, [absentC, deferredC, recordedC])).toBe(
      "Agent replied — document still open",
    );
    expect(lifecycleOf(open, [absentC, deferredC])).toBe(
      "Waiting on the agent",
    );
    // 4. Absent only
    expect(lifecycleOf(open, [absentC])).toBe(
      "Agent replied, question still open",
    );
  });

  it("never produces successful verification on negative document evidence even with a recorded reply", () => {
    const painted = index.documents[0].questions[0];
    const recordedComment = comment({
      question_id: "OQ-A1",
      reactions: [reply({ outcome: "recorded" })],
    });
    const statusFor = (
      live: Record<string, string>,
      mutate?: (idx: ReturnType<typeof indexOf>) => ReturnType<typeof indexOf>,
      pairing?: Parameters<typeof ownershipMap>[2],
    ) => {
      const idx = mutate
        ? mutate(indexOf(live, STAGES))
        : indexOf(live, STAGES);
      const map = ownershipMap(idx, { "a.md": [recordedComment] }, pairing);
      return lifecycleFor(map, idx, painted, true);
    };

    // Compacted in Decision Ledger -> Compacted
    const ledger = [
      "",
      "## Decision Ledger",
      "",
      "| ID | Decision |",
      "| --- | --- |",
      "| OQ-A1 | Ruled |",
      "",
    ].join("\n");
    expect(statusFor({ "a.md": doc(own("OQ-B1"), ledger) })).toBe("Compacted");

    // Removed ID -> Question removed from document
    expect(statusFor({ "a.md": doc(own("OQ-B1")) })).toBe(
      "Question removed from document",
    );

    // Duplicate ID -> Id appears more than once
    expect(statusFor({ "a.md": doc(q("OQ-A1"), "", q("OQ-A1")) })).toBe(
      "Id appears more than once",
    );

    // ID outside a directive -> Id outside a directive
    expect(statusFor({ "a.md": doc(own("OQ-B1"), "", "See OQ-A1.") })).toBe(
      "Id outside a directive",
    );

    // Refused, skipped, unreadable scans
    expect(
      statusFor({ "other.md": doc(own("OQ-B1")) }, (i) => ({
        ...i,
        refused: true,
      })),
    ).toBe("Not checked — scan refused");
    expect(
      statusFor({ "other.md": doc(own("OQ-B1")) }, (i) => ({
        ...i,
        skipped: [{ path: "a.md", size: 1 }],
      })),
    ).toBe("Not checked — too large to scan");
    expect(
      statusFor({ "other.md": doc(own("OQ-B1")) }, (i) => ({
        ...i,
        unreadable: [{ path: "a.md", reason: "bad" }],
      })),
    ).toBe("Not checked — scan failed");

    // Unpaired readings (missing evidence, sample_changed, hash mismatch)
    expect(
      statusFor({ "a.md": doc(own("OQ-A1")) }, undefined, {
        evidence: {},
        hashes: { "a.md": "h1" },
      }),
    ).toBe("Checking");
    expect(
      statusFor({ "a.md": doc(own("OQ-A1")) }, undefined, {
        evidence: {
          "a.md": {
            boot_id: "b",
            document_generation: 1,
            content_hash: "h1",
            mutation_revision: 1,
            sample_changed: true,
          },
        },
        hashes: { "a.md": "h1" },
      }),
    ).toBe("Checking");
    expect(
      statusFor({ "a.md": doc(own("OQ-A1")) }, undefined, {
        evidence: {
          "a.md": {
            boot_id: "b",
            document_generation: 1,
            content_hash: "other",
            mutation_revision: 1,
            sample_changed: false,
          },
        },
        hashes: { "a.md": "h1" },
      }),
    ).toBe("Checking");
  });
});

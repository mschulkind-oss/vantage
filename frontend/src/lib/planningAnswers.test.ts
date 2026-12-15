/**
 * The answers waiting on the agent on the planning page, and what they take
 * off the human's plate (`docs/reference/planning-index.md` §6.7): a comment
 * pending for the agent anywhere in a question's unit answers it.
 */
import { describe, expect, it } from "vitest";
import {
  filterKeepsQuestion,
  type PlanningQuestion,
} from "vantage-md/planning";
import {
  answeredPerSection,
  needYou,
  pendingAnswers,
  questionKey,
} from "./planningAnswers";
import { needYouDocuments } from "../hooks/usePlanningPageInputs";
import {
  allQuestionsByPath,
  listedQuestions,
  sectionsOf,
  understoodFilter,
} from "./planningPages";
import { filterFormsIndex, indexOf, questionDirective } from "../test/planning";
import type { ReviewComment } from "../types";

const OPEN = "\u{1F4AC}";
const ANSWERED = "✅";

/** A numbered question with a body paragraph, so its unit spans lines. */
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

const TREE: Record<string, string> = {
  "roadmap.md": "# Roadmap\n\n1. [A](a.md)\n",
  "plans/roadmap.md": "# Plans\n\n1. [B](../b.md)\n2. [A2](../a.md#OQ-A2)\n",
  "a.md": doc(q("OQ-A1"), q("OQ-A2"), q("OQ-A3", ANSWERED)),
  "b.md": doc(q("OQ-B1")),
  "c.md": doc(q("OQ-C1")),
};
const STAGES = { stages: { DESIGN: "open" as const } };
const index = indexOf(TREE, STAGES);
const sections = sectionsOf(index, "roadmap.md");
const listed = listedQuestions(index, sections);
const byId = (id: string): PlanningQuestion =>
  listed.find((question) => question.id === id)!;

let ids = 0;
/** A comment on the line `line` of `question`'s document. */
function on(
  target: number | PlanningQuestion,
  patch: Partial<ReviewComment> = {},
): ReviewComment {
  const line = typeof target === "number" ? target : target.unitLine;
  return {
    id: `c${++ids}`,
    comment: "An answer.",
    created_at: 0,
    reactions: [],
    ...(typeof target === "number"
      ? {}
      : { question_id: target.id ?? undefined }),
    anchor: {
      source_line: line,
      block_text_hash: "00000000",
      selection_offset: 0,
      selection_length: 0,
    },
    ...patch,
  };
}

const agentReply = {
  actor: "agent" as const,
  kind: "addressed" as const,
  summary: "Done.",
  before_text: "",
  after_text: "",
  timestamp: 10,
};

describe("pendingAnswers", () => {
  it("answers the question whose unit holds a pending comment's line, from its title down", () => {
    const a1 = byId("OQ-A1");
    const title = on(a1);
    const leaning = on(a1);
    const { groups, answered } = pendingAnswers(
      listed,
      { "a.md": [title, leaning] },
      {},
    );
    expect(groups).toEqual([{ path: "a.md", comments: [title, leaning] }]);
    expect([...answered]).toEqual([questionKey(a1)]);
  });

  it("answers nothing with a comment the agent has answered, or one dismissed", () => {
    const a1 = byId("OQ-A1");
    const { groups, answered } = pendingAnswers(
      listed,
      {
        "a.md": [
          on(a1, { reactions: [agentReply] }),
          on(a1, { resolved: true }),
        ],
      },
      {},
    );
    expect(groups).toEqual([]);
    expect(answered.size).toBe(0);
  });

  it("answers nothing with a comment outside every listed question", () => {
    const { answered } = pendingAnswers(listed, { "a.md": [on(1)] }, {});
    expect(answered.size).toBe(0);
  });

  it("owns a stale-line comment to no question, and counts it unplaced", () => {
    const a1 = byId("OQ-A1");
    const stale = on(a1.unitLine);
    const { groups, answered, unplaced } = pendingAnswers(
      listed,
      { "a.md": [stale] },
      {},
    );
    expect(groups).toEqual([]);
    expect(answered.size).toBe(0);
    expect(unplaced).toBe(1);
  });

  // Seam 3: when `allByPath` supplies the full document question list and two
  // questions share an id, no comment bound to that id is credited even when
  // only one of the duplicates is listed.  The comment is counted `unplaced`
  // and preserved, never silently lost.
  it("counts a bound comment unplaced when two questions share its id in the document", () => {
    const a1 = byId("OQ-A1");
    const comment = on(a1);
    const byPath = { "a.md": [comment] };
    // Simulate a document index that has two OQ-A1 questions (a duplicate id).
    // `listed` still has exactly one, so without `allByPath` it would be credited.
    const dupA1 = { ...a1 };
    const allByPath = { "a.md": [a1, dupA1] as typeof listed };
    const result = pendingAnswers(listed, byPath, {}, undefined, allByPath);
    expect(result.unplaced).toBe(1);
    expect([...result.answered]).toEqual([]);
    // Without allByPath the same comment IS credited (demonstrating the regression).
    const withoutAll = pendingAnswers(listed, byPath, {});
    expect([...withoutAll.answered]).toContain(questionKey(a1));
  });

  // The pages build the universe with `allQuestionsByPath(index)` and pass it
  // to every pendingAnswers / commentsByQuestion call, so a duplicate id in the
  // index whose twin is not listed credits no card.
  it("allQuestionsByPath lists every raw question of each indexed document", () => {
    const index = filterFormsIndex();
    const all = allQuestionsByPath(index);
    for (const doc of index.documents) {
      expect(all[doc.path]).toBe(doc.questions);
    }
    const a1 = byId("OQ-A1");
    const dup = { ...a1, line: a1.line + 500, unitLine: a1.unitLine + 500 };
    const dupAll = { [a1.path]: [a1, dup] };
    const result = pendingAnswers(
      listed,
      { "a.md": [on(a1)] },
      {},
      undefined,
      dupAll,
    );
    expect(result.answered.size).toBe(0);
    expect(result.unplaced).toBe(1);
  });

  // The real scanner, not a hand-built duplicate: two question runs declaring
  // one id are both unassigned, so the guard sees them and nobody is credited.
  it("credits no question for a comment bound to an id two real runs declare", () => {
    const dupIndex = indexOf(
      {
        "roadmap.md": "# Roadmap\n\n1. [D](d.md)\n",
        "d.md": doc(q("OQ-A1"), q("OQ-A1")),
      },
      STAGES,
    );
    const dupDoc = dupIndex.documents.find((d) => d.path === "d.md")!;
    expect(dupDoc.questions.map((x) => x.id)).toEqual([null, null]);
    const dupListed = listedQuestions(
      dupIndex,
      sectionsOf(dupIndex, "roadmap.md"),
    );
    expect(dupListed).toHaveLength(2);
    const comment = on(dupDoc.questions[0]!, { question_id: "OQ-A1" });
    const result = pendingAnswers(
      dupListed,
      { "d.md": [comment] },
      {},
      undefined,
      allQuestionsByPath(dupIndex),
    );
    expect(result.answered.size).toBe(0);
    expect(result.groups).toEqual([]);
    expect(result.unplaced).toBe(1);
  });

  it("takes a rendered card's report over placement, for that question alone", () => {
    const a1 = byId("OQ-A1");
    const a2 = byId("OQ-A2");
    const comments = [on(a1)];
    const byPath = { "a.md": comments };
    // The card read the comment as OQ-A2's, from its rendered block.
    const reported = pendingAnswers(listed, byPath, {
      [questionKey(a2)]: { ids: [comments[0].id], question: a2, comments },
    });
    expect([...reported.answered]).toEqual([questionKey(a2)]);
    // A report read from other comments says nothing of these.
    const stale = pendingAnswers(listed, byPath, {
      [questionKey(a2)]: { ids: [comments[0].id], question: a2, comments: [] },
    });
    expect([...stale.answered]).toEqual([questionKey(a1)]);
  });
});

describe("needYou", () => {
  const none = new Set<string>();

  it("is the index's own counts with nothing answered", () => {
    const counts = needYou(index, sections, none);
    expect(Object.fromEntries(counts.roadmaps)).toEqual({
      "plans/roadmap.md": 2,
      "roadmap.md": 2,
    });
    expect(counts.others).toBe(sections.onOtherRoadmaps.length);
    expect(counts.nothing).toBe(false);
  });

  it("takes each answered question off every roadmap that routes it, and off the others line", () => {
    const counts = needYou(
      index,
      sections,
      new Set([questionKey(byId("OQ-A2")), questionKey(byId("OQ-B1"))]),
    );
    // OQ-A2 is routed by both; OQ-B1 by the other roadmap alone.
    expect(Object.fromEntries(counts.roadmaps)).toEqual({
      "plans/roadmap.md": 0,
      "roadmap.md": 1,
    });
    expect(counts.others).toBe(0);
    expect(counts.nothing).toBe(false);
  });

  it("says nothing needs you once every open question is answered, ✅ ones aside", () => {
    const open = ["OQ-A1", "OQ-A2", "OQ-B1", "OQ-C1"].map((id) =>
      questionKey(byId(id)),
    );
    const counts = needYou(index, sections, new Set(open));
    expect(counts.nothing).toBe(true);
    // The ✅ question awaits compaction, an agent's request, not the human:
    // it is in no roadmap's count.
    expect(counts.roadmaps.get("roadmap.md")).toBe(0);
    // One open question unanswered, and something needs you.
    expect(needYou(index, sections, new Set(open.slice(1))).nothing).toBe(
      false,
    );
  });
});

describe("answeredPerSection", () => {
  it("counts each question section's answered entries, and leaves out a section with none", () => {
    const answered = new Set(
      ["OQ-A1", "OQ-C1"].map((id) => questionKey(byId(id))),
    );
    // Needs you lists A1 and A2; Not on a roadmap, C1.
    expect(Object.fromEntries(answeredPerSection(sections, answered))).toEqual({
      "needs-you": 1,
      unrouted: 1,
    });
    expect(answeredPerSection(sections, new Set()).size).toBe(0);
  });
});

describe("needYouDocuments", () => {
  it("names every listed document holding an open or ✅ question, under any roadmap", () => {
    // b.md is routed only by the other roadmap, c.md by none: their answers
    // count all the same.
    expect(needYouDocuments(index, "roadmap.md")).toEqual([
      "a.md",
      "b.md",
      "c.md",
    ]);
  });
});

describe("under a planning filter (planning-index.md §6.7)", () => {
  /** The filter's keep predicate, as the page builds it. */
  const keepsOf = (text: string) => {
    const filter = understoodFilter(text)!;
    return (question: PlanningQuestion) =>
      filterKeepsQuestion(filter, question);
  };

  it("places over every listed question, then narrows to the kept ones, saying how many it leaves out", () => {
    const a1 = byId("OQ-A1");
    const c1 = byId("OQ-C1");
    const byPath = {
      "a.md": [on(a1)],
      "c.md": [on(c1), on(c1)],
    };
    const { groups, answered, leftOutQuestions } = pendingAnswers(
      listed,
      byPath,
      {},
      keepsOf("path:a.md"),
    );
    expect(groups).toEqual([{ path: "a.md", comments: byPath["a.md"] }]);
    expect([...answered]).toEqual([questionKey(a1)]);
    expect(leftOutQuestions).toBe(1);
    // With no filter, nothing is left out.
    expect(pendingAnswers(listed, byPath, {}).leftOutQuestions).toBe(0);
  });

  // The fixture of forms' docs/design/a.md: OQ-A4, ✅, nested in OQ-A3, open.
  it("leaves out a comment on a hidden ✅ question nested in a kept open one, never crediting it to the kept one", () => {
    const forms = filterFormsIndex();
    const all = forms.documents.flatMap((document) => document.questions);
    const of = (id: string) => all.find((q) => q.id === id)!;
    const [a3, a4] = [of("OQ-A3"), of("OQ-A4")];
    // A4's unit is inside A3's, so placement by line alone over A3 would
    // take the comment for A3's.
    expect(a4.unitLine).toBeGreaterThan(a3.unitLine);
    expect(a4.unitEndLine).toBeLessThanOrEqual(a3.unitEndLine);
    const comment = on(a4);
    const byPath = { "docs/design/a.md": [comment] };
    const filtered = pendingAnswers(all, byPath, {}, keepsOf("is:open"));
    expect(filtered).toEqual({
      groups: [],
      answered: new Set(),
      leftOutQuestions: 1,
      unplaced: 0,
    });
    // Over the kept questions alone no question has its id: unowned, never A3's.
    const kept = all.filter(keepsOf("is:open"));
    const keptAnswers = pendingAnswers(kept, byPath, {});
    expect([...keptAnswers.answered]).toEqual([]);
    expect(keptAnswers.unplaced).toBe(1);
    // Unfiltered, it is A4's.
    expect([...pendingAnswers(all, byPath, {}).answered]).toEqual([
      questionKey(a4),
    ]);
  });

  it("recounts each roadmap's need-you numbers over the kept questions", () => {
    const filtered = sectionsOf(index, "roadmap.md", "path:a.md");
    const keeps = keepsOf("path:a.md");
    // The filtered sections' own counts, with nothing answered.
    expect(
      Object.fromEntries(needYou(index, filtered, new Set(), keeps).roadmaps),
    ).toEqual({ "plans/roadmap.md": 1, "roadmap.md": 2 });
    // Answering B1, which the filter hides, takes nothing more off; A1 does.
    const counts = needYou(
      index,
      filtered,
      new Set([questionKey(byId("OQ-B1")), questionKey(byId("OQ-A1"))]),
      keeps,
    );
    expect(Object.fromEntries(counts.roadmaps)).toEqual({
      "plans/roadmap.md": 1,
      "roadmap.md": 1,
    });
    // Every open question it keeps answered: nothing it keeps needs you.
    expect(
      needYou(
        index,
        filtered,
        new Set(["OQ-A1", "OQ-A2"].map((id) => questionKey(byId(id)))),
        keeps,
      ).nothing,
    ).toBe(true);
  });
});

describe("reply outcomes in pendingAnswers, needYou, and answeredPerSection", () => {
  const replyWith = (
    outcome?: "recorded" | "clarification" | "deferred",
    timestamp = 10,
  ) => ({
    ...agentReply,
    timestamp,
    ...(outcome !== undefined ? { outcome } : {}),
  });

  it("excludes unrecorded recorded and deferred questions from Needs you and keeps them in Copy answers", () => {
    const a1 = byId("OQ-A1");
    const a2 = byId("OQ-A2");
    const a3 = byId("OQ-A3"); // ✅ answered in TREE
    const cRecorded = on(a1, { reactions: [replyWith("recorded")] });
    const cDeferred = on(a2, { reactions: [replyWith("deferred")] });
    const cAlreadyRuled = on(a3, { reactions: [replyWith("recorded")] });

    const { groups, answered } = pendingAnswers(
      listed,
      { "a.md": [cRecorded, cDeferred, cAlreadyRuled] },
      {},
    );
    expect(groups).toEqual([
      { path: "a.md", comments: [cRecorded, cDeferred] },
    ]);
    expect([...answered]).toEqual([questionKey(a1), questionKey(a2)]);

    const counts = needYou(index, sections, answered);
    expect(counts.roadmaps.get("roadmap.md")).toBe(0);
    expect(counts.roadmaps.get("plans/roadmap.md")).toBe(1);
    expect(Object.fromEntries(answeredPerSection(sections, answered))).toEqual({
      "needs-you": 2,
    });
  });

  it("returns clarification and absent-outcome replies to Needs you and leaves them out of Copy answers", () => {
    const a1 = byId("OQ-A1");
    const a2 = byId("OQ-A2");
    const cClarify = on(a1, { reactions: [replyWith("clarification")] });
    const cAbsent = on(a2, { reactions: [replyWith(undefined)] });

    const { groups, answered } = pendingAnswers(
      listed,
      { "a.md": [cClarify, cAbsent] },
      {},
    );
    expect(groups).toEqual([]);
    expect(answered.size).toBe(0);
    expect(needYou(index, sections, answered).roadmaps.get("roadmap.md")).toBe(
      2,
    );
    expect(answeredPerSection(sections, answered).size).toBe(0);
  });

  it("applies §3.3 multi-comment precedence and latest-reaction superseding", () => {
    const a1 = byId("OQ-A1");
    const a2 = byId("OQ-A2");

    // clarification beats recorded on the same question -> returns to Needs you
    const recorded = on(a1, { reactions: [replyWith("recorded")] });
    const clarify = on(a1, { reactions: [replyWith("clarification")] });
    const res1 = pendingAnswers(listed, { "a.md": [recorded, clarify] }, {});
    expect(res1.answered.has(questionKey(a1))).toBe(false);
    expect(res1.groups).toEqual([]);

    // pending beats clarification -> stays agent-owned
    const pending = on(a1);
    const res2 = pendingAnswers(listed, { "a.md": [clarify, pending] }, {});
    expect(res2.answered.has(questionKey(a1))).toBe(true);
    expect(res2.groups).toEqual([{ path: "a.md", comments: [pending] }]);

    // later absent-outcome supersedes earlier deferred -> returns to Needs you
    const superseded = on(a2, {
      reactions: [replyWith("deferred", 10), replyWith(undefined, 20)],
    });
    const res3 = pendingAnswers(listed, { "a.md": [superseded] }, {});
    expect(res3.answered.size).toBe(0);
    expect(res3.groups).toEqual([]);
  });

  it("composes with reply_coverage (current applies outcome, other stays pending, unknown applies outcome)", () => {
    const a1 = byId("OQ-A1");
    const a2 = byId("OQ-A2");
    const b1 = byId("OQ-B1");

    const otherClarify = on(a1, {
      reactions: [replyWith("clarification")],
      reply_coverage: [{ reaction_index: 0, covers: "other" }],
    });
    const unknownRecorded = on(a2, {
      reactions: [replyWith("recorded")],
      reply_coverage: [{ reaction_index: 0, covers: "unknown" }],
    });
    const unknownClarify = on(b1, {
      reactions: [replyWith("clarification")],
      reply_coverage: [{ reaction_index: 0, covers: "unknown" }],
    });

    const { groups, answered } = pendingAnswers(
      listed,
      { "a.md": [otherClarify, unknownRecorded], "b.md": [unknownClarify] },
      {},
    );
    expect(groups).toEqual([
      { path: "a.md", comments: [otherClarify, unknownRecorded] },
    ]);
    expect([...answered]).toEqual([questionKey(a1), questionKey(a2)]);

    const currentDeferred = on(a1, {
      reactions: [replyWith("deferred")],
      reply_coverage: [{ reaction_index: 0, covers: "current" }],
    });
    const currentClarify = on(a2, {
      reactions: [replyWith("clarification")],
      reply_coverage: [{ reaction_index: 0, covers: "current" }],
    });
    const currentRes = pendingAnswers(
      listed,
      { "a.md": [currentDeferred, currentClarify] },
      {},
    );
    expect(currentRes.groups).toEqual([
      { path: "a.md", comments: [currentDeferred] },
    ]);
    expect([...currentRes.answered]).toEqual([questionKey(a1)]);
  });

  it("never credits unbound comments to any question regardless of outcome", () => {
    const unboundRecorded = on(1, { reactions: [replyWith("recorded")] });
    const unboundDeferred = on(1, { reactions: [replyWith("deferred")] });
    const unboundPending = on(1);

    const { groups, answered, unplaced } = pendingAnswers(
      listed,
      { "a.md": [unboundRecorded, unboundDeferred, unboundPending] },
      {},
    );
    expect(groups).toEqual([]);
    expect(answered.size).toBe(0);
    expect(unplaced).toBe(1);
  });
});

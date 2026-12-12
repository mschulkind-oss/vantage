/**
 * `##` section scanning and `deriveRoadmapBoard`
 * (`docs/design/roadmap-milestones-and-overview.md` §2).
 */
import { describe, expect, it } from "vitest";
import {
  deriveRoadmapBoard,
  scanPlanningDocument,
  type PlanningDocument,
  type RoadmapBoardAvailable,
} from "vantage-md/planning";
import { indexOf, questionDirective } from "../test/planning";

function scan(source: string, path = "roadmap.md"): PlanningDocument {
  const result = scanPlanningDocument(path, source, true);
  if (result.kind !== "planning") throw new Error(result.kind);
  return result.document;
}

const config = {
  stages: {
    SKETCH: "open",
    DECIDED: "ready",
    BUILT: "built",
    OLD: "done",
  } as const,
  roadmaps: ["roadmap.md"],
};
const doc = (stage: string, body = "") => `---\nstage: ${stage}\n---\n${body}`;
const oq = (id: string, mark = "\u{1F4AC}", blockedOn?: string) =>
  `1. ${mark} **${id}: A question?**\n\n   ${questionDirective(mark, id, "Yes.", blockedOn)}\n\n   _Leaning:_ yes.\n\n`;

function board(tree: Record<string, string>, cfg = config) {
  const result = deriveRoadmapBoard(indexOf(tree, cfg), "roadmap.md");
  if (!result.available) throw new Error("unavailable");
  return result as RoadmapBoardAvailable;
}

describe("sections of a scanned document", () => {
  it("reads ## headings with line and intro scope; ### stays inside", () => {
    const d = scan(
      "# T\n\n## One *a*\n\nFirst para\nwraps.\n\nSecond.\n\n- [x](a.md)\n\n### Sub\n\n[y](b.md)\n\n## Two\n\n- list\n",
    );
    expect(d.sections).toEqual([
      { heading: "One a", line: 3, scope: "First para wraps. Second." },
      { heading: "Two", line: 16, scope: null },
    ]);
  });

  it("ends scope at a list, code block, thematic break or heading", () => {
    for (const stop of ["- a", "```\nx\n```", "---", "### s"]) {
      const d = scan(`# T\n\n## H\n\nIntro\n\n${stop}\n\nLater para\n`);
      expect(d.sections[0]?.scope).toBe("Intro");
    }
  });

  it("emits a preface only when links precede the first ##", () => {
    expect(
      scan("# T\n\ntext\n\n## A\n").sections.map((s) => s.heading),
    ).toEqual(["A"]);
    expect(scan("# T\n\n[x](a.md)\n\n## A\n").sections[0]).toEqual({
      heading: null,
      line: 1,
      scope: null,
    });
    expect(scan("# T\n\n[x](a.md)\n").sections).toHaveLength(1);
    expect(scan("# T\n").sections).toEqual([]);
  });
});

describe("deriveRoadmapBoard", () => {
  it("is unavailable without a usable roadmap", () => {
    const tree = { "roadmap.md": doc("SKETCH", "## A\n") };
    expect(deriveRoadmapBoard(indexOf(tree, config), "other.md")).toEqual({
      available: false,
    });
    expect(
      deriveRoadmapBoard(
        indexOf(tree, { ...config, roadmaps: [] }),
        "roadmap.md",
      ),
    ).toEqual({ available: false });
    expect(
      deriveRoadmapBoard(indexOf({}, config), "roadmap.md").available,
    ).toBe(false);
  });

  it("counts stages, questions and blocked items per section in order", () => {
    const b = board({
      "roadmap.md": doc(
        "SKETCH",
        "## M1\n\nScope.\n\n- [a](a.md) [a#OQ-1](a.md#OQ-1) [a again](a.md)\n- [b](b.md#heading)\n- [self](roadmap.md)\n- [web](https://x.dev) [gone](gone.md)\n\n### Sub\n\n- [c](c.md)\n\n## M2\n\n- [a](a.md)\n\n## M3\n",
      ),
      "a.md": doc(
        "DECIDED",
        oq("OQ-1") + oq("OQ-2") + oq("OQ-3", "\u{1F512}", "c.md"),
      ),
      "b.md": doc("BUILT", oq("OQ-9")),
      "c.md": doc("SKETCH", oq("OQ-4")),
      "free.md": doc("SKETCH"),
      "unstaged.md": "---\nstatus: draft\n---\n",
    });
    expect(b.sections.map((s) => s.heading)).toEqual(["M1", "M2", "M3"]);
    const [m1, m2, m3] = b.sections;
    expect(m1?.scope).toBe("Scope.");
    expect(m1?.items.map((i) => [i.target, i.fragment])).toEqual([
      ["a.md", null],
      ["a.md", "OQ-1"],
      ["b.md", "heading"],
      ["c.md", null],
    ]);
    expect(m1?.items.map((i) => i.openQuestions)).toEqual([2, 1, 0, 1]);
    expect(m1?.items.map((i) => i.blockedCount)).toEqual([1, 0, 0, 0]);
    expect(m1?.blockedItemCount).toBe(1);
    // a.md OQ-1, OQ-2 and c.md OQ-4; OQ-3 is blocked, b's is not routed.
    expect(m1?.openQuestionCount).toBe(3);
    expect(m1?.documentCount).toBe(3);
    expect(m1?.stageCounts).toEqual([
      { stage: "BUILT", role: "built", count: 1 },
      { stage: "DECIDED", role: "ready", count: 1 },
      { stage: "SKETCH", role: "open", count: 1 },
    ]);
    expect(m2?.openQuestionCount).toBe(2);
    expect(m3).toMatchObject({
      items: [],
      documentCount: 0,
      stageCounts: [],
      openQuestionCount: 0,
      blockedItemCount: 0,
    });
    expect(b.notOnRoadmap.documents.map((d) => d.path)).toEqual([
      "free.md",
      "unstaged.md",
    ]);
    expect(b.notOnRoadmap.stageCounts).toEqual([
      { stage: "SKETCH", role: "open", count: 1 },
      { stage: null, role: null, count: 1 },
    ]);
  });

  it("deduplicates questions by path and line within a section only", () => {
    const b = board({
      "roadmap.md": doc(
        "SKETCH",
        "## A\n\n- [a](a.md) [q](a.md#OQ-1)\n\n## B\n\n- [q](a.md#OQ-1)\n",
      ),
      "a.md": doc("SKETCH", oq("OQ-1")),
    });
    expect(b.sections.map((s) => s.openQuestionCount)).toEqual([1, 1]);
    expect(b.sections.map((s) => s.items.length)).toEqual([2, 1]);
  });

  it("shows a document linked in two milestones in both", () => {
    const b = board({
      "roadmap.md": doc("SKETCH", "## A\n\n[a](a.md)\n\n## B\n\n[a](a.md)\n"),
      "a.md": doc("SKETCH"),
    });
    expect(b.sections.map((s) => s.documentCount)).toEqual([1, 1]);
    expect(b.notOnRoadmap.documents).toEqual([]);
  });

  it("keeps a done document muted with no questions and stays out of the bucket", () => {
    const b = board({
      "roadmap.md": doc("SKETCH", "## A\n\n[old](old.md)\n"),
      "old.md": doc("OLD", oq("OQ-1")),
      "old2.md": doc("OLD"),
      "live.md": doc("SKETCH"),
    });
    expect(b.sections[0]?.items[0]).toMatchObject({
      target: "old.md",
      openQuestions: 0,
      blockedCount: 0,
    });
    expect(b.sections[0]?.stageCounts).toEqual([
      { stage: "OLD", role: "done", count: 1 },
    ]);
    expect(b.sections[0]?.openQuestionCount).toBe(0);
    expect(b.notOnRoadmap.documents.map((d) => d.path)).toEqual(["live.md"]);
  });

  it("counts a document's depends-on as blocked and missing stage last", () => {
    const b = board({
      "roadmap.md": doc("SKETCH", "## A\n\n[a](a.md) [n](n.md)\n"),
      "a.md": `---\nstage: BUILT\ndepends-on: c.md\n---\n`,
      "c.md": doc("SKETCH", oq("OQ-1")),
      "n.md": "---\nstatus: draft\n---\n",
    });
    expect(b.sections[0]?.items.map((i) => i.blockedCount)).toEqual([1, 0]);
    expect(b.sections[0]?.stageCounts.map((s) => s.stage)).toEqual([
      "BUILT",
      null,
    ]);
  });

  it("puts links before the first ## in a preface section", () => {
    const b = board({
      "roadmap.md": doc("SKETCH", "[a](a.md)\n\n## A\n"),
      "a.md": doc("SKETCH"),
    });
    expect(b.sections.map((s) => [s.heading, s.items.length])).toEqual([
      [null, 1],
      ["A", 0],
    ]);
  });
});

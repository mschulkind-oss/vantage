import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { withBlockedOn, writeFixture } from "../../perf/planning/fixture";

describe("planning scale fixture", () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("injects blocked-on onto OQ-9 without disturbing surrounding text", () => {
    const input = [
      "1. 🔒 **OQ-9: Is a blocked question declared without a button?**",
      "",
      "   <!-- vantage: question id=OQ-9 -->",
      "",
      "   It waits on the specimens above.",
    ].join("\n");

    expect(withBlockedOn(input)).toBe(
      [
        "1. 🔒 **OQ-9: Is a blocked question declared without a button?**",
        "",
        '   <!-- vantage: question id=OQ-9 blocked-on="the specimens above" -->',
        "",
        "   It waits on the specimens above.",
      ].join("\n"),
    );
  });

  it("throws when the open-questions source has no OQ-9 directive", () => {
    expect(() => withBlockedOn("<!-- vantage: question id=OQ-1 -->")).toThrow(
      "the open-questions source has no OQ-9 directive",
    );
  });

  it("writes a 45-document scale fixture with a full waiting page", () => {
    const parent = mkdtempSync(path.join(tmpdir(), "vantage-fixture-test-"));
    dirs.push(parent);

    const report = writeFixture(45, parent);

    expect(report.size).toBe(45);
    expect(report.sections.waiting).toBeGreaterThanOrEqual(12);
    expect(report.mix.cards).toBe(3.75);
    expect(Number(report.mix.kb.toFixed(1))).toBe(20.4);

    const firstCopy = readFileSync(
      path.join(report.dir, "docs/plans/p01-open-questions.md"),
      "utf8",
    );
    expect(firstCopy).toContain(
      '<!-- vantage: question id=OQ-9 blocked-on="the specimens above" -->',
    );
  });
});

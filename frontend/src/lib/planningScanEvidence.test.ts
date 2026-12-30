/**
 * What the shared scanner reads for the review store's ownership decisions: a
 * unit's source fingerprint (the server's `review.BuildUnit` hash), the
 * Decision Ledger's first-column ids, and the anchor hashes of a document's
 * blocks (`packages/vantage-md/src/planning/evidence.ts`).
 */
import { describe, expect, it } from "vitest";
import { scanPlanningDocument } from "vantage-md/planning";
import { hashBlockText } from "./reviewAnchor";
import {
  contentHash,
  blockTextHash,
  unitFingerprint,
} from "../../../packages/vantage-md/src/planning/evidence";

function planning(source: string) {
  const r = scanPlanningDocument("docs/design/x.md", source, false);
  if (r.kind !== "planning") throw new Error("not planning");
  return r.document;
}

const NL = String.fromCharCode(10);
const DOC = [
  "---",
  "status: in-review",
  "---",
  "# Title",
  "",
  "1. 💬 **OQ-A1: Alpha?**",
  "",
  '   <!-- vantage: question id=OQ-A1 leaning="x" -->',
  "",
  "   _Leaning:_ x",
  "",
  "2. 💬 **OQ-B1: Beta?**",
  "",
  '   <!-- vantage: question id=OQ-B1 leaning="x" -->',
  "",
  "   _Leaning:_ x",
  "",
  "## Decision Ledger",
  "",
  "| ID | Decision |",
  "| --- | --- |",
  "| OQ-C1 | Ruled long ago |",
  "| `OQ-C2` | Ruled |",
  "",
  "## After",
  "",
  "| ID | Decision |",
  "| --- | --- |",
  "| OQ-D1 | not a ledger |",
  "",
].join("\n");

describe("sha256 prefix", () => {
  it("matches the server's ContentHash vectors (sha256 first 128 bits)", () => {
    expect(contentHash("abc")).toBe("ba7816bf8f01cfea414140de5dae2223");
    expect(contentHash("line one\nline two")).toBe(
      "b6858b03a6cae635deeaeab09a74e598",
    );
  });
});

describe("planning scan evidence", () => {
  it("fingerprints a unit as the hash of its source lines", () => {
    const doc = planning(DOC);
    const a = doc.questions.find((q) => q.id === "OQ-A1");
    const unit = DOC.split(NL).slice(a!.unitLine - 1, a!.unitEndLine);
    expect(unit.join(NL)).toContain("OQ-A1: Alpha?");
    expect(a?.unitFingerprint).toBe(contentHash(unit.join(NL)));
  });

  it("ignores CR in the fingerprint, as the server does", () => {
    const crlf = planning(DOC.replace(/\n/g, "\r\n"));
    const lf = planning(DOC);
    expect(crlf.questions[0]?.unitFingerprint).toBe(
      lf.questions[0]?.unitFingerprint,
    );
  });

  it("reads ledger first-column ids under the Decision Ledger only", () => {
    expect(planning(DOC).ledgerIds).toEqual(["OQ-C1", "OQ-C2"]);
  });

  it("maps a block's anchor hash to its line, and a repeated one to 0", () => {
    const doc = planning(
      DOC.replace(
        "# Title",
        "# Title\n\nsame words\n\nsame words\n\nonly here",
      ),
    );
    expect(doc.blockLines[blockTextHash("only here")]).toBeGreaterThan(0);
    expect(doc.blockLines[blockTextHash("same words")]).toBe(0);
  });
});

describe("unit fingerprint across the two implementations", () => {
  // The same literal is pinned by internal/review's TestBuildUnitFingerprintMatchesScanner.
  it("equals the server's BuildUnit fingerprint for the same lines", () => {
    expect(unitFingerprint("a\r\nb c\r\nd", 2, 3)).toBe(
      "6f6a59d1a2c07723dfc69d6a6a7973d4",
    );
  });
});

describe("anchor block hash", () => {
  it("is the one the viewer stores in a comment anchor", () => {
    for (const text of [
      "Plain words.",
      "  Mixed   CASE\nand\tspace ",
      "ünïcode ✅",
    ]) {
      expect(blockTextHash(text)).toBe(hashBlockText(text));
    }
  });
});

describe("ledger entries", () => {
  const table = (heading: string, header: string, ...rows: string[]) =>
    [
      "---",
      "status: accepted",
      "---",
      "",
      heading,
      "",
      header,
      header.replace(/[^|]+/g, " --- "),
      ...rows,
      "",
    ].join("\n");

  it("pairs each column after the ID with its header, at the row's file line", () => {
    const doc = planning(
      table(
        "## Decision Ledger",
        "| ID | Decision |  | Date |",
        "| OQ-C1 | **A** — keep [it](x.md) | why | 2026-12-24 |",
        "| `OQ-C2` | Ruled |  |  |",
      ),
    );
    expect(doc.ledgerEntries).toEqual([
      {
        id: "OQ-C1",
        fields: [
          { label: "Decision", value: "A — keep it" },
          { label: "Detail", value: "why" },
          { label: "Date", value: "2026-12-24" },
        ],
        line: 9,
      },
      {
        id: "OQ-C2",
        fields: [{ label: "Decision", value: "Ruled" }],
        line: 10,
      },
    ]);
  });

  it.each([
    "## Decision Log",
    "## decision ledger",
    "## 4. Decision Log",
    "### 4.2 Decision Ledger",
  ])("reads the table under %j", (heading) => {
    const doc = planning(
      table(heading, "| ID | Decision |", "| OQ-C1 | Yes |"),
    );
    expect(doc.ledgerIds).toEqual(["OQ-C1"]);
    expect(doc.ledgerEntries?.map((e) => e.id)).toEqual(["OQ-C1"]);
  });

  it.each(["## Decision Logs", "## The Decision Log", "## Decisions"])(
    "reads nothing under %j",
    (heading) => {
      const doc = planning(
        table(heading, "| ID | Decision |", "| OQ-C1 | Yes |"),
      );
      expect(doc.ledgerIds).toEqual([]);
      expect(doc).not.toHaveProperty("ledgerEntries");
    },
  );

  it("keeps an ID with no filled column in ledgerIds and out of the entries", () => {
    const doc = planning(
      table("## Decision Ledger", "| ID | Decision |", "| OQ-C1 |  |"),
    );
    expect(doc.ledgerIds).toEqual(["OQ-C1"]);
    expect(doc).not.toHaveProperty("ledgerEntries");
  });

  it("keeps the first row of a repeated ID", () => {
    const doc = planning(
      table(
        "## Decision Ledger",
        "| ID | Decision |",
        "| OQ-C1 | First |",
        "| OQ-C1 | Second |",
      ),
    );
    expect(doc.ledgerEntries).toEqual([
      { id: "OQ-C1", fields: [{ label: "Decision", value: "First" }], line: 9 },
    ]);
  });

  it("stores at most 600 characters of a cell and 6 fields of a row", () => {
    const doc = planning(
      table(
        "## Decision Ledger",
        "| ID | A | B | C | D | E | F | G |",
        `| OQ-C1 | ${"x".repeat(600)} | ${"y".repeat(601)} | c | d | e | f | g |`,
      ),
    );
    const fields = doc.ledgerEntries?.[0]?.fields ?? [];
    expect(fields.map((f) => f.label)).toEqual(["A", "B", "C", "D", "E", "F"]);
    expect(fields[0]?.value).toBe("x".repeat(600));
    expect(fields[1]?.value).toBe(`${"y".repeat(599)}…`);
  });

  it("tracks parent listIsLoose in blockLines for single-paragraph items in a loose list", () => {
    const doc = planning(
      [
        "---",
        "stage: SKETCH",
        "---",
        "",
        "# Plan",
        "",
        "- Tight item in loose list",
        "",
        "- Loose item",
        "",
        "  Second paragraph",
        "",
      ].join("\n"),
    );
    expect(Object.values(doc.blockLines)).toContain(0);
  });
});

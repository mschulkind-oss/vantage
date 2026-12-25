---
title: "OQ hover preview cards — implementation plan"
date: 2026-12-24
status: accepted
stage: DECIDED
next: "Build s1: ledger entries in the planning scan"
planning-actions: none
depends-on: [oq-hover-preview.md]
tags: [frontend, planning, vantage-md, plan]
summary: "Build hand-off for the Open Question hover card: scanner ledger entries, a pure resolver, and one app-level card layer."
---

# OQ hover preview cards — implementation plan

**Status:** 2026-12-24. Ready to build; written against `a6b69a1c`. **Design:**
[`oq-hover-preview.md`](./oq-hover-preview.md), decided, with every question
ruled in its [Decision Ledger](./oq-hover-preview.md#decision-ledger).

Precedence: the design wins on behavior, the tree wins on fact (cosmetic drift
only: a moved line or a renamed helper with the same role), and this file is
advice and the first thing to be wrong. **Stop and report, committing
nothing,** when a test does not fail the way its task predicts, a file a task
names is dirty with someone else's work, a symbol a task names is gone, the fix
needs a file outside the task's fence, or a gate fails outside the task's scope.

**How this was checked.** The s1 and s2 tests ran red against `a6b69a1c`, and
those, the s3 component tests and the s3 browser spec ran green against a
throwaway prototype that was not kept. With it in place the whole frontend suite
passed (5,841 tests, these included), so no existing test needs rewriting except
the cache-schema pin in s1, which the prototype did not bump. Not run: the
`slugs.test.ts` case, the `anchoredMenuPosition` margin case, and the rest of the
browser suite.

## Map

| Path | Change | Task |
| :--- | :--- | :--- |
| `packages/vantage-md/src/planning/evidence.ts` | widen `LEDGER_HEADING`; `decisionLedgerRows` also yields the header row; new `PlanningLedgerEntry` type and `ledgerEntries` | s1 |
| `packages/vantage-md/src/planning/scan.ts` | optional `ledgerEntries` on `PlanningDocument`, emitted beside `ledgerIds` (~:1820) | s1 |
| `packages/vantage-md/src/planning/index.ts` | export the new type (s1), then the resolver and its type (s2) | s1, s2 |
| `frontend/src/planningScan/cache.ts` | `SCAN_CACHE_SCHEMA` 4 to 5, and its comment | s1 |
| `frontend/src/planningScan/cache.test.ts` | the `"4:abc:…"` pin (~:74) becomes `"5:abc:…"` | s1 |
| `frontend/src/lib/planningScanEvidence.test.ts`, `frontend/src/lib/oqAnchors.test.ts` | new cases | s1 |
| `packages/vantage-check/test/slugs.test.ts` | the ledger case, repeated for Decision Log | s1 |
| `packages/vantage-md/src/planning/preview.ts` | new: `OqPreview`, `resolveOqPreview` | s2 |
| `frontend/src/lib/oqPreview.test.ts` | new | s2 |
| `frontend/src/lib/popoverPosition.ts` and its test | optional `margin` on `anchoredMenuPosition` | s3 |
| `frontend/src/components/OqPreviewLayer.tsx` and its test | new: the card layer | s3 |
| `frontend/src/components/AppShell.tsx` | mount the layer after `<TooltipLayer />` (~:499) | s3 |
| `frontend/e2e/oq_preview.spec.ts`, `frontend/e2e/fixtures/oq_preview/` | new | s3 |

Docs are listed per task under [Ships with](#ships-with).

## Reuse

- **Link stamps:** `LINK_TARGET_ATTR` and `LINK_FRAGMENT_ATTR` from
  `frontend/src/hooks/usePlanningLinkBadges.ts`. `MarkdownViewer` stamps every
  Markdown link in both the document viewer and question cards. The fragment is
  already decoded, and a same-document link already names its own document.
- **Index access:** `usePlanningRepo()` for the repository, then
  `usePlanningStore.getState().byRepo[repo]` inside the event handler. Not
  `usePlanningIndex()`: it starts a scan, and it would re-render the layer on
  every push.
- **Layer shape:** `frontend/src/components/TooltipLayer.tsx` — document-level
  listeners, the `pointerRef` click guard, a hidden first render that is then
  measured, and `aria-describedby` put on the anchor and taken off again.
- **Placement:** `anchoredMenuPosition` with `align: "start"`. Measure
  `scrollHeight`, as `AnchoredMenu` does, and write styles to the node.
- **State:** `questionState(index, question)` from `sections.ts`, never
  `question.state`: a 🔒 with nothing live to wait on is open.
- **Test helpers:** `indexOf` and `questionDirective` in
  `frontend/src/test/planning.ts`; `serveFixture` in `frontend/e2e/ownServer.ts`;
  `openWithIndex` in `frontend/e2e/planningIndex.ts`.

## Traps

- **`LEDGER_HEADING` has three readers.** `ledgerIds`, the row anchors
  (`remarkDecisionLedgerAnchors.ts`) and the checker's anchor set
  (`packages/vantage-check/src/core/slugs.ts`) all go through
  `decisionLedgerRows`. Widening it gives **Decision Log** rows `#OQ-…` anchors
  and lets comments on them read *Compacted*. That is intended, since the design
  extends that same walk. Do not fork the regex to avoid it.
- **Do not add Decision Log to the style guide** (`styleGuide.ts`). Older
  viewers give those rows no anchor, so writers keep being told Decision Ledger.
- **The source hash does invalidate the scan cache, but bump the schema too.**
  `SCAN_CACHE_SCHEMA` is documented as bumped by hand for every stored shape.
- **A directive with no block after it is an orphan,** not a question. A test
  fixture whose list item ends at the directive yields a mention.
- **Never add documents to `frontend/e2e/fixtures/test_repo/`.**
  `planning_page.spec.ts` counts every document and question in it. Use the
  fixture of its own in s3.
- **`anchoredMenuPosition` keeps 16 px at each edge,** so it lays out a 343 px
  card at 375 px while the design's `min(440px, 100vw - 16px)` draws 359 px, and
  the card touches the right edge. Hence the `margin` argument, passed as 8.
- **Refocusing the link on Escape fires `focusin`,** which reopens the card.
  Suppress that one event.
- **A live reload can remove the anchor without a `pointerout`.** Start the
  close timer from `pointerover` on anything outside the link and card, not only
  from the anchor's own `pointerout`.
- **Dragging a selection out of the card would close it mid-drag.** Ignore
  `pointerover` and `pointerout` while `buttons !== 0`, and re-evaluate on
  `pointerup`.
- **`frontend/tsconfig.json` is solution-style:** type-check with
  `npx tsc --build frontend`, never `--noEmit`, which checks zero files.

## Tasks

### Task s1: Ledger entries in the planning scan

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run src/lib/planningScanEvidence.test.ts src/lib/oqAnchors.test.ts src/planningScan`
- **Criteria:**
  - **c1:** A table row under a Decision Ledger or Decision Log heading (any
    case, optional leading section number) yields a `ledgerEntries` item with its
    id, fields and file line.
  - **c2:** The bounds hold: 600 characters a value, 6 fields a row, first row
    wins, blank header reads `Detail`, empty cells skipped, and an id with no
    field stays in `ledgerIds` only.
  - **c3:** `ledgerEntries` is absent, not empty, when there is none.
  - **c4:** Decision Log rows carry `#OQ-…` anchors in the renderer, and the
    checker accepts links to them.
  - **c5:** `SCAN_CACHE_SCHEMA` is 5, and the docs under Ships with are updated.

**Settled (do not re-open):** "recognize both **`Decision Ledger`** and
**`Decision Log`** headings (case-insensitive, allowing an optional leading
section number or whitespace)"; "cap each cell's stored value at 600 characters
(appending `…` when truncated) and cap `fields` at 6 columns per row"; "keep the
**first** row"
([§1.2](./oq-hover-preview.md#12-scanner-extraction-pure)).

**Plan-altitude choices:** the 600 includes the `…`; whitespace in a value and
its label is collapsed; the six fields are the first six non-empty ones; a
section number is what `core/slugs.ts` accepts (`4`, `4.`, `4)`, `4.2`, `4a`).

**Contract:**

```ts
export interface PlanningLedgerEntry {
  id: string;
  fields: { label: string; value: string }[];
  /** File line of the row. */
  line: number;
}
```

**Tests first.** Append to `frontend/src/lib/planningScanEvidence.test.ts`:

```ts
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
});
```

Add to `describe("compacted question anchors")` in
`frontend/src/lib/oqAnchors.test.ts`:

```ts
  it.each(["## Decision Log", "## 4. Decision Ledger"])(
    "anchors the rows of a table under %j",
    async (heading) => {
      const dom = renderedDOM(
        await render(ledger().replace("## Decision Ledger", heading)),
      );
      expect(dom.querySelector("#OQ-D1")?.tagName).toBe("TR");
    },
  );
```

Change the pin in `cache.test.ts` to `"5:abc:Mozilla/5.0 (X11)"`. In
`packages/vantage-check/test/slugs.test.ts`, repeat the case that uses
`"## Decision Ledger"` (~:82) under `"## Decision Log"`.

Run Verify. Red: `ledgerEntries` is `undefined`, the Decision Log and numbered
headings yield no ids and no `TR`, and the schema reads 4. The "reads nothing
under" and "no filled column" cases pass already; they guard against overreach.

**Change:** `decisionLedgerRows` returns the table's header row beside each data
row; `ledgerEntries(root, lineOffset, textOf)` maps those. Pass
`parsed.bodyLineOffset`, as `blockLines` does.

**Gates:** Verify, then
`cd packages/vantage-check && npx vitest run test/slugs.test.ts test/references.test.ts test/planning.test.ts`,
then `npx tsc --build frontend`.

**Fences:** no change to `styleGuide.ts`, `rules/references.ts`, or `badges.ts`.

**Commit message:** `feat(planning): scan Decision Ledger and Decision Log rows`

**Report:** the red and green runs, and anything the tree forced.

### Task s2: Pure preview resolver

- **After:** s1
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run src/lib/oqPreview.test.ts`
- **Criteria:**
  - **c1:** `resolveOqPreview` is exported from `vantage-md/planning` and
    returns the three kinds in the design's order, or `null`.
  - **c2:** The id comes from the fragment first, then the link's whole text.
  - **c3:** A live question's state is the one its badge shows.

**Settled (do not re-open):** precedence `live-question`, `ledger-entry`,
`unstructured-mention`, `null`; an exact-shaped fragment is used as it is, and a
fragment in another case matches an id the document holds; otherwise the trimmed
link text, when all of it is an id
([§1.3](./oq-hover-preview.md#13-pure-preview-resolver)).

**Plan-altitude choices:** the excerpt collapses whitespace and drops the marker
and title before the 600 cap, using the same clipping helper as s1. It keeps the
leaning paragraph, which is part of the unit. A well-formed fragment the
document does not hold gives `null` and never falls through to the text.

**Contract:** `resolveOqPreview(index, targetPath, fragment, linkText): OqPreview | null`,
with `fragment: string | null` and `OqPreview` a union on `kind` with exactly the
fields the design lists.

**Tests first.** New `frontend/src/lib/oqPreview.test.ts`:

```ts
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
```

Red: every case fails with `resolveOqPreview is not a function`.

**Gates:** Verify, then `npx tsc --build frontend`.

**Fences:** no change to `badges.ts` or `sections.ts`; no frontend component.

**Commit message:** `feat(planning): resolve what an Open Question link previews`

**Report:** the red and green runs, and anything the tree forced.

### Task s3: Hover card layer

- **After:** s2
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run src/components/OqPreviewLayer.test.tsx src/lib/popoverPosition.test.ts src/lib/textContrast.test.ts`
- **Criteria:**
  - **c1:** Hover opens the card after 300 ms and keyboard focus at once, in
    both the document viewer and question cards, same-document links included.
  - **c2:** The card survives the pointer crossing onto it, closes 150 ms after
    it leaves, and closes on each dismissal the design lists; scrolling or
    pressing inside it does not close it.
  - **c3:** The card stays 8 px inside the window at 1280 and 375 px, moves
    nothing on the page, and makes no request.
  - **c4:** A normal click on the link still follows it.
  - **c5:** The card uses semantic color tokens only.
  - **c6:** The docs under Ships with describe the card.

**Settled (do not re-open):** the triggers, timings and dismissals in
[§2.2](./oq-hover-preview.md#22-triggers-interactive-grace-period-and-dismissal)
and the header and body in
[§2.3](./oq-hover-preview.md#23-card-presentation). One layer owns all state; no
`MarkdownViewer` or `PlanningQuestionCard` change.

**Plan-altitude choices:**

- The card is `role="group"` named `Preview of <id>`, not `role="tooltip"`,
  because it holds a link. The anchor gets `aria-describedby` while it is open.
- The scrolling body carries `data-oq-preview-body`; the header stays put.
- A mention gets no state pill, only the document's `status · stage`: nothing
  read says it was ruled. Its line is *Mentioned in this document, with no
  question or Decision Ledger row to show.*
- `z-[190]`: under menus (200) and tooltips (300).
- Tab is not intercepted. The card is portaled to the end of the page, so Tab
  from the link goes to the page's next control and closes the card. A keyboard
  reader follows the link for the rest.
- The close and open timers are separate, so moving from one link to another
  closes the first card at 150 ms and opens the second at 300 ms.
- Cheap, and yours: spacing, type sizes, pill styling, internal state shape.

**Tests first.** New `frontend/src/components/OqPreviewLayer.test.tsx`:

```tsx
/**
 * The Open Question hover card (`docs/design/oq-hover-preview.md` §2), driven
 * with the events a browser sends over links the app's own `MarkdownViewer`
 * rendered.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { MarkdownViewer } from "./MarkdownViewer";
import { OqPreviewLayer } from "./OqPreviewLayer";
import {
  resetPlanningTrackers,
  usePlanningStore,
} from "../stores/usePlanningStore";
import { useRepoStore } from "../stores/useRepoStore";
import { indexOf, questionDirective } from "../test/planning";

vi.mock("axios");

const HERE = "docs/here.md";
const BODY = [
  "See [live](a.md#OQ-1), [ruled](a.md#OQ-9), [OQ-9](a.md#decision-ledger),",
  "[mention](a.md#OQ-7), [missing](a.md#OQ-404), [own](#OQ-5) and",
  "[plain](a.md).",
  "",
  "OQ-5 is only named here.",
].join("\n");
const TREE = {
  [HERE]: `---\nstatus: accepted\n---\n\n${BODY}\n`,
  "docs/a.md": [
    "---",
    "status: accepted",
    "stage: DECIDED",
    "---",
    "",
    "1. \u{1F4AC} **OQ-1: Which way?**",
    "",
    `   ${questionDirective("\u{1F4AC}", "OQ-1", "Go left.")}`,
    "",
    "   Some background.",
    "",
    "## Decision Ledger",
    "",
    "| ID | Decision | Date |",
    "| --- | --- | --- |",
    "| OQ-9 | Keep it | 2026-12-24 |",
    "",
    "OQ-7 was dropped.",
    "",
  ].join("\n"),
};

function Go() {
  const navigate = useNavigate();
  return <button onClick={() => navigate("/elsewhere")}>go</button>;
}

function draw() {
  render(
    <MemoryRouter>
      <OqPreviewLayer />
      <Go />
      <div data-testid="pane">
        <MarkdownViewer content={BODY} currentPath={HERE} />
      </div>
    </MemoryRouter>,
  );
}

const link = (name: string) => screen.getByRole("link", { name });
const card = () => screen.queryByRole("group", { name: /^Preview of/ });
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
/** The pointer moves from `from` to `to`, as a browser reports it. */
const move = (from: Element, to: Element) => {
  fireEvent.pointerOut(from, { relatedTarget: to });
  fireEvent.pointerOver(to, { relatedTarget: from });
};
const hover = (name: string) => {
  move(document.body, link(name));
  wait(300);
};

beforeEach(() => {
  vi.useFakeTimers();
  resetPlanningTrackers();
  useRepoStore.setState({
    reposLoaded: true,
    isMultiRepo: false,
    currentRepo: null,
  });
  usePlanningStore.setState({
    byRepo: {
      "": {
        status: "ready",
        index: indexOf(TREE),
        version: 1,
        rescanning: false,
        hashes: {},
      },
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("OqPreviewLayer", () => {
  it("opens after a 300 ms dwell, and not before", () => {
    draw();
    move(document.body, link("ruled"));
    wait(299);
    expect(card()).toBeNull();
    wait(1);
    expect(card()).toHaveAccessibleName("Preview of OQ-9");
    expect(card()).toHaveTextContent("Ruled");
    expect(card()).toHaveTextContent("docs/a.md");
    expect(card()).toHaveTextContent("Keep it");
    expect(card()).toHaveTextContent("2026-12-24");
    expect(link("ruled")).toHaveAttribute("aria-describedby", card()!.id);
  });

  it("shows a live question's state, title, leaning and text", () => {
    draw();
    hover("live");
    for (const text of ["Open", "OQ-1: Which way?", "Go left.", "background"]) {
      expect(card()).toHaveTextContent(text);
    }
  });

  it("serves a heading link by its text, a mention, and a same-document link", () => {
    draw();
    hover("OQ-9");
    expect(card()).toHaveTextContent("Keep it");
    fireEvent.keyDown(document.body, { key: "Escape" });
    hover("mention");
    expect(card()).toHaveAccessibleName("Preview of OQ-7");
    fireEvent.keyDown(document.body, { key: "Escape" });
    hover("own");
    expect(card()).toHaveAccessibleName("Preview of OQ-5");
  });

  it.each(["missing", "plain"])("shows nothing for the %s link", (name) => {
    draw();
    hover(name);
    wait(1000);
    expect(card()).toBeNull();
  });

  it("shows nothing until the index is ready", () => {
    usePlanningStore.setState({ byRepo: {} });
    draw();
    hover("ruled");
    expect(card()).toBeNull();
  });

  it("never flashes under a pointer sweeping across links", () => {
    draw();
    move(document.body, link("live"));
    wait(200);
    move(link("live"), link("ruled"));
    wait(200);
    expect(card()).toBeNull();
    move(link("ruled"), document.body);
    wait(1000);
    expect(card()).toBeNull();
  });

  it("keeps the card while the pointer crosses onto it, and closes 150 ms after it leaves", () => {
    draw();
    hover("ruled");
    move(link("ruled"), document.body);
    wait(149);
    move(document.body, card()!);
    wait(1000);
    expect(card()).not.toBeNull();
    move(card()!, document.body);
    wait(149);
    expect(card()).not.toBeNull();
    wait(1);
    expect(card()).toBeNull();
    expect(link("ruled")).not.toHaveAttribute("aria-describedby");
  });

  it("replaces the card after the dwell on another link", () => {
    draw();
    hover("ruled");
    move(link("ruled"), link("live"));
    wait(300);
    expect(card()).toHaveAccessibleName("Preview of OQ-1");
  });

  it("keeps the card while a text selection is dragged out of it", () => {
    draw();
    hover("ruled");
    move(link("ruled"), card()!);
    fireEvent.pointerDown(card()!);
    fireEvent.pointerOut(card()!, { buttons: 1, relatedTarget: document.body });
    fireEvent.pointerOver(document.body, { buttons: 1 });
    wait(1000);
    expect(card()).not.toBeNull();
    fireEvent.pointerUp(document.body);
    wait(150);
    expect(card()).toBeNull();
  });

  it("opens at once on keyboard focus and closes when focus leaves", () => {
    draw();
    act(() => link("ruled").focus());
    expect(card()).not.toBeNull();
    act(() => screen.getByText("Open in new tab").focus());
    expect(card()).not.toBeNull();
    act(() => screen.getByText("go").focus());
    expect(card()).toBeNull();
  });

  it("does not open on the focus a click makes", () => {
    draw();
    fireEvent.pointerDown(link("ruled"));
    act(() => link("ruled").focus());
    wait(1000);
    expect(card()).toBeNull();
  });

  it("returns focus to the link on Escape from inside, without reopening", () => {
    draw();
    act(() => link("ruled").focus());
    act(() => screen.getByText("Open in new tab").focus());
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(card()).toBeNull();
    expect(link("ruled")).toHaveFocus();
  });

  it.each<[string, () => void]>([
    ["Escape", () => fireEvent.keyDown(document.body, { key: "Escape" })],
    ["a press outside", () => fireEvent.pointerDown(document.body)],
    ["a press on the link", () => fireEvent.pointerDown(link("ruled"))],
    ["a resize", () => fireEvent(window, new Event("resize"))],
    ["an outside scroll", () => fireEvent.scroll(screen.getByTestId("pane"))],
    ["a route change", () => fireEvent.click(screen.getByText("go"))],
  ])("closes on %s", (_, dismiss) => {
    draw();
    hover("ruled");
    expect(card()).not.toBeNull();
    dismiss();
    expect(card()).toBeNull();
  });

  it("stays open for a press or a scroll inside it", () => {
    draw();
    hover("ruled");
    fireEvent.pointerDown(card()!);
    fireEvent.scroll(card()!.querySelector("[data-oq-preview-body]")!);
    expect(card()).not.toBeNull();
  });

  it("offers the link's own address in a new tab", () => {
    draw();
    hover("ruled");
    const open = screen.getByRole("link", { name: "Open in new tab" });
    expect(open).toHaveAttribute(
      "href",
      (link("ruled") as HTMLAnchorElement).href,
    );
    expect(open).toHaveAttribute("target", "_blank");
    expect(open).toHaveAttribute("rel", "noopener noreferrer");
  });
});
```

Add to `frontend/src/lib/popoverPosition.test.ts`:

```ts
describe("anchoredMenuPosition's margin", () => {
  it("fills a phone to the margin it is given", () => {
    const anchor = { left: 200, right: 260, top: 100, bottom: 120 };
    const at = anchoredMenuPosition(anchor, 440, 200, 375, 800, "start", 8);
    // 375 - 2 × 8 = 359 wide, so 8 is the only left edge that fits.
    expect(at.left).toBe(8);
    expect(at.maxHeight).toBe(800 - 120 - 4 - 8);
  });
});
```

Red: `OqPreviewLayer.test.tsx` fails to import `./OqPreviewLayer`, and the margin
case reads 16.

New `frontend/e2e/oq_preview.spec.ts`:

```ts
import { test, expect, type Page } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serveFixture } from "./ownServer";
import { openWithIndex } from "./planningIndex";

// The Open Question hover card in a real browser: where it is placed, that its
// own body scrolls without dismissing it, and that it asks the server for
// nothing. jsdom lays nothing out, so OqPreviewLayer.test.tsx cannot say.
const here = path.dirname(fileURLToPath(import.meta.url));

test.describe("the Open Question hover card", () => {
  test.describe.configure({ mode: "serial" });
  serveFixture(path.join(here, "fixtures", "oq_preview"));

  const card = (page: Page) =>
    page.getByRole("group", { name: /^Preview of OQ-/ });

  for (const width of [1280, 375]) {
    test(`stays in the window, scrolls inside and moves nothing at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 640 });
      await openWithIndex(page, "/source.md");
      const link = page.getByRole("link", { name: "long one" });
      await link.scrollIntoViewIfNeeded();
      const before = await link.boundingBox();
      const asked: string[] = [];
      page.on("request", (r) => {
        if (r.url().includes("/api/")) asked.push(r.url());
      });

      await link.hover();
      await expect(card(page)).toBeVisible();
      expect(await link.boundingBox()).toEqual(before);
      const box = (await card(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(8);
      expect(box.x + box.width).toBeLessThanOrEqual(width - 8);
      expect(box.y).toBeGreaterThanOrEqual(8);
      expect(box.y + box.height).toBeLessThanOrEqual(640 - 8);

      const body = card(page).locator("[data-oq-preview-body]");
      await body.hover();
      await page.mouse.wheel(0, 120);
      await expect
        .poll(() => body.evaluate((el) => el.scrollTop))
        .toBeGreaterThan(0);
      await expect(card(page)).toBeVisible();
      expect(asked).toEqual([]);

      await page.keyboard.press("Escape");
      await expect(card(page)).toBeHidden();
    });
  }

  test("a click on the link still follows it", async ({ page }) => {
    await openWithIndex(page, "/source.md");
    const link = page.getByRole("link", { name: "short one" });
    await link.hover();
    await expect(card(page)).toContainText("Short.");
    await link.click();
    await expect(page).toHaveURL(/\/target\.md#OQ-2$/);
    await expect(card(page)).toBeHidden();
  });
});
```

New `frontend/e2e/fixtures/oq_preview/target.md`, where each `<long>` is
`Keep it, and say why at length.` repeated 18 times with single spaces:

```md
---
title: Target
status: accepted
stage: DECIDED
---

# Target

## Decision Ledger

| ID | Decision | Rationale | Consequence | Date |
| :--- | :--- | :--- | :--- | :--- |
| OQ-1 | <long> | <long> | <long> | 2026-12-24 |
| OQ-2 | Short. | | | 2026-12-24 |
```

New `frontend/e2e/fixtures/oq_preview/source.md`, followed by 40 one-line filler
paragraphs so the page scrolls:

```md
---
title: Source
status: accepted
stage: DECIDED
---

# Source

A short ruling: [short one](target.md#OQ-2).

A long ruling: [long one](target.md#OQ-1).
```

**Gates:** Verify; `npx tsc --build frontend`;
`cd frontend && npx playwright test e2e/oq_preview.spec.ts e2e/tooltip.spec.ts`;
then `just done` once, after the commit.

**Fences:** no change to `TooltipLayer.tsx`, `MarkdownViewer.tsx`,
`PlanningQuestionCard.tsx` or `usePlanningLinkBadges.ts`. No tooltip stacks on
the card today, because no Markdown link carries `data-tip`.

**Commit message:** `feat(viewer): preview linked Open Questions on hover and focus`

**Report:** the red and green runs, the `just done` output, and a screenshot of
a ledger card and a question card in light and dark.

## Ships with

- **s1 docs:** `docs/reference/linked-references.md` ("Ledger row anchors" and
  the "Automatic row-anchor scope" row: both headings, optional number);
  `docs/reference/planning-ownership.md` (~:101, `ledgerIds` headings);
  `docs/reference/planning-index.md` — P3 (~:214) says a Decision Ledger's
  columns are never parsed, which becomes false: they are read for the preview
  only, never for a badge or a section. Also there: the [§3.2](../reference/planning-index.md#32-what-a-document-contributes) field table gains
  `ledgerEntries`, and the schema number becomes 5 in [§11.2](../reference/planning-index.md#112-the-scanner-id-and-the-owner) and Current values.
  `userguide/guides/planning.md` (~:140) names both headings.
- **s3 docs:** `docs/reference/planning-index.md` gains a short subsection after
  [§5.3](../reference/planning-index.md#53-how-a-badge-behaves) on the hover card (scope, timings, no index means no card), and the
  static-export row in [§15](../reference/planning-index.md#15-failure-modes) says no hover cards. `userguide/guides/planning.md`
  gains the same for readers after "Badges on links", static exports included.
- **Changelog:** nothing. The release section is written when a release is cut.
- **Config, CLI, API:** nothing changes.

## Don't

- Don't fetch the target document on hover to fill a mention. The design forbids
  requests on hover.
- Don't build a planning index for static exports so cards work there. They have
  no index by an earlier ruling (Plan Q3 in
  [`planning-index.md`](../reference/planning-index.md#why-its-this-way)).
- Don't merge the card into `TooltipLayer`. That one is `pointer-events-none`
  and closes on every scroll, both wrong for this card.

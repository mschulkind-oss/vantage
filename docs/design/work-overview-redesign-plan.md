---
title: "Overview page redesign — implementation plan"
date: 2026-12-20
status: accepted
stage: DECIDED
planning-actions: none
next: "Build w2 (Overview behavior fixes), then w3; w1 landed in 03d011f4"
tags: [frontend, work-overview, vantage-check, plan]
depends-on: [work-overview-redesign.md]
---

# Overview page redesign — implementation plan

**Status:** 2026-12-20. Completed against the tree, written against
`2230a24d`. **Design:**
[`work-overview-redesign.md`](./work-overview-redesign.md), decided, with
[OQ-WO1](./work-overview-redesign.md#OQ-WO1) to
[OQ-WO4](./work-overview-redesign.md#OQ-WO4) all ruled. **Progress:** w1
landed in `03d011f4`, touching exactly the four files its Map rows name; w2 and
w3 remain.

Precedence: the design wins on behavior, the tree wins on fact (cosmetic drift
only: a moved line or a renamed helper with the same role), and this file is
advice and the first thing to be wrong. **Stop and report, committing
nothing,** when a test does not fail the way its task predicts, a file a task
names is dirty with someone else's work, a symbol a task names is gone, the fix
needs a file outside the task's fence, or a gate fails outside the task's scope.

## Map

| Path | Change | Task |
| :--- | :--- | :--- |
| `packages/vantage-check/src/rules/registry.ts` | add `planning/done-on-roadmap` after `planning/orphaned-decided` | w1 |
| `packages/vantage-check/src/rules/planning.ts` | rule id in `PLANNING_RULES`, `mayFire`, target read in `run`, new `doneOnRoadmap` method | w1 |
| `packages/vantage-check/test/planning.test.ts` | new `describe("planning/done-on-roadmap")`; registry test rewritten | w1 |
| `userguide/guides/vantage-check.md` | rule table row (~:482); the "each one needs only the document it reports on and the roadmaps" paragraph (~:485) | w1 |
| `packages/vantage-md/src/planning/work.ts` | export `roadmapStageCounts` and `isDoneRoadmapItem` | w2 |
| `packages/vantage-md/src/planning/index.ts` | re-export the two | w2 |
| `frontend/src/lib/roadmapBoard.test.ts` | unit cases for the two helpers | w2 |
| `frontend/src/pages/WorkPage.tsx` | auto-apply, hidden-row counts, sections toggle, tooltip wording (w2); row layout, details trigger, clipping, filter and a11y (w3) | w2, w3 |
| `frontend/src/pages/WorkPage.test.tsx` | new cases; rewrites listed per task | w2, w3 |
| `frontend/e2e/work_shell.spec.ts` | roadmap-view no-overflow check at 1280×800 and 375×812 | w3 |
| `docs/reference/work-overview.md` | P5, "Overview view modes", "Cards, filtering and reader-applied updates", degenerate-case bullets | w2, w3 |
| `userguide/guides/planning.md` | "Work overview" section (~:1495–1535) | w2, w3 |

## Reuse

- **Checker rule shape:** mirror `emptyMilestones` in `rules/planning.ts`
  (~:665) — the same `isRoadmapPath(this.config, rel)` guard and the same
  `report(rule, line, message)`. Copy **only** that guard: `emptyMilestones`
  also skips a roadmap whose own stage has the `done` role
  (`this.isDone(doc)`), and this rule must not (w1 c5).
- **Reading link targets into the narrow index:** mirror the
  `REFERENT_RULES` / `blockedOnTargets` block in `PlanningPass.run`
  (~:263–271): `!added.has(rel) && this.candidateFor(listing, rel)` then
  `add(readCandidate(this.base, rel, config.maxFileBytes))`.
- **Link targets:** `doc.links` entries carry repo-relative `target` and
  `line`; `findDocument(index, target)` resolves them, as `deriveRoadmapBoard`
  does (`work.ts` ~:323).
- **Role lookup:** `index.config.stages?.[stage]` returns the `StageRole`.
- **Checker test fixtures:** `repo`, `planning`, `messages`, `check` in
  `test/planning.test.ts`; `doc` and `STAGES_TOML` (`RETIRED = "done"`) in
  `test/planningTree.ts`. A file named `roadmap.md` is a roadmap with no
  `[planning] roadmap` key.
- **Stage-count ordering:** `stageCountsOf(index, documents)` in `work.ts`
  (~:257) already orders by role, declared order, code unit, `Missing stage`
  last. Wrap it; never reimplement the ordering.
- **Clamp pattern:** `clampRoadmapScope` from `frontend/src/lib/planningPages.ts`
  with the scope's **Show more** / **Show less** button (`WorkPage.tsx`
  ~:908–930) is the pattern for clamped inline bullets too.
- **Frontend fixtures:** `seedIndex`, `indexOf`, `frontmatter`, `renderWork` in
  `WorkPage.test.tsx`; the roadmap case at ~:1195 already seeds a five-role
  roadmap — copy it.
- **Line links:** the viewer resolves `<path>#L<n>`; `buildPath(path)` gives the
  repo-scoped viewer URL.

## Traps

- **The done predicate is written three times in `WorkPage.tsx`:**
  `isDoneItem` (~:785), `doneTotal` (~:1212) and the `allExpanded`
  `visibleCount` (~:1228). All read `item.document` only. Change all three to
  `isDoneRoadmapItem`, or the toolbar count and the section disagree.
- **`section.stageCounts` counts secondary links and hidden rows by
  construction** (`work.ts` ~:425 counts `documents`, which includes every
  link). Do not change `deriveRoadmapBoard`: Questions (`PlanningPage.tsx`
  ~:2411) and the reference both rely on it. Compute visible counts in
  `WorkPage`.
- **`applyRefresh` resets `collapsedStages`/`expandedStages`.** That reset was
  for a deliberate reader action. An automatic apply that resets them closes
  the reader's groups on every save elsewhere. Auto-apply keeps all page-local
  UI state.
- **`setApplied` runs during render** (~:222). Widening its condition to
  `applied.version !== ready.version` is the whole auto-apply; no effect, no
  timer.
- **History reloads per applied version** (`historyKey` effect). Auto-apply
  makes that one batch request per index version; that is bounded and
  intended. Do not add a debounce.
- **`frontend/tsconfig.json` is solution-style:** type-check with
  `npx tsc --build frontend`, never `--noEmit` (checks zero files).
- **A rule name in `.vantage.toml` is notation an older checker refuses**
  (unknown rule, exit 2). Do not add `planning/done-on-roadmap` to this
  repository's `.vantage.toml`; its default is `warning` already.
- **Lint denies stale suppressions** (`--report-unused-disable-directives`):
  removing the Refresh button can orphan an `eslint-disable` or an unused
  import (`RefreshCw`).

## Tasks

### Task w1: `planning/done-on-roadmap` checker rule

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd packages/vantage-check && npx vitest run test/planning.test.ts`
- **Criteria:**
  - **c1:** `planning/done-on-roadmap` is registered with default `warning`
    and summary `A roadmap link to a document whose stage has the done role`.
  - **c2:** Checking a roadmap reports exactly one finding per link whose
    target's stage has the `done` role, at the link's line, in every `##`
    section including `Recently shipped` and other excluded headings. Links
    are never merged: two links to one target on the same line are two
    findings, and a repeat on another line is another finding.
  - **c3:** The finding reads: ``Roadmap links to `<target>`, whose stage `<STAGE>` has the done role (no longer a live proposal). A roadmap lists upcoming work: remove the link; shipped work is recorded in git history and CHANGELOG.md.``
  - **c4:** A one-file run (`vantage-check check roadmap.md`) reports it:
    the rule reads the roadmap's link targets that are candidates into the
    narrow index.
  - **c5:** Quiet on links to live documents, on non-roadmaps, and when set
    `off`. A roadmap whose own stage has the `done` role is **not** exempt:
    its `done`-role links are reported like any other roadmap's.
  - **c6:** The user guide's rule table carries the row, and its paragraph
    on what each rule reads names this rule's extra reads.

**Settled (do not re-open):** "flags any link in a roadmap to a `done`-role
document (`CURRENT`, `GRADUATED`, `SUPERSEDED`) without accommodating a
'Recently shipped' carve-out"; default severity `warning`
([§1.5](./work-overview-redesign.md#15-warn-on-done-role-links-in-roadmaps-planningdone-on-roadmap)).

**Plan-altitude choice (made here, not behavior the design fixes):** the
finding lands on the roadmap at the link line, the line to delete. The design
says "any link", so this plan adds no exception of its own: no exemption for a
roadmap by its own stage (unlike `planning/empty-milestone`, do **not** copy
the `this.isDone(doc)` guard), and no de-duplication by target or line — the
rule walks `doc.links` and reports each entry once.

**Tests first** — append to `test/planning.test.ts`, then run Verify (red:
unknown rule / no findings):

```ts
describe("planning/done-on-roadmap", () => {
  const roadmap = [
    "# Roadmap",
    "",
    "## Next",
    "",
    "1. [Live](live.md)",
    "2. [Old](old.md)",
    "",
    "## Recently shipped",
    "",
    "- [Old again](old.md)",
    "- [Old](old.md) and [Old twice](old.md)",
    "",
  ].join("\n");

  it("warns at each link to a done-role document, carve-outs included", async () => {
    const root = repo({
      ".vantage.toml": STAGES_TOML,
      "live.md": doc("stage: DESIGN"),
      "old.md": doc("stage: RETIRED"),
      "roadmap.md": roadmap,
    });
    expect(await planning(root, "roadmap.md")).toEqual([
      "roadmap.md:6 planning/done-on-roadmap",
      "roadmap.md:10 planning/done-on-roadmap",
      "roadmap.md:11 planning/done-on-roadmap",
      "roadmap.md:11 planning/done-on-roadmap",
    ]);
    const { payload } = await check(root, "roadmap.md");
    const found = payload.findings.filter(
      (f) => f.rule === "planning/done-on-roadmap",
    );
    expect(found.every((f) => f.severity === "warning")).toBe(true);
    expect(found[0]?.message).toBe(
      "Roadmap links to `old.md`, whose stage `RETIRED` has the done role (no longer a live proposal). A roadmap lists upcoming work: remove the link; shipped work is recorded in git history and CHANGELOG.md.",
    );
  });

  it("reports on a roadmap whose own stage has the done role", async () => {
    const retired = repo({
      ".vantage.toml": `${STAGES_TOML}\n[planning]\nroadmap = ["old/roadmap.md"]\n`,
      "old.md": doc("stage: RETIRED"),
      "old/roadmap.md": doc("stage: RETIRED", "\n## Done\n\n- [Old](../old.md)\n"),
    });
    expect(
      (await planning(retired, "old/roadmap.md")).filter((f) =>
        f.endsWith("planning/done-on-roadmap"),
      ),
    ).toHaveLength(1);
  });

  it("stays quiet on a non-roadmap and when off", async () => {
    const quiet = repo({
      ".vantage.toml": STAGES_TOML,
      "old.md": doc("stage: RETIRED"),
      "notes.md": doc("stage: DESIGN", "[Old](old.md)"),
    });
    expect(await planning(quiet, "notes.md")).toEqual([]);
    const off = repo({
      ".vantage.toml": `${STAGES_TOML}\n[check.rules]\n"planning/done-on-roadmap" = "off"\n`,
      "old.md": doc("stage: RETIRED"),
      "roadmap.md": roadmap,
    });
    expect(await planning(off, "roadmap.md")).toEqual([]);
  });
});
```

Rewrite, do not relax, the registry test (`it("registers the nine rules…")`,
~:76): add `["planning/done-on-roadmap", "warning"]` in `PLANNING_RULES`
order and set the `planning/` count to 11. The "lists every rule in the user
guide's table" test fails until c6 lands; that is expected.

**Change:**

- `registry.ts`: one `RuleMeta` after `planning/orphaned-decided`.
- `planning.ts`: id into `PLANNING_RULES`; in `mayFire`,
  `isRoadmapPath(this.config, rel) && enabled("planning/done-on-roadmap")`;
  in `run`, after the referent block, when the rule is enabled read each
  checked roadmap's `links[].target` that is a candidate and not yet added;
  `doneOnRoadmap(index, doc, rel, report)` called beside `emptyMilestones`.
- A target the listing excludes (`[planning] exclude`) is not a candidate, is
  never indexed and never reported — the same answer Overview gives.

**Gates:** Verify; then
`npm run lint -w vantage-check && npm run typecheck -w vantage-check && npm run format:check -w vantage-check`;
then `just done` before landing.
**Fences:** nothing under `frontend/` or `packages/vantage-md/`;
`.vantage.toml` untouched.
**Commit:** `feat(check): warn on roadmap links to done-role documents`
**Report:** the red run, the green run, and whether any doc under `docs/`
or `userguide/` now draws the warning from `_self-check` (a warning does not
fail the gate; list them for the owner rather than editing roadmaps).

`planning()` returns `"<file>:<line> <rule>"` strings for every planning rule;
adjust the expected arrays to that helper's exact output (it may include other
planning findings for the fixture, such as `planning/empty-milestone`) without
dropping any `done-on-roadmap` line the tests above expect.

### Task w2: Overview behavior — auto-refresh, hidden rows, sections toggle

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run src/pages/WorkPage.test.tsx src/lib/roadmapBoard.test.ts`
- **Criteria:**
  - **c1:** Overview applies each new planning-index version as it arrives:
    no `Refresh saved index updates` button, no waiting banner, no
    `in applied snapshot` text; filter, view, roadmap choice, and section,
    stage and disclosure state survive the apply. Questions is unchanged.
  - **c2:** A grouped roadmap bullet hides behind Show done only when every
    linked document (primary and `secondaryLinks`) has the `done` role.
  - **c3:** Section header stage pills count only the visible rows' primary
    documents; hidden rows show as one `N hidden` button that reveals them
    (sets Show done); no ghost stage pill.
  - **c4:** By roadmap's toolbar toggle reads `Expand sections` /
    `Collapse sections`, opens and closes sections only, and no longer
    touches scope expansion. By stage keeps `Expand all` / `Collapse all`.
  - **c5:** Every stage chip's tooltip explains its configured role, as
    `<STAGE> — <role text>`, where `<STAGE>` is the saved stage name exactly
    as written (never upper-cased, trimmed or mapped) and the role text is:

    | Role | Tooltip |
    | :--- | :--- |
    | `open` | `<STAGE> — open (needs decisions)` |
    | `ready` | `<STAGE> — ready (decided, ready to build)` |
    | `built` | `<STAGE> — built (awaiting graduation)` |
    | `evergreen` | `<STAGE> — evergreen (living reference, never retires)` |
    | `done` | `<STAGE> — done (no longer a live proposal)` |
    | stage with no configured role | `<STAGE> — no configured role` |
    | no saved stage | `No saved stage` (unchanged) |

    The same text is used on every chip that calls `stageTitle` (row chips,
    secondary-link chips, section header pills, By stage tiles).
  - **c6:** `work-overview.md` (P5, view modes, reader-applied updates) and
    `planning.md`'s Work overview section describe the new behavior.

**Settled (do not re-open):** "Incoming planning-index updates apply
automatically on Overview without a manual `Refresh` button or an `"in applied
snapshot"` banner, … while keeping manual refresh on Questions"
([§1.1](./work-overview-redesign.md#11-always-auto-refresh-overview)); defects 1–3
of [§1.4](./work-overview-redesign.md#14-confirmed-defects-fixed-in-the-same-pass);
the tooltip of [§1.5](./work-overview-redesign.md#15-warn-on-done-role-links-in-roadmaps-planningdone-on-roadmap).

**Plan-altitude choices:** auto-apply keeps page-local UI state (Traps). The
counts line drops `in applied snapshot` and reads `N matching · M documents`
(N matched documents, M documents in the index); w3 c5 extends N in the
roadmap view to inline bullets. The role wording in c5 is
chosen here: the design fixes only the `done` example and that *each* stage's
role is explained; the table leads with the role name so the tooltip matches
`[planning.stages]` in `.vantage.toml`. Cheap and yours: helper names
inside `WorkPage`.

**Contracts** (exported from `vantage-md`, used by w3 too):

```ts
export function roadmapStageCounts(
  index: PlanningIndex,
  documents: readonly PlanningDocument[],
): RoadmapStageCount[]; // stageCountsOf, exported under this name
export function isDoneRoadmapItem(index: PlanningIndex, item: RoadmapItem): boolean;
```

**Tests first** (red: missing export / old behavior):

- `roadmapBoard.test.ts`: `isDoneRoadmapItem` false for `[Done](d.md) and [Live](l.md)` in one bullet, true when both are done; `roadmapStageCounts` on `[live, done]` returns the live stage only when passed the live document.
- `WorkPage.test.tsx`, new: seed version 1, render, set version 2 with
  `docs/two.md`; assert `link "two.md — docs/two.md"` appears without a click,
  `queryByRole("button", {name: /Refresh saved index updates/})` is null, and
  `queryByText(/in applied snapshot/)` is null; a section collapsed before the
  update is still collapsed after it.
- Rewrite the "color-codes stage roles with tooltips" case (~:1195) to assert
  the c5 table for all five roles by exact `title` (`DESIGN — open (needs
  decisions)`, `DECIDED — ready (decided, ready to build)`, `BUILT — built
  (awaiting graduation)`, `CURRENT — evergreen (living reference, never
  retires)`, and, with Show done on, `GRADUATED — done (no longer a live
  proposal)`). Add a case whose config maps mixed-case stages
  (`Draft-2 = "open"`, `shipped = "done"`) plus a stage absent from the
  config (`wip`), and assert `Draft-2 — open (needs decisions)`,
  `shipped — done (no longer a live proposal)` and `wip — no configured role`
  — the saved names unchanged.
- New: roadmap bullet `1. [Done](docs/done.md) and [Live](docs/live.md)` stays
  visible with Show done off; a bullet of two done links hides and the header
  shows button `1 hidden` and no `GRADUATED 1` pill.

**Rewrite to the new behavior, never repair until green:** "holds an external
index update until Refresh applies it" (~:611) becomes the auto-apply case;
"keeps voluntary collapse through filters and pending snapshots, then resets
on actual Refresh" (~:384) becomes "keeps voluntary collapse through an
automatic apply"; the `in applied snapshot` strings (~:601, :789, :847); the
`Expand all` cases at ~:1139 (roadmap half only); `+1 done` (~:1238, :1341)
becomes `1 hidden`; every `[title="<STAGE> — …"]` selector (~:1245–1289)
to the c5 table.

**Change:** `WorkPage.tsx` — `setApplied` condition (~:222), delete
`pendingUpdates`, `applyRefresh`, the header `tools` button (~:1121) and banner
(~:1484); `isDoneItem`, `doneTotal`, `allExpanded` per Traps; header pills
from `roadmapStageCounts(index, items.map((i) => i.document))` (~:905);
`STAGE_ROLE_LABELS` (~:64) to the c5 table and the no-role branch of
`stageTitle` (~:89); roadmap toggle labels and the
`expandedScopes` writes dropped from it (~:1266–1301).

**Gates:** Verify; `npm run lint -w frontend && npx tsc --build frontend && npm run format:check -w frontend`; `just done` before landing.
**Fences:** `packages/vantage-check/`; `PlanningPage.tsx`; `deriveRoadmapBoard`'s output.
**Commit:** `fix(overview): auto-refresh, count only visible rows, separate section toggle`
**Report:** red and green runs, and each rewritten test by name.

### Task w3: Overview layout — milestone list, path subtitles, item details, clipping, filter and a11y

- **After:** w2
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run src/pages/WorkPage.test.tsx`, then from the root `just cli && sh scripts/e2e-fixture.sh && cd frontend && VANTAGE_CHECK="$PWD/../packages/vantage-check/dist/vantage-check" npx playwright test e2e/work_shell.spec.ts` (`just e2e` takes no spec argument)
- **Criteria:**
  - **c1:** Roadmap rows are a list with hairline dividers inside the
    milestone (no per-row card border); milestone headings are the strongest
    text; the path sits on a muted line under the title; stage chips align in
    a right-hand column.
  - **c2:** The details trigger names its content (`Next step`,
    `N linked docs`, `Maintenance`, joined with ` · `); the panel labels
    blocks **Saved next step (frontmatter)**, **Related documents**,
    **Maintenance** (the `planning-actions: none` line).
  - **c3:** The trigger's accessible name includes title and path:
    `` `${hint} — ${document.title} — ${document.path}` ``.
  - **c4:** At each of 1280×800, 1440×900 and 375×812 the roadmap view has
    no horizontal overflow, and every summary chip (the `work-counts` line,
    the `Overview view` group, the sections toggle, and each roadmap section
    header's stage pills and `N hidden` chip) and the `Filter Overview` input
    are fully inside the content area (`[data-content-scroll]`): each box's
    left and right edges lie within the content area's, and none has zero
    width.
  - **c5:** A nonempty filter announces, in a `role="status"` line, that it
    also searches hidden rows; filter totals and empty states count linked
    documents and inline bullets, exactly as follows. Let D be the matched
    documents (`matchedCount`, unchanged), B the inline bullets matching the
    filter (`inlineMatchesFilter`) in the sections the roadmap view renders —
    checked bullets included whether or not Show done is on, since the filter
    searches hidden rows — and M the index's document count.
    - By stage view, or roadmap view with B = 0: the `work-counts` line reads
      `D matching · M documents` (w2's form).
    - Roadmap view with a nonempty filter and B > 0: it reads
      `D+B matching (D documents, B roadmap bullets) · M documents`, with
      `document` / `roadmap bullet` singular at 1 (for example
      `1 matching (0 documents, 1 roadmap bullet) · 12 documents`).
    - The empty state renders only when D + B = 0 in the roadmap view (D = 0
      in By stage). Its text is `No documents or roadmap bullets match “<filter>”.`
      in the roadmap view and stays `No documents match “<filter>”.` in By
      stage; **Clear filter** is unchanged.
  - **c5a (regression this closes):** today the empty state keys on
    `matchedCount === 0` (~:1649) alone, so a filter matching only an inline
    bullet shows that bullet *and* "No documents match". Hoist
    `inlineMatchesFilter` (now local to the board render, ~:789) to page scope
    so the counts line and the empty state read the same B.
  - **c6:** Inline bullets whose detail `clampRoadmapScope` would clamp
    (detail longer than `ROADMAP_SCOPE_CLAMP`, 420 characters) render the
    clamped text with a native `<button type="button">` reading **Show more**
    / **Show less** with `aria-expanded`, reachable by Tab and activated by
    Enter or Space; and a link named `Open in roadmap source` whose `href` is
    `buildPath(<roadmap path>)` + `#L<item.line>`. Expansion state is
    page-local, keyed by roadmap path and line, and survives an auto-apply
    like the scope's `expandedScopes`. Unclamped bullets get neither.
  - **c7:** `work-overview.md` and `planning.md` describe the layout.

**Settled (do not re-open):** [§1.2](./work-overview-redesign.md#12-self-describing-inline-item-details),
[§1.3](./work-overview-redesign.md#13-visual-hierarchy-and-quiet-file-path-subtitles),
defects 4–5 of [§1.4](./work-overview-redesign.md#14-confirmed-defects-fixed-in-the-same-pass).
Roadmap order and exact stage names stay.

**Cheap and yours:** Tailwind classes, divider token (`divide-y divide-subtle` and
`divide-default` both exist in the tree), column width. **Advice:** clamp inline details by
`clampRoadmapScope` length, not by measuring — a post-paint measurement adds a
button after first paint and moves painted content.

**Tests first:** in `WorkPage.test.tsx`, a row with `next` and one secondary
link has a `summary` with text `Next step · 1 linked doc` and accessible name
`Next step · 1 linked doc — <title> — <path>`; opening it shows the three
labels of c2 that apply. Filter `old` over a hidden done row renders a status
mentioning hidden rows.

Filter totals (c5, c5a) — a roadmap whose `## Next` has one linked document
`docs/live.md` titled `Live`, plus inline bullets
`- **Zebra migration** — move the store` and
`- [x] **Zebra cleanup** — done already`, with Show done off:

- filter `zebra`: `getByTestId("work-counts")` has text exactly
  `2 matching (0 documents, 2 roadmap bullets) · <M> documents` (M from the
  seeded index), `queryByText(/No documents/)` is null, `Zebra migration` is
  visible, and the hidden-rows status renders;
- filter `live`: counts text is `1 matching · <M> documents`;
- filter `nothing-here`: the status `No documents or roadmap bullets match
  “nothing-here”.` renders with **Clear filter**;
- switching to By stage with filter `zebra`: counts text is
  `0 matching · <M> documents` and `No documents match “zebra”.` renders.

Run this red first: on w2's tree the `zebra` case shows "No documents match".

Clamped inline bullet (c6) — an inline bullet at a known line L (count it in
the seeded roadmap text) whose detail is 500 characters, plus a short bullet:

- the long bullet's detail is clamped (ends `…`, the 500-character tail is
  not in the document) and `getByRole("button", { name: "Show more" })` within
  `[data-roadmap-inline-item="L"]` is a `BUTTON` with `type="button"` and
  `aria-expanded="false"`;
- `button.focus()` makes it `document.activeElement` (keyboard-reachable,
  not `tabIndex=-1`); clicking it shows the whole detail, renames it
  `Show less`, sets `aria-expanded="true"`, and focus stays on it;
- `getByRole("link", { name: "Open in roadmap source" })` within that item
  has `href` ending `roadmap.md#L<L>` (exact line, not the section's);
- the short bullet has neither control.

jsdom does not turn a key press into a click, so the real keyboard path is
an e2e case: in `work_shell.spec.ts`, seed the same long bullet, `Tab` until
the `Show more` button in that item is focused
(`expect(button).toBeFocused()`), `page.keyboard.press("Enter")`, assert the
button reads `Show less` and the full detail is visible, press `Enter` again
to collapse; then focus `Open in roadmap source`, press `Enter`, and assert
`page` URL ends `roadmap.md#L<L>`.

In `work_shell.spec.ts`, add one test per viewport, driven by a loop over
`[[1280, 800], [1440, 900], [375, 812]]` with `page.setViewportSize`, on the
roadmap view. Seed the planning index the way this spec's existing tests do
(~:93–130: a stubbed index with a `config` object), here with
`roadmaps: ["roadmap.md"]`, a roadmap of at least two milestones, long titles
and paths, and one `done`-role row so an `N hidden` chip renders. In each:

1. Mirror the existing overflow assertion (~:13): `documentElement.scrollWidth
   <= innerWidth` and `[data-content-scroll]` `scrollWidth <= clientWidth`.
2. Collect the summary chips and the filter input — `getByTestId("work-counts")`,
   `getByRole("group", { name: "Overview view" })`, the
   `Expand sections`/`Collapse sections` button, every
   `[data-roadmap-section-chips] > *` (add that attribute to the section
   header's pill row in this task), and
   `getByRole("searchbox", { name: "Filter Overview" })` — and for **each**
   assert, against `[data-content-scroll]`'s bounding rect, `left >=
   container.left`, `right <= container.right`, and `width > 0`. Reuse the
   rect-reading shape of `expectDetailsActionsReachable` (~:19–33); factor it
   into a helper rather than copying it per control.

Run it red first against w2's tree: at 375×812 the fixed `w-48` input or the
chip row must be shown to fail before the fix. If all three viewports already
pass before the change, report that as the red run's result instead of
weakening the assertions.

**Change:** `roadmapRow` (~:580–710), `inlineRow` (~:720; drop
`line-clamp-2` in favor of the `clampRoadmapScope` text), the hoisted
`inlineMatchesFilter`, the counts line (~:1144), the empty state (~:1649), the section shell
(~:862), the toolbar flex row (~:1150, add `min-w-0`/`flex-wrap`), the filter
`w-48` input (~:1360).

**Gates:** Verify; lint, `tsc --build`, format as w2; `just done` before landing.
**Fences:** `packages/`; By stage tiles except where shared helpers move.
**Commit:** `feat(overview): milestone-first list with path subtitles and self-describing details`
**Report:** red and green runs, e2e output, and desktop and phone screenshots
under `$YOLO_DURABLE_DIR/overview-redesign-review`.

## Ships with

- Unit: the two `vantage-md` helpers (w2); checker cases (w1). Integration:
  the auto-apply render test (w2) and the `work_shell` overflow run (w3) catch
  the regressions the unit tests cannot.
- Docs: `docs/reference/work-overview.md` — P5 now scoped to Questions,
  "A linked `done`-role document stays visible" (already false; rewrite to the
  Show done / `N hidden` behavior), view-mode toolbar wording, the
  reader-applied-updates paragraph. Its `verified` stamp is not refreshed by
  these tasks; graduation re-verifies.
- `userguide/guides/planning.md` ~:1526: "Overview holds external index
  changes until **Refresh saved index updates**" is now false.
- No config keys, migrations, or generated files change. No `CHANGELOG.md`
  edit: sections are written at release time.

## Don't

- Don't change `classifyRoadmapSection`: `Recently shipped` stays excluded on
  Overview; only the checker refuses a carve-out.
- Don't add a debounce, a timer, or a "new data" toast to auto-apply — the
  design removed the notice, not moved it.
- Don't touch Questions' Refresh: the design keeps it.

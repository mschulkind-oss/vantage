---
title: "Roadmap-first Overview and milestone context in Questions — implementation plan"
date: 2026-12-12
status: accepted
stage: BUILT
planning-actions: none
next: "Graduate the built Overview and Questions roadmap contract into docs/reference/work-overview.md and userguide/guides/planning.md, then retire this implementation plan"
tags: [planning, plan, filter, vantage-check, viewer, roadmap]
depends-on:
  - roadmap-milestones-and-overview.md
---

# Roadmap-first Overview and milestone context in Questions — implementation plan

**Status:** 2026-12-12. Built. All four pieces of the design have landed on trunk: section scanning and `deriveRoadmapBoard` ([§2](roadmap-milestones-and-overview.md#2-roadmap-sections-and-honest-progress)) in `35216872`, Task `t1` (`section:` filter term, [§3](roadmap-milestones-and-overview.md#3-the-section-filter-term)) in `9487117b`, Task `t2` (roadmap-first Overview and summary-first By-stage mode, [§4](roadmap-milestones-and-overview.md#4-overview-workpage-behavior)) in `e37f5d48`, and Task `t3` (Questions milestone grouping, live progress, and section focus, [§5](roadmap-milestones-and-overview.md#5-questions-planningpage-roadmap-context)) in `d31332f8`. Only graduating the built contract into `docs/reference/work-overview.md` and `userguide/guides/planning.md` and retiring this plan (Task `t4`) remains.
**Design:** [`roadmap-milestones-and-overview.md`](roadmap-milestones-and-overview.md) (approved 2026-12-07; zero open questions).

Precedence: the design wins on behavior, the tree wins on fact (cosmetic drift only), and this file is advice. Never twist the code to match the plan.

## Settled behavior — do not re-open

Quoted from [`roadmap-milestones-and-overview.md`](roadmap-milestones-and-overview.md) so the implementer need not re-read the whole design:

- **Grammar ([§3](roadmap-milestones-and-overview.md#3-the-section-filter-term)):** `PLANNING_FILTER_KEYS` includes `"section"`, supporting `section:<val>`, `section:"<phrase>"`, `-section:<val>`, and `-section:"<phrase>"` with canonical formatting. Uses the exact same quoting, escaping, and excluded-code-point rules as `path:` and text terms (no glob wildcards: `section:` is plain case-insensitive substring matching).
- **Matching ([§3](roadmap-milestones-and-overview.md#3-the-section-filter-term)):** Case-insensitive substring match against a routed entry's roadmap `##` section heading (`QuestionRef.heading`).
  - Multiple positive `section:` terms OR together; `-section:` terms exclude (AND).
  - Unrouted entries (*Not on a roadmap*, unrouted *Waiting*) have `heading: null` and therefore are excluded by any positive `section:` term and kept by `-section:` terms.
  - Non-question rows (`ready`, `graduate`, `disagrees`, `skipped`, `unreadable`) have no routed `heading` and follow the same rule as `is:` on rows: excluded by any positive `section:` term and kept by `-section:` terms.
- **Single implementation (`F1`, `P7`):** Browser Filter parsing/URLs (`planningLink`, `readPastedPlanningLink`) and `vantage-check index --filter` share `packages/vantage-md/src/planning/filter.ts` and are held to `packages/vantage-md/src/planning/filterForms.json`.
- **Compatibility ([§3](roadmap-milestones-and-overview.md#3-the-section-filter-term)):** Purely additive. Existing filters (`word`, `"phrase"`, `path:`, `is:open`, `-term`) keep identical behavior.
- **Overview ([§4](roadmap-milestones-and-overview.md#4-overview-workpage-behavior)) and Questions ([§5](roadmap-milestones-and-overview.md#5-questions-planningpage-roadmap-context)):** Out of scope for Task `t1`; covered by Tasks `t2` and `t3` below.

## Map

| Path | Change |
| :--- | :--- |
| `packages/vantage-md/src/planning/filter.ts` | Add `"section"` to `PLANNING_FILTER_KEYS`; add `section` term to `PlanningFilterTerm`, `readTerm`, `compiled`, `entryTests`, `keepsRowWith`, `applyPlanningFilter` (`keptRoutes`, `nothingNeedsYou`, `blockedLeftOut`), and `whyNothingMatches` |
| `packages/vantage-md/src/planning/filterForms.json` | Add conformance fixtures for `section:` / `-section:` (bare, quoted, multi-term OR, exclusion, unrouted entries, malformed forms) |
| `frontend/src/lib/planningFilter.test.ts` | Unit tests for `PLANNING_FILTER_KEYS`, parsing/canonical formatting, case-insensitive substring matching, OR/AND semantics, unrouted entries, and URL serialization |
| `packages/vantage-check/src/help.ts`, `packages/vantage-check/src/commands/index.ts` | Update CLI help/filter wiring if any key list or copy enumerates filter qualifiers |
| `packages/vantage-check/test/index.test.ts` | CLI tests verifying `vantage-check index --filter 'section:"..."'` and `-section:...` match browser filter parsing and URL links |
| `docs/reference/planning-index.md`, `userguide/guides/planning.md`, `userguide/guides/vantage-check.md` | Document `section:` alongside `path:` and `is:open` where filter syntax is listed |

## Reuse before you write

- **`QuestionRef.heading` is already populated.** `routeQuestions` in `packages/vantage-md/src/planning/sections.ts` sets `heading: link.heading` on every routed `QuestionRef` and `heading: null` on unrouted questions (`unrouted` and unrouted `waiting` entries). Do not re-scan roadmaps inside `filter.ts`.
- **Reuse `unquote`, `isExcluded`, and canonical quoting in `filter.ts`.** `readTerm` already splits `-` and the first `:` and dispatches by qualifier key. Keep `section:` canonical quoting consistent with `readText` (bare when safe; quoted and escaped when containing whitespace, `"`, or characters that need quoting).
- **Mirror `is:` for row filtering and `path:` for positive-OR / negative-AND.** In `compiled(filter)`, collect lowercased positive `sections: string[]` and `excludedSections: string[]`. `sectionKeeps(c, heading)` returns `true` when `c.sections.length === 0 && c.excludedSections.length === 0`, otherwise requires `heading !== null` (when `c.sections.length > 0`) and matches `c.sections.some(s => lower.includes(s))` while rejecting `heading !== null && c.excludedSections.some(s => lower.includes(s))`.

## Traps

- **Empty values must be rejected.** `section:`, `-section:`, `section:""`, and `-section:""` are not understood (`readTerm` returns `null`), matching `path:`.
- **Unrouted *Waiting* entries.** `sections.waiting` holds both routed (`entry.question.heading !== null`) and unrouted (`entry.question.heading === null`) blocked questions. Because `keepsWaiting` delegates to `keepsRef(entry.question)`, checking `sectionKeeps(c, ref.heading)` in `keepsRef` handles *Needs you*, *On other roadmaps*, *Not on a roadmap*, and *Waiting* uniformly.
- **`keptRoutes` and `nothingNeedsYou` in `applyPlanningFilter`.** `keptRoutes` iterates `routeQuestions(index, path)` (which yields `QuestionRef` with `heading`); include `sectionKeeps(c, ref.heading)` there and in `blockedLeftOut`. When `c.sections.length > 0`, `nothingNeedsYou` must only consider routed questions whose `heading` passes `sectionKeeps`.
- **Worktree `node_modules`.** In a fresh lane worktree without `node_modules`, symlink `/workspace/node_modules` (`ln -sfn /workspace/node_modules node_modules`) and `/workspace/frontend/node_modules` (`ln -sfn /workspace/frontend/node_modules frontend/node_modules`) before running `vitest` or `npm` commands.

## Tasks

Order: **`t1` → `t2`, `t3` → `t4`.** Tasks `t1`–`t3` are built on trunk (`9487117b`, `e37f5d48`, `d31332f8`); only Task `t4` (reference graduation and plan retirement) remains.

### Task t1: Add section: filter term to planning filter grammar and vantage-check index (built in `9487117b`)

- **After:** none
- **Seat:** build
- **Paths:** `packages/vantage-md/src/planning/filter.ts`, `packages/vantage-md/src/planning/filterForms.json`, `frontend/src/lib/planningFilter.test.ts`, `packages/vantage-check/src/help.ts`, `packages/vantage-check/src/commands/index.ts`, `packages/vantage-check/test/index.test.ts`, `docs/reference/planning-index.md`, `userguide/guides/planning.md`, `userguide/guides/vantage-check.md`
- **Criteria:**
  - **c1:** `PLANNING_FILTER_KEYS` includes `"section"`, supporting `section:<val>`, `section:"<phrase>"`, `-section:<val>`, and `-section:"<phrase>"` with canonical formatting using the same quoting and escaping rules as `path:` and text terms.
  - **c2:** `section:` performs case-insensitive substring matching on routed roadmap `##` headings (`QuestionRef.heading`); multiple positive `section:` terms OR together and `-section:` excludes (AND).
  - **c3:** Unrouted entries (*Not on a roadmap*, unrouted *Waiting*, and non-question document/path rows) are excluded by positive `section:` and kept by `-section:`.
  - **c4:** Browser filter parsing/URLs and `vantage-check index --filter` work identically, backed by `filterForms.json` conformance, unit tests in `frontend/src/lib/planningFilter.test.ts`, CLI tests in `packages/vantage-check/test/index.test.ts`, and updated filter documentation passing `uvx vantage-check`.

Implements [§3 of the design](roadmap-milestones-and-overview.md#3-the-section-filter-term). Out of scope: `scan.ts` section scope parsing (already landed in `35216872`), `WorkPage.tsx` (`t2`), and `PlanningPage.tsx` (`t3`).

### Task t2: Build roadmap-first Overview and summary-first By-stage mode (built in `e37f5d48`)

- **After:** t1
- **Seat:** build
- **Paths:** `frontend/src/pages/WorkPage.tsx`, `frontend/src/pages/WorkPage.test.tsx`
- **Criteria:**
  - **c1:** Overview provides a **By roadmap** / **By stage** segmented toggle, defaulting to **By roadmap** when a roadmap with at least one linked `##` section is available and **By stage** otherwise.
  - **c2:** **By roadmap** renders each `##` milestone in priority order with its scope line, honest saved-stage counts, blocker counts, open-question counts, an **"Answer N questions →"** link navigating to Questions with `section:"<heading>"`, and a collapsed **Not on roadmap** disclosure.
  - **c3:** **By stage** opens with all active stages collapsed when active indexed documents exceed `SUMMARY_FIRST_THRESHOLD = 40` and expanded when `<= 40`, covered by unit tests in `frontend/src/pages/WorkPage.test.tsx`.

Implements [§4 of the design](roadmap-milestones-and-overview.md#4-overview-workpage-behavior).

### Task t3: Show milestone grouping and live progress headers in Questions (built in `d31332f8`)

- **After:** t1
- **Seat:** build
- **Paths:** `frontend/src/pages/PlanningPage.tsx`, `frontend/src/pages/PlanningPage.test.tsx`
- **Criteria:**
  - **c1:** *Needs you* groups routed questions under their roadmap `##` headings in roadmap order, showing each section's scope line when present and a live remaining-question / item progress line that updates on answer without reflowing cards (P5).
  - **c2:** Each milestone header offers a **Focus section** toggle that sets or clears `section:"<heading>"` in the Filter box, and an active `section:` filter shows the focused section and remaining count with a one-click clear, covered by unit tests in `frontend/src/pages/PlanningPage.test.tsx`.

Implements [§5 of the design](roadmap-milestones-and-overview.md#5-questions-planningpage-roadmap-context).

### Task t4: Graduate built Overview and Questions roadmap contract into reference docs and retire this plan

- **After:** t1, t2, t3 (all landed)
- **Seat:** docs
- **Paths:** `docs/reference/work-overview.md`, `userguide/guides/planning.md`, `docs/design/roadmap-milestones-and-overview.md`, `docs/design/roadmap-milestones-and-overview-plan.md`, `roadmap.md`
- **Criteria:**
  - **c1:** `docs/reference/work-overview.md` documents the built **By roadmap** / **By stage** Overview contract, `deriveRoadmapBoard`, `SUMMARY_FIRST_THRESHOLD = 40`, and **Not on roadmap** disclosure, and `userguide/guides/planning.md` documents Overview's roadmap mode and Questions' milestone grouping / **Focus section**.
  - **c2:** `docs/design/roadmap-milestones-and-overview.md` is marked `stage: GRADUATED` pointing to the graduated reference sections, `docs/design/roadmap-milestones-and-overview-plan.md` is retired, and `roadmap.md` removes the completed entry and dead plan link.
  - **c3:** `vantage-check` passes with zero errors on all touched Markdown files.

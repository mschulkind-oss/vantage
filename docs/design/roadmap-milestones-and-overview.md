---
title: "Roadmap-first Overview and milestone context in Questions"
status: accepted
stage: BUILT
next: "Graduate the built Overview and Questions roadmap contract into docs/reference/work-overview.md and userguide/guides/planning.md, then retire docs/design/roadmap-milestones-and-overview-plan.md"
tags: [planning, viewer, roadmap, milestones]
summary: "Reshapes Overview around flat ## roadmap milestones with click-to-filter into Questions, adds a section: filter term, makes large By-stage boards open summary-first, and shows milestone progress in Questions."
---

# Roadmap-first Overview and milestone context in Questions

**Status:** 2026-12-12. Built on trunk across four commits: section scanning and
`deriveRoadmapBoard` ([§2](#2-roadmap-sections-and-honest-progress)) in
`35216872`, the `section:` filter term in `vantage-md` and `vantage-check index`
([§3](#3-the-section-filter-term)) in `9487117b`, roadmap-first Overview and
summary-first **By stage** ([§4](#4-overview-workpage-behavior)) in `e37f5d48`,
and milestone grouping, live progress headers, and **Focus section** in
Questions ([§5](#5-questions-planningpage-roadmap-context)) in `d31332f8`.
Originally accepted 2026-12-07 from [Large collections and roadmap milestones in
Work](../brainstorm/overview-at-scale.md); ready to graduate into
[Work overview](../reference/work-overview.md) and
[Planning Documents](../../userguide/guides/planning.md).

> **In short.** Overview becomes roadmap-first — showing flat `##` roadmap
> milestones, their scope lines, honest saved-stage and blocker breakdowns, and
> click-to-filter handoffs into Questions — while Questions shows where every
> open question sits in its milestone and large By-stage inventories open
> summary-first.

**Why it matters.** On a 200+ document repository, Overview's flat stage grid is
unreadable, and working through Questions gives no sense of which release
milestone a question unblocks or how far through that milestone you are.

**The shape.** Four coordinated pieces across the existing two views
(**Questions** and **Overview**): roadmap section parsing in `vantage-md`, a
`section:` filter term shared by the UI and `vantage-check index`, a
roadmap-first Overview with a summary-first **By stage** mode, and milestone
grouping/progress headers in Questions.

**Cost.** Adds `section:` to the planning filter grammar and `sections` metadata
to the scanner output; leaves all Markdown conventions, `.vantage.toml` keys,
and the 2-view navigation intact.

**Start at:** [§2. Roadmap sections and honest progress](#2-roadmap-sections-and-honest-progress).

**Needs your ruling:** None (approved 2026-12-07).

**Reads with:** [Work overview reference](../reference/work-overview.md) (current
Overview contract and P1–P5), [the planning index](../reference/planning-index.md)
(candidate discovery, routing, and filter grammar), and [Large collections and
roadmap milestones](../brainstorm/overview-at-scale.md) (originating exploration).

---

## 1. Goals, non-goals, and principles

This design preserves all five principles of
[Work overview](../reference/work-overview.md#principles-and-authority) —
especially P1 (*one home per planning fact*), P2 (*a claim is not evidence of
implementation*), and P5 (*updates do not move the reader's target*):

- **Goals:**
  1. Let the owner read `roadmap.md` *as a roadmap* inside Overview: see every
     `##` milestone in priority order, its scope/cut-line, every linked item's
     saved stage, blockers, and open-question count.
  2. Let the owner pick a milestone or item in Overview and click straight into
     **Questions** filtered to that exact slice (Overview is for orientation and
     triage; Questions stays the answering workspace).
  3. Show in **Questions** how each question fits into the roadmap — which
     milestone it belongs to and how much of that milestone's queue remains —
     updating live as answers are recorded without moving cards.
  4. Make 200+ document repositories readable on first paint: roadmap-first
     keeps off-roadmap docs collapsed under **Not on roadmap**, and **By stage**
     opens summary-first above a clear threshold.
- **Non-goals & forbidden behavior:**
  - **No custom milestone markup or frontmatter.** Never add `milestone:` YAML
    keys or HTML directives; flat `##` headings and ordered lists in
    `roadmap.md` remain the sole authority.
  - **No "% complete" progress bars.** Saved stages (`DESIGN`, `DECIDED`,
    `BUILT`, `CURRENT`) are document claims, not verified implementation. Show
    exact saved-stage counts, open-question counts, and blocker counts instead.
  - **No answering inside Overview.** Clicking a milestone or item filters into
    **Questions** rather than duplicating answer forms on Overview.
  - **No third top-level tab.** Keep **Questions** and **Overview**.

## 2. Roadmap sections and honest progress

### 2.1 Parsing flat `##` sections

During document scanning (`vantage-md/planning`), extract a `sections` list for
each document from its `mdast` tree:

- Each `##` heading (`depth === 2`) opens a section with:
  - `heading`: flattened plain text of the heading (trimmed).
  - `line`: 1-based file line of the heading.
  - `scope`: plain text of the paragraph blocks immediately following the `##`
    heading and before the first list, heading, thematic break, or code block
    (joined with a single space, trimmed; `null` when absent).
- Links appearing before the first `##` heading (if any) belong to an implicit
  preface section (`heading: null`, `line: 1`, `scope: null`), emitted only when
  it contains at least one resolvable link.
- Subheadings (`depth >= 3`) do **not** split a `##` section: links beneath an
  occasional `###` stay attached to the enclosing `##` milestone, matching the
  `roadmap` skill's flat-milestone model.

### 2.2 Deriving the roadmap board

A pure derivation `deriveRoadmapBoard(index, roadmapPath)` builds the Overview
roadmap view from the chosen roadmap document:

- For each section in document order, collect its linked items (first-seen per
  `(target, fragment)` within that section, ignoring self-links to the roadmap
  itself and links that do not resolve to an indexed document).
- Each item carries:
  - `target` (repo-relative path), `fragment` (`#OQ-…` or heading or `null`),
    `line`, and the resolved `PlanningDocument`.
  - `openQuestions`: count of open (`💬`) questions routed by this link (1 if
    `fragment` names an open `OQ-…`, all open questions in `target` if bare, 0
    for heading links or `done`-role documents).
  - `blockedCount`: count of live waiting `depends-on` / `blocked-on` targets on
    that document (or on that specific question when `fragment` names an
    `OQ-…`).
- Each section computes its **honest progress summary**:
  - `stageCounts`: exact counts of linked documents by saved stage label (plus
    `Missing stage`), ordered by role (`built`, `ready`, `open`, `evergreen`,
    `done`, unmapped/missing).
  - `openQuestionCount`: sum of unique open questions routed by this section
    (deduplicated by `(path, line)`).
  - `blockedItemCount`: count of items in the section with `blockedCount > 0`.
- **Not on roadmap:** every live indexed document (`role !== "done"`) that is
  linked by *zero* sections of the chosen roadmap, paired with its own exact
  `stageCounts` summary.

### 2.3 Degenerate cases

- **No roadmap, `roadmaps = []`, or unreadable chosen roadmap:**
  `deriveRoadmapBoard` returns `available: false`. Overview opens directly in
  **By stage** (summary-first if large) and disables/hides the **By roadmap**
  toggle with a one-line explanation.
- **Empty `##` section (0 linked docs):** Still rendered in **By roadmap** with
  its heading, scope line, and `0 linked documents`, so planned upcoming
  milestones remain visible.
- **Document linked in two milestones:** Appears in both sections in Overview
  (reflecting the roadmap as written); **Questions** keeps existing first-link
  priority (`routeQuestions`).
- **Roadmap links a `done`-role document:** Shown muted in its milestone row
  with its saved stage badge and `0 open questions`, rather than silently
  dropping a link the author wrote.

## 3. The `section:` filter term

Add `section` to the planning filter grammar (`PLANNING_FILTER_KEYS`) so both
the browser Filter box and `vantage-check index --filter` speak the same
milestone scope:

- **Syntax:** `section:<value>` or `section:"<phrase>"`, and `-section:<value>`
  / `-section:"<phrase>"` to exclude. Uses the exact same quoting and escaping
  rules as `path:` and text terms.
- **Matching:** Case-insensitive substring match against a routed entry's
  roadmap `##` section heading (`heading`).
  - A question in *Needs you* matches `section:X` iff its `heading` is non-null
    and contains `X` (case-insensitive).
  - Unrouted entries (*Not on a roadmap*, unrouted *Waiting*) have no roadmap
    section, so a positive `section:X` excludes them and `-section:X` keeps
    them.
  - Multiple positive `section:` terms OR together (matching `path:` semantics:
    "show `v0.9` or `v1.0`"); `-section:` terms exclude (AND).
- **Compatibility:** Purely additive. Existing filters (`word`, `"phrase"`,
  `path:`, `is:open`, `-term`) keep identical behavior. Clicking a milestone in
  Overview constructs the canonical URL
  `Questions?filter=section:"<escaped heading>"`.

## 4. Overview (`WorkPage`) behavior

### 4.1 View modes and default

- Overview's header gains a segmented toggle: **By roadmap** and **By stage**
  (page-local state; switching repositories resets to default; Refresh keeps the
  current mode).
- **Default:** **By roadmap** whenever the chosen roadmap is available and has
  at least one `##` section with links; otherwise **By stage**.
- When multiple roadmaps exist, Overview exposes the same roadmap picker as
  Questions.

### 4.2 By roadmap layout

- Each `##` section renders in roadmap order as a collapsible section (starting
  expanded for sections with items; empty sections compact):
  - **Header:** `##` heading, saved-stage breakdown chips, open-question count,
    blocked count, and an **"Answer N questions →"** button (shown when
    `openQuestionCount > 0`) that navigates to Questions with
    `section:"<heading>"`.
  - **Scope line:** rendered directly beneath the header when `scope !== null`.
  - **Items:** ordered compact rows (`1.`, `2.`, …) showing display title (links
    to viewer), repo-relative path, saved stage badge, waiting/blocked cue (with
    links to blocker targets), open-question button (`💬 N Qs →`, navigating to
    Questions filtered to `path:/<target>` or the specific question), and the
    existing inline details disclosure (`next`, `depends-on`,
    `planning-actions: none`).
- **Not on roadmap:** rendered below the roadmap sections as a collapsed
  disclosure (`▸ Not on roadmap (N docs — 72 DESIGN · 34 BUILT · …)`). Expanding
  it shows those off-roadmap docs grouped summary-first by stage, with a link to
  switch to **By stage**.

### 4.3 By stage summary-first default

- Define `SUMMARY_FIRST_THRESHOLD = 40` active (non-`done`) indexed documents
  (matching the ~40 desktop tiles density target).
- When active indexed documents `> 40`, **By stage** opens with all active stage
  groups **collapsed** (exact counts visible in each group header and the stage
  jump strip). Clicking any stage expands it; **Expand all active stages**
  expands all active groups at once.
- When active indexed documents `<= 40`, **By stage** opens with active groups
  expanded (unchanged from today).
- **Terminal/reference** (`done` role) always starts collapsed.
- The local Overview filter filters items in both **By roadmap** and **By
  stage** against the currently applied index snapshot (P5).

## 5. Questions (`PlanningPage`) roadmap context

- *Needs you* groups routed questions visually under their roadmap `##` section
  heading (in roadmap order), displaying:
  - The `##` heading and its `scope` line (when present).
  - A compact progress line: e.g., `3 of 5 open questions remaining · 2 of 6 items need you`, computed from the applied snapshot plus in-session answered
    cards so answering a question visibly advances the milestone count without
    reflowing or removing cards (P5).
  - A **"Focus section"** control that sets `section:"<heading>"` in the Filter
    box (and clears it when already focused).
- When a `section:` filter is active, the filter bar shows the focused section
  name and remaining count with a one-click clear back to the full roadmap.

## 6. What done looks like

1. Opening Overview on a 270-doc repository with a milestone `roadmap.md` shows
   the milestones and their items immediately with zero wall of off-roadmap
   cards; **Not on roadmap** sits collapsed below with exact stage counts.
2. Switching Overview to **By stage** on that same 270-doc repository opens
   summary-first (all active stages collapsed with exact counts visible); on a
   repo with `<= 40` active docs, **By stage** opens expanded.
3. Clicking **"Answer N questions →"** on a milestone in Overview opens
   Questions filtered with `section:"<heading>"`, showing only that milestone's
   questions.
4. Answering a question in Questions updates its milestone's remaining-question
   count immediately without reflowing the page.
5. `vantage-check index --filter 'section:"v0.9"'` works identically to the
   browser Filter box.
6. No completion percentages or custom milestone Markdown syntax appear anywhere.

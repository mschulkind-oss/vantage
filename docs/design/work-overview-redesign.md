---
title: "Overview page redesign: hierarchy, disclosures, stage clarity, and freshness"
date: 2026-12-19
status: accepted
stage: DECIDED
tags: [frontend, work-overview, ux, planning]
next: "Build the plan's remaining tasks: w2, then w3 after it (w1 landed in 03d011f4)"
summary: "Fixes interaction bugs and visual noise on the Overview page (By roadmap): auto-refreshes Overview, separates section collapse from self-describing item details, demotes file paths to a quiet subtitle line, stops counting hidden done rows in header badges, and warns in vantage-check whenever a roadmap links to a done-role document."
---

# Overview page redesign: hierarchy, disclosures, stage clarity, and freshness

**Status:** 2026-12-19. Decided (`DECIDED`; [OQ-WO1](#OQ-WO1)–[OQ-WO4](#OQ-WO4)
settled; w1 built in `03d011f4`, w2 and w3 unbuilt). Build hand-off:
[`work-overview-redesign-plan.md`](./work-overview-redesign-plan.md) (see
[§2](#2-hand-off-what-is-left-is-build-work)). Derived from a review of
[`WorkPage.tsx`](../../frontend/src/pages/WorkPage.tsx) against
[`work-overview.md`](../reference/work-overview.md).

> **In short.** The Overview page (`By roadmap`) will auto-refresh automatically
> when repository files change, replace nested row cards with a milestone-first
> list (quiet path subtitles, aligned stage column, self-describing inline
> detail triggers), separate section collapse from item details, fix right-edge
> clipping, stop leaking hidden `done`-role rows into section header badges, and
> add a `vantage-check` warning (`planning/done-on-roadmap`) whenever a roadmap
> links to a `done`-role document — without carving out a "Recently shipped"
> exception, because a roadmap is for upcoming work.

## 1. Settled design decisions

### 1.1 Always auto-refresh Overview

Overview is read-only and has no unsaved inline answers. Incoming planning-index
updates apply automatically on Overview without a manual `Refresh` button or an
`"in applied snapshot"` banner, updating P5 of
[`work-overview.md`](../reference/work-overview.md) for Overview while keeping
manual refresh on Questions ([OQ-WO1](#OQ-WO1)).

### 1.2 Self-describing inline item details

Replace the bare `▸ Details` second-line disclosure on linked roadmap rows with
an inline, content-hinting trigger (such as `Next step` or `2 linked docs`) on
rows that carry extra metadata. Inside the expanded panel, label each block's
provenance explicitly: **Saved next step (frontmatter)**, **Related documents**,
and **Maintenance** ([OQ-WO2](#OQ-WO2)).

### 1.3 Visual hierarchy and quiet file-path subtitles

Replace nested row cards inside milestone cards with a compact list separated by
light hairline dividers. Make milestone headings the strongest visual anchor,
keep item titles in the primary track, place file paths (`docs/design/….md`) on
a tight muted subtitle line beneath the title so duplicate titles remain
distinguishable without fighting the title ([OQ-WO3](#OQ-WO3)), and align stage
chips in a predictable status column. Preserve roadmap order and exact saved
stage names (P1–P3 of [`work-overview.md`](../reference/work-overview.md)).

### 1.4 Confirmed defects fixed in the same pass

1. **Separate section collapse from item details.** Rename `Expand all`
   ([`WorkPage.tsx`](../../frontend/src/pages/WorkPage.tsx#L1269-L1301)) to
   **Expand sections / Collapse sections**, uncouple it from scope-text
   expansion, and keep row inspection independent.
2. **Stop counting hidden rows in section header badges.** Compute section
   header stage pills strictly from visible rows rather than precomputed
   `stageCounts` over hidden `done`-role and secondary docs
   ([`work.ts`](../../packages/vantage-md/src/planning/work.ts#L319-L332)). Show
   hidden rows as one explicit reveal chip (for example, `1 hidden`) instead of
   a ghost stage pill.
3. **Fix multi-link hiding.** Hide a grouped roadmap bullet only when *every*
   linked document in it has a `done` role, not merely its first link
   ([`WorkPage.tsx`](../../frontend/src/pages/WorkPage.tsx#L785-L787)).
4. **Fix right-edge clipping.** Constrain board flex tracks with `min-w-0` and
   path truncation/wrapping so summary chips and the filter input never clip at
   `1280×800`, wide desktop, or narrow viewports.
5. **Filter and accessibility polish.** Announce when a nonempty filter widens
   search to include hidden items; count both linked documents and inline
   roadmap bullets in filter totals and empty states; give roadmap detail
   disclosures title-and-path accessible names; and add keyboard expand +
   roadmap source links for clamped inline bullets.

### 1.5 Warn on `done`-role links in roadmaps (`planning/done-on-roadmap`)

A roadmap is strictly for upcoming work; shipped history belongs in git and
`CHANGELOG.md`, not in a "Recently shipped" section on a roadmap. Add a default
`warning` rule (`planning/done-on-roadmap`) in `vantage-check` that flags any
link in a roadmap to a `done`-role document (`CURRENT`, `GRADUATED`,
`SUPERSEDED`) without accommodating a "Recently shipped" carve-out. On Overview,
explain each stage's configured role in its tooltip (for example,
`CURRENT — done (no longer a live proposal)`) alongside the ghost-badge fix in
[§1.4](#14-confirmed-defects-fixed-in-the-same-pass) ([OQ-WO4](#OQ-WO4)).

## 2. Hand-off: what is left is build work

Both documents this design owes are written and committed: this design, decided
in `2230a24d`, and its implementation plan,
[`work-overview-redesign-plan.md`](./work-overview-redesign-plan.md), added in
`453d13c7`. The plan was written against the tree, names every file it touches,
and assigns all three of its tasks to the build seat:

| Task | What it builds | After | Seat |
| :--- | :--- | :--- | :--- |
| [w1](./work-overview-redesign-plan.md#task-w1-planningdone-on-roadmap-checker-rule) | the `planning/done-on-roadmap` checker rule ([§1.5](#15-warn-on-done-role-links-in-roadmaps-planningdone-on-roadmap)) | none | build |
| [w2](./work-overview-redesign-plan.md#task-w2-overview-behavior--auto-refresh-hidden-rows-sections-toggle) | auto-refresh, hidden-row counts, the sections toggle ([§1.1](#11-always-auto-refresh-overview), [§1.4](#14-confirmed-defects-fixed-in-the-same-pass)) | none | build |
| [w3](./work-overview-redesign-plan.md#task-w3-overview-layout--milestone-list-path-subtitles-item-details-clipping-filter-and-a11y) | layout, path subtitles, item details, clipping, filter and accessibility ([§1.2](#12-self-describing-inline-item-details)–[§1.4](#14-confirmed-defects-fixed-in-the-same-pass)) | w2 | build |

So no design or planning work remains. A planning run on this design has
nothing to write: its deliverable is the plan already committed in `453d13c7`,
and it should report that deliverable as met rather than edit a finished plan.
A design run has nothing to settle: [OQ-WO1](#OQ-WO1)–[OQ-WO4](#OQ-WO4) are
ruled. w1 landed in `03d011f4`; the next step is to build w2, then w3. This section
changes no requirement, decision or task scope, so the plan's tasks are unchanged.

## Decision Ledger

| ID | Decision | Date | Governing section |
|---|---|---|---|
| OQ-WO1 | **A** — Always auto-refresh Overview when repository files change; remove manual `Refresh` and `"in applied snapshot"` on Overview. | 2026-12-19 | [§1.1 Always auto-refresh Overview](#11-always-auto-refresh-overview) |
| OQ-WO2 | **A** — Replace bare `Details` with a self-describing inline trigger and explicitly labeled provenance blocks inside. | 2026-12-19 | [§1.2 Self-describing inline item details](#12-self-describing-inline-item-details) |
| OQ-WO3 | **A** — Put file paths on a quiet, muted subtitle line beneath the item title. | 2026-12-19 | [§1.3 Visual hierarchy and quiet file-path subtitles](#13-visual-hierarchy-and-quiet-file-path-subtitles) |
| OQ-WO4 | **A (no Recently shipped carve-out)** — Warn in `vantage-check` (`planning/done-on-roadmap`) on any roadmap link to a `done`-role document (roadmaps are for upcoming work, not shipped history), and clarify stage roles in Overview tooltips. | 2026-12-19 | [§1.5 Warn on `done`-role links in roadmaps (`planning/done-on-roadmap`)](#15-warn-on-done-role-links-in-roadmaps-planningdone-on-roadmap) |

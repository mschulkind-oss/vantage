---
title: "Overview page redesign: hierarchy, disclosures, stage clarity, and freshness"
date: 2026-12-19
status: draft
stage: DESIGN
tags: [frontend, work-overview, ux, planning]
summary: "Fixes interaction bugs and visual noise on the Overview page (By roadmap): auto-refreshes Overview, separates section collapse from self-describing item details, demotes file paths to a quiet subtitle line, stops counting hidden done rows in header badges, and settles how done/CURRENT links on roadmaps should be handled."
---

# Overview page redesign: hierarchy, disclosures, stage clarity, and freshness

**Status:** 2026-12-19. Design (`DESIGN`; [OQ-WO1](#OQ-WO1)–[OQ-WO3](#OQ-WO3)
settled, [OQ-WO4](#OQ-WO4) open). Derived from a review of
[`WorkPage.tsx`](../../frontend/src/pages/WorkPage.tsx) against
[`work-overview.md`](../reference/work-overview.md).

> **In short.** The Overview page (`By roadmap`) will auto-refresh automatically
> when repository files change, replace nested row cards with a milestone-first
> list (quiet path subtitles, aligned stage column, self-describing inline
> detail triggers), separate section collapse from item details, fix right-edge
> clipping, and stop leaking hidden `done`-role rows into section header badges.
> One question remains open: whether active roadmap sections linking to
> `done`-role docs (like `stage: CURRENT` references) should also trigger a
> `vantage-check` warning.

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

## 2. Why `CURRENT 1` appeared on the roadmap

`stage: CURRENT` is the `system-doc` convention for a maintained reference
document (typically under `docs/reference/`), mapped to the `done` role in
`.vantage.toml` (`CURRENT = "done"`). It appeared on a roadmap milestone
because an active roadmap section linked to a `stage: CURRENT` document — either
as a background reference link or a graduated doc that was never removed from
the roadmap — and Overview hid the row under `Show done` while leaving its
`CURRENT 1` stage badge in the section header. Fixing the ghost badge removes
the contradiction; [OQ-WO4](#OQ-WO4) decides whether `vantage-check` should also
warn when an active roadmap section links to a `done`-role document.

## Decision Ledger

| ID | Decision | Date | Governing section |
|---|---|---|---|
| OQ-WO1 | **A** — Always auto-refresh Overview when repository files change; remove manual `Refresh` and `"in applied snapshot"` on Overview. | 2026-12-19 | [§1.1 Always auto-refresh Overview](#11-always-auto-refresh-overview) |
| OQ-WO2 | **A** — Replace bare `Details` with a self-describing inline trigger and explicitly labeled provenance blocks inside. | 2026-12-19 | [§1.2 Self-describing inline item details](#12-self-describing-inline-item-details) |
| OQ-WO3 | **A** — Put file paths on a quiet, muted subtitle line beneath the item title. | 2026-12-19 | [§1.3 Visual hierarchy and quiet file-path subtitles](#13-visual-hierarchy-and-quiet-file-path-subtitles) |

## Open Questions

1. 💬 **OQ-WO4: Should active roadmap sections warn when they link to a `done`-role doc (such as `CURRENT`, `GRADUATED`, or `SUPERSEDED`)?**

   A maintained reference doc (`stage: CURRENT`) or retired design doc
   (`GRADUATED`, `SUPERSEDED`) is not upcoming work, so linking it inside an
   active roadmap section (outside `## Recently shipped` or other excluded
   sections) is usually either a stale roadmap entry or a mis-staged design doc.
   Fixing the ghost badge in [§1.4](#14-confirmed-defects-fixed-in-the-same-pass) ensures hidden rows never leave stray header
   pills; this question decides whether `vantage-check` should also catch those
   links at check time.

   - **A — Warn in `vantage-check` (`planning/done-on-roadmap`) + clarify Overview.**
     Add a default `warning` rule when an active (non-excluded) roadmap section
     links to a `done`-role document, and explain each stage's configured role
     in Overview's tooltip (`CURRENT — done (no longer a live proposal)`).
   - **B — Fix Overview only.** Stop showing ghost badges for hidden rows and
     clarify the tooltip/toggle, while allowing `done`-role reference links on
     active roadmap sections without a `vantage-check` warning.

   <!-- vantage: question id=OQ-WO4 leaning="A — warn in vantage-check: active roadmap sections should list upcoming work, not retired designs or reference docs; a warning catches stale links and mis-staged docs early while remaining suppressible per repo." -->

   _Leaning:_ A. Active roadmap sections should list upcoming work, not retired
   designs or reference docs; a warning catches stale links and mis-staged docs
   early while remaining suppressible per repo.

   **Answer:**

   > _(empty — fill in when decided)_

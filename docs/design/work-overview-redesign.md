---
title: "Overview page redesign: hierarchy, disclosures, stage clarity, and freshness"
date: 2026-12-19
status: draft
stage: DESIGN
tags: [frontend, work-overview, ux, planning]
summary: "Fixes interaction bugs and visual noise on the Overview page (By roadmap): separates section collapse from item details, stops counting hidden done rows in header badges, clarifies CURRENT / done-role stages, improves visual hierarchy, and revisits Overview auto-refresh."
---

# Overview page redesign: hierarchy, disclosures, stage clarity, and freshness

**Status:** 2026-12-19. Design (`DESIGN`; four open questions for review in
Vantage's Questions view). Derived from a review of
[`WorkPage.tsx`](../../frontend/src/pages/WorkPage.tsx) against
[`work-overview.md`](../reference/work-overview.md).

> **In short.** The Overview page (`By roadmap`) currently has four concrete
> interaction/data bugs (`Expand all` never opens `Details`, hidden `done` rows
> leave ghost stage badges like `CURRENT 1`, multi-link bullets can hide active
> plans behind a `done` primary link, and right-hand summary chips clip) plus a
> flat visual hierarchy where cards, bold blue titles, full monospace paths,
> repeated stage pills, and `▸ Details` rows all compete at equal weight.

## 1. Confirmed defects to fix outright

These do not need a product ruling and are part of the fix pass regardless of
how the open questions below are settled:

1. **Separate section collapse from item details.** `Expand all` currently
   mutates only `collapsedSections`, `expandedSections`, and `expandedScopes`
   ([`WorkPage.tsx`](../../frontend/src/pages/WorkPage.tsx#L1269-L1301)) and
   never touches row-level `<details>` elements. When visible sections are open
   but an offscreen section is closed, click 1 appears to do nothing and click 2
   collapses every visible milestone. Rename this control to **Expand sections /
   Collapse sections** (uncoupled from scope text), and keep row inspection
   independent.
2. **Stop counting hidden rows in section header badges.** Section counts like
   `(3)` count visible rows while `stageCounts` (`CURRENT 1`) is precomputed in
   [`work.ts`](../../packages/vantage-md/src/planning/work.ts#L319-L332) over
   all resolved documents, including hidden `done`-role rows and secondary
   links. Compute header stage pills strictly from visible rows, and represent
   hidden rows with one explicit reveal chip (for example, `1 hidden`) rather
   than a ghost stage pill.
3. **Fix multi-link hiding.** A grouped roadmap bullet is currently hidden when
   its *first* linked document has a `done` role
   ([`WorkPage.tsx`](../../frontend/src/pages/WorkPage.tsx#L785-L787)), which
   can hide an active `DECIDED` companion build plan linked on the same bullet.
   Hide a grouped row only when *every* linked document in it has a `done` role.
4. **Fix right-edge clipping.** Constrain the board flex tracks with `min-w-0`
   and path truncation/wrapping so right-hand summary chips and the filter input
   never clip at `1280×800`, wide desktop, or narrow viewports.
5. **Visual hierarchy cleanup.** Replace nested row cards inside milestone cards
   with a compact list separated by light hairline dividers. Make milestone
   headings the strongest anchor, keep item titles in the primary track, and
   align stage chips in a predictable status column rather than ragged inline
   pills. Preserve roadmap order and exact saved stage names (P1–P3 of
   [`work-overview.md`](../reference/work-overview.md)).
6. **Filter and accessibility polish.** Announce when a nonempty filter widens
   search to include hidden items; count both linked documents and inline
   roadmap bullets in filter totals and empty states; give roadmap `Details`
   disclosures title-and-path accessible names; and add keyboard expand +
   roadmap source links for clamped inline bullets.

## 2. Background on `CURRENT 1`

`CURRENT` is not a custom "active work" state invented by another repo. The
`system-doc` skill asks agents to stamp maintained reference docs with
`stage: CURRENT`, and `.vantage.toml` maps `CURRENT = "done"` (meaning "no
longer a live design proposal"). Showing `CURRENT 1` as a pill on a roadmap
milestone — especially while the row itself is hidden by `Show done` — makes it
read like "1 item currently in progress." Fixing defect #2 removes the ghost
badge; [OQ-WO4](#OQ-WO4) decides how `done`-role reference stages should be
labeled going forward.

## Open Questions

1. 💬 **OQ-WO1: Should Overview auto-refresh when the repository changes?**

   Questions holds an applied snapshot so inline answers and radio buttons do
   not jump under your cursor. Overview is read-only, yet it currently holds a
   manual snapshot (`39 in applied snapshot` + `Refresh`) under P5 of
   [`work-overview.md`](../reference/work-overview.md).

   - **A — Always auto-refresh Overview.** Apply incoming index updates
     immediately on Overview (updating P5 for this read-only view) and remove
     the manual `Refresh` / snapshot banner there.
   - **B — Auto-refresh when idle.** Apply updates immediately when no filter is
     typed and no detail panel is open; if you are actively filtering or reading
     an expanded panel, hold the update behind a quiet `Apply updates` pill.
   - **C — Keep manual Refresh.** Keep strict P5 stability, but remove `"in
     applied snapshot"` jargon and show only `Apply updates` when newer data
     arrives.

   <!-- vantage: question id=OQ-WO1 leaning="B — auto-refresh when idle: Overview stays fresh during normal browsing without collapsing an open detail panel or shifting a filtered list while you read it." -->

   _Leaning:_ B. Overview stays fresh during normal browsing without shifting a
   filtered list or open inspection panel underneath you.

   **Answer:**

   > _(empty — fill in when decided)_

2. 💬 **OQ-WO2: How should `Details` work on linked roadmap rows?**

   Today `▸ Details` appears only when a linked doc has frontmatter `next:`,
   `planning-actions: none`, or secondary links on the same roadmap bullet. It
   never shows the roadmap bullet's prose, adds a second line to every row even
   when closed, and gives no hint what is inside or where the data came from.

   - **A — Self-describing inline trigger.** Keep a disclosure on rows that have
     extra metadata, move it inline on the row with a content-hinting label
     (`Next step`, `2 linked docs`), and label each block's provenance inside
     (**Saved next step (frontmatter)**, **Related documents**, **Maintenance**).
   - **B — Inline `next:` and disclose only related docs.** Show frontmatter
     `next:` as a quiet single-line subtitle when present, and show a disclosure
     trigger only when a bullet groups multiple linked documents.

   <!-- vantage: question id=OQ-WO2 leaning="A — self-describing inline trigger: keeps rows scannable and uniform while telling you why the toggle is there and where the text came from." -->

   _Leaning:_ A. Keeps rows compact and uniform while making the disclosure's
   contents and frontmatter provenance obvious.

   **Answer:**

   > _(empty — fill in when decided)_

3. 💬 **OQ-WO3: How prominent should file paths be in roadmap rows?**

   Full monospace paths (`docs/design/…md`) currently sit inline beside titles
   at similar visual weight, pushing stage pills into ragged positions and
   making milestones feel like a raw file listing.

   - **A — Quiet subtitle line.** Place the path on a tight, muted second line
     under the title so duplicate titles remain distinguishable without
     competing with the title.
   - **B — Inspect / hover only (unless titles collide).** Omit paths from the
     default row and show them inside the item's inspection panel and tooltip,
     rendering an inline disambiguator only when two rows share a title.

   <!-- vantage: question id=OQ-WO3 leaning="A — quiet subtitle line: preserves instant path recognition for repo owners while restoring visual hierarchy." -->

   _Leaning:_ A. Preserves instant path recognition for repo owners while
   letting titles and milestone headings lead visually.

   **Answer:**

   > _(empty — fill in when decided)_

4. 💬 **OQ-WO4: How should `done`-role stages like `CURRENT` be presented on Overview?**

   Because `system-doc` uses `stage: CURRENT` and `.vantage.toml` maps
   `CURRENT = "done"`, maintained reference docs are lumped under `Show done`
   and carry bare `CURRENT` pills that look like active work.

   - **A — Honest UI copy, keep existing stage roles.** Keep the 4 roles in
     `[planning.stages]`, rename Overview's toggle from `Show done` to `Show
     reference / retired`, and explain each stage's configured role in its
     tooltip/inspection (e.g. `CURRENT — maintained reference, not an active
     proposal`).
   - **B — Add a `reference` role in `[planning.stages]`.** Introduce a fifth
     role (`reference`) distinct from `done` so maintained system docs are never
     grouped with shipped or retired plans.

   <!-- vantage: question id=OQ-WO4 leaning="A — honest UI copy first: fixes the user confusion immediately without requiring every repository to migrate its .vantage.toml stage table." -->

   _Leaning:_ A. Fixes the confusion immediately without a schema change or
   forcing every repository to update `.vantage.toml`.

   **Answer:**

   > _(empty — fill in when decided)_

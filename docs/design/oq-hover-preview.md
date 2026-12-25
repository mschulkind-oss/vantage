---
title: "Hover preview cards for linked Open Questions and Decision Ledger records"
date: 2026-12-24
status: accepted
stage: BUILT
next: "Graduate into docs/reference/"
tags: [frontend, planning, ux, vantage-md]
summary: "Shows an interactive hover/focus preview card over linked Open Question references (live questions and compacted Decision Ledger / Decision Log rows) across both Questions view and Document viewer using data already in the planning index."
---

# Hover preview cards for linked Open Questions and Decision Ledger records

**Status:** 2026-12-24. Built (`BUILT`; [OQ-HP1](#OQ-HP1)–[OQ-HP3](#OQ-HP3)
settled; s1 in `7b0c017c`, s2 in `07c1e5d0`, s3 in `5c2b6e7c`). Implementation
plan: [`oq-hover-preview-plan.md`](./oq-hover-preview-plan.md).

> **In short.** Hovering or focusing any rendered Markdown link to an Open
> Question (`OQ-…`) in Vantage — in either the Questions view or the Document
> viewer, including same-document links — will display an interactive preview
> card showing the target question's live state and text, or its compacted
> Decision Ledger / Decision Log row, directly from the in-memory planning
> index with zero extra network requests.

**Why it matters.** Question cards and design documents routinely cite prior
rulings and sibling questions (for example,
[OQ-WO1](./work-overview-redesign.md#OQ-WO1) or a settled ruling in another
doc). Today the inline badge tells you only the target's status (`✅ ruled`,
`💬 open`, or the document's `accepted · CURRENT`), forcing the reader to click
away, lose their place, and hunt down the row or question just to learn what
was decided.

**The shape.** The planning scanner extracts compact Decision Ledger / Decision
Log row fields alongside `ledgerIds`; a pure resolver maps a link's target
path, fragment, and text to a typed preview payload from `PlanningIndex`; and
one app-level portaled interactive hover-card layer renders and positions the
card over rendered Markdown links.

**Cost.** Adds a bounded `ledgerEntries` array to `PlanningDocument` in the
IndexedDB scan cache (invalidated automatically by the existing scanner hash)
and one global event listener layer in the app shell.

**Start at:** [§1 Data model and pure resolution](#1-data-model-and-pure-resolution).

**Needs your ruling:** None.

**Reads with:** [`linked-references.md`](../reference/linked-references.md) (question
anchors and Decision Ledger compaction),
[`planning-index.md`](../reference/planning-index.md) (how the scan worker,
IndexedDB cache, and link badges work), and
[`oq-hover-preview-plan.md`](./oq-hover-preview-plan.md) (the implementation plan).

---

## 1. Data model and pure resolution

### 1.1 Terms

- **OQ link** — a rendered Markdown `<a>` stamped with Vantage's repo-relative
  target path (`data-vantage-link-target`) that identifies an Open Question ID
  (`VANTAGE_OQ_ID`, such as [OQ-WO1](./work-overview-redesign.md#OQ-WO1)).
- **Live question** — a question still carrying its `<!-- vantage: question … -->`
  (or `oq`) directive, present in `PlanningDocument.questions`.
- **Ledger entry** — a table row under a `Decision Ledger` or `Decision Log`
  heading whose first cell matches `VANTAGE_OQ_ID`, representing a compacted
  ruling.

### 1.2 Scanner extraction (pure)

The planning scanner already parses every candidate document's Markdown AST once
off the main thread and walks Decision Ledger tables to collect `ledgerIds`
([`evidence.ts`](../../packages/vantage-md/src/planning/evidence.ts)). Extend
that same walk to recognize both **`Decision Ledger`** and **`Decision Log`**
headings (case-insensitive, allowing an optional leading section number or
whitespace) ([OQ-HP3](#OQ-HP3)) and emit optional
`ledgerEntries?: PlanningLedgerEntry[]` on `PlanningDocument`:

- Each entry holds `{ id, fields: { label: string; value: string }[], line }`,
  where `fields` pairs each column header after column 0 (the ID column) with
  the row's flattened plain text (`textContentOf`), skipping cells whose value
  is empty.
- **Degenerate inputs & bounds:**
  - If a table has no non-empty columns after column 0, omit the entry (its ID
    still stays in `ledgerIds`).
  - If a column header is blank, fall back to `"Detail"`.
  - Cap each cell's stored value at **600 characters** (appending `…` when
    truncated) and cap `fields` at **6 columns** per row so an unusually large
    table cannot bloat the IndexedDB cache.
  - If the same `OQ-…` ID appears in multiple ledger rows of one document, keep
    the **first** row (matching `#OQ-…` anchor landing order in
    [`linked-references.md`](../reference/linked-references.md)).
  - Existing cached scan entries from older builds are automatically ignored
    because `scannerId.ts` hashes `packages/vantage-md/src/`.

### 1.3 Pure preview resolver

Add a pure function `resolveOqPreview(index, targetPath, fragment, linkText)` in
`vantage-md/planning`:

1. Look up `doc = findDocument(index, targetPath)`. If absent (non-planning
   file, skipped, unreadable, or index not ready), return `null`.
2. Determine the candidate OQ ID ([OQ-HP3](#OQ-HP3)):
   - First, if `fragment` matches `VANTAGE_OQ_ID` (exact match, or
     case-insensitive match against an ID present in `doc`), use that ID.
   - Otherwise, if `linkText.trim()` matches `VANTAGE_OQ_ID` (for example,
     links targeting `#decision-ledger`, `#decision-log`, or the document root),
     use that ID.
   - Otherwise return `null`.
3. Resolve the ID in `doc` with deterministic precedence:
   - **`live-question`**: `doc.questions.find(q => q.id === id)` — returns
     `{ kind: "live-question", id, path: doc.path, docTitle: doc.title, state, marker, title, leaning, excerpt, blockedOn }`,
     where `state` is the referent-resolved `questionState(index, question)` and
     `excerpt` is `unitText` with the leading title stripped and capped at 600
     characters.
   - **`ledger-entry`**: `doc.ledgerEntries?.find(e => e.id === id)` — returns
     `{ kind: "ledger-entry", id, path: doc.path, docTitle: doc.title, status: doc.status, stage: doc.stage, fields, line }`.
   - **`unstructured-mention`**: if `id` is in `doc.ids` (the ID appears in the
     document, e.g. in prose or a non-table decision log) but is neither a live
     question nor a parsed ledger row, return
     `{ kind: "unstructured-mention", id, path: doc.path, docTitle: doc.title, status: doc.status, stage: doc.stage }`
     so the reader still sees where it lives instead of wondering why hover did
     nothing.
   - Otherwise return `null` (broken/missing ID; the existing `⚠ not found`
     link badge already reports it).

---

## 2. Hover-card layer and interaction

### 2.1 Pure vs. effectful split, scope, and one-writer rule

- **Scope ([OQ-HP1](#OQ-HP1)):** Active everywhere Vantage renders Markdown
  links through `MarkdownViewer` — both Questions view cards and full Document
  viewer pages, including same-document `#OQ-…` links.
- **Pure:** `resolveOqPreview` (data resolution) and viewport placement
  computation (clamping card width to `min(440px, viewportWidth - 16px)`,
  preferring below the link and flipping above when below does not fit, with
  `maxHeight` bounded to available vertical space).
- **Effectful shell (single writer):** One portaled `OqPreviewLayer` mounted in
  `AppShell` alongside `TooltipLayer`. It is the sole owner of the active
  preview state (`anchor`, `preview`, open/close timers). No individual
  `MarkdownViewer` or `PlanningQuestionCard` manages its own hover popup state.

### 2.2 Triggers, interactive grace period, and dismissal

- **Pointer hover:** Opens after a **300 ms** dwell on a qualifying
  `a[data-vantage-link-target]` (never inside `<svg>`). Moving the pointer
  across links in prose without pausing must never flash cards.
- **Interactive hover card ([OQ-HP2](#OQ-HP2)):** The card accepts pointer
  events so the reader can move the pointer from the link onto the card to
  scroll long rulings, select/copy text, or click the quiet "Open in new tab"
  link. Leaving the link or the card starts a **150 ms** close grace timer that
  is cancelled if the pointer enters the other (card or anchor).
- **Keyboard focus:** Opens immediately on `focusin` (0 ms delay), except when
  the focus was caused by a pointer click (`pointerdown` guard, identical to
  `TooltipLayer`). Focus moving into the card's own controls keeps the card
  open; `focusout` to outside both anchor and card closes it.
- **Concurrency & ordering:** Hovering a second link while an open timer is
  pending cancels the first timer; hovering a second link while a card is open
  replaces the active card after the dwell delay (or immediately on keyboard
  focus). Zero async fetches exist, so out-of-order network responses cannot
  arise.
- **Dismissal:** Closes on `Escape`, on `pointerdown` outside the card
  (including clicking the anchor link to navigate), on viewport resize, on
  route change, or on scrolling any ancestor outside the card. Scrolling
  *inside* the card's own scrollable body does **not** dismiss it
  ([OQ-HP2](#OQ-HP2)).
- **No double popups:** While `OqPreviewLayer` is active for an anchor,
  `TooltipLayer` does not stack a second tooltip on top of it.

### 2.3 Card presentation

- **Header:** OQ ID in monospace, state pill (`Open` / `Blocked` / `Answered` /
  `Ruled`), muted repo-relative path (`docs/reference/…`), and a quiet
  "Open in new tab" link (`target="_blank" rel="noopener noreferrer"`) pointing
  to the anchor's resolved href ([OQ-HP2](#OQ-HP2)).
- **Body (scrollable when tall, selectable text):**
  - For **`ledger-entry`**: each `{ label, value }` field rendered cleanly as a
    compact labeled block (e.g. **Decision**, **Date**, **Governing section**),
    using semantic color tokens (`bg-surface`, `border-default`, `text-body`,
    `text-muted`) across all color themes and dark mode.
  - For **`live-question`**: bold question headline, optional **Leaning** callout
    stripe, and clamped/scrollable prose excerpt.
  - For **`unstructured-mention`**: one quiet line noting the ID is mentioned in
    the target document outside a Decision Ledger table.
- **Forbidden behavior:**
  - Never trigger network requests on hover.
  - Never alter document layout or wrap lines (always portaled `position: fixed`).
  - Never hijack normal left-click navigation on the `OQ-…` link itself.

---

## 3. What done looks like

- Hovering or keyboard-focusing a linked `OQ-…` reference in either the
  Questions view or the Document viewer (including same-document links and
  links whose visible text is an `OQ-…` ID pointing to `#decision-ledger`,
  `#decision-log`, or the file root) shows a readable, theme-consistent
  interactive preview card within 300 ms (0 ms on keyboard focus) without
  navigating away.
- Both live questions (open, blocked, answered) and compacted Decision Ledger /
  Decision Log rows show their actual content (title/leaning/excerpt or ruling
  columns), and keep doing so when the server is out of reach after the index
  has loaded. A static export shows no cards, as it shows no link badges: it has
  no planning index
  ([`planning-index.md` §15](../reference/planning-index.md#15-failure-modes)).
- Moving the pointer onto the card keeps it open (150 ms grace), allows
  scrolling and text selection without dismissing the card, and offers a quiet
  "Open in new tab" action.
- The card stays within the viewport at both desktop and narrow (375 px)
  widths, never flashes during fast pointer sweeps, and closes cleanly on
  `Escape`, outside click, route navigation, or outside scroll.
- `just done` passes with unit tests covering `evidence.ts` ledger extraction
  (including `Decision Log` headings and truncation bounds), `resolveOqPreview`
  precedence and fallback cases, and `OqPreviewLayer` hover/focus/interactive
  grace/dismissal behavior.

---

## Decision Ledger

| ID | Decision | Date | Governing section |
| :--- | :--- | :--- | :--- |
| OQ-HP1 | **A** — Show OQ hover preview cards everywhere Vantage renders Markdown links (`MarkdownViewer`): both Questions view cards and Document viewer pages, including same-document `#OQ-…` links. | 2026-12-24 | [§2.1 Pure vs. effectful split, scope, and one-writer rule](#21-pure-vs-effectful-split-scope-and-one-writer-rule) |
| OQ-HP2 | **A** — Render an interactive hover card (150 ms leave grace, scrollable body, selectable text, quiet "Open in new tab" link; scrolling inside the card does not dismiss it). | 2026-12-24 | [§2.2 Triggers, interactive grace period, and dismissal](#22-triggers-interactive-grace-period-and-dismissal) |
| OQ-HP3 | **A** — Resolve OQ ID from the URL fragment first, then fall back to exact `OQ-…` link text (covering `#decision-ledger` and file-level links), and recognize both `Decision Ledger` and `Decision Log` headings in the scanner. | 2026-12-24 | [§1.2 Scanner extraction (pure)](#12-scanner-extraction-pure), [§1.3 Pure preview resolver](#13-pure-preview-resolver) |

## Open Questions

All open questions are settled. See [Decision Ledger](#decision-ledger).

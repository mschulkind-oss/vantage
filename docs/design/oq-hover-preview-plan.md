---
title: "Implementation plan seed: OQ hover preview cards"
date: 2026-12-24
status: draft
stage: DESIGN
depends-on:
  - oq-hover-preview.md#OQ-HP1
  - oq-hover-preview.md#OQ-HP2
  - oq-hover-preview.md#OQ-HP3
tags: [frontend, planning, vantage-md]
summary: "Companion seed for docs/design/oq-hover-preview.md with OQ-HP1..OQ-HP3 settled (all A)."
---

# Implementation plan seed: OQ hover preview cards

**Status:** 2026-12-24 — design settled ([OQ-HP1](oq-hover-preview.md#OQ-HP1)–[OQ-HP3](oq-hover-preview.md#OQ-HP3)
all ruled **A**). Ready for planning and implementation.

**Precedence:** [`oq-hover-preview.md`](./oq-hover-preview.md) wins on all
behavior.

---

## Codebase notes surfaced during design

- **Existing link attributes:** `MarkdownViewer` already stamps every
  repo-relative Markdown `<a>` with `data-vantage-link-target`
  (`LINK_TARGET_ATTR`) and `data-vantage-link-fragment` (`LINK_FRAGMENT_ATTR`)
  via `linkTargetAttributes` in `frontend/src/hooks/usePlanningLinkBadges.ts`
  (used by both the document viewer and `PlanningQuestionCard`).
- **Existing Decision Ledger walker:** `decisionLedgerRows` in
  `packages/vantage-md/src/planning/evidence.ts` already locates tables under
  `LEDGER_HEADING` and yields `{ id, row }`; extend `LEDGER_HEADING` to match
  both `Decision Ledger` and `Decision Log` (optional leading section number),
  and extract `ledgerEntries` from the table header row (`node.children[0]`)
  and each data row (600-char cell cap, 6-column cap, first-row-wins on
  duplicate IDs).
- **Pure resolver:** Export `resolveOqPreview` from `packages/vantage-md/src/planning/`
  (fragment first, exact or case-insensitive against doc IDs, then fallback to
  trimmed `linkText` matching `VANTAGE_OQ_ID`; precedence `live-question` >
  `ledger-entry` > `unstructured-mention` > `null`).
- **Cache invalidation:** `frontend/src/planningScan/scannerId.ts` hashes
  `packages/vantage-md/src/` and `frontend/src/planningScan/`, so adding
  `ledgerEntries` to `PlanningDocument` automatically invalidates prior
  IndexedDB scan records.
- **Existing overlay & positioning patterns:** `frontend/src/components/TooltipLayer.tsx`
  (portaled single layer in `AppShell`, pointer dwell + keyboard focus +
  `pointerdown` guard + scroll/Escape dismissal) and
  `frontend/src/lib/popoverPosition.ts` (`anchoredMenuPosition` for viewport
  clamping and above/below flipping). Mount `OqPreviewLayer` in `AppShell`
  serving all `MarkdownViewer` links (interactive card with 300 ms open dwell,
  150 ms leave grace, scrollable body, selectable text, and quiet "Open in new
  tab" link).

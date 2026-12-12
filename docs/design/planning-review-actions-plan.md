---
title: "Always-on review for planning questions — implementation plan"
status: accepted
stage: DECIDED
planning-actions: none
depends-on: planning-review-actions.md
next: "Task s1: rewrite the headline anchor to prove the title block at its own line, tests first"
---

# Always-on review for planning questions: implementation plan

Written against `086be5e6`, 2026-12-12. Design: [planning-review-actions.md](./planning-review-actions.md). It is built except two gaps, named in [planning-ownership.md §8](../reference/planning-ownership.md#8-update-reconcile-and-selection-anchors) and [§9](../reference/planning-ownership.md#9-not-built). The earlier remainder plan is retired; its contract lives in `planning-ownership.md`.

**Precedence.** The design wins on behavior. The tree wins on cosmetic fact (a moved line, a renamed helper with the same role); say so in the report. This plan is advice and the first thing to be wrong. Never twist the code to match it.

**Stop and report, do not commit,** when: a test does not fail the way its task predicts; a named file is dirty with someone else's work; a named symbol is gone; the fix needs a file outside the task's fence; a gate fails outside the task's scope.

## Findings (planner, read at the stamped commit)

**Leaning aside: no source block can prove it. The settled fallback stays.** Evidence:

- `PlanningQuestionCard.tsx` (`leaningAside`, in the render body just before `cutState`) is `question.leaning` only when `state.laidOut && !state.leaning && question.leaning !== null`. The aside therefore shows only when the unit has no leaning block of its own. When the unit has one, the aside is not drawn and the selection is a body selection that already anchors (`PlanningQuestionCard.test.tsx` "anchors a rich selection in the body", first half).
- Where the aside is drawn, its text is the `leaning=` attribute (`VANTAGE_LEANING_ATTRIBUTE`, `packages/vantage-md/src/vantageDirectives.ts:118`), which no rendered block holds. `useOpenQuestionButtons.test.ts:78` shows a leaning block that carries `data-vantage-leaning`, but its text (`Leaning: back of the queue.`) is a separate paragraph, present only in the first case.
- The settled behavior (**do not re-open**): "keep **Open document** when no source block proves the selection. No comment is ever created from an unproven selection." That test already exists: `PlanningQuestionCard.test.tsx` "…keeps Open document for a leaning only the directive holds" (second half, the second rich question).

So the leaning gap is closed by documentation, not code. No task changes the leaning handler.

**Headline off the question's line.** `anchorFromHeadline` (`frontend/src/lib/selectionAnchor.ts:217`) refuses unless the title's host block has `data-source-line` equal to `line` (the question's `unitLine`) *and* `blockLines[hash] === line`. The caller is the `settle` function in the selection effect of `PlanningQuestionCard.tsx` (it passes `questionLineRef.current`, `blockLinesRef.current`). Existing headline tests: `PlanningQuestionCard.test.tsx` "anchors a selection in a headline written with bold, a link and code…", "…runs across the headline's link and code", "keeps Open document for a headline selection under three characters, or one the scan cannot prove", and "offers Open document, and no anchor, for a selection in the headline".

## Map

| Path | Change |
| :--- | :--- |
| `frontend/src/lib/selectionAnchor.ts` | `anchorFromHeadline`: replace the `=== line` checks with the host block's own line |
| `frontend/src/components/PlanningQuestionCard.tsx` | `settle` call site: only if the signature changes |
| `frontend/src/lib/selectionAnchor.test.ts` | new cases for the off-line title block |
| `frontend/src/components/PlanningQuestionCard.test.tsx` | new off-line fixture and case, beside the headline cases |
| `docs/reference/planning-ownership.md` | [§8](../reference/planning-ownership.md#8-update-reconcile-and-selection-anchors) and the [§9](../reference/planning-ownership.md#9-not-built) "Headline and leaning selections anchoring" row |
| `docs/design/planning-review-actions.md` | `status`, Status line, `next`, D1 `Built` cell |
| `docs/design/planning-review-actions-plan.md` | `stage: BUILT` at the end of s2 |

## Reuse

- `blockLines` and `provenAt` inside `anchorFromHeadline`: the scan's hash→line map is already the proof. Keep both marker paths (the plain hash and `withMarker`).
- `buildCapturedSelection(host, carried)`: already sets `source_line` from the host block, so the anchor equals the document-made one without extra code.
- Fixtures: `RICH`, `RICH2`, `seedRich`, `richQuestion`, `blockOf`, `renderCard`, `textIn`, `select`, `settle`, `affordance` in `PlanningQuestionCard.test.tsx` (headline describe, from the "Rich" fixtures). Mirror the first headline case, change only the fixture.

## Traps

- **Constraint:** the proof is the scan's `blockLines`, never the DOM. A line-only check that skips `provenAt` would let a card create an anchor the document view would not.
- The card empties the status marker that opens the title block, so the plain hash usually misses and the `withMarker` retry is the one that proves. Keep the offset shift (`lead.length + 1`).
- `host` is found inside `body` (the question's rendered unit), so containment in the question's unit holds by construction. Do not add a unit-span parameter.

## Tasks

### Task s1: Anchor headline selections when the title block sits off the question's line

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Criteria:**
  - **c1:** A headline selection whose title-block hash the scan's `blockLines` proves inside the question's unit, at any line, gets an anchor equal to the document-made one.
  - **c2:** When no block proves it, only **Open document** is offered.

**Settled (do not re-open):** the anchor is kept only where the scan proves the block; otherwise **Open document** and no comment. Card-made anchors equal document-made anchors.

**Preconditions.** `npm ci` has run. `just test-frontend`-style runs go through `npx vitest run <file>` from `frontend/`. Stop if `anchorFromHeadline` or `blockLines` is gone.

**Tests first** (the red run is the point):

1. In `PlanningQuestionCard.test.tsx`, add a fixture whose bold title sits in a paragraph that is not the question's first line, for example a list item whose marker line is blank-continued so the title paragraph's `data-source-line` is greater than `question.unitLine`. Seed the store with `buildPlanningIndex` as `seedRich` does.
2. Case "anchors a headline selection when the title block is off the question's line": select words in the headline, click **Comment on selection**, close with text, and assert the posted anchor has `source_line` equal to the host's `data-source-line`, `block_text_hash` equal to `hashBlockText` of the document text, and `blockLines[hash]` equal to that line. Copy the assertions of the existing first headline case.
3. Case "keeps Open document when the scan holds no block for the off-line title": same fixture with `usePlanningStore.setState({ byRepo: {} })`; expect no button and **Open document**.
4. In `selectionAnchor.test.ts`, one direct `anchorFromHeadline` case with `line` below the host's line and `blockLines` holding the host's hash at the host's line (anchor returned), and one with `blockLines` empty (`null`).

Red command: `cd frontend && npx vitest run src/lib/selectionAnchor.test.ts src/components/PlanningQuestionCard.test.tsx -t "off the question's line|title block"`. Expected: the two positive cases fail on a missing affordance or `null`; the two negative cases already pass. If the positive fixture is already accepted, or the scan cannot give a title block at a line other than `unitLine` in any fixture you can build, stop and report: the gap does not exist and the design seat must retire it.

**Change.** In `anchorFromHeadline`, read `hostLine = Number(host.getAttribute("data-source-line"))` and use it in place of `line` at the host check (accept any finite `hostLine` that is not before `line`) and at both `provenAt(...)` comparisons (`=== hostLine`). Keep the `line` parameter if the call site stays unchanged (cheap and yours). Update the function's doc comment, which says "exactly that line".

**Rewrites, not repairs:** none of the existing headline tests asserts the off-line refusal. If one does, rewrite it to the new behavior; do not weaken an assertion until it passes.

**Gates.** The two vitest files above in full, then `cd frontend && npx tsc --build` and `npx eslint --max-warnings 0 src/lib/selectionAnchor.ts src/components/PlanningQuestionCard.tsx`. The commit hook runs `just check-fast`; if hooks are absent, run it by hand.

**Fences.** Only the four code and test files in the map. No change to `packages/vantage-md`, the scan, or the leaning handler in `settle`.

**Commit message.** `feat(planning): anchor headline selections when the title block is off the question's line`

**Report.** The red run, the green run, the fixture you built, and whether the call site changed.

### Task s2: Graduate

- **After:** s1
- **Seat:** docs
- **Waits on questions:** none
- **Criteria:**
  - **c1:** These are updated to the shipped behavior: [`planning-ownership.md`](../reference/planning-ownership.md) [§8](../reference/planning-ownership.md#8-update-reconcile-and-selection-anchors) and its [§9](../reference/planning-ownership.md#9-not-built) "Headline and leaning selections anchoring" row; the Status line and the D1 `Built` cell in [`planning-review-actions.md`](./planning-review-actions.md).
  - **c2:** Both the design and this plan carry `stage: BUILT`.
  - **c3:** `vantage-check` passes on `docs/`.

**Settled (do not re-open):** the leaning aside never anchors, by design. Its text is the directive's `leaning=` attribute and no block holds it, so it offers only **Open document**. State this as the permanent contract in [§8](../reference/planning-ownership.md#8-update-reconcile-and-selection-anchors), and remove the "not built" wording for it in [§9](../reference/planning-ownership.md#9-not-built), and the design's Status line and D1 cell. Headline: anchors wherever the scan proves the title block.

**Change.** Docs only, at the paths in the map. Check each doc's behavioral claims, not only links: the words "exactly that line" and "only when the scan holds the block at exactly the question's line" appear in the design Status line and [§8](../reference/planning-ownership.md#8-update-reconcile-and-selection-anchors), and are now false. Set the design's `next` to the next live item, or drop it if none remains. Set `stage: BUILT` on the design and on this file.

**Gates.** `just cli`, then `packages/vantage-check/dist/vantage-check docs/design/planning-review-actions.md docs/design/planning-review-actions-plan.md docs/reference/planning-ownership.md`, then `just check-fast` via the commit hook.

**Fences.** No code. If the docs seat does not own design edits, make the `planning-ownership.md` changes and stop with an `OBSTACLE: definition` naming the design file's Status line, `next` and D1 cell.

**Commit message.** `docs(planning): graduate headline selection anchoring; leaning aside stays Open document`

**Report.** The checker output.

## Ships with

- Unit and component tests as in s1. The integration-level catch is the component test through the real card and the real `buildPlanningIndex` scan.
- Docs: the three files in s2. The user guide `userguide/guides/planning.md` is checked for any claim that a headline selection needs the question's first line; edit only if it says so.

## Don't

- Don't add a `data-source-line` or any source mapping for the leaning: that would give existing notation a new meaning (forward-compatibility rule) and the design settles the fallback.
- Don't loosen `provenAt`: an unproven selection must never create a comment.

---
title: "Planning question state — remaining build plan"
date: 2026-12-12
status: accepted
stage: DECIDED
planning-actions: none
next: "Build tasks q1 to q7; q1 is a measurement and settles whether q5 is built"
tags: [planning, plan, ownership, lifecycle]
depends-on: [planning-question-state.md]
---

# Planning question state — remaining build plan

**Design:** [planning-question-state.md](./planning-question-state.md), decided and with no open question ([§11](./planning-question-state.md#11-open-questions)). **Built contract:** [planning-ownership.md](../reference/planning-ownership.md).

Precedence: the design wins on behavior, the tree wins on fact, and this file is advice and the first thing to be wrong. Stop and report, committing nothing, when a symbol a task names is gone or a task needs a file outside its fence.

## What this plan covers

Only what the design's Status table and [ref §9](../reference/planning-ownership.md#9-not-built) list as not built:

- The "as of <revision>" and "N shown of current M" labels on a painted card ([§6](./planning-question-state.md#6-live-data-vs-applied-layout)).
- A scan failure in the offline pill, and page-level cover of the changed-sample pill text ([§6](./planning-question-state.md#6-live-data-vs-applied-layout)).
- Lifecycle wording: dropping _Done_ on answered rows and in the held-update count, the _duplicate id_ chip, the group named "Removed questions", and the _Restored — …_ card wording ([§4](./planning-question-state.md#4-ownership-and-legacy-migration), [§5](./planning-question-state.md#5-user-visible-states)).
- Rebinding a reappearing id whose stored unit fingerprint equals the current one ([§4](./planning-question-state.md#4-ownership-and-legacy-migration)).
- Auto-binding of math, raw-HTML and hidden-content blocks, which has never been measured.
- The "Ambiguous: id X appears N times" group name, which needs a count of an id's claims ([§4](./planning-question-state.md#4-ownership-and-legacy-migration), scenario 13). Today the scan records only that an id has several claims ([ref §9](../reference/planning-ownership.md#9-not-built)); q7 adds the count as a new optional field, never changing an existing one.
- The acceptance scenarios that name the labels above ([§9](./planning-question-state.md#9-acceptance-scenarios-observable)).

## Out of scope, by decision

- **Any reply outcome state or enum.** It stays routed to [OQ-AP1](./answer-publication.md#OQ-AP1), which is open. The "still open" wording is lifecycle wording and does not depend on it ([§5](./planning-question-state.md#5-user-visible-states)).
- Selection anchoring in the leaning aside ([ref §8](../reference/planning-ownership.md#8-update-reconcile-and-selection-anchors)) and the other review-action items graduated into [planning-ownership.md](../reference/planning-ownership.md) ([ref §6](../reference/planning-ownership.md#6-editing-sessions), [ref §7](../reference/planning-ownership.md#7-deleting-an-answer)).

## Tasks

### Task q1: Measure how many comments auto-binding leaves unassigned

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run --testTimeout=30000 src/lib/planningBindGap.test.ts`
- **Criteria:**
  - **c1:** `frontend/src/lib/planningBindGap.test.ts` runs the binding rule over a small, pinned representative synthetic fixture of document and legacy-comment pairs (committed with the test, covering math, raw-HTML, and hidden-content blocks) and asserts the count of those that stay Unassigned.
  - **c2:** That asserted count is written into [ref §9](../reference/planning-ownership.md#9-not-built) in place of "not measured".

No behavior changes. Count, per document, comments whose block hash is unique in the scan but whose parsed text differs from the rendered text (the case [ref §4.2](../reference/planning-ownership.md#42-binding) describes). The result decides whether q5 is built. Keep the fixture small and focused on the three block kinds (owner ruling 2026-12-14: representative synthetic fixture accepted in place of external legacy comments).

### Task q2: Lifecycle wording

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run --testTimeout=30000 src/pages/PlanningPage.test.tsx src/components/PlanningUpdates.test.tsx src/lib/planningAnswers.test.ts`
- **Criteria:**
  - **c1:** Answered rows and the held-update count no longer say _Done_ ([§5](./planning-question-state.md#5-user-visible-states), scenario 3).
  - **c2:** A repeated id shows a _duplicate id_ chip on every unit that carries it.
  - **c3:** The group of questions gone from the document is named "Removed questions".
  - **c4:** Each has a test, with the wording for each state in [ref §5](../reference/planning-ownership.md#5-lifecycle-labels).

Pure wording and marks derived from the live scan; no storage change. Keep the card's top-line band at fixed height, so a late label never moves painted content ([the standing rule](../reference/planning-index.md#12-late-data-never-moves-painted-content)).

### Task q3: Painted-card labels

- **After:** q2
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run --testTimeout=30000 src/pages/PlanningPage.test.tsx src/lib/planningLayout.test.ts`, then `just cli && sh scripts/e2e-fixture.sh && cd frontend && VANTAGE_CHECK="$(pwd)/../packages/vantage-check/dist/vantage-check" npx playwright test e2e/planning_space.spec.ts` for the layout-shift assertion (jsdom lays nothing out, so vitest cannot prove c3)
- **Criteria:**
  - **c1:** A card whose live reading differs from its painted body shows "as of <revision>" and, when counts disagree, "N shown of current M" ([§6](./planning-question-state.md#6-live-data-vs-applied-layout)).
  - **c2:** Opening the card repaints it and clears both.
  - **c3:** A Playwright test in `frontend/e2e/planning_space.spec.ts` shows, with a layout-shift observer, that the first visible card's top does not move when the label appears.

The label sits in space already reserved or left over; it must not change the painted body's length or height. Use the layout-shift `PerformanceObserver` already in `frontend/e2e/planning_space.spec.ts` (`watchPaint`); the vitest _Newer than shown_ tests only check presence, so they cover c1 and c2 alone.

### Task q4: Hold a reappearing id with a different fingerprint as Ambiguous

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `go test -timeout 120s -run 'Absent|Observation|Bind' ./internal/review/ ./internal/api/` and `cd frontend && npx vitest run --testTimeout=30000 src/lib/questionOwnership.test.ts src/pages/PlanningPage.test.tsx`
- **Criteria:**
  - **c1:** The server records, on a comment, that its id was absent from a readable scan: a new optional field set when an observation whose scan is readable lacks the comment's `question_id`, and left unset by an unreadable, refused or failed scan. It is the only source of "removed" history; the client, which sees one scan, never infers it.
  - **c2:** A comment with that mark whose id is named once again, with a stored unit fingerprint equal to the current one, rebinds and the mark clears. With an unequal fingerprint it is classified `ambiguous` and stays in _Ambiguous_, credited to no card, until Attach to question… clears the mark ([§4](./planning-question-state.md#4-ownership-and-legacy-migration)).
  - **c3:** A comment without the mark keeps today's id-only binding whatever its stored fingerprint, so a question edited in place, including marked ✅ or given a lean, keeps its comments bound (scenario 4).
  - **c4:** Go tests cover the mark being set and not set, and frontend tests cover c2 and c3.

Tree facts: `classifyComment` in `frontend/src/lib/questionOwnership.ts` binds by id alone, and the stored `question_evidence.unit_fingerprint` is written only at create and bind (`internal/review/commands.go`, `internal/review/sessions.go`), so comparing it for every comment would break scenario 4. The mark is a new optional field (new names only, so older clients ignore it). This is the only storage addition in the plan; it sits inside the design's per-comment evidence and adds no store and no outcome state. Body differences are never taken as proof of either edit or reuse; only the fingerprint decides.

### Task q5: Auto-bind math, raw-HTML and hidden-content blocks

- **After:** q1
- **Seat:** build
- **Waits on questions:** none
- **Verify:** both branches run `cd frontend && npx vitest run --testTimeout=30000 src/lib/questionOwnership.test.ts src/lib/planningBindGap.test.ts`; the 5-or-more branch also runs `go test -timeout 120s -run 'Bind|Question' ./internal/api/`; the below-5 branch also runs `just cli` then `packages/vantage-check/dist/vantage-check docs/reference/planning-ownership.md`
- **Criteria:**
  - **c1:** When q1's asserted count is 5 or more Unassigned legacy comments on math, raw-HTML or hidden-content blocks, such blocks bind under the same rule as others (block hash unique in the document, one unit, id once).
  - **c2:** Below that threshold, no behavior changes and q1's number is recorded in [ref §9](../reference/planning-ownership.md#9-not-built) with the reason these blocks stay Unassigned.
  - **c3:** On both branches, `questionOwnership.test.ts` shows a comment stays Unassigned, with a test for each, when its block hash occurs more than once in the document, when the block spans more than one unit, or when its id is declared more than once.

Threshold: q1's count of 5 decides the branch (5 or more builds c1; 4 or fewer takes c2); below it, close this task by recording the number in [ref §9](../reference/planning-ownership.md#9-not-built) and leaving behavior unchanged.

### Task q6: Offline pill, _Restored_ wording and acceptance scenarios

- **After:** q2, q3, q7
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `go test -timeout 120s -run 'Scan|Evidence|Generation' ./internal/api/ ./internal/review/` and `cd frontend && npx vitest run --testTimeout=30000 src/pages/PlanningPage.test.tsx src/hooks/usePlanningReviews.test.ts src/stores/useReviewStore.test.ts`
- **Criteria:**
  - **c1:** A failed scan counts toward the offline pill. The scan response carries its own generation and boot id (a Go change in `internal/api`, with a Go test) and the frontend counts a failure against them ([§6](./planning-question-state.md#6-live-data-vs-applied-layout)).
  - **c2:** The changed-sample pill text has a page-level test.
  - **c3:** A restored root's card reads _Restored — agent replied to discarded wording_ or _Restored — reply coverage unknown_ ([§7](./planning-question-state.md#7-restoring-an-editing-session)).
  - **c4:** Scenarios 3, 9 and 17 of [§9](./planning-question-state.md#9-acceptance-scenarios-observable) each have a test.
  - **c5:** Scenario 13 has a test that both units carrying the repeated id are flagged, its threads are grouped and credited to no card, they are excluded from Copy answers, and they are available through Copy unassigned requests. The group's count wording is q7's.

The _Restored_ wording reads the coverage the server already derives; it adds no outcome state.

### Task q7: Count an id's claims for the Ambiguous group

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run --testTimeout=30000 src/pages/PlanningPage.test.tsx src/lib/planningScan.test.ts` (the package has no tests of its own; the frontend covers it through the source alias)
- **Criteria:**
  - **c1:** The planning scan gains a new optional field giving the number of claims per repeated id; no existing field changes meaning, and a scan without it still reads as before.
  - **c2:** The group and the maintenance row read "Ambiguous: id X appears N times" with the true N (scenario 13: "appears 2 times"); without the field they keep "more than once".
  - **c3:** `just compat-previous` still passes, since the new field is a new name only.

New names only ([P0](../reference/checker-version-skew.md)); the checker's style guide and the viewer's copy of the scan are the same code, so there is one change.

## Close-out

When q1 to q7 are built, update the Status table in the design, move the built rows into [planning-ownership.md](../reference/planning-ownership.md), and retire this plan.

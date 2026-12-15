---
title: "An agent reply is not a recorded decision — implementation plan"
date: 2026-12-15
status: accepted
stage: GRADUATED
planning-actions: none
tags: [planning, review, inbox, plan]
depends-on: [answer-publication.md]
---

# An agent reply is not a recorded decision — implementation plan

**Design:** [answer-publication.md](./answer-publication.md), decided with
[OQ-AP1](./answer-publication.md#decision-ledger) settled for **B** (explicit
optional reply outcomes plus live document evidence).

Precedence: the design wins on behavior, the tree wins on fact, and this plan
only orders the work and names where it lands. Stop and report, committing
nothing, when a named symbol is gone or a task needs a change that contradicts
the design.

## What this plan covers

The remaining safeguard in
[answer-publication.md §3](./answer-publication.md#3-the-proposed-safeguard)–[§5](./answer-publication.md#5-observable-acceptance-criteria):

1. Adding an optional `outcome` field (`recorded`, `clarification`, `deferred`)
   to inbox deliveries and stored agent reactions, with `slog.Warn` degradation
   for unknown non-empty values and outcome-aware content deduplication.
2. Extending the pure planning evaluator over coherent (`LastCoherent`) readings
   to combine reply outcomes, `reply_coverage`, and existing `PlanningIndex`
   scan evidence (`✅` and `ledgerIds`) into lifecycle labels, *Needs you*
   counts, and **Copy answers** eligibility.
3. Updating the planning page UI, lifecycle banner, and clipboard delivery
   payload to surface agent-owned disagreement and deferred obstacles without
   auto-editing Markdown or re-queuing the human.
4. Updating user guides and references, and retiring the design once built.

Already built and unchanged by this plan: shared authoring instructions
(`ANSWER_PROCESSING_GUIDE` in
[`styleGuide.ts`](../../packages/vantage-md/src/styleGuide.ts)), scanner-proved
`question_id` binding, `ledgerIds` extraction in
[`evidence.ts`](../../packages/vantage-md/src/planning/evidence.ts), and
server-derived `reply_coverage` in
[`sessions.go`](../../internal/review/sessions.go).

## Rules for every task

- **Failing test first.** Write or extend the targeted test for each behavior
  before implementing it.
- **No Markdown rewriting, no second parser, no timer.** Neither the server nor
  the planning page ever edits Markdown on a reply, introduces a second
  Markdown parser, or infers a timeout.
- **Scanner-proved ownership only.** Question identity continues to come
  exclusively from `question_id`
  ([`planning-ownership.md` §1](../reference/planning-ownership.md#1-the-one-rule));
  a reply to an unbound comment may persist a valid `outcome` on its reaction,
  but is never credited to a question.
- **Forward- and backward-compatible wire format.** Absent or empty `outcome`
  preserves legacy behavior with no migration, and older readers ignore unknown
  JSON fields on inbox lines.

## Tasks

### Task ap1: Optional reply outcome in model, inbox, and review store

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `go test -timeout 60s ./internal/model/... ./internal/review/...`
- **Criteria:**
  - **c1:** [`models.go`](../../internal/model/models.go) adds optional
    `Outcome string` (`json:"outcome,omitempty"`) to `CommentReaction` with
    lowercase wire tokens `"recorded"`, `"clarification"`, and `"deferred"`,
    and [`models_test.go`](../../internal/model/models_test.go) pins JSON
    round-trip and `omitempty` behavior when absent.
  - **c2:** [`inbox.go`](../../internal/review/inbox.go) (`inboxLine`) and
    [`commands.go`](../../internal/review/commands.go) (`ResponseEntry`) accept
    optional `outcome`. Omitted or empty `""` normalizes silently to absent;
    any other unrecognized value logs via `slog.Warn` and normalizes to absent
    without failing the delivery or sibling entries in the same batch.
  - **c3:** `ApplyResponses` and `hasAgentAnswer` in
    [`commands.go`](../../internal/review/commands.go) include the normalized
    outcome in content deduplication so changing an outcome on the same round
    and summary (such as `deferred` to `recorded`) lands, while retrying an
    identical delivery remains a no-op. Nonce deduplication, atomic
    per-document lock persistence, unbound-comment persistence without
    fabricating `question_id`, and absent-outcome legacy behavior remain
    unchanged.
  - **c4:** [`inbox_test.go`](../../internal/review/inbox_test.go) and
    [`commands_test.go`](../../internal/review/commands_test.go) test all three
    valid outcomes, omitted/empty outcome, unknown non-empty outcome logging
    `slog.Warn` and degrading to absent without dropping sibling lines,
    outcome-aware content dedup, and nonce retries.

### Task ap2: Frontend types and pure reply-outcome evaluator

- **After:** ap1
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run --testTimeout=30000 src/lib/questionOwnership.test.ts src/lib/planningAnswers.test.ts`
- **Criteria:**
  - **c1:** [`index.ts`](../../frontend/src/types/index.ts) adds optional
    `outcome?: "recorded" | "clarification" | "deferred"` to `CommentReaction`.
  - **c2:** [`questionOwnership.ts`](../../frontend/src/lib/questionOwnership.ts)
    evaluates reply outcomes purely over a coherent (`LastCoherent`) reading:
    only the latest agent reaction for a comment's current round governs its
    outcome (a later absent-outcome reaction supersedes an earlier `deferred`
    or `recorded` value; a newer reviewer edit or follow-up remains pending via
    existing round-aware rules), `reply_coverage` with `covers === "other"`
    never settles or governs newer wording regardless of outcome, and
    `covers === "unknown"` still applies the outcome for its round while
    preserving the *"coverage unknown"* cue.
  - **c3:** Multi-comment precedence on an open or blocked question follows
    [§3.3](./answer-publication.md#33-when-a-reply-and-the-document-disagree)
    in exact order: any pending bound comment yields *Response saved, waiting
    for agent*; otherwise any bound comment whose governing reply is
    `clarification` returns the question to *Needs you*; otherwise any bound
    comment whose governing reply is `recorded` (with the question still open
    or blocked in Markdown) yields *Agent replied — document still open*
    (agent-owned), or `deferred` yields *Waiting on the agent* (agent-owned);
    otherwise absent-outcome replies yield *Agent replied, question still open*
    (returning to *Needs you*). Structural document evidence reuses existing
    `PlanningIndex` scan fields (`✅` → *Ruling recorded*, `ledgerIds` with no
    open/blocked directive → *Compacted*); duplicate IDs, IDs outside
    directives, removed IDs, refused/skipped/unreadable scans, and unpaired
    readings reuse existing `DocumentCondition` and *Checking* labels and never
    produce successful verification or count as a new ruling owed by the human.
  - **c4:** [`planningAnswers.ts`](../../frontend/src/lib/planningAnswers.ts)
    excludes agent-owned questions (pending comment, unrecorded `recorded`
    claim, or `deferred` reply) from *Needs you* counts (`needYou`,
    `answeredPerSection`) and keeps their bound threads eligible for **Copy
    answers**, while `clarification` and absent-outcome replies return open
    questions to *Needs you*; unbound comments are never credited to a
    question.
  - **c5:** [`questionOwnership.test.ts`](../../frontend/src/lib/questionOwnership.test.ts)
    and [`planningAnswers.test.ts`](../../frontend/src/lib/planningAnswers.test.ts)
    cover all outcomes, latest-reaction superseding, multi-comment precedence,
    `reply_coverage` (`current`, `other`, `unknown`), newer user follow-ups,
    and every negative evidence case (removed ID, duplicate ID, ID outside a
    directive, refused, skipped, unreadable, and unpaired scans).

### Task ap3: Planning page UI, lifecycle banner, and clipboard payload

- **After:** ap2
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run --testTimeout=30000 src/stores/useReviewStore.test.ts src/pages/PlanningPage.test.tsx src/components/PlanningQuestionCard.test.tsx`
- **Criteria:**
  - **c1:** [`PlanningLifecycleBanner.tsx`](../../frontend/src/components/PlanningLifecycleBanner.tsx)
    and [`PlanningQuestionCard.tsx`](../../frontend/src/components/PlanningQuestionCard.tsx)
    render the new factual lifecycle statuses (*Agent replied — document still
    open* and *Waiting on the agent*) and display a `deferred` reply's stated
    obstacle summary without hiding the question or claiming implementation.
  - **c2:** [`PlanningPage.tsx`](../../frontend/src/pages/PlanningPage.tsx)
    keeps agent-owned `recorded`-disagreement and `deferred` questions
    discoverable in their current question section, out of *Needs you*, and
    eligible for **Copy answers** (including under planning filters), and
    clears disagreement automatically when a coherent scan reflects `✅` or
    compaction into `Decision Ledger` regardless of whether the review push or
    document push arrived first.
  - **c3:** [`useReviewStore.ts`](../../frontend/src/stores/useReviewStore.ts)
    updates `answersPayload` and `respondingInstructions` so **Copy answers**
    includes the original answer and latest reply for agent-owned
    `recorded`-disagreement and `deferred` threads (asking the agent to finish
    recording the ruling) and documents the optional `outcome` field
    (`recorded`, `clarification`, `deferred`) in the inbox delivery schema and
    example lines.
  - **c4:** [`useReviewStore.test.ts`](../../frontend/src/stores/useReviewStore.test.ts),
    [`PlanningPage.test.tsx`](../../frontend/src/pages/PlanningPage.test.tsx),
    and [`PlanningQuestionCard.test.tsx`](../../frontend/src/components/PlanningQuestionCard.test.tsx)
    cover `recorded` disagreement staying agent-owned and copyable,
    `clarification` restoring *Needs you*, `deferred` displaying its obstacle,
    review-before-document and document-before-review push ordering clearing on
    compaction, newer user follow-up superseding an older `recorded` reply,
    dismissal and reopen behavior, and the updated clipboard payload contract.

### Task ap4: User guides, reference updates, and design retirement

- **After:** ap1, ap2, ap3
- **Seat:** docs
- **Waits on questions:** none
- **Verify:** `just cli && ./packages/vantage-check/dist/vantage-check userguide/guides/review-inbox.md userguide/guides/planning.md docs/reference/planning-ownership.md docs/design/answer-publication.md docs/design/answer-publication-plan.md`
- **Criteria:**
  - **c1:** [`review-inbox.md`](../../userguide/guides/review-inbox.md)
    documents the optional `outcome` field (`recorded`, `clarification`,
    `deferred`), unknown-value normalization and `slog.Warn` logging, and
    legacy compatibility.
  - **c2:** [`planning.md`](../../userguide/guides/planning.md) documents the
    *Agent replied — document still open* and *Waiting on the agent* states,
    `clarification` returning a question to *Needs you*, and **Copy answers**
    eligibility for agent-owned threads.
  - **c3:** [`planning-ownership.md`](../reference/planning-ownership.md)
    ([§5](../reference/planning-ownership.md#5-lifecycle-labels) lifecycle
    labels and [§9](../reference/planning-ownership.md#9-not-built) *Not
    built*) records the built reply-outcome contract and removes the stale note
    that [`OQ-AP1`](./answer-publication.md#OQ-AP1) is open.
  - **c4:** [`answer-publication.md`](./answer-publication.md) confirms the
    [`OQ-AP1`](./answer-publication.md#OQ-AP1) Decision Ledger row is marked
    built, updates its **Status** line for retirement and removes `next:`, and
    both [`answer-publication.md`](./answer-publication.md) and this plan are
    stamped `stage: GRADUATED`.

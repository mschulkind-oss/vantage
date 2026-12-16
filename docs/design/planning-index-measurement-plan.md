---
title: "Measuring the planning index at scale — implementation plan"
date: 2026-12-15
status: accepted
stage: GRADUATED
planning-actions: none
tags: [planning, performance, measurement, plan]
depends-on: [planning-index-measurement.md]
---

# Measuring the planning index at scale — implementation plan

**Design:** [planning-index-measurement.md](./planning-index-measurement.md),
decided with [OQ-PM1](./planning-index-measurement.md#decision-ledger) settled
as a designer decision (subject to owner overturn: exclude held document first
renders from D6, confirm negligible planning share on the production bundle,
and keep post-`p` tasks in scope) and
[OQ-PM2](./planning-index-measurement.md#decision-ledger) ruled **C** (drop
pass/fail targets for this repository's column, keeping the fixed-size scale
fixture as the sole pass/fail gate).

Precedence: the design wins on behavior, the tree wins on fact, and this plan
only orders the work and names where it lands. Stop and report, committing
nothing, when a named symbol is gone or a task needs a change that contradicts
the design.

## What this plan covers

The five remaining steps in
[planning-index-measurement.md — What is left](./planning-index-measurement.md#what-is-left)
and
[What a result changes](./planning-index-measurement.md#what-a-result-changes):

1. Dropping pass/fail targets for this repository's column in
   [§18](../reference/planning-index.md#18-scale-targets-and-what-has-been-measured)
   and the benchmark harness, leaving the fixed-size scale fixture as the sole
   pass/fail gate.
2. Confirming D6 on the production bundle with source maps and separating held
   document first renders from planning-code long tasks in the harness.
3. Instrumenting load-independent thread CPU time and deterministic work
   counters in `frontend/perf/planning/` ([OQ-PM3](./planning-index-measurement.md#OQ-PM3))
   and running the verification pass against the current build under any host
   load (alternating 45 and 60 for cold `g p` / D3 / D6, typing at page size 50
   for T1–T4, and full scale-fixture targets D1–D10 plus the hold).
4. Closing any measured scale-fixture misses with targeted fixes and regression
   tests (or escalating to design if a fix would change a reference principle)
   and re-measuring.
5. Recording the verified measurements in
   [§18](../reference/planning-index.md#18-scale-targets-and-what-has-been-measured)
   and retiring
   [planning-index-measurement.md](./planning-index-measurement.md), this plan,
   and their four cross-references.

## Rules for every task

- **Load-independent CPU-time verdicts ([`OQ-PM3`](./planning-index-measurement.md#OQ-PM3)).** Never wait for an idle
  machine or refuse a run because host load average is above 4. Judge
  benchmarked targets on load-independent Chromium thread CPU time
  (`Performance.getMetrics` deltas for `TaskDuration`, `ScriptDuration`,
  `LayoutDuration`, `RecalcStyleDuration`, and CDP `Tracing` per-task `tdur`
  for D6/T3 `>= 50 ms` CPU long tasks) plus deterministic work counters
  (`LayoutCount`, `RecalcStyleCount`, `Nodes`, `JSHeapUsedSize`, `CLS`, request
  counts); record wall-clock timings and starting load average as informational
  metadata only.
- **No tracked artifacts from harness runs.** `just planning-perf` writes raw
  JSON to the OS temp directory (or `--out` outside the repo) and rebuilds the
  untracked `web/dist`; leave no scratch profiles, source maps, or JSON dumps
  tracked in git.
- **Keep the hold.** [§12.3](../reference/planning-index.md#123-the-hold)
  remains in place; do not remove or relax the hold to chase a number.
- **Preserve reference principles.** If closing a miss would alter a settled
  principle in [`planning-index.md`](../reference/planning-index.md) (for
  example, restoring the character budget ruled out by
  [`OQ-TD8`](../reference/planning-index.md#why-its-this-way)), stop and report
  a design obstacle instead of changing the principle.
- **Failing test first for code fixes.** Any app or harness defect fixed in
  `pm4` starts with a targeted failing test before the fix lands.

## Tasks

### Task pm1: Drop repository-column pass/fail targets

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npm run lint && npx tsc --build && npm run format:check && cd .. && just cli && ./packages/vantage-check/dist/vantage-check docs/reference/planning-index.md frontend/perf/planning/README.md`
- **Criteria:**
  - **c1:** Per [`OQ-PM2`](./planning-index-measurement.md#OQ-PM2) (option C),
    [`docs/reference/planning-index.md` §18](../reference/planning-index.md#18-scale-targets-and-what-has-been-measured)
    drops pass/fail target numbers for the *This repository* column on
    benchmarked targets (D1–D7, D9, D10, T1–T4), making the fixed-size scale
    fixture the sole pass/fail gate while preserving test-held invariants (D8,
    D11, D12, D13) and historical 2026-10-01 / 2026-10-06 measurements as
    informational context, and updates planning-filter criterion 16 to match.
  - **c2:** [`frontend/perf/planning/run.ts`](../../frontend/perf/planning/run.ts)
    (`USAGE` and header comments) and
    [`frontend/perf/planning/README.md`](../../frontend/perf/planning/README.md)
    document that the fixed-size scale fixture is the sole pass/fail gate and
    that `--repo` and `first-build` runs are informational rather than
    pass/fail targets, while keeping `--repo` and `first-build` working for
    ad-hoc runs.
  - **c3:** `frontend` lint (`--max-warnings 0`), `tsc --build`, Prettier
    `format:check`, and `vantage-check` on the updated Markdown files all pass.

### Task pm2: Separate held-document renders from D6 and confirm production D6

- **After:** pm1
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npm run lint && npx tsc --build && npm run format:check && cd .. && just cli && ./packages/vantage-check/dist/vantage-check docs/reference/planning-index.md frontend/perf/planning/README.md`
- **Criteria:**
  - **c1:** Per [`OQ-PM1`](./planning-index-measurement.md#OQ-PM1), build a
    production bundle with source maps (without committing
    source maps or `web/dist`), capture headless Chromium CPU profiles via CDP
    `Profiler` across warm loads of scale-fixture documents, and map samples
    through the source maps to verify whether planning code's share in
    `Worker.onmessage` build-window long tasks stays negligible (under 3 ms,
    well below 50 ms) while the held document's first render (`react-markdown`
    and Mermaid) accounts for the long task. If production profiling shows
    planning code itself exceeding 50 ms, stop and report a genuine D6 defect
    rather than excluding it.
  - **c2:** Update [`frontend/perf/planning/probe.ts`](../../frontend/perf/planning/probe.ts),
    [`frontend/perf/planning/scenarios.ts`](../../frontend/perf/planning/scenarios.ts)
    (`attribute` and `indexLoad`), and
    [`frontend/perf/planning/run.ts`](../../frontend/perf/planning/run.ts) (the
    `D6` summary) so D6 attribution separates a held document's first render
    from planning code during the `build` window — reporting held-render tasks
    distinctly from planning-code tasks in both JSON and printed summaries —
    while keeping every post-`p` (`page` window) long task and any
    inline-client main-thread build task counted against D6.
  - **c3:** Update [`frontend/perf/planning/README.md`](../../frontend/perf/planning/README.md)
    and [`docs/reference/planning-index.md` §18](../reference/planning-index.md#18-scale-targets-and-what-has-been-measured)
    to document the separated D6 attribution and record the production-bundle
    profile result (date, commit SHA, and planning-code share).

### Task pm3: Measure with load-independent CPU counters and run the verification pass

- **After:** pm2
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npm test && npm run lint && npx tsc --build && npm run format:check && cd .. && just cli && ./packages/vantage-check/dist/vantage-check docs/reference/planning-index.md frontend/perf/planning/README.md`
- **Criteria:**
  - **c1:** Per [`OQ-PM3`](./planning-index-measurement.md#OQ-PM3), instrument
    [`frontend/perf/planning/scenarios.ts`](../../frontend/perf/planning/scenarios.ts),
    [`frontend/perf/planning/run.ts`](../../frontend/perf/planning/run.ts), and
    [`frontend/perf/planning/README.md`](../../frontend/perf/planning/README.md)
    to capture load-independent Chromium thread CPU time via the existing CDP
    session (`Performance.getMetrics` deltas for `TaskDuration`,
    `ScriptDuration`, `LayoutDuration`, `RecalcStyleDuration` around measured
    windows, and CDP `Tracing` per-task `tdur` so D6/T3 long tasks are judged
    on true CPU time `tdur >= 50 ms` rather than OS-preempted wall clock) plus
    deterministic work counters (`LayoutCount`, `RecalcStyleCount`, `Nodes`,
    `JSHeapUsedSize`). Remove any `< 4` load-average gating from the harness
    and README, keep wall-clock timings and starting load average as
    informational fields, and add unit tests for the new CPU-time metric
    aggregation and D6/T3 attribution.
  - **c2:** Without waiting for an idle machine, run the current build through:
    - `just planning-perf --size 45,60 --targets D1,D2,D3,D6 --runs 40`
      (alternating 45 and 60 on cold `g p`) to judge D1, D2, D3 cold slope, and
      post-`p` D6 on thread CPU time (`TaskDuration` / `tdur >= 50 ms`);
    - `just planning-perf --targets typing --size 15,60 --page-size 50 --runs 10`
      to measure T1–T4 at page size 50 on thread CPU time and deterministic
      work counters and resolve the unmeasured T2-at-60-documents risk in
      [§18](../reference/planning-index.md#18-scale-targets-and-what-has-been-measured);
    - `just planning-perf --size 15,30,45,60 --targets D1,D2,D4,D5,D6,D7,D9,D10,hold`
      to record the full scale-fixture baseline on the current planning page
      layout, filter, and question-state model.
  - **c3:** Record every met scale-fixture target — with date, commit SHA,
    thread CPU-time medians or pooled percentiles, deterministic work counters,
    and informational wall-clock and starting load average — in
    [`docs/reference/planning-index.md` §18](../reference/planning-index.md#18-scale-targets-and-what-has-been-measured)
    beside the 2026-10-01 and 2026-10-06 runs, retire the `< 4` load-average
    rule in [§18](../reference/planning-index.md#18-scale-targets-and-what-has-been-measured),
    update the top-of-document **MEASURED** lines in
    [`docs/reference/planning-index.md`](../reference/planning-index.md), and
    document any genuine CPU-time scale-fixture miss with its raw numbers and
    attribution so `pm4` can fix or escalate it.

### Task pm4: Close measured scale-fixture misses and re-measure

- **After:** pm3
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npm test && npm run lint && npx tsc --build && cd .. && just cli && ./packages/vantage-check/dist/vantage-check docs/reference/planning-index.md`
- **Criteria:**
  - **c1:** If `pm3` met every scale-fixture target on thread CPU time and
    deterministic counters with no unresolved misses, confirm no code change is
    needed and hand off directly to `pm5`.
  - **c2:** For each genuine CPU-time scale-fixture miss recorded in `pm3`,
    land a targeted fix with a failing-first regression test (or stop and
    report a design obstacle if fixing the miss would violate a settled
    principle in [`docs/reference/planning-index.md`](../reference/planning-index.md)),
    then re-measure the affected targets with `just planning-perf` using the
    load-independent CPU-time counters (no idle-machine wait).
  - **c3:** Record the re-measured passing results (date, commit SHA, thread
    CPU-time values, deterministic counters, and informational wall-clock/load)
    in [`docs/reference/planning-index.md` §18](../reference/planning-index.md#18-scale-targets-and-what-has-been-measured)
    so every scale-fixture target is met and resolved.

### Task pm5: Retire the measurement design and remove cross-references

- **After:** pm4
- **Seat:** docs
- **Waits on questions:** none
- **Verify:** `just cli && ./packages/vantage-check/dist/vantage-check roadmap.md docs/reference/planning-index.md frontend/perf/planning/README.md docs/design/planning-index-measurement.md docs/design/planning-index-measurement-plan.md`
- **Criteria:**
  - **c1:** Confirm every scale-fixture target in
    [`docs/reference/planning-index.md` §18](../reference/planning-index.md#18-scale-targets-and-what-has-been-measured)
    is resolved and recorded, confirm
    [§12.3](../reference/planning-index.md#123-the-hold) still records why the
    hold stays, and re-stamp
    [`docs/reference/planning-index.md`](../reference/planning-index.md) as
    verified.
  - **c2:** Retire
    [`docs/design/planning-index-measurement.md`](./planning-index-measurement.md)
    and this companion plan
    (`docs/design/planning-index-measurement-plan.md`) in place by setting
    `stage: GRADUATED` in each file's YAML frontmatter (and in
    [`docs/design/planning-index-measurement.md`](./planning-index-measurement.md),
    removing the `next:` frontmatter field and updating the **Status:** line to
    note retirement as `GRADUATED`), leaving this `### Task pm5:` item block
    untouched; and remove the four references named in
    [What a result changes](./planning-index-measurement.md#what-a-result-changes):
    the roadmap entry in [`roadmap.md`](../../roadmap.md), both links in
    [`docs/reference/planning-index.md`](../reference/planning-index.md) (the
    top **MEASURED** summary and the end of
    [§18](../reference/planning-index.md#18-scale-targets-and-what-has-been-measured)'s
    scale-targets record), and the link in
    [`frontend/perf/planning/README.md`](../../frontend/perf/planning/README.md).
  - **c3:** `vantage-check` passes with zero errors on `roadmap.md`,
    `docs/reference/planning-index.md`, `frontend/perf/planning/README.md`,
    `docs/design/planning-index-measurement.md`, and
    `docs/design/planning-index-measurement-plan.md`.

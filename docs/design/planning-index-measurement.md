---
title: "Measuring the planning index at scale"
date: 2026-09-30
status: accepted
stage: GRADUATED
tags: [planning, performance, measurement]
summary: "Every scale target of the planning index was run against 46c4091 on 2026-10-01. Held document first renders are excluded from D6 (OQ-PM1), pass/fail targets for this repository's own moving doc column are dropped in favor of the fixed-size scale fixture (OQ-PM2 C), and verdicts use load-independent thread CPU time and counters rather than waiting for an idle machine (OQ-PM3)."
---

# Measuring the planning index at scale

**Status:** 2026-12-16. Retired (`GRADUATED`; [OQ-PM1](#OQ-PM1) settled as a
designer decision, subject to owner overturn; [OQ-PM2](#OQ-PM2) ruled C — drop
pass/fail targets for this repository's column; [OQ-PM3](#OQ-PM3) ruled by
owner — never wait for an idle machine; judge verdicts on load-independent
thread CPU time and deterministic counters; all built and verified). Every
scale-fixture target is met and recorded in
[§18 of the planning reference](../reference/planning-index.md#18-scale-targets-and-what-has-been-measured),
and [§12.3](../reference/planning-index.md#123-the-hold) records why the hold
stays.

> **In short.** The fixed-size scale fixture meets every measured target once
> held document first renders are attributed to the viewer rather than planning
> code, pass/fail targets for this repository's own moving doc column are
> dropped ([OQ-PM2](#OQ-PM2) C), and verdicts use load-independent thread CPU
> time and counters ([OQ-PM3](#OQ-PM3)) — leaving one CPU-time verification
> pass before this document can close.

**Why it matters.** Unresolved misses and noisy runs leave
[§18](../reference/planning-index.md#18-scale-targets-and-what-has-been-measured)'s
scale table ambiguous about which gaps are real build regressions and which are
stale repository-column baselines.

**Start at:** [What is left](#what-is-left).

**Reads with:**
[Planning index reference §18](../reference/planning-index.md#18-scale-targets-and-what-has-been-measured)
(scale targets and recorded runs),
[§12.3 The hold](../reference/planning-index.md#123-the-hold) (hold measurement),
and [`frontend/perf/planning/README.md`](../../frontend/perf/planning/README.md)
(harness and scale fixture).

---

## What was run

All initial scale targets were run on 2026-10-01 with `just planning-perf`
([`frontend/perf/planning/README.md`](../../frontend/perf/planning/README.md)) on
`46c4091`'s code. D8, D11, D12, and D13 are held by tests, so they were not owed.

- **The fixture's averages were checked first:** 19.61, 20.51, 20.12, and
  20.38 KB, and 3.67, 3.83, 3.87, and 3.75 cards a document, at 15, 30, 45, and
  60 documents, against a mix of 20.4 KB and 3.75 cards.
- **Met:** D1, D5, D7, and D10 everywhere; D2, D4, and D9 on the scale fixture
  (D9 in MiB); D3 for revisit and warm; and this repository's first build, in
  561 ms against under a second.
- **Missed:** D6 as the harness originally counted it (resolved as a designer
  decision in [OQ-PM1](#decision-ledger)), and on this repository D2 cold and
  revisit, D4's cards, and D9 ([OQ-PM2](#OQ-PM2)).
- **Not resolved:** D3's cold slope. Cold D2 has two modes about 40 ms apart, and
  the share of runs in each moved the slope more than the documents did, in 21
  runs a size and in 40.
- **D1 and D2 come from runs without D9's heap step,** which ran in the same flow
  in two batches and slowed every later `g p` there
  ([§18](../reference/planning-index.md#18-scale-targets-and-what-has-been-measured)).
  The harness now reads D9 and D10 in a flow of their own and alternates the
  sizes run by run, which is how the 40-run D3 was measured.
- **The hold stays.** On no warm load of the fixture were the index and the git
  data all in hand when the content arrived.

### D6 attribution (held renders vs. planning page)

D6 in
[§18](../reference/planning-index.md#18-scale-targets-and-what-has-been-measured)
covers main-thread long tasks **from planning code** (scan, index assembly,
section commit). During a build, the harness counts every long task that handles
the scan worker's `Worker.onmessage`, and it counted 33 on the fixture. Dev-server
profiles of three warm loads show those tasks are the document's own first render
(`react-markdown` and Mermaid, 42 to 57 ms even without the hold), running in
that task only because [the hold](../reference/planning-index.md#123-the-hold)
ends there, with planning code's share under 3 ms.

**Decision (designer, subject to owner overturn — [OQ-PM1](#decision-ledger)):**
A held document's first render is not one of D6's long tasks. The alternative —
counting the held render as a D6 miss until the viewer's Markdown and Mermaid
first render is redesigned to stay under 50 ms — is rejected because that render
is a long task with or without the planning index, belongs to viewer rendering
rather than planning code, and requires a viewer-rendering design of its own. A
production-bundle profile with source maps is still required to confirm that
planning code's share stays negligible in production, and the harness's D6
attribution should separate planning work from the document's first render.

By contrast, the four long tasks of 51 to 68 ms that ran after a `p` in the
40-run D3 (in React's scheduler) are the planning page's own render and remain
in scope for D6.

### This repository's misses and tree drift since 2026-10-01

On 2026-10-01 (`46c4091`), this repository held **19 planning documents of 47
candidates**:

- D2 measured 132 / 111 / 109 ms against 130 / 90 / 110 (cold and revisit miss);
- D4's cards measured about 300 ms against 250;
- D9 measured 12.2 MiB against 12.

The reference's own build, `9507cac`, misses D2's revisit and D9 here too. Run in
alternation with it, `46c4091` added 0.17 MiB to D9 (12.21 against 12.04, three
runs each, non-overlapping ranges), while its D2 gap (122 / 110 / 106 against
117 / 105 / 104, six runs each) was inside the runs' spread
([§18](../reference/planning-index.md#18-scale-targets-and-what-has-been-measured)).

Since 2026-10-01, two things have moved on `main`:

1. **This repository's size moves as designs open, graduate, and retire:**
   running `vantage-check index --format json` on 2026-12-15 at `fd525893`
   reported **29 planning documents** (`.index.documents | length`) and
   **56 candidates** (`.index.candidateCount`) — down from 33 / 60 at
   `086be5e6` on 2026-12-12 and 31 / 58 at `c4c617fe` on 2026-12-13 after
   designs graduated (`14424fc8`, `0ee6fd5e`) or retired (`90ab57fa`), and up
   from 19 planning documents and 47 candidates on 2026-10-01. Unlike the pinned
   scale fixture, "this repository" is a moving input.
2. **The planning page layout, filter, and question-state model changed** —
   first to the to-do list design (`f9bbf14b`, 2026-10-09), replacing pages and
   the character budget with a configurable page size (10–50) and folded groups
   and adding typing targets T1–T4 to
   [§18](../reference/planning-index.md#18-scale-targets-and-what-has-been-measured)
   (leaving page size 50 on a quiet machine unmeasured for T2 at 60 documents),
   then with the `section:` filter term (`9487117b`, extended to resolve
   roadmap section headings in `fd525893`), roadmap-first Overview / By-stage
   mode (`e37f5d48`), milestone-grouped *Needs you* with live progress and
   section focus (`d31332f8`), headline selection anchoring (`f0db2061`), and
   question-state lifecycle updates (`2eb1e596`..`75616b6f`: painted-card
   revision and comment-count labels, ambiguous/duplicate-id/removed-questions
   groups, and offline-pill scan-failure counts). The load-independent CPU-time
   verification pass will measure this current build.

## What is left

1. **Drop pass/fail targets for this repository's column ([OQ-PM2](#OQ-PM2) C)**
   in the benchmark harness and
   [§18](../reference/planning-index.md#18-scale-targets-and-what-has-been-measured),
   keeping the fixed-size scale fixture as the sole pass/fail gate.
2. **Confirm D6 on the production build** (with source maps) so the
   held-document exclusion in [OQ-PM1](#decision-ledger) is verified against the
   production bundle, not only the dev server.
3. **Measure with load-independent CPU-time counters ([OQ-PM3](#OQ-PM3)) and
   run the verification pass** against the current build under any host load:
   - Instrument `frontend/perf/planning/` to collect thread CPU time via the
     existing Chromium CDP session (`Performance.getMetrics` deltas for
     `TaskDuration`, `ScriptDuration`, `LayoutDuration`, `RecalcStyleDuration`,
     and CDP `Tracing` per-task `tdur` for D6/T3 `>= 50 ms` CPU blocking tasks)
     alongside deterministic work counters (`LayoutCount`, `RecalcStyleCount`,
     `Nodes`, `JSHeapUsedSize`), keeping wall-clock latency and starting load
     average as informational context only.
   - Alternate fixture sizes (45 and 60) on cold `g p` to tell whether the four
     post-`p` long tasks from the 40-run D3 were OS preemption or a genuine
     `tdur >= 50 ms` D6 defect in the planning page's render, and read D3's
     cold slope on CPU time.
   - Run `just planning-perf --targets typing --page-size 50` and judge T1–T4
     on thread CPU time and deterministic counters to close the unmeasured
     T2-at-60-documents risk noted in
     [§18](../reference/planning-index.md#18-scale-targets-and-what-has-been-measured).
4. **Close each miss as ruled:** a fix with a regression test, a design when the
   fix would change one of the reference's principles, or an updated table in
   [§18](../reference/planning-index.md#18-scale-targets-and-what-has-been-measured).
5. **Re-measure each closed miss** with `just planning-perf`, and record the
   results in
   [§18](../reference/planning-index.md#18-scale-targets-and-what-has-been-measured)
   beside the 2026-10-01 run.

## What a result changes

- **A target met** goes into
  [§18](../reference/planning-index.md#18-scale-targets-and-what-has-been-measured)'s
  record of what has been run, with the date and the commit measured, and the
  reference is verified and stamped again.
- **A target missed** is a defect in the build. Write it up where it can be ruled:
  a fix, or a design when the fix would change one of the reference's principles.
  This document's roadmap entry stays until it is.
- **The hold** stays, and
  [§12.3](../reference/planning-index.md#123-the-hold) records why.
- **When every miss is closed and every target resolved,** the reference holds
  the record, and this document and its companion plan are retired in place by
  setting `stage: GRADUATED` in frontmatter (removing `next:` and marking the
  status line retired), while removing the roadmap entry, the reference's two
  links to it, and the link in
  [`frontend/perf/planning/README.md`](../../frontend/perf/planning/README.md).

## Decision Ledger

| ID     | Ruling / Decision                                                                                                                                                                                                                                                                                                                                            | Date       | Settled in                                                      | Built |
| :----- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------- | :-------------------------------------------------------------- | :---- |
| OQ-PM1 | Designer decision (owner may overturn): exclude a held document's first render from D6 because D6 covers planning code only; rejected counting the render as a D6 miss needing a viewer-rendering redesign because it is a long task with or without the index. Confirm negligible planning share on the production bundle and keep post-`p` tasks in scope. | 2026-12-12 | [D6 attribution](#d6-attribution-held-renders-vs-planning-page) | pm2 (`ba592613`) |
| OQ-PM2 | **C — Drop pass/fail targets for this repository's column.** Keep only the fixed-size scale fixture as the pass/fail gate so adding or graduating docs in Vantage never breaks the benchmark. | 2026-12-15 | [What is left](#what-is-left) | pm1 |
| OQ-PM3 | **Never wait for an idle machine (owner ruling).** Drop the `< 4` starting load-average gate; judge scale-fixture verdicts on load-independent Chromium thread CPU time (`Performance.getMetrics` `TaskDuration`/`ScriptDuration`/`LayoutDuration`/`RecalcStyleDuration` and CDP `Tracing` per-task `tdur`) plus deterministic work counters (`LayoutCount`, `RecalcStyleCount`, `Nodes`, `JSHeapUsedSize`), keeping wall-clock and load average informational. | 2026-12-15 | [What is left](#what-is-left) | pm3 (`1ab988f3`) |

## Open Questions

All open questions are settled. See [Decision Ledger](#decision-ledger).

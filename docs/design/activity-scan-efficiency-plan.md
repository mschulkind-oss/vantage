---
title: "The activity warm was reading the whole disk every 30 seconds — implementation plan"
date: 2026-12-15
status: accepted
stage: GRADUATED
planning-actions: none
tags: [performance, daemon, disk-io, watcher, plan]
depends-on: [activity-scan-efficiency.md]
---

# The activity warm was reading the whole disk every 30 seconds — implementation plan

**Design:** [activity-scan-efficiency.md](./activity-scan-efficiency.md), decided
with [OQ-1](./activity-scan-efficiency.md#decision-ledger) settled for **B**
(watcher-driven `last_activity` updates with the timer kept as a reconciliation
backstop) and [OQ-2](./activity-scan-efficiency.md#decision-ledger) settled for
**A** (newest visible Markdown timestamp, already built).

Precedence: the design wins on behavior, the tree wins on fact, and this plan
only orders the work and names where it lands. Stop and report, committing
nothing, when a named symbol is gone or a task needs a change that contradicts
the design.

## What this plan covers

The remaining watcher-driven update path in
[activity-scan-efficiency.md §2.1](./activity-scan-efficiency.md#21-settled-target-behavior-watcher-driven-updates--newest-visible-markdown):

1. Adding a non-blocking activity-change callback to `live.Watcher` that fires
   after cache invalidation on Markdown and `.git` state flushes.
2. Wiring `Server` to schedule bounded, per-repository coalesced `last_activity`
   probes on watcher flushes, merging results safely with the startup seed,
   0→1 WebSocket warm, periodic reconciliation backstop, and loose-project
   `clones` refreshes.
3. Updating the clones-directory reference and retiring the design once built.

Already built and unchanged by this plan: git-level directory pruning and
`showGitignored=false` (`fe075e46`), per-repository recents cache scoping and
limit sharing (`4e3c1ebd`, `6be08a56`), `shouldProbeActivity` and the 4-way
concurrency cap (`activityWarmConcurrency`), newest visible Markdown timestamp
semantics ([OQ-2](./activity-scan-efficiency.md#OQ-2) A), and `exec:<subcommand>` / `activity_warm_recents`
instrumentation.

## Rules for every task

- **Failing test first.** Write or extend the targeted test for each behavior
  before implementing it.
- **Preserve [OQ-2](./activity-scan-efficiency.md#OQ-2) A semantics and unreported walks.** Both watcher-driven probes
  and backstop `warmActivity` passes must continue to compute `last_activity`
  via `rs.git.RecentsUnreported(1, nil, true, false)` so gitignored files never
  count as activity and background walks never report `walk_timeout`
  degradations.
- **Non-blocking watcher flushes and bounded fan-out.** The watcher callback
  must never block `live.Watcher`'s event loop, and concurrent watcher-driven
  probes must stay capped at `activityWarmConcurrency` (4) with per-repository
  coalescing.
- **Preserve loose-project `clones` refreshes.** Startup seeding, rescan
  additions and removals (before `repos_changed`), periodic reconciliation, and
  0→1 WebSocket warms must keep loose-project `clones` maps accurate.

## Tasks

### Task a1: Watcher activity-change callback

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `go test -race -timeout 60s ./internal/live/...`
- **Criteria:**
  - **c1:** [`watcher.go`](../../internal/live/watcher.go) adds a setter (for
    example `SetActivityHandler(fn func(repo string, changes uint64))`, matching
    `SetDegradedHandler` conventions) guarded by `w.mu` so `Server` can
    subscribe to activity-relevant flushes without polling `Changes()`.
  - **c2:** `Watcher.flush` in [`watcher.go`](../../internal/live/watcher.go)
    invokes the handler without holding `w.mu` only when `hasGitState ||
    hasMarkdown` is true, after `w.noteChange()` advances the change count and
    after `gitsvc.ClearRecentFilesCacheOf(w.root)` clears the repository's
    recent-files cache, passing `w.repoName` and the updated change count. An
    empty batch or a `.vantage.toml`-only flush does not invoke the handler.
  - **c3:** [`watcher_test.go`](../../internal/live/watcher_test.go) pins that
    Markdown writes, removed directories, and `.git` state changes invoke the
    handler with the repository name and monotonic change count after cache
    invalidation, that `.vantage.toml`-only and empty flushes do not invoke it,
    and that a nil handler is a safe no-op.

### Task a2: Watcher-driven `last_activity` updates with timer backstop

- **After:** a1
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `go test -race -timeout 60s ./internal/server/...`
- **Criteria:**
  - **c1:** [`server.go`](../../internal/server/server.go) wires the watcher
    activity handler in `startWatcher` (daemon mode only, `s.cfg.MultiRepo`) to
    a non-blocking, per-repository coalescing scheduler that runs per-repo
    probes asynchronously under `s.wg`, stops cleanly on `ctx` cancellation, and
    caps concurrent watcher-driven probes at `activityWarmConcurrency` (4). If
    another change arrives for a repository while its probe is queued or in
    flight, the repository is re-probed once after the in-flight probe finishes
    rather than spawning duplicate concurrent probes or dropping the later
    change.
  - **c2:** Both watcher-driven probes and `warmActivity` share one
    per-repository probe helper using `s.repoInfo(rs, repos)` and
    `rs.git.RecentsUnreported(1, nil, true, false)` and a copy-on-write merge
    helper under `s.activityMu` that refuses to write back a repository retired
    while its probe was in flight, never clobbers a newer watcher-driven update
    when `warmActivity` skips that repository, and records the watcher change
    count captured before running `RecentsUnreported` so a save during an
    in-flight probe still triggers a follow-up update.
  - **c3:** `refreshLoop` and `warmActivity` remain as the startup seed, 0→1
    WebSocket warm, and reconciliation backstop (`activityReconcileEvery`
    passes, plus uncached or watcher-less repositories). When `retireRepos` or
    `discoverRepos` adds or removes repositories on a `refreshLoop` pass, any
    loose project's `clones` map is refreshed before `broadcastReposChanged`
    even when the loose project's own watcher has not reported a change.
  - **c4:** [`server_test.go`](../../internal/server/server_test.go) covers: a
    Markdown save or git commit updating `GET /api/repos`'s `last_activity` via
    the watcher without waiting for a `refreshLoop` tick; gitignored `.md`
    writes not advancing `last_activity`; rapid saves coalescing per repository
    within `activityWarmConcurrency`; an in-flight probe not resurrecting a
    retired repository in `s.activity`; a concurrent `warmActivity` pass that
    skips a repository not overwriting a fresher watcher-driven update; the
    reconciliation backstop refreshing a repository with no watcher or missed
    events; and adding or removing a clone refreshing the loose project's
    `clones` map before `repos_changed` while the loose project's watcher is
    quiet.

### Task a3: Reference updates and design retirement

- **After:** a2
- **Seat:** docs
- **Waits on questions:** none
- **Verify:** `just cli && ./packages/vantage-check/dist/vantage-check docs/reference/serve-clones-directory.md docs/design/activity-scan-efficiency.md docs/design/activity-scan-efficiency-plan.md`
- **Criteria:**
  - **c1:** [`serve-clones-directory.md`](../reference/serve-clones-directory.md)
    ([§4.3](../reference/serve-clones-directory.md#43-links-from-a-loose-note-into-a-clone)
    and [`Current values`](../reference/serve-clones-directory.md#current-values)
    if any setting or behavior note changed) accurately describes watcher-driven
    `last_activity` updates, the timer reconciliation backstop, and
    loose-project `clones` refreshes on rescan.
  - **c2:** [`activity-scan-efficiency.md`](./activity-scan-efficiency.md) marks
    the [OQ-1](./activity-scan-efficiency.md#decision-ledger) Decision Ledger
    row built (`✅`), updates its **Status** line for retirement and removes
    `next:`, and both
    [`activity-scan-efficiency.md`](./activity-scan-efficiency.md) and this plan
    are stamped `stage: GRADUATED`.

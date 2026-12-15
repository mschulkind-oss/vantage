---
title: "The activity warm was reading the whole disk every 30 seconds"
date: 2026-10-10
status: accepted
stage: DECIDED
next: "Move `last_activity` updates onto the file watcher with the timer as backstop (OQ-1 B), preserving newest visible Markdown timestamp semantics (OQ-2 A) and loose-project clone-map refreshes"
tags: [performance, daemon, disk-io, watcher]
summary: "The daemon's 30s last-activity warm ran four git processes per repository, including an unexcluded working-tree walk, with no concurrency limit. The bounded warm shipped in fe075e46 and cache sharing in 6be08a56 removed the disk saturation; OQ-1 (B: watcher-driven updates with timer backstop) and OQ-2 (A: newest visible Markdown timestamp) are settled."
---

# The activity warm was reading the whole disk every 30 seconds

**Status:** 2026-12-15. Decided ([OQ-1](#OQ-1) ruled B, [OQ-2](#OQ-2) ruled A).
The bounded warm shipped in `fe075e46` (with per-repository cache scoping and
limit sharing in `4e3c1ebd` and `6be08a56`); watcher-driven `last_activity`
updates with the timer kept as a reconciliation backstop remain to be built.

> **In short.** `last_activity` is one timestamp shown on each repository in the
> project list, and the daemon was computing it by running four git processes
> per repository — including an unexcluded `git ls-files --others` that walked
> `node_modules` — every 30 seconds whether anything had changed or not. The
> walk is now pruned at the git level, fan-out is capped, and a repository whose
> watcher reports no change is skipped.

**Why it matters.** On a host serving about twenty repositories from one
spinning disk, the unbounded fan-out launched on the order of ninety concurrent
git processes per pass and saturated the disk (`/data` at 99% busy, 64–67%
iowait, twenty-one processes waiting). The cost was invisible in `perf-report`
because the warm and a reader's recents recorded one operation name.

**The shape.** Three shipped changes, none visible to a reader: the untracked
walk takes `--exclude` for every configured excluded directory and the warm
takes `--exclude-standard`; `warmActivity` probes only repositories whose
watcher change counter advanced, under a four-way limit, with a ten-minute
forced reconciliation; and each git subprocess is timed as `exec:<subcommand>`
so background walk cost stops hiding inside a request's.

**Cost.** An ignored `.md` no longer counts as activity — it was never visible to
a reader. A change the watcher misses can leave `last_activity` stale for up to
ten minutes.

**Start at [§2](#2-the-bounded-warm)** — what is built today and the settled
watcher-driven update path ([OQ-1](#OQ-1), [OQ-2](#OQ-2)).

**Reads with:** [`serve-clones-directory.md`](../reference/serve-clones-directory.md)
(how `warmActivity` also refreshes a loose project's `clones` map, and the
walk-timeout behaviour this leaves untouched).

---

## 1. What was happening

`refreshLoop` ([`internal/server/server.go`](../../internal/server/server.go))
ticks every 30 seconds (`defaultRefreshInterval`) and ends each pass in
`warmActivity`, which originally called `rs.git.RecentsUnreported(1, nil, true, true)`
for every repository concurrently, with no limit.

The full recents pipeline is four git processes: a fifty-commit `git log`, the
untracked discovery, a `status --porcelain -uno`, and a staged-name diff
([`internal/git/service.go`](../../internal/git/service.go), `computeRecents`).
The untracked probe is the one that reads the working tree, and its last
argument — `showGitignored=true` — dropped `--exclude-standard`, so git
descended into every ignored directory looking for `*.md`. A `node_modules` full
of published `README.md` files is the worst case, and a pathspec does not save
it: a directory is pruned only when the pathspec cannot match anything below it.

`last_activity` reaches the frontend through `GET /api/repos`, which sorts the
project list ([`frontend/src/stores/useRepoStore.ts`](../../frontend/src/stores/useRepoStore.ts))
and renders the relative timestamp beside each repository in both the project
picker ([`frontend/src/components/ProjectPicker.tsx`](../../frontend/src/components/ProjectPicker.tsx))
and the multi-repo landing list ([`frontend/src/pages/ViewerPage.tsx`](../../frontend/src/pages/ViewerPage.tsx)).

The cache interaction has since improved: per-repository cache invalidation and
in-flight walk sharing landed in `4e3c1ebd`, and `6be08a56` lets a smaller-limit
request (`limit=1`) reuse a fresh or in-flight larger-limit recents walk with
the same filters. A cold `limit=1` warm still cannot prime a reader's `limit=10`
or `limit=30` list.

## 2. The bounded warm

Three orthogonal changes shipped in `fe075e46`, each landing on its own axis.

- **Pruning at the git level.** `GitService.walkExcludeArgs`
  ([`internal/git/service.go`](../../internal/git/service.go)) emits
  `--exclude=<name>` for every configured `ExcludeDirs` entry — `node_modules`,
  `dist`, `build`, `target`, `.cache`, and the rest — before the layered
  `--exclude-from` ignore files. The walk's post-filter already discarded those
  paths, but only after git had read every directory. The warm additionally
  passes `showGitignored=false`, so `--exclude-standard` applies too. This is
  the change that removes the disk traffic.
- **Gating on the watcher.** `live.Watcher` counts flushed change batches
  (`Changes` in [`internal/live/watcher.go`](../../internal/live/watcher.go)).
  `warmActivity` records the count it probed under and, on the next pass, reuses
  a repository's cached `RepoInfo` when the count has not moved. A repository
  with no watcher or no cached entry is always probed, because nothing else can
  say whether its activity moved. Every `activityReconcileEvery` (20) passes
  (ten minutes at the 30-second interval), every repository is probed
  regardless, bounding how long a change the watcher missed — a failed watcher,
  an overflowed event queue, a folder the watch limit refused — can stay
  invisible. The gate is `shouldProbeActivity`, a pure function so the decision
  is testable without a live watcher.
- **Capping the fan-out.** `warmActivity` runs its probes through an `errgroup`
  with `SetLimit(activityWarmConcurrency)` (4). The number is a constant, not a
  knob, until a measurement asks for one.

> [!NOTE]
> `warmActivity` does not compute only `last_activity`. For a loose project
> serving a directory of clones, it also recomputes the `clones` map
> ([`serve-clones-directory.md` §4.3](../reference/serve-clones-directory.md#43-links-from-a-loose-note-into-a-clone)),
> and it runs at startup, on the 0→1 WebSocket transition, and on each rescan
> pass. The watcher-driven update path ([OQ-1](#OQ-1)) keeps those `clones`
> refreshes intact.

### 2.1 Settled target behavior (watcher-driven updates + newest visible Markdown)

- **Watcher-driven updates with timer backstop ([OQ-1](#OQ-1) B).** Because the
  file watcher already receives every Markdown write and `.git` state change,
  `last_activity` updates move onto the watcher so saves reflect immediately,
  with a startup seed and the bounded timer retained solely as a reconciliation
  backstop for missed events (preserving loose-project `clones` refreshes).
- **Timestamp meaning ([OQ-2](#OQ-2) A).** `last_activity` remains the newest
  visible Markdown timestamp (commit time or uncommitted modification time,
  excluding ignored directories) so it matches Recents and reflects uncommitted
  edits.

## 3. Stats and host diagnostics

Three instrumentation changes make the next diagnosis legible:

- Each git subprocess is timed as `exec:<subcommand>` in `GitService.run`
  ([`internal/git/service.go`](../../internal/git/service.go)), so
  `exec:ls-files` stands apart from `exec:log`.
- The warm's recents run records `activity_warm_recents` instead of
  `get_recently_changed_files`, so a background walk no longer inflates
  user-facing request latency. `warmActivity` logs `repos`, `probed`, and `took`
  each pass.
- Parameterized routes (`/themes/{id}`, `/spaces/{id}`, and the review comment
  and reply ids) collapse to `*` in `by_endpoint`
  ([`internal/perf/middleware.go`](../../internal/perf/middleware.go),
  `collapsePathParams`), preventing percentile fragmentation.

On the host side, the jail's `yolo-jail.jsonc` enables the `host-processes`
(`git` and `vantage` visible via `yolo-ps --tree`) and user-scope `journal`
(`yolo-journalctl`) loopholes. `journal.settings.full` is user-scope only and
needs a host-side edit to read beyond `--user`. The Prometheus/Grafana stack on
`begonias.lan` monitors the NAS rather than this jail's host.

## 4. Open Questions

All open questions are settled. See [Decision Ledger](#decision-ledger).

## Decision Ledger

| ID | Ruling / Decision | Date | Settled in | Built |
| :--- | :--- | :--- | :--- | :--- |
| OQ-1 | **B — Move updates to the watcher, timer as backstop.** The watcher already receives every Markdown write and `.git` state change, so `last_activity` updates move onto the watcher with a startup seed and the timer retained only as a reconciliation backstop (keeping loose-project `clones` refreshes intact). | 2026-12-15 | [§2.1](#21-settled-target-behavior-watcher-driven-updates--newest-visible-markdown) | — |
| OQ-2 | **A — Newest visible Markdown timestamp.** Keep `last_activity` as the newest visible Markdown timestamp (commit or uncommitted mtime, excluding ignored files), matching Recents. | 2026-12-15 | [§2.1](#21-settled-target-behavior-watcher-driven-updates--newest-visible-markdown) | ✅ |

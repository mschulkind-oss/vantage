---
title: "The activity warm was reading the whole disk every 30 seconds"
date: 2026-10-10
status: in-review
stage: DESIGN
next: "Rule OQ-1 and OQ-2 — whether the timer survives as a scanner, and what `last_activity` means"
tags: [performance, daemon, disk-io, watcher]
summary: "The daemon's 30s last-activity warm ran four git processes per repository, including an unexcluded working-tree walk, with no concurrency limit. The bounded warm shipped in fe075e46 and cache sharing in 6be08a56 removed the disk saturation; two open questions ask whether last_activity moves onto the watcher and what the timestamp means."
design-audit:
  content-sha256: "0c36e841b30b101148f94e4b8abe040528a0f84ca71e66d05a5a915a7e839015"
  open-oqs:
    - OQ-1
    - OQ-2
---

# The activity warm was reading the whole disk every 30 seconds

**Status:** 2026-12-12. Audited against `c4c617fe`. The bounded warm shipped in
`fe075e46` (with per-repository cache scoping and limit sharing in `4e3c1ebd`
and `6be08a56`); [OQ-1](#OQ-1) and [OQ-2](#OQ-2) ask whether it goes further.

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

**Start at [§2](#2-the-bounded-warm)** — what is built today. [§4](#4-open-questions)
holds the two rulings that decide whether the design goes further or graduates.

**Needs your ruling:** [OQ-1](#OQ-1), [OQ-2](#OQ-2).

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
> pass. Any watcher-driven replacement chosen in [OQ-1](#OQ-1) must keep those
> `clones` refreshes intact.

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

1. 💬 **OQ-1: Should `last_activity` move onto the file watcher, or stay on the gated 30-second timer?**

   A reader saves a Markdown file in one of twenty served repositories and opens
   the project picker. Today the gated timer skips quiet repositories and waits
   up to 30 seconds to probe the changed one (with a ten-minute full reconcile).
   Moving updates onto the watcher updates the timestamp on save, but requires a
   startup seed, watcher wiring, and keeping loose-project clone-map refreshes
   intact.

   - **A — Keep the gated 30-second timer.** No further code; up to 30-second
     lag on save, and this design can graduate once the timestamp meaning is
     ruled.
   - **B — Move updates to the watcher, timer as backstop.** Immediate updates
     on save; requires building the watcher update path and seed.

   <!-- vantage: question id=OQ-1 leaning="B (Move updates to the watcher, timer as backstop) — the watcher already receives every Markdown write and .git state change, so the timer is only needed to repair missed events." -->

   _Leaning:_ B (Move updates to the watcher, timer as backstop) — the watcher
   already receives every Markdown write and `.git` state change, so the timer
   is only needed to repair missed events.

   **Answer:**

   > _(empty — fill in when decided)_

2. 💬 **OQ-2: What should a repository's `last_activity` timestamp mean?**

   A reader opens the project picker or multi-repo home list and sees a relative
   timestamp beside each repository, sorted newest first. Today that timestamp
   is the newest visible Markdown file (commit time or uncommitted modification
   time, excluding ignored directories), which matches the Recents list and
   works from cold start.

   - **A — Newest visible Markdown timestamp.** Matches Recents and reflects
     uncommitted edits, at the cost of a bounded working-tree walk when a
     repository changes.
   - **B — Newest git commit time.** One cheap `git log`, no working-tree walk,
     but blind to uncommitted Markdown edits and shifted by rebase.
   - **C — Newest file-watcher event.** Zero git processes after startup, but
     needs a cold-start seed and misses changes when a watcher degrades.

   <!-- vantage: question id=OQ-2 leaning="A (Newest visible Markdown timestamp) — matches what a reader sees in Recents and reflects uncommitted edits without counting ignored files." -->

   _Leaning:_ A (Newest visible Markdown timestamp) — matches what a reader sees
   in Recents and reflects uncommitted edits without counting ignored files.

   **Answer:**

   > _(empty — fill in when decided)_

## 5. Decision Ledger

| ID | Ruling / Decision | Date | Settled in | Built |
| :--- | :--- | :--- | :--- | :--- |
| — | No rulings yet. | | | |

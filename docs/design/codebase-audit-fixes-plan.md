---
title: "Codebase audit — build plan (Critical, High, Medium, and Low)"
date: 2026-12-29
status: accepted
stage: DECIDED
planning-actions: none
tags: [defects, audit, plan, critical, high, medium, low]
depends-on: [codebase-audit-fixes.md]
---

# Codebase audit — build plan

**Design:** [codebase-audit-fixes.md](./codebase-audit-fixes.md), decided with no open questions.

This plan covers all **183 findings** (1 Critical, 50 High, 89 Medium, 43 Low) from the 10-slice static audit across 28 tasks:

- **Critical and High (`ca1`–`ca14`):** Release gate blocker, containment/symlink escapes, ReDoS, Go concurrency/parsing defects, `vantage-md`/`vantage-check` correctness, multi-repo frontend races, `ReviewStripe` 60fps loop, keyboard lockouts, and anchoring.
- **Medium and Low (`ca15`–`ca28`):** Edge-case hardening sequenced via `After:` behind the Critical/High task touching the same subsystem files.

## Rules for every task

- Write a failing test first where tooling allows, watch it fail, then apply the smallest complete fix.
- If a listed finding is already fixed on `main`, note it and verify the existing behavior without unnecessary churn.
- Keep each commit strictly within the task's subsystem files and tests.
- Run the task's `Verify` command and confirm it exits 0 before landing.

## Tasks

### Task ca1: Release gate, release workflow security, prereleases, and Procfile

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `go test ./tools/release-gate/... && python3 -m unittest scripts/test_build_wheel.py`
- **Criteria:**
  - **c1:** `tools/release-gate/gate.go` (`requireJobs`, `jobFamily`) matches `ci.yml`'s split jobs: requires `secrets-scan`, `commits`, `check-go` (>= 2 matrix jobs), `check-js` (>= 2 matrix jobs), `compat-previous`, and `e2e` (>= 4 shards); `tools/release-gate/gate_test.go` (`successfulJobs`) and `tools/release-gate/README.md` are updated to match.
  - **c2:** `Justfile` (`release` recipe around lines 448-468) fetches `refs/tags/v$v` and compares `FETCH_HEAD^` against `$sha` so resuming a tag-only release from its parent commit on `main` works instead of checking unreachable `$tagged = "$sha"`.
  - **c3:** `.github/workflows/release.yml` (`brew` around lines 206, 219 and `dispatch-publish` around line 237) passes `RELEASE_VERSION: ${{ inputs.version }}` via `env:` instead of interpolating `${{ inputs.version }}` into `run:` shell commands, and validates `RELEASE_VERSION` against `^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$` (single line). Also verify `HEAD == tag_sha` and `HEAD^ == sha` when provided in `mode == 'publish'`.
  - **c4:** Prerelease versions (`X.Y.Z-pre`) are handled consistently across `scripts/build-wheel.py` and `.github/workflows/publish.yml`: translate semver prereleases to PEP 440 for wheel filenames/`METADATA` (keeping GitHub tag URLs as `v<raw_version>`) and pass `--tag next` (or derived prerelease tag) to `npm publish` when `RELEASE_VERSION` contains `-`.
  - **c5:** `Procfile` lines 12-13 quote `"${TARGET_REPO:-.}"` and move `VITE_API_TARGET`/`VITE_WS_TARGET` after `&&` so they reach `npm run dev` when `DEV_BACKEND_PORT` is overridden.

### Task ca2: Pathsafe, StopAtRepos symlink containment, and guarded ignore/git file reads

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `go test -timeout 60s ./internal/pathsafe/... ./internal/ignore/... ./internal/fs/...`
- **Criteria:**
  - **c1:** `internal/pathsafe/pathsafe.go` (`Resolve`, `containedAfterSymlinks`, lines 56-125) enforces `.git` and `.vantage` rejection on the symlink-resolved path as well as the lexical path so symlinks like `docs/leak.md -> ../.git/config` cannot escape containment.
  - **c2:** `internal/fs/service.go` (`withinBoundary`, lines 257-273) checks the symlink-resolved path so in-repo symlinks cannot bypass `StopAtRepos: true` into nested repositories.
  - **c3:** `internal/ignore/ignore.go` (`reloadOne`, `GetMatcherWithDefaults`, lines 234-266, 354-370), `internal/git/fswalk.go` (`IsWorktree`, lines 20-31), `internal/fs/service.go` (line 845), and `internal/git/service.go` (lines 276, 694-705) replace unbounded `os.ReadFile` calls on `.vantageignore`/`.git` with bounded regular-file reads that refuse symlinks and FIFOs (avoiding OOM and deadlock while holding `ignore.cacheMu`).
  - **c4:** Regression tests cover symlink-to-`.git`/`.vantage`, symlink across `StopAtRepos`, and oversized/symlinked `.vantageignore` or `.git` files.

### Task ca3: Git recents subdirectory bug, NUL-delimited parsing, and safe diff flags

- **After:** ca2
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `go test -timeout 60s ./internal/git/...`
- **Criteria:**
  - **c1:** `internal/git/service.go` (`computeRecents`, `recentsUntracked`, lines 1185-1206, 1272-1281) converts `workingDir`-relative untracked paths with `relToRepoPath` before calling `recentFileStat` so untracked files are not dropped when serving a subdirectory of a git repo.
  - **c2:** `internal/git/service.go` (lines 262, 449-479, 519-536, 1186, 1255-1281, 1437-1470, 1499) and `internal/fs/service.go` (line 542) use `-z` and/or `-c core.quotepath=false` without `strings.TrimSpace` on paths or unconditional `" -> "` splitting in `Status`, preserving non-ASCII UTF-8 and special filenames.
  - **c3:** `internal/git/service.go` (`readOnlyArgs`, `FileDiff`, `WorkingDiff`, lines 262, 609-612, 656) adds `-c core.fsmonitor=false` to `readOnlyArgs` and `--no-ext-diff --no-textconv --no-color` to `git diff`.
  - **c4:** Unit tests cover subdirectory untracked recents, UTF-8/quoted/`" -> "` filenames, and diff isolation from user git config.

### Task ca4: Static builder symlink cycles, build defaults, API panic, degradation TOCTOU, and config validation

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `go test -timeout 60s ./internal/api/... ./internal/server/... ./internal/config/... ./internal/static/... ./cmd/vantage/...`
- **Criteria:**
  - **c1:** `internal/static/builder.go` (`generateTreeData`, lines 292-316) tracks visited canonical directory paths during BFS so directory symlink cycles terminate instead of looping infinitely.
  - **c2:** `cmd/vantage/build.go` (`newBuildCmd`, lines 42-48) passes sensible default `ExcludeDirs` (e.g. `.git`, `node_modules`, `.venv`), sets `UseIgnoreFiles: true`, and excludes a nested `--output` directory from crawling.
  - **c3:** `internal/api/review_command_handlers.go` (`writeCommandResult`, `isPrecondition`, lines 62-64, 79-82) uses a typed `var pe *review.PreconditionError; errors.As(err, &pe)` instead of an unchecked type assertion that panics on wrapped errors.
  - **c4:** `internal/server/server.go` (`walkFinished`, `reportDegraded`, `unregister`, lines 838-842, 970-995, 1006-1064) holds `degradedMu` consistently across `timedOutWalks` and `reportDegraded` and prevents retired repos from being re-inserted into `s.degraded`.
  - **c5:** `internal/config/config.go` (`Config.Validate`, lines 786-824) rejects `/`, `\`, and `..` in `repo.Name` and deduplicates names case-insensitively on macOS via `fsname.Key`.

### Task ca5: Starred lock TOCTOU, live WS eviction, inbox nonce, review move, and store safety

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `go test -timeout 60s ./internal/live/... ./internal/review/... ./internal/starred/...`
- **Criteria:**
  - **c1:** `internal/starred/lock.go` (`breakStaleLock`, lines 118-145) eliminates the TOCTOU between `os.Stat` and reading/removing the lock file so a concurrent writer's fresh lock cannot be deleted.
  - **c2:** `internal/live/manager.go` (`disconnect`, `conn.stop`, `writeLoop`, lines 110-149) calls `c.ws.CloseNow()` on slow-client eviction and applies a write timeout to `ws.Write` so stalled TCP clients do not leak goroutines or FDs.
  - **c3:** `internal/review/inbox.go` (`deliveryNonce`, lines 250, 295-307) includes `round` and `root_text_version` so follow-up agent responses with identical summary text are not silently dropped.
  - **c4:** `internal/review/store.go` (`Store.Move`, lines 243-298) preserves `src.Sessions` when merging into an existing destination review.
  - **c5:** `internal/starred/store.go` (lines 238-277, 318-355) and `internal/review/store.go` (lines 147-151) refuse or back up foreign-root (`f.Root != s.root`) and corrupt JSON store files instead of silently overwriting them.

### Task ca6: Vantage-MD ReDoS elimination and frontmatter parsing fixes

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `npm test --workspace vantage-md`
- **Criteria:**
  - **c1:** `packages/vantage-md/src/planning/patterns.ts` (`compileLine`, line 87) and `packages/vantage-md/src/planning/re2.ts` (`translateRe2`, line 288) eliminate catastrophic backtracking (ReDoS) on `.vantage.toml` `[planning]` patterns and repeated-`*` globs (e.g. `(a+)+$` or `a*a*...*b` completes in linear time or is safely rejected/executed with a linear-time matcher).
  - **c2:** `packages/vantage-md/src/frontmatter.ts` (`parseFrontmatter`, `parseFrontmatterWithDelimiter`, lines 62-69, 96-135) returns `{ frontmatter: {}, body: content, format: "none", problem: { kind: "not-a-mapping", delimiter } }` when YAML parses to a non-mapping instead of stripping body text or returning a string/array.
  - **c3:** `frontmatter.ts` requires opening and closing delimiters to occupy their own line (`/^---[ \t]*\r?$/`) so `----` thematic breaks are not misparsed as YAML, and strips `/^\r?\n/` on CRLF files.
  - **c4:** Unit tests cover ReDoS-shaped patterns, non-mapping YAML frontmatter, `----` rules, and CRLF line endings.

### Task ca7: Vantage-MD withheld fallback leaks, resolveLinks HTML corruption, and MarkdownViewer link bugs

- **After:** ca6
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `npm test --workspace vantage-md`
- **Criteria:**
  - **c1:** `packages/vantage-md/src/planning/scan.ts` (`firstOqIds` lines 1068-1095, `sectionsOf` lines 1228-1274, `scanPlanningDocument` lines 1730-1788, `walkBlocks` lines 672-682) passes `state.withheld` into `firstOqIds`, `sectionsOf`, `ledgerIds`, `ledgerEntries`, and `blockLines` and tracks the closing offset in `rawElementEnd` so `<!-- vantage: fallback -->` blocks cannot shadow real question IDs or leak into board/ledger scans.
  - **c2:** `packages/vantage-md/src/resolveLinks.ts` (`resolveLinks`, lines 57-89) rewrites `href` attributes only inside HTML start tags (never inside prose/`<code>`), uses `/^[a-zA-Z][a-zA-Z0-9+.-]*:/`, normalizes `../` segments, preserves full `#` fragments via `indexOf("#")`, and escapes quotes.
  - **c3:** `packages/vantage-md/src/MarkdownViewer.tsx` (`handleLinkClick`, `resolveHref`, `transformImageUri`, lines 78-156) uses proper scheme regexes so relative files like `http-guide.md` and `http-flow.png` are not treated as external URLs, handles `/` consistently, decodes fragment IDs with `decodeURIComponent`, and routes same-doc `#L` line anchors via `parseLineAnchor`.
  - **c4:** Unit tests cover fallback shadowing, `<code>href="other.md"</code>` preservation, `http-guide.md`, and `#L42` clicks.

### Task ca8: Vantage-Check rule gating, reconciled question state, external URL false positives, and exit-3 output

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `npm test --workspace vantage-check`
- **Criteria:**
  - **c1:** `packages/vantage-check/src/rules/planning.ts` (lines 99-103, 378-396) includes `planning/orphaned-decided` in both `mayFire` and `REFERENT_RULES`.
  - **c2:** `packages/vantage-check/src/rules/planning.ts` (`mayBeUnrouted`, `stageDisagrees`, lines 338-340, 714-727) checks reconciled `questionState(index, q)` instead of raw `q.state === "open"`.
  - **c3:** `packages/vantage-check/src/rules/markdown.ts` (`checkMarkdownHygiene`, lines 58-61) runs enabled individual `markdown/<rule>` checks even when `markdown/hygiene` itself is not separately enabled.
  - **c4:** `packages/vantage-check/src/rules/references.ts` (`checkFileReferences`, lines 441-452) skips external URLs (`https://...`) and `#fragment` links instead of emitting false-positive `ref/unlinked-file` errors.
  - **c5:** `packages/vantage-check/src/report/text.ts` (lines 75-88) and `packages/vantage-check/src/commands/check.ts` (lines 153-159) do not print green `✓ N files checked, nothing to fix` when environment failures occur (exit 3).

### Task ca9: Frontend useReviewStore cross-repo bleed, runCommand hijack, and deleteReview/endReview races

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run src/stores/useReviewStore.test.ts`
- **Criteria:**
  - **c1:** `frontend/src/stores/useReviewStore.ts` (lines 721, 880-1085) tracks `repoBase: string | null` alongside `filePath` (and in `pendingMove`), computes `switchingFile` using both `filePath` and `repoBase`, checks `getApiBase() === base` in `isStale()`, `runCommand`, and `followDocument`, and resets `isReviewMode` when `data === null && !persistedOn`. `frontend/src/pages/ViewerPage.tsx` (lines 384-388) includes `currentRepo` in the `loadReview` effect deps.
  - **c2:** `useReviewStore.ts` `runCommand` `catch` block (lines 1075-1084) guards both `commandError` and `get().loadReview(filePath)` with `get().filePath === filePath && getApiBase() === base` so a failed command on a previous document cannot hijack the active document.
  - **c3:** `useReviewStore.ts` `deleteReview` and `endReview` (lines 1320-1371) guard post-`await` state mutations with `get().filePath === filePath && getApiBase() === base`, and surface `commandError` / resync via `loadReview` instead of silently swallowing `DELETE` failures.
  - **c4:** Tests cover switching repos with matching `README.md`, failed `runCommand` after navigation, and failed/stale `deleteReview`/`endReview`.

### Task ca10: Frontend useGitStore and useRepoStore cross-repo races and ScanAnalysisPage empty sidebar

- **After:** ca9
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run src/stores/`
- **Criteria:**
  - **c1:** `frontend/src/stores/useGitStore.ts` (lines 174-308) gates writes in `fetchHistory`, `fetchDiff`, `fetchWorkingDiff`, `fetchRecentFiles`, and `fetchRepoInfo` with per-endpoint sequence counters and `apiBase === getApiBase()`, moves `fetchHistory`'s `set` inside `if (current())`, keys `_recentFilesPromise` by `apiBase` (clearing only if still current), exposes `historyError`, and resets repo-scoped fields on repo change.
  - **c2:** `frontend/src/stores/useRepoStore.ts` (`setCurrentRepo`, `loadPathDirectories`, `loadDirChildren`, `refreshTree`, `refreshExpandedTree`, lines 263-281, 369-435, 516-599) increments `navSeq` and a `treeSeq` counter in `setCurrentRepo` (and filter changes) and bails out of all in-flight tree/dir/file loads when `currentRepo` or `treeSeq` changed.
  - **c3:** `frontend/src/pages/ScanAnalysisPage.tsx` (lines 75-87) and `frontend/src/pages/ViewerPage.tsx` (lines 555-558) ensure the sidebar `fileTree` refreshes when returning from `/.vantage/scan-analysis/<repo>` in multi-repo mode (e.g. tracking `treeLoadedForRepo` in `useRepoStore` or refreshing when returning with an unloaded tree).
  - **c4:** Unit tests cover cross-repo git/tree races and returning from `ScanAnalysisPage`.

### Task ca11: Frontend ReviewStripe 60fps loop, menu keyboard access, popover key, inert sidebar, and RecentsModal keydown

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run src/components/`
- **Criteria:**
  - **c1:** `frontend/src/components/ReviewStripe.tsx` (lines 41, 47-76, 191-225) memoizes `active = comments.filter(...)` so having >= 1 active comment does not trigger an infinite 60fps `requestAnimationFrame` render and `ResizeObserver` churn loop.
  - **c2:** `frontend/src/components/AnchoredMenu.tsx` (lines 31-33, 95-100, 108-131), `SettingsDropdown.tsx` (lines 155-327), and `ReviewPanel.tsx` (lines 295-315) give menu items proper keyboard navigation (`role="menuitem"` and arrow/Tab focus handling) so keyboard users are not locked out.
  - **c3:** `frontend/src/components/PlanningQuestionCard.tsx` (lines 1916-1927) and `PlanningNeedsYou.tsx` (lines 472-484) pass `key={editing.comment.id}` to `<ReviewCommentPopover>` so switching edit targets cannot autosave into the wrong comment.
  - **c4:** `frontend/src/components/AppShell.tsx` (lines 536-768) marks the collapsed/closed sidebar `inert` (and/or hidden from tab order and the accessibility tree).
  - **c5:** `frontend/src/components/RecentsModal.tsx` (lines 102-151) adds the missing dependency array to its `keydown` effect and stops hijacking `Enter` or calling `stopPropagation()` unconditionally on Close/Retry buttons.

### Task ca12: Frontend planning review epoch race, PageInputs cache poisoning, and IndexedDB worker crashes

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run src/hooks/ src/planningScan/`
- **Criteria:**
  - **c1:** `frontend/src/hooks/usePlanningReviews.ts` (lines 529-533, 629-638, 693-708, 725-750) removes `path` from `book.inflight` when `adopt()` or `reconcilePlanningReviews()` bumps `book.seq`, and/or re-checks `book.read.get(path)?.epoch !== epochOf(repo, path)` after `settle()` so concurrent `review_changed` pushes are not silently dropped.
  - **c2:** `frontend/src/hooks/usePlanningPageInputs.ts` (lines 402-415, 530-545) tracks `cardsFailed` in `gather()` and evicts failed entries from the LRU cache instead of permanently caching `null` blocks.
  - **c3:** `frontend/src/planningScan/store.ts` (lines 185-194, 289-296, 355-361) wraps `body(tx)` in `transact`'s `server.onsuccess` and the `onsuccess` bodies in `openFor`/`collect` with `try/catch`, calling `tx.abort()` and rejecting the promise so IDB errors disable the cache instead of crashing the scan worker.
  - **c4:** `frontend/src/planningScan/core.ts` (lines 893-907, 1121-1126) returns early from the queued `background.then(() => cache.collect(...))` callback when `(floors.get(repo) ?? -Infinity) > run.seq` so a superseded build cannot delete newer IDB entries.

### Task ca13: Frontend review anchoring hash neighbor and Element-boundary selection offsets

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run src/lib/reviewAnchor.test.ts`
- **Criteria:**
  - **c1:** `frontend/src/lib/reviewAnchor.ts` (`findHashNeighbor`, lines 250-267) counts distinct matching lines rather than matching DOM elements so inserting or deleting one line above a single-paragraph `<li>` or `<blockquote>` does not see `found === 2` and orphan the comment.
  - **c2:** `frontend/src/lib/reviewAnchor.ts` (`canonicalOffsetsFromRange`, lines 409-467) accurately resolves selections starting or ending on Element boundaries (e.g. triple-click, inline formatting) and at `Text.length`.
  - **c3:** Unit tests cover single-paragraph list/blockquote neighbor lookup and Element-boundary / `Text.length` selections.

### Task ca14: Frontend ownershipMap cache key, commentSession replaceWithMine, and staticMode URL encoding

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run src/lib/`
- **Criteria:**
  - **c1:** `frontend/src/lib/questionOwnership.ts` (`ownershipMap`, lines 241-265) includes `pairing.hashes` in its `WeakMap` cache lookup so coherence classifications update whenever `hashes` changes.
  - **c2:** `frontend/src/lib/commentSession.ts` (`replaceWithMine`, lines 436-468) uses the `writeText` return value, removes failed `fresh` sessions from the global `live` set so `beforeunload` does not stay stuck, and adds a re-entrancy guard.
  - **c3:** `frontend/src/lib/staticMode.ts` (`rewriteUrl`, lines 60-115) properly URL-encodes decoded `path`/`commit` segments so `#`, `?`, and `%` filenames do not 404 in static exports.
  - **c4:** Unit tests cover `pairing.hashes` cache invalidation, `replaceWithMine` failure/re-entrancy cleanup, and `#`/`?`/`%` static URLs.

### Task ca15: Go API, server, static, and CLI hardening (Slice 1 Medium + Low)

- **After:** ca4
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `go test -timeout 60s ./internal/api/... ./internal/server/... ./internal/config/... ./internal/static/... ./cmd/vantage/...`
- **Criteria:**
  - **c1:** Fix `planning_handlers.go` (lines 299-336 `PlanningReviews` keep `ObserveWithRevision` revision, avoid second unlocked `Get`, skip hashing files without reviews, honor `r.Context()`), `review_handlers.go` (lines 35-55 `ReviewDelete` broadcast `ReviewChanged`), and `review_command_handlers.go` (lines 97-105 add `http.MaxBytesReader` in `decodeBody`).
  - **c2:** Fix `server.go` (lines 774, 915, 1303) and `resolve.go` (lines 131-180) so `warmActivity` honors `ctx` and multi-repo `handleFilesAllMulti`/`handleRecentAllMulti` bound concurrency; fix `questionscan.go` (lines 137-170 handle `index.refused: true`, lines 240-270 don't hold global `scanMu` inside sharded `review.Store` mutex); add CSP sandbox header for raw `.svg` in `fs_handlers.go` (lines 25, 130-149).
  - **c3:** Fix `cmd/vantage/installservice.go` (lines 31, 388 quote/escape `exe` in systemd `ExecStart`), `cmd/vantage/perfreport.go` (lines 85-95 `--reset` status code and clean `--json` stdout), and `internal/static/builder.go` (lines 154-168, 278-290, 326-370 surface missing embedded `index.html` and `writeJSON` errors).
  - **c4:** Fix Low items: validate `listen`, `Port`, `Host`, and `WalkTimeout` in `config.go`/`serve.go`; add `ReadHeaderTimeout`, graceful shutdown ordering, and close WS connections on shutdown; return HTTP 405 instead of 404/200 for `/api/*` `MethodNotAllowed` in `server.go`/`spa.go`.

### Task ca16: Go Git, FS, ignore, and repoconfig hardening (Slice 2 Medium + Low)

- **After:** ca3
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `go test -timeout 60s ./internal/git/... ./internal/fs/... ./internal/ignore/... ./internal/repoconfig/... ./internal/pathsafe/...`
- **Criteria:**
  - **c1:** Use `:(literal)` pathspecs in `History`/`FileDiff`/`WorkingDiff`; keep `.vantage/` out of `Recents` when `UseIgnoreFiles: false` and apply `shouldSkip` in `recentsNoRepo`; fix `repoconfig.go` (lines 635-659 `maybeReload` don't permanently cache transient `Lstat`/`readGuarded` errors).
  - **c2:** Fix `ignore.go` (lines 275-289 `matchPath` dir negation `build` + `!build/`, beyond-mtime reload, repeated `./` strip), `diffparse.go` (lines 39, 76-88 phantom empty context line on trailing `\n`), `WorkingDiff` staged files on unborn branch, case-insensitive `*.md` glob on Linux, and cache keys/invalidation in `mdDirCache`/`recentsCache`.
  - **c3:** Fix `fs/service.go` (broken symlinks honor ignore/exclude, symlink to `.git` skipped in `dirHasMarkdown`, `gitignoredNames` in symlinked dirs, `IsListed` backslash traversal) and `snapshots.go` (lines 93-99, 132-304 subdirectory scoping and context/timeout in `PlanningSnapshots`).
  - **c4:** Fix Low items: submodule vs linked-worktree classification, `snapshotBlob` skipping symlink mode `120000` and non-hardcoded hash length, bounds on `max-file-bytes`/`max-candidates`, negative `limit` in `Recents`, `..` in `resolveChildRepo`, leading backslash in `pathsafe.Resolve`, and case-insensitive `.git` check in `ScanAnalysis`.

### Task ca17: Go Live, Review, Starred, and Planning hardening (Slice 3 Medium + Low)

- **After:** ca5
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `go test -timeout 60s ./internal/live/... ./internal/review/... ./internal/starred/... ./internal/planning/...`
- **Criteria:**
  - **c1:** Fix `sessions.go` (lines 270-335 `RestoreSession` calls `markOtherSessionsExternal`), `inbox.go` (lines 187-195 don't clobber leftover `.consuming`; lines 228-235, 332-338 canonicalize paths and use `pathsafe.Resolve` in `readDocForCapture`), and call `tmp.Sync()` in atomic saves in `review/store.go` (lines 195-205) and `starred/store.go` (lines 394-403).
  - **c2:** Fix `live/coalescer.go` (lines 88-107 ordered flush and no emit after `stop()`), `live/manager.go` (lines 93-124 protect `Manager.count` under `m.mu`), `live/ws.go` (lines 84-93 serialize `hello` frame vs `Broadcast`), and `live/watcher.go` (lines 677, 1114 don't drop `..notes.md`; lines 639-652 handle live `git worktree add` when `stopAtRepos == false`).
  - **c3:** Fix Low items: `watcher.go` busy-spin on closed `fsw.Errors` (lines 450-454) and `w.watched` map cleanup (lines 1045-1075, 1293-1309); `review/bullets.go` dead `±10` fallback (lines 65-75); `starred/promote.go` glob-less `!` negation and file-vs-dir `exists` (lines 127-165, 185-193); `planning/read.go` symlink-swap TOCTOU between `Lstat` and `os.Open` (lines 124-149).

### Task ca18: Build, CI, hooks, and release script hardening (Slice 4 Medium + Low)

- **After:** ca1
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `sh scripts/test-commit-messages.sh && sh scripts/test-publish-refusals.sh && python3 -m unittest scripts/test_build_wheel.py && go test ./tools/release-gate/...`
- **Criteria:**
  - **c1:** Fix `scripts/update-brew-tap.sh` (lines 25-35 use `mktemp -d` with cleanup trap and fail nonzero if all retries fail), `scripts/check-commit-messages.sh` (lines 59-65 strip scissors/`git commit -v` diff and `#` comments before `check_attribution`), and `scripts/e2e-fixture.sh` (lines 14-22 check `HEAD` for idempotency, disable `commit.gpgsign`/`core.hooksPath`, use conventional subject).
  - **c2:** Wire `scripts/test_build_wheel.py` into `Justfile`, `.github/workflows/ci.yml`, and `scripts/check-fast.sh`; fix `check-fast.sh` mappings for `.github/workflows/release.yml`, `release-request.yml`, and `./tools/...` in `job_go`; ensure `Justfile` `check-ci` validates production bundling parity with CI `check-go`.
  - **c3:** Separate concurrency groups between `.github/workflows/release.yml` and `.github/workflows/publish.yml`; bound `workflow_dispatch` pagination and retry `TotalCount` drift in `tools/release-gate/gate.go` (lines 213-241); pin `trufflesecurity/trufflehog` in `ci.yml` (line 30) and add `timeout-minutes` across all 6 remaining workflows.
  - **c4:** Fix Low items: add `~/Library/Caches/go-build` cache path on macOS in `ci.yml` (lines 69-72); tighten single-line `awk` validation in `release-request.yml` (lines 52, 56); clean up `vantage-e2e-home-*` on `SIGINT`/`SIGTERM` in `frontend/playwright.config.ts` (lines 32-41); fix trailing-slash strip in `scripts/github-repo-of.sh` (line 7).

### Task ca19: Vantage-MD planning scanner, filter, work board, guide, and evidence (Slice 5 Medium planning)

- **After:** ca7
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `npm test --workspace vantage-md`
- **Criteria:**
  - **c1:** `packages/vantage-md/src/planning/scan.ts` (lines 1280-1286, 1782) scans `parsed.body` rather than raw `source` in `idsOf` so frontmatter `depends-on` targets do not masquerade as local question IDs.
  - **c2:** `packages/vantage-md/src/planning/scan.ts` (lines 1196-1197, 1232-1237) and `work.ts` (lines 357-358) stop dropping Roadmap Board inline list items that link to non-planning repo files (e.g. `.ts`, `.go`, `README.md`).
  - **c3:** `packages/vantage-md/src/planning/filter.ts` (lines 1244-1305, 1383-1396) derives `filtered.nothingNeedsYou` respecting `section:` terms and fixes `whyNothingMatches` so it never returns `kind: "words"` when no words were entered.
  - **c4:** `packages/vantage-md/src/planning/guide.ts` (lines 254-264, 668-671) uses `questionState(index, q) === "open"` for `disagrees` and checks all occurrences of `id` in `titleNames`; `evidence.ts` (lines 290-313) tracks parent `listIsLoose(list)` in `blockLines`; `work.ts` (lines 382, 395) includes `b.fragment` when deduplicating `waitingBlockedOn`.

### Task ca20: Vantage-MD directives, FrontmatterDisplay, CSS, Mermaid, alerts, and math stamps (Slice 5 Medium + Low)

- **After:** ca7
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `npm test --workspace vantage-md`
- **Criteria:**
  - **c1:** `packages/vantage-md/src/rehypeVantageDirectives.ts` (`stampRun`, lines 409-413) checks `accepts()` before inserting into `style` so an unknown later value cannot clobber an earlier valid key; `FrontmatterDisplay.tsx` (lines 51-53, 117-144) excludes `value instanceof Date` in `isPlainObject`; `styles/task-list.css` (lines 86-154) matches loose task lists (`li.task-list-item > p:first-child > input[type="checkbox"]`).
  - **c2:** `useLineAnchor.ts` (lines 74-117) preserves `window.location.search` on dismiss, adds `scrollIntoView` fallback, and attaches click listeners safely; `mermaidLoader.ts` (lines 83-90) clears `mermaidLoading` on rejection; `MermaidDiagram.tsx` (lines 199-214, 477) and `renderMermaidBlocks.ts` (line 83) use a monotonic counter for render IDs and combine `{ scale, offset }` state in `ZoomableSvg`.
  - **c3:** `rehypeVantageAlerts.ts` (lines 121-130) strips a leading `<br>` after hard-break marker lines; `htmlComments.ts` (lines 62-97) handles `<!-->`/`<!--->` and skips quoted attributes; `directiveTargets.ts` (lines 221-244) avoids treating non-void HTML `<div/>` as self-closing and respects quoted attributes; `rehypeVantageMathStamps.ts` (lines 98-107) carries promoted `OQ-*` `id`s on display-math `<pre>` blocks.

### Task ca21: Vantage-Check CLI rules, parser edge cases, caching, and flags (Slice 6 Medium + Low)

- **After:** ca8
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `npm test --workspace vantage-check`
- **Criteria:**
  - **c1:** Fix `rules/planning.ts` (lines 139-151 malformed `.vantage.toml` in secondary root exits 2 instead of 3), `rules/directives.ts` (lines 106-180, 552-562, 1199-1214 foreign HTML comment breaking `startsRun`, multi-directive raw HTML nodes, unterminated comments), and `openQuestions.ts` (lines 55-90 unterminated comments).
  - **c2:** Fix `openWithAnswer.ts` (lines 10-21 anchor `PLACEHOLDER` regex), `links.ts` (lines 141-168 reject `#L0`/`#L0-L5`), `slugs.ts` (lines 88-100 skip `id=`/`name=` inside HTML comments), `workspace.ts` (lines 57-77 key `ignoredPaths` by root+path), and `references.ts` (lines 39, 187-214 fix `ref/unlinked-oq` heading/substring false positives).
  - **c3:** Fix Low items: boolean CLI flags supporting `=<value>` (`--strict=false`), clearer `check index` error message, case-insensitive `.MD` in `discover.ts` (line 75), `asTable` rejecting TOML `Date` in `config.ts` (lines 716-722), submodule vs worktree in `commands/index.ts` (lines 506-512), and quoted literal `path:` in `unmatchedHelp` (lines 536-546).

### Task ca22: Frontend ErrorBoundary, safe dates, page navigation, picker store, motion rAF, and URL encoding (Slice 7 Medium + Low)

- **After:** ca10
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run src/pages/ src/stores/useFilePickerStore.test.ts`
- **Criteria:**
  - **c1:** Add a React `ErrorBoundary` in `App.tsx`/`main.tsx` (including around lazy `PlanningMotionPage`); guard invalid timestamps before `date-fns` `format()` in `HistoryPage.tsx` (line 214) and `RecentsPage.tsx` (line 209).
  - **c2:** Fix `HistoryPage.tsx` (lines 69-84, 230 gate fetch on `reposLoaded` + matching `currentRepo`, handle `!repoExists`, call `closeDiff()` on unmount) and `RecentsPage.tsx` (lines 54-69 handle `!repoExists`/missing repo); fix `ViewerPage.tsx` (lines 603-658 key `prevPathRef` by repo+path, support same-file `#heading` scroll, cancel rAFs; lines 334-376 track/clear confirm timers on file/repo switch).
  - **c3:** Fix `useFilePickerStore.ts` (lines 62-133 bump `localSeq`/`globalSeq` on `close()`, guard `loading` and `filesRepo`, add `error` state); fix `PlanningMotionPage.tsx` (lines 316-336 stop `rAF` loop with zero animations); fix `WorkPage.tsx` `<select>` label (lines 1346-1365) and `HistoryPage.tsx` breadcrumb affordance (lines 140-149); encode `/` path segments in `buildPath` helpers across `ViewerPage`, `HistoryPage`, `RecentsPage`, and `PlanningPage`.

### Task ca23: Frontend PlanningPage scroll restore, openItem/answeredHere races, and repo-switch resets (Slice 7 Medium)

- **After:** ca10
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run src/pages/PlanningPage.test.tsx`
- **Criteria:**
  - **c1:** `frontend/src/pages/PlanningPage.tsx` (`useScrollRestore`, lines 442-474) reads `keyRef.current` inside the restore `useLayoutEffect` and removes `key` from its dependency array so replace navigations do not prematurely tear down the `ResizeObserver`.
  - **c2:** `PlanningPage.tsx` (`openItem` lines 2834-2890, `answeredHere` lines 2755-2776) verifies `refreshInputs.current.layout` is unchanged before mutating `focusRef`/`inPlace.opened`, adds to `growing` only for non-opened/non-shrunk rows, and clears `growing` alongside `shrinking` when `current?.needsYou` changes.
  - **c3:** `PlanningPage.tsx` (lines 1255, 1775, 2474, 2721, 3040, 3700) resets `hashTriedRef`, `restAskedRef`, `own`, `folds`, `expandedScopes`, and `openedBuilding` whenever the active repo changes.

### Task ca24: Frontend component UX, debounce, Modal, pickers, Ellipsis, dates, and dialog a11y (Slice 8 Medium + Low)

- **After:** ca11
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run src/components/`
- **Criteria:**
  - **c1:** Fix `FilePicker.tsx` (lines 191-199, 286-312 100ms debounce race on fast `Enter`), `MarkdownViewer.tsx` (lines 601-617 bind drag `mouseup` to `document` + cancel timeout; lines 222-261, 296-324 root-relative `/path.md`/`//url`; lines 222-229, 725-742 preserve `Cmd`/`Ctrl`+click new-tab; include `offerReviewEntry` in memo comparator), and `TableOfContents.tsx` (lines 220-231 preserve `Cmd`/`Ctrl`+click).
  - **c2:** Fix `Modal.tsx` (lines 29-46 only touch `body.style.overflow` when open/closing), `RoadmapPicker.tsx` (lines 86, 201-205, 250-290 focus search on first open and scroll highlighted option into view), and `MiddleEllipsis.tsx` (lines 46-68 handle dotless/short strings and zero width).
  - **c3:** Guard invalid `file.date` in `RecentsModal.tsx` (line 297) and `RecentFilePopover.tsx` (line 188); add dialog semantics/`Escape`/focus handling to `DiffViewer`, `ReviewPanel`, `ProjectPicker`, and `KeyboardShortcutsModal`; clean up `AppShell` sidebar resize `body.style` on unmount and label the GitHub icon link.

### Task ca25: Frontend ReviewStripe drag/shortcuts, PlanningQuestionCard, PlanningUnresolved, and overlays (Slice 8 Medium)

- **After:** ca11
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run src/components/`
- **Criteria:**
  - **c1:** Fix `ReviewStripe.tsx` (lines 66, 166-184, 228-255) to clean up drag listeners on unmount, compute marker offsets accurately (not fragile `offsetTop`), and stop hijacking `Cmd+[`/`Alt+[`.
  - **c2:** Fix `PlanningQuestionCard.tsx` (lines 421-443, 780-802, 1353-1391) to handle `oncancel` in `growCard`, clean up `watchDeletion`, and guard `showQuestion` races.
  - **c3:** Fix `PlanningUnresolved.tsx` (lines 131-156, 184-200, 234-251) so `dismissingAll` resets in `finally`; clear orphaned hover overlays/tooltips in `FileTree`, `RecentFilePopover`, `TooltipLayer`, and `PlanningPendingAnswers`.

### Task ca26: Frontend hooks and planningScan hardening (Slice 9 Medium + Low)

- **After:** ca12
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run src/hooks/ src/planningScan/`
- **Criteria:**
  - **c1:** Fix `useWebSocket.ts` (lines 171-180 reset `processingRef` in `.finally()`; lines 189-217 clear `pendingRef` when returning early; lines 223-236, 358-368 scope `changedPaths` to `here?.paths` in multi-repo mode and gate `viewDirectory`).
  - **c2:** Fix `useDocumentOutline.ts` (lines 522-546 cancel scheduled `requestAnimationFrame`), `useDeltaFlash.ts` (lines 52-61, 81-99 add dependency array and strip viewer-injected DOM nodes/attrs in `snapshotOf`), `useRelativeTime.ts` (lines 35-72 guard `null`/invalid dates and skip unnecessary 60s timers), `useLineAnchor.ts` (lines 168-169, 206-216), and `useReviewHighlights.ts` (lines 171-180 track last attached container ref for cleanup).
  - **c3:** Fix `planningScan/core.ts` (`quotes()` lines 154-158, 1273-1288 check `hash` and use `Promise.allSettled`), `planningScan/cache.ts` (`bind()` lines 240-250 always clear memory on server change and guard `store.open`), and `planningScan/client.ts` (`receive()` lines 324-350 check `from !== worker` at the top).

### Task ca27: Frontend comment session, autosave, review boxes, answer delete, and coherent readings (Slice 10 Medium)

- **After:** ca14
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run src/lib/`
- **Criteria:**
  - **c1:** Fix `commentSession.ts` (`begin`, lines 222-260) to prevent duplicate concurrent requests and clear retry timers.
  - **c2:** Fix `commentAutosave.ts` (lines 245-256, 319-346) and `reviewBoxes.ts` (lines 92-108, 155-185) so `copyBuffer` clears `stashed`, `retire` unsubscribes, `postAsNew` detaches the old deleted comment's `session`, and `editCommentBox` prevents concurrent writers and preserves `onSaved` on reuse.
  - **c3:** Fix `answerDelete.ts` (lines 62-84 cancel/coordinate `retryNow` vs `retireBoxesFor`) and `coherentReadings.ts` (lines 76-95 don't retain deleted review state in `LastCoherent.take`).

### Task ca28: Frontend theme tokens, preferences, clipboard, and small lib helpers (Slice 10 Medium + Low)

- **After:** ca14
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run src/lib/ src/themes/`
- **Criteria:**
  - **c1:** Fix `colorTheme.ts` (lines 349-352, 428-445 respect user overrides of built-ins; use `decodeURIComponent` and `Object.hasOwn` in `repoOfferedTheme`), `preferences.ts` (lines 270-275 wrap `localStorage` in `try/catch` in `onStorage`), and `clipboard.ts` (lines 77-112 set `span.contentEditable = "true"` in `legacyCopy`).
  - **c2:** Add missing red/amber/green/gray/indigo/yellow tokens in `frontend/src/themes/lila.css` and light-mode `--color-orange-400` in `frontend/src/themes/catppuccin.css` (line 438).
  - **c3:** Fix Low items: escape `.` in `workRoute.ts` (line 10); clamp negative `top` in `popoverPosition.ts` (lines 44-46); reset sticky `failed` state on `id` change in `planningSpace.ts` (lines 212-227); skip zero-sized elements in `reviewHover.ts` (lines 90-139); preserve `questions` count when merging consecutive `milestone: null` docs in `planningOutline.ts` (lines 123-138).

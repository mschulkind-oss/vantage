---
title: "Work overview — saved document stages and transition evidence"
status: accepted
stage: CURRENT
verified: 2026-12-12
verified_commit: d31332f81d75691793346ad1d93bb4ff8f3a0d77
covers:
  - packages/vantage-md/src/planning/
  - frontend/src/pages/WorkPage.tsx
  - frontend/src/pages/PlanningPage.tsx
  - frontend/src/components/PlanningViewsHeader.tsx
  - frontend/src/planningScan/cache.ts
  - frontend/e2e/work_shell.spec.ts
  - packages/vantage-check/src/commands/index.ts
  - frontend/src/lib/workHistory.ts
  - frontend/src/lib/workTransitions.ts
  - frontend/src/lib/workRoute.ts
  - frontend/src/App.tsx
  - frontend/src/components/AppShell.tsx
  - internal/git/snapshots.go
  - internal/model/models.go
  - internal/api/git_handlers.go
  - internal/api/responses.go
  - internal/api/routes.go
tags: [planning, viewer, git]
summary: "The Overview screen defaults to flat ## roadmap milestones with click-to-filter handoffs into Questions, opens large By-stage boards summary-first, and separates saved claims from bounded Git transition evidence."
---

# Work overview — saved document stages and transition evidence

**Status:** Roadmap-first Overview, summary-first **By stage**, the `section:`
filter term, and milestone context in **Questions** landed across commits
`35216872`, `9487117b`, `e37f5d48`, and `d31332f8` (verified 2026-12-12).
Overview coverage presentation was checked 2026-10-15 against `46ff3e10`.
UNMEASURED: assistive-technology observation remains outstanding. See
[Verification](#verification) for the checked behavior and viewports.

**Overview** answers **where do the planning documents say work stands, and what
is recorded as changing?** It is a read-only companion to **Questions**, derived from
[the planning index](planning-index.md), not a task system or build verifier.
Its compact tiles show saved document claims; its separate history feed shows
the source and limits of evidence for stage changes.

**Reads with:** [Planning Documents](../../userguide/guides/planning.md) (using
Questions and Overview), [the planning index](planning-index.md) (candidate discovery,
effective question state, dependencies and machine interfaces), and
[repository configuration](repo-config.md) (the stage vocabulary).

## Principles and authority

P1. **One home per planning fact.** Documents own `stage`, `next`, and
`depends-on`; roadmaps own relative priority. Work derives its board from the
same current planning index and never keeps a second stage or priority store.

P2. **A claim is not evidence of implementation.** No completion percentage,
active-worker state, test status, or successful outcome is inferred from a
stage, a commit, a comment, or a missing document.

P3. **Exact words stay exact.** Repository stage labels and ordering are not
universal. Grouping by stage role is navigation, not a claim that one stage
follows another.

P4. **Evidence stays labeled.** A document date, a Git commit date, and an
implementation time are different facts. The interface names the evidence and
never upgrades its meaning.

P5. **Updates preserve the reader's controls.** Each new planning-index version
applies on Overview as it arrives, with no button or banner. The layout may
change, but filter, view, roadmap choice, and section, stage and disclosure state
survive the apply.
Stage groups and counts update with the applied version; the apply never
resets voluntary collapse or expansion.

Documents remain the authority. Owners and agents maintain them through their
chosen authoring tools. Work does not verify implementation and never writes
documents or source files; this is a permanent boundary, not an
initial-release limitation. The board has no unconditional disclosure banner;
this boundary remains part of the system's authority, not a warning about
ordinary saved-stage browsing.

## Roadmap view and milestones

### Flat `##` sections and `deriveRoadmapBoard`

During scanning, `scanPlanningDocument` extracts flat `##` sections into
`PlanningDocument.sections` (`PlanningSection`):

- Each `##` heading (`depth === 2`) opens a section with its flattened plain-text
  `heading`, 1-based `line`, and `scope` — the plain text of the paragraphs
  immediately following the heading before the first list, heading, thematic
  break, or code block (joined with a single space, trimmed; `null` when absent).
- Links appearing before the first `##` heading belong to an implicit preface
  section (`heading: null`, `line: 1`, `scope: null`), emitted only when at
  least one link sits there.
- Deeper headings (`###` and below) do not split a `##` section; links beneath
  them stay attached to the enclosing `##` milestone.

`deriveRoadmapBoard(index, roadmapPath)` derives Overview's roadmap board from
one live routing roadmap:

- For each section in document order, it collects resolved links (first-seen per
  `(target, fragment)` within the section, ignoring self-links to the roadmap
  itself and links that do not resolve to an indexed document).
- Links inside the same top-level Markdown list item (`listItemLine`) are
  grouped into one `RoadmapItem` (first link as primary; subsequent links in
  `secondaryLinks`), with `openQuestions` and `blockedCount` deduplicated across
  the grouped links.
- Each link records its nearest `###` heading (`subheading`) within the `##`
  section when present.
- Each item carries its `target`, `fragment`, `line`, resolved
  `PlanningDocument`, `openQuestions` (1 if `fragment` names an open `OQ-…`, all
  open questions in `target` if bare, 0 for heading links or `done`-role
  documents), and `blockedCount` (waiting `depends-on` and `blocked-on` targets).
- Each section is classified by `classifyRoadmapSection(heading)` as `active`,
  `parked` (`Icebox`, `Exploration`, `Parked…`, `Waiting on…`, `External waits`),
  or `excluded` (`Ordering basis`, `Boundaries`, `Reference`, `Recently shipped`,
  `What this page/file does not cover`), and an empty preface (`heading === null`
  with `0` linked planning items) is omitted.
- Each section computes exact saved-stage counts (`stageCounts`, ordered by
  stage role, then declared order, then code-unit order, with `Missing stage`
  last), deduplicated `openQuestionCount`, and `blockedItemCount`. No completion
  percentages or custom milestone frontmatter keys are inferred or accepted.
- **Not on roadmap** collects every live (`role !== "done"`) indexed document
  other than the roadmap itself that is linked by zero sections of the chosen
  roadmap, paired with its exact `stageCounts`.

Degenerate cases stay explicit:

- When no live routing roadmap exists, `deriveRoadmapBoard` returns
  `available: false`; Overview opens in **By stage** and disables **By roadmap**
  with `No roadmap with linked sections is available.`
- Empty `##` sections with `excluded` headings (`Ordering basis`, `Recently shipped`,
  etc.) are omitted from Overview; empty `active` `##` sections start collapsed
  with their heading and `(0)` count, and expand to show their optional scope
  line and `0 linked documents`.
- A document linked in two milestones appears in both sections in Overview,
  while **Questions** keeps first-link priority (`routeQuestions`).
- A grouped roadmap bullet is hidden behind **Show done** only when every
  linked document (primary and `secondaryLinks`) has the `done` role. A bullet
  with at least one live link stays visible with its saved stage badge.

### Overview view modes and handoffs

Overview provides a segmented **By roadmap** / **By stage** toggle (page-local
state; repository switches reset to the default; a new index version keeps the chosen mode):

- **Default:** **By roadmap** whenever the chosen roadmap is available and has
  at least one section with linked items; otherwise **By stage**. When multiple
  roadmaps exist, Overview exposes a **Roadmap** picker matching Questions.
- **By roadmap:** renders each `##` section in roadmap order with its heading,
  saved-stage count chips, open-question count, blocked count, an **Answer N
  questions →** link to Questions filtered by `section:"<heading>"` (when
  `openQuestionCount > 0`), its scope line when present (clamped above 420
  characters at a word boundary with a **Show more** / **Show less** toggle,
  matching **Questions**), and numbered item rows with viewer links, path,
  stage badge, blocker cues, open-question handoff, grouped secondary-link
  chips (`+N linked`), and inline details disclosure. When items carry `###`
  subheadings, Overview renders lightweight `###` sub-group headers inside the
  `##` section while keeping continuous numbering. Every section is collapsible,
  and an **Expand sections** / **Collapse sections** toggle in the toolbar opens
  or closes all visible sections at once. It does not change scope expansion.
  Section stage pills count only the visible rows' primary documents; hidden
  done rows are summarized by one **N hidden** button that sets **Show done**,
  and no stage pill appears for a stage whose only rows are hidden. Rows render
  as a list with hairline dividers: the path is a muted line under the title and
  the stage chip sits in a right-hand column. A row's details trigger names its
  content (`Next step`, `N linked docs`, `Maintenance`, joined with ` · `) and
  its accessible name is `<hint> — <title> — <path>`. Inline roadmap bullets
  whose detail exceeds `ROADMAP_SCOPE_CLAMP` (420 characters) clamp behind a
  native **Show more** / **Show less** button with `aria-expanded`, plus an
  **Open in roadmap source** link to `<roadmap>#L<line>`; the expansion is
  page-local and keyed by roadmap path and line. `parked`, `excluded`, and empty `active` sections
  start collapsed with counts visible and
  auto-expand while filtering. Below the sections sits a collapsed **Not on
  roadmap** disclosure showing exact stage counts, stage-grouped off-roadmap
  documents when opened, and a **Switch to By stage** control.
- **By stage:** opens summary-first with all active stage groups collapsed when
  active (non-`done`) indexed documents exceed `SUMMARY_FIRST_THRESHOLD` (`40`),
  and opens with active groups expanded when `<= 40`.

Every stage chip (row, secondary-link, section pill, and By stage tile) has a
tooltip `<STAGE> — <role text>`, where `<STAGE>` is the saved stage name as
written:

| Role | Tooltip text |
| :--- | :--- |
| `open` | `<STAGE> — open (needs decisions)` |
| `ready` | `<STAGE> — ready (decided, ready to build)` |
| `built` | `<STAGE> — built (awaiting graduation)` |
| `evergreen` | `<STAGE> — evergreen (living reference, never retires)` |
| `done` | `<STAGE> — done (no longer a live proposal)` |
| stage with no configured role | `<STAGE> — no configured role` |
| no saved stage | `No saved stage` |

### Milestone context in Questions

In **Questions** (`PlanningPage`), *Needs you* groups routed questions under
their roadmap `##` headings in roadmap order when a roadmap board is available:

- Each milestone header displays the `##` heading, its `scope` line when
  present, and a live progress line (`N of M open questions remaining · J of K
  items need you`) computed from the applied snapshot plus in-session answered
  cards so answering advances the count without reflowing or removing cards (P5).
- Each header includes a **Focus section** toggle that sets or clears
  `section:"<heading>"` in the Filter box (shared with
  `vantage-check index --filter`; see
  [the planning index reference](planning-index.md)). When a `section:` filter
  is active, the filter bar shows the focused section and remaining count with a
  **Show full roadmap** clear control.

## Board census and stage roles

A planning document is one already admitted to `PlanningIndex`. Work neither
broadens discovery nor fetches full Markdown for a card. `deriveWorkBoard`
accounts for every indexed document exactly once across these groups:

- **Active role groups:** `open`, `ready`, then `built`. A role is the
  repository's mapping of a saved word, not a universal lifecycle sequence.
  `open` means still being decided, `ready` means decided and not built,
  `built` means built as a saved claim. These are the same roles as Questions.
- **Terminal/reference:** every `done`-role document, initially collapsed with
  its count. `done` means no longer a live proposal; it does not mean completed.
  The group retains each exact stage label and orders documents by path.
- **Needs classification:** missing stages and configured-but-unknown stages
  stay visible. Without a declared vocabulary, saved words appear under
  **Unmapped saved stages**, not as guessed roles or configuration errors.

Within each active role and the unmapped groups, exact stage names sort in
code-unit order, then repository-relative paths sort in the same order. Empty
active roles are omitted. Stage ordering never guesses that a repository's
`SKETCH` precedes its `DESIGN`.

Loading, index refusal, skipped files, unreadable candidates and failures are
visible. An empty index says only that no planning documents are currently
indexed; it is not a claim that the repository contains no work. Static exports
show index unavailability, not a substituted empty board.

## Cards, filtering and reader-applied updates

A tile's identity is its path. Its display title comes from a trimmed nonempty
frontmatter `title`, else the first H1 flattened to plain text, else the
filename. This shared scanner projection is presentation metadata, not question
title or identity, and the checker omits it from `index --format json` to preserve
that CLI document shape. The title-first link is paired with the repository-relative
path, so same-basename documents remain distinct. A compact tile shows stage,
question and conflict cues; its keyboard-accessible details disclosure is named
with both the title and path, so repeated titles remain distinct. Open details
flow within the tile, growing it in the page rather than floating over its
neighbors; every fact and handoff action remains in the same scrollable content
as its tile. A document whose `planning-actions` is `none` says so in its details,
in one line the closed tile does not show, so the tile keeps its height; the line
says it is not offered as ready to build, ready to graduate or to fold into the
ledger ([planning documents](../../userguide/guides/planning.md)).

Question links open Questions scoped to that document, preserving the existing
answer-and-copy flow. Known next-step question references link to the same
scoped view; other next steps stay plain saved text. Waiting dependencies link
to indexed target documents. No owner, assigned worker or completion fraction
is manufactured, and no title fetch is made for a card.

In **By stage**, active stages start expanded in responsive grids within one
page scroll when active (non-`done`) indexed documents are at most
`SUMMARY_FIRST_THRESHOLD` (`40`), and start collapsed (summary-first) when they
exceed `40`, with no progressive reveal cap or nested lane scroll. A reader can
collapse or expand each active group using the labeled chevron button on its
heading row, including missing and unmapped stages. Exact headings,
matching counts and stage-chip jump destinations remain reachable even
when a group is collapsed or has no filter matches. **Expand all active stages**
appears while any active group is collapsed; it does not open Terminal/reference.
Terminal/reference keeps its collapsed default, full count and access control.
These page-local choices are not persisted. The labeled Overview filter searches
title, path, stage and next step in both **By roadmap** and **By stage**;
it is local to the page and offers **Clear filter** when nothing matches. In
**By roadmap** it also reaches the roadmap bullets, checked ones included. A
nonempty filter in either view shows a status line saying it also searches
hidden rows: done items and checked bullets in **By roadmap**, collapsed stages
and Terminal/reference in **By stage**. The counts line reads
`D+B matching (D documents, B roadmap bullets) · M documents`, and the empty
state appears only when both D and B are zero. It
clears the filter without changing voluntary stage collapse.

`WorkPage` applies each new planning-index version for the current repository
as it arrives; there is no **Refresh saved index updates** button and no
waiting banner, and the counts line reads `N matching · M documents` (see the roadmap bullets
term above). Applying
keeps the filter, view, roadmap choice, collapsed and expanded stages and
sections, and the event-list expansion; the terminal and retained card detail
disclosures are kept too. Repository switches restore the initial page-local
layout. Questions keeps its manual refresh. A stage or section keeps its latest
explicit open or closed choice even when the default it overrode changes (the
summary-first layout, or a section's active status), until the reader changes it
again. The history computation follows the
applied index.

## Transition evidence

A **recent transition** means evidence that a document's saved stage changed,
or that an explicit stage claim disappeared with a deleted document. It is not
ordinary file recency and does not establish implementation success. The feed
uses a rolling window, captures one reference instant per computation, excludes
future evidence, and orders newest evidence first with path and source as
stable ties. Its exact window and display limits are in [Current values](#current-values).

### Current-stage document metadata

Optional top-level `stage-since` records when the **current saved stage** began,
not creation, modification, implementation or completion time. The shared
`scanPlanningDocument` projection carries normalized `stageSince` only when
both the stage and date are valid. Accepted date-only values are strict
`YYYY-MM-DD` real Gregorian dates, normalized to midnight UTC. RFC 3339
[timestamps](https://www.rfc-editor.org/rfc/rfc3339) require a timezone and are
normalized to their represented instant, including lowercase `t` and `z`.
Equivalent YAML and TOML date values normalize identically; unzoned local
TOML date-times and time-only values are not evidence instants. Malformed dates
must not become events through calendar rollover. TOML validation occurs before
accepting a parser-produced Date, so an impossible unquoted date cannot be
silently repaired into metadata evidence.

The event is labeled **Document metadata evidence: stage entered** and names
only the current stage; it fabricates no prior stage. Missing or malformed
metadata contributes no event and requires no legacy-document migration.
Metadata remains the primary current-stage evidence when present. A conflicting
Git stage is separate, explicitly labeled evidence and cannot replace the
board's saved current stage.

### Bounded local Git snapshots

After an applied board is available, `loadWorkHistory` makes one
repository-level batch request. Each applied index version can load a new
batch. There is no timer walking history and no per-card request.

`GitService.PlanningSnapshots` shells out to the Git CLI and returns bounded
historical Markdown source pairs. Go does not parse Markdown. The shared
TypeScript scanner determines planning eligibility and before/after stages in
`buildWorkHistory`. The service considers newest local commits first and
code-unit-sorted paths within a commit. Merges compare with the first parent.

A **verified root** has no parent in its raw commit object and is compared with
an absent prior file. An unavailable first parent, including a shallow
boundary, is not an empty tree. Unreadable source is not an empty file either;
an oversized document contributes only its leading frontmatter, which stage
detection reads, and is not reported as partial. The response carries `complete`, `partial` or `unavailable`, with
`commits_examined`, `truncated`, a reason when relevant, and source snapshots.
Bounds, shallow history and unreadable inputs remain disclosed even if usable
events were found. Partial history shows the compact status **Recent Git evidence
is limited**; unavailable history instead says **Recent Git evidence is
unavailable**. Both offer a native **Coverage details** disclosure, collapsed by
default, containing the full reason. Its explanation scopes the limit to automatic
transition evidence: saved stage counts are unaffected, and document metadata
evidence remains separately labeled when present. Complete coverage has no
warning disclosure.

The comparator retains the newest proven transition per eligible path in the
examined batch. Unchanged stages produce no event. The old side must prove a
planning document: a root/new-file snapshot alone does not fabricate a prior
planning stage. A deleted document with an old saved stage can produce
**stage → Deleted**, separately labeled as Git evidence. A rename or a new
reference is not inferred to be a successor, and deletion never means success.

Git events are dated by the commit that recorded them, not a save or
implementation time. Events link to an extant indexed document or file history;
Git events also offer **View file history**. They do not claim to open the exact
commit diff directly. No Git, a non-Git child, static mode, invalid API data or a
failed request stays unavailable. Partial evidence never says that nothing
happened; a complete inspected window with no qualifying event can say that
none was found there.

> [!WARNING]
> Do not reuse ordinary recents or an empty-on-error history response as stage
> evidence. Neither proves a stage change, and an unavailable parent must never
> be upgraded to a verified root. Bounds limit what was inspected, not what
> happened in the repository.

## Reachability and accessible handoffs

Overview and Questions share a fixed viewer-style header with sidebar access,
reciprocal navigation and active state, and each page's right-side tools. The
visible **Overview** / **Questions** selector supplies the page identity; the
full page heading remains an accessible `h1` without repeating the selector's
text. A repository breadcrumb is shown in multi-repository mode; in a
single-repository install the redundant `root` crumb and separator are omitted
to preserve room for header controls. At narrow widths, the repository name
moves into the existing labeled collapsed-folders control, preserving access to
the project identity and folder navigation. Repository routes select that
repository's index; a missing repository shows an unavailable message rather
than another repository's board. A projectless multi-repository route offers a
chooser.

The visible **Questions** label does not rename planning URLs, APIs, filter
syntax, agent links, CLI output or **`g p`**. Overview introduces no global
shortcut or new query language. Its filter is labeled; document and dependency
navigation uses ordinary links; details use the native keyboard-operable
`summary` disclosure. The **Terminal/reference** reveal control exposes
`aria-expanded`.

**Open document to comment** and **Copy change request** are handoffs through
existing navigation and clipboard conventions. A request is proposed document
maintenance, not a source edit or a saved stage change. The board changes only
when Markdown changes and the reader applies the updated index.

## Boundaries

Work is not a task manager, universal Kanban pipeline, progress tracker,
active-worker detector, event store or successor registry. It does not merge
roadmap priority, write roadmaps, expose drag/reorder, verify tests or infer
completion from a terminal stage. A future ordering proposal still cannot
change authoritative priority until the roadmap's Markdown changes.

## Where it lives

| Component | Package and greppable anchors |
| :--- | :--- |
| Shared metadata, title projection, roadmap sections and exhaustive grouping | `packages/vantage-md/src/planning` — `scanPlanningDocument`, `PlanningDocument`, `PlanningSection`, `deriveRoadmapBoard`, `deriveWorkBoard`, `filterWorkDocuments` |
| Applied snapshot, roadmap/stage views, handoffs and shared navigation | `frontend/src/pages` — `WorkPage` (`SUMMARY_FIRST_THRESHOLD`), `PlanningPage`; `frontend/src/components` — `PlanningViewsHeader`, `AppShell` |
| Routing, batch client and evidence comparison | `frontend/src/lib` — `workPath`, `loadWorkHistory`, `buildWorkHistory`, `PlanningSnapshots`, `WorkTransition` |
| Bounded read-only Git inspection | `internal/git` — `GitService.PlanningSnapshots`, `rawCommitParents`, `snapshotBlob` |
| Repository-scoped API and wire model | `internal/api` — `GitPlanningSnapshots`, `BuildPlanningSnapshots`; `internal/model` — `PlanningSnapshot`, `PlanningSnapshots` |

## Verification

The coverage presentation was checked against source commit `46ff3e10` plus the
local UI change. Focused `WorkPage` tests cover removal of the unconditional
banner, collapsed coverage details with full shallow-boundary and source-pair
reasons, unavailable Git distinct from partial coverage, and preserved saved
counts, metadata evidence and file-history links. The same suite retains its
classification, filtering, repository routing and reader-applied refresh checks.
Frontend lint and the solution-style TypeScript build passed.

A bounded source-Vite browser fixture exercised the actual history UI with one
saved planning document, a document-metadata event and a deleted-path Git event.
Desktop and phone captures show compact and expanded coverage details; keyboard
Enter opens the native disclosure, the full reason becomes visible, and neither
viewport has horizontal overflow. Screenshots are retained in
`.yolo/durable/overview-warning-review`. This checks presentation with controlled
API responses, not a live repository's history completeness or arbitrary board
scale. The temporary fixture source was removed after the run.

The source-Vite acceptance fixture was rerun against `e202cba4` plus the local
voluntary-disclosure change. All forty initial active tiles remain within the
desktop content viewport, with terminal items collapsed and card handoffs usable
on desktop and phone. A permanent large-inventory fixture matches the supplied
capture's group counts, preserves all document access after voluntary collapse,
and checks stage jumps, last-document reachability, keyboard reveal/restore and
phone overflow. Its unmapped CURRENT group is a test classification, not a claim
about the supplied repository's configuration. Screenshots are retained in
`.yolo/durable/overview-stage-review`; exact viewport inputs are in
[Current values](#current-values). Assistive-technology observation remains
outstanding.

The latest clean-tree `just done` landing gate passed on 2026-10-15, after the
voluntary-disclosure implementation commit. It completed Go tests, 27
`vantage-check` test files (1,234 passed, 1 skipped), and 143 frontend test
files (5,016 passed), along with formatting, lint, type, and repository checks.
The documentation check reported nine warnings in 57 files: eight
`planning/unrouted` notices for other open questions and one existing
`planning/question-length` notice. There were no gate failures; the landing
report records this run.


## Current values

Base limits were reconciled at `fdb27df7` on 2026-10-14; the backend caps were
rechecked at `46ff3e10` on 2026-10-15 and are unchanged. This table isolates
tunable limits and operational paths from the mechanisms above.

| Value | Setting | Defined in |
| :--- | :--- | :--- |
| Overview route | `/.vantage/work`, `/.vantage/work/<encoded-repo>` | `workPath`, `workRepoFromPath` in `frontend/src/lib` |
| Questions route and shortcut, unchanged | `/.vantage/planning`, repository-scoped variant; `g p` | `planningPath` in `frontend/src/lib`, keyboard shortcut registration |
| Snapshot endpoint | `GET /api/git/planning-snapshots`; multi-repo `GET /api/r/<encoded-repo>/git/planning-snapshots` | `Routes`, `GitPlanningSnapshots` in `internal/api` |
| Commit / source-pair caps | 200 Markdown commits in the 168-hour window / 200 old-new file pairs; the 16 KiB git-output safety bound is disclosed separately and keeps only complete records | `planningCommitLimit`, `planningPairLimit`, `planningHistoryWindow` in `internal/git` |
| Blob / returned source-text caps | 64 KiB per blob; an oversized document keeps only its leading frontmatter (or its first 64 KiB) / 2 MiB total source text | `planningBlobLimit`, `planningTextLimit` in `internal/git` |
| Changed-path output cap | 2 MiB per inspected commit | `planningPathLimit` in `internal/git` |
| Overview default mode and summary-first threshold | **By roadmap** when the chosen roadmap has linked sections; **By stage** opens active stages collapsed when active (non-`done`) documents exceed `SUMMARY_FIRST_THRESHOLD = 40` and expanded at `<= 40`; terminal/reference always starts collapsed with a count | `WorkPage`, `SUMMARY_FIRST_THRESHOLD` in `frontend/src/pages/WorkPage.tsx` |
| Overview local filter fields | Display title, path, stage and next step; separate from Questions' filter grammar | `filterWorkDocuments` in `packages/vantage-md/src/planning/work.ts` |
| Viewport acceptance | 40 active documents across four configured stages at 1440×900 with sidebar collapsed (bounds 160.5–844.5 inside content bounds 56–900); 2 terminal documents remain collapsed but counted/accessed; 375×812 has no horizontal overflow, opened detail bounds/actions fit, and native disclosure is keyboard-operable | `frontend/e2e/work_shell.spec.ts` |
| Coverage presentation observation | Desktop 1440×900 and phone 375×812; compact and keyboard-expanded details, metadata and Git links retained, no horizontal overflow | Bounded source-Vite browser fixture; screenshots in `.yolo/durable/overview-warning-review` |
| Initial events | 5; Show more reveals remaining bounded candidates | `INITIAL_EVENTS` in `WorkPage` |
| Evidence window | Inclusive `[now - 168 hours, now]` | `buildWorkHistory` in `frontend/src/lib` |

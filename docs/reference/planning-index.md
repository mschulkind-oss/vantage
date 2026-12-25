---
title: "The planning index — planning facts written once, and shown wherever they are linked"
status: accepted
stage: CURRENT
verified: 2026-12-16
verified_commit: 103f23c6
covers:
  - packages/vantage-md/src/planning/
  - internal/planning/
  - internal/api/planning_handlers.go
  - internal/api/planning_server_id.go
  - internal/repoconfig/repoconfig.go
  - internal/repoconfig/testdata/
  - frontend/src/planningScan/
  - frontend/src/stores/usePlanningStore.ts
  - frontend/src/pages/PlanningPage.tsx
  - frontend/src/pages/PlanningMotionPage.tsx
  - frontend/src/pages/ViewerPage.tsx
  - frontend/src/components/AppShell.tsx
  - frontend/src/components/MarkdownViewer.tsx
  - frontend/src/components/Planning*
  - frontend/src/components/ReferencedBy.tsx
  - frontend/src/components/KeyboardShortcuts.tsx
  - frontend/src/hooks/usePlanning*
  - frontend/src/hooks/useFirstPaintHold.ts
  - frontend/src/hooks/useKeyboardShortcuts.ts
  - frontend/src/hooks/useShellPage.ts
  - frontend/src/lib/planning*
  - frontend/src/lib/copyCardForCollapse.ts
  - frontend/src/lib/forcedMotion.ts
  - frontend/src/lib/headerFit.ts
  - frontend/src/lib/preferences.ts
  - frontend/src/lib/warmMarkdown.ts
  - frontend/perf/planning/
  - packages/vantage-check/src/cli.ts
  - packages/vantage-check/src/help.ts
  - packages/vantage-check/src/commands/index.ts
  - packages/vantage-check/src/rules/planning.ts
  - packages/vantage-check/src/rules/questionLength.ts
  - packages/vantage-check/src/rules/questionCandidate.ts
  - packages/vantage-check/src/rules/registry.ts
  - packages/vantage-check/src/core/candidates.ts
  - packages/vantage-check/src/core/config.ts
  - packages/vantage-check/src/core/projectRoot.ts
  - packages/vantage-check/src/core/target.ts
tags:
  [
    planning,
    roadmap,
    viewer,
    worker,
    vantage-check,
    vantage-md,
    config,
    filter,
    search,
  ]
summary: "Vantage reads a repository's planning documents as a set — frontmatter, open questions, and the links between them — and shows each fact beside every link to it, on a planning page, in Referenced by and the file tree, and to agents through vantage-check. The index is built in a Web Worker from a stream that sends only the files whose content changed, and nothing on the way to a paint grows with the repository. A planning filter, one line of text that the page's Filter box, its filter= parameter and vantage-check index --filter read with one parser, narrows the page as the reader types and hands a human the page an agent filtered. It never writes a document."
---

# The planning index — planning facts written once, and shown wherever they are linked

**Status:** Verified 2026-12-16 against `103f23c6` ([§18](#18-scale-targets-and-what-has-been-measured) scale-fixture targets
and [§12.3](#123-the-hold) hold; earlier sections verified 2026-10-09 against `cf28344a`), as the
rest of this line says, part by part. The planning filter's design
graduated into this document from `b759024`: the filter's principles, terms and
sections ([§1.4](#14-principles-of-the-planning-filter),
[§6.11](#611-the-planning-filter) to [§6.19](#619-across-releases),
[§13.4](#134-vantage-check-index---filter) and
[§13.5](#135-handing-the-human-a-filtered-page)), and every passage the filter
changed elsewhere, were written from that commit's code. The fixes of `b5a0860`,
the commit after it, were written in as this document landed: a `**` that is a
whole folder name matching zero or more folders, a `path:` matcher that never
backtracks ([§6.13](#613-path-patterns)), and a key that leaves a held text's
canonical text as it was keeping its page on screen
([§6.16](#616-typing-and-the-url)). Those passages, the filter's rows of
[Current values](#current-values), and the code comments and test titles that
cite them were then checked against `09a0914`'s code, whose perimeter differs
from `b759024`'s only by `b5a0860` and by comments. _Nothing matches_, what a
filter that keeps no entry shows and prints (`fdc6f06`, `4d18878`), and the
caution for a `target` before 0.8 (`3fbfaa4`) were then written in from
`3fbfaa4`'s code ([§6.18](#618-the-filters-counts-the-notice-and-nothing-matches)), whose
perimeter differs from `09a0914`'s only by those three commits. The rest was
verified on 2026-09-30 against `0a872d9`, the commit that added this document,
and amended since by each commit that changed what it describes, in that commit.
Of the perimeter's other commits since, `06e8797`, `ffb1676`, `6b62ed1`, `db5c01f` and
`519cd66` were read against it at graduation and change none of its claims; the
amendments were not read again.
The planning page as a to-do list graduated into this document on 2026-10-09 from
its design, whose text is in git, written from `9a27a9fa`'s code: its sections and groups
([§6.2](#62-sections-top-to-bottom)), the frame and header
([§6.3](#63-the-frame-and-the-header)), _Needs you_, layouts and Refresh, in
place of pages ([§6.4](#64-needs-you-as-a-to-do-list)), Copy answers +
maintenance ([§6.7](#67-answering-and-copy-answers)), the picker's place
([§6.8](#68-several-roadmaps-on-the-page)), _On this page_
([§6.9](#69-the-planning-outline)), the filter line's counts
([§6.17](#617-the-filter-line), [§6.18](#618-the-filters-counts-the-notice-and-nothing-matches)),
[§12](#12-late-data-never-moves-painted-content)'s late data, and the `OQ-TD` rows of [Why it's this way](#why-its-this-way).
Those passages were then checked again against `cf28344a`'s code, when the design and
its plan were retired: `323e9be7`'s fixes were written in (the reader's own rows,
the panel's focus, a clear inside the idle pause, the copy button greyed out while
quotes load), with the folded groups' _Done_ rows, the non-goals and limits that pages
had left stale, and the page-size runs of [§18](#18-scale-targets-and-what-has-been-measured).
The design's comment autosave is in [`comment-autosave.md`](comment-autosave.md).
Of the perimeter's other commits since `3fbfaa4`, those that changed what this
document describes amended it themselves, and `80ec9eb7` and `191dbdfe` change none
of its claims.
**MEASURED at scale on 2026-12-15**, against `c1e7ccc4`'s code with
load-independent Chromium thread CPU time and deterministic work counters
([§18](#18-scale-targets-and-what-has-been-measured), retiring the `< 4`
load-average gate): the fixed-size scale fixture meets D1, D2, D3 (cold, revisit,
and warm CPU-time slopes `-0.10 / 0.34 / -0.11` ms/doc), D4, D5, D6 (`0`
planning CPU long tasks `tdur >= 50 ms` across 80 alternating 45/60 runs and
the 15–60 sweep), D7, D9 (MiB), D10, and T4; the hold stays (`0` of `60` warm
loads had all data in hand).
**MEASURED for the planning filter's typing targets at `--page-size 50` on
2026-12-16**, after the `pm4` typing fixes over `1ab988f3`: T1–T4 are all met
at both 15 and 60 documents (at 60 documents: T1 `p95 16` ms, `max 16` ms, `0`
over `50` ms; T2 `p95 93.8` ms, `0` superseded, `committed` `p95 57.4` ms; T3
`0` typing and `0` burst CPU long tasks `tdur >= 50 ms`; T4 `cls 0`), with
`682.0` ms `TaskDuration` (`274.2` ms `ScriptDuration`) and `53,531` DOM nodes
over the typing window — recorded in
[§18](#18-scale-targets-and-what-has-been-measured), closing the remaining
scale-fixture misses.
UNMEASURED: what a 0.8.x viewer does with a planning link, which is read from
its code and not run; and the filter line with assistive technology and with an
input method composing.

The **planning index** is Vantage's model of a repository's planning documents:
their frontmatter, their open questions and the links between them. It is
rebuilt from the files on every page load, and every surface that shows planning
state is a view of it: a badge after each link to a planning document or
question, a planning page that lists what needs a ruling, a _Referenced by_ line
on each planning document, a badge in the file tree, and `vantage-check index`
for agents. A roadmap holds only the order and the reason for it; everything else
it would have copied is shown beside its links.

The **Work** screen is a second view of that same current index: it shows every
indexed document grouped by its exact saved stage and configured role, while
this planning page remains the question-focused Questions view. Its authority,
board census, transition provenance and limits are described in
[the Work overview](work-overview.md). Work adds no authoritative planning
store and does not alter planning routes, filters or CLI output. Its
separate transition feed compares bounded local Git snapshots with the shared
TypeScript planning scanner and retains source provenance and partial status.

A **planning filter** narrows the planning page to the entries it keeps: one line
of text, such as `generator path:docs/design is:open`, that the page's Filter box,
its `filter=` URL parameter and `vantage-check index --filter` read with one
parser ([§6.11](#611-the-planning-filter)). The page applies it as the reader
types, and the checker prints a link to the filtered page, which the human pastes
into the Filter box. So an agent hands a human exactly the questions one piece of
work needs answered, and the filter is never anything but its text.

The index is assembled on the main thread from facts only. The Markdown is
parsed in a dedicated Web Worker, fed by a stream from the Go server that sends a
file's text only when the browser does not already hold a scan of that exact
content, and each file's scan result is kept in IndexedDB under its content hash.
Vantage never writes into a document.

| Component                                                                                                                                                       | Lives in                                                                                                                                                                                                                                                          |
| :-------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The scan, the index model, badges, routing and sections, the section guide and agent requests, card blocks, the `[planning]` resolution and the pattern matcher | `packages/vantage-md/src/planning/` (`scanPlanningDocument`, `PlanningIndex`, `derivePlanningSections`, `PLANNING_SECTION_GUIDE`, `planningAgentRequest`, `badgeFor`, `PlanningConfig`, `compileIgnorePatterns`)                                                  |
| Candidates, the stream, the single-path mode, reads and the content hash                                                                                        | `internal/planning` (`Matcher`, `Stream`, `Lookup`)                                                                                                                                                                                                               |
| The four HTTP endpoints                                                                                                                                         | `internal/api` (`PlanningStream`, `PlanningSources`, `PlanningReviews`, `PlanningServerID`)                                                                                                                                                                       |
| `[planning]` as the server reads it, and the roadmap test                                                                                                       | `internal/repoconfig` (`PlanningSettings`, `Planning.IsRoadmap`)                                                                                                                                                                                                  |
| The scan worker, its helpers, the scanner client and the scan cache                                                                                             | `frontend/src/planningScan/` (`scannerCore`, `ScannerClient`, `ScanCache`, `ScanStore`, `planningLimits`)                                                                                                                                                         |
| The index as the viewer holds it                                                                                                                                | `frontend/src/stores/usePlanningStore.ts` (`usePlanningStore`, `PlanningLoad`)                                                                                                                                                                                    |
| The planning page (visible label: Questions)                                                                                                                    | `frontend/src/pages/PlanningPage.tsx`, `frontend/src/lib/planningPages.ts`, `frontend/src/hooks/usePlanningPageInputs.ts`                                                                                                                                         |
| The Work overview grouping and stage classification                                                                                                             | `packages/vantage-md/src/planning/work.ts`, `frontend/src/pages/WorkPage.tsx`                                                                                                                                                                                     |
| Bounded Git snapshots and the transition feed                                                                                                                   | `internal/git/snapshots.go`, `internal/api/git_handlers.go`, `frontend/src/lib/workTransitions.ts`, `frontend/src/lib/workHistory.ts`                                                                                                                             |
| Link badges, Referenced by, the tree badge                                                                                                                      | `frontend/src/hooks/usePlanningLinkBadges.ts`, `frontend/src/components/ReferencedBy.tsx`, `frontend/src/components/PlanningTreeBadge.tsx`                                                                                                                        |
| The planning filter: its grammar, matching, canonical text, the filtered sections, the link and the paste reader; its limits; the notice's words                | `packages/vantage-md/src/planning/filter.ts` (`parsePlanningFilter`, `filterKeepsQuestion`, `filterKeepsDocument`, `applyPlanningFilter`, `planningLink`, `documentFilter`, `readPastedPlanningLink`), `filterLimits.ts`, and `PLANNING_NOTICES` in `sections.ts` |
| The filter on the page: the filter line, the applied filter and its writes, the filter caches                                                                   | `frontend/src/components/PlanningFilterLine.tsx`, `frontend/src/pages/PlanningPage.tsx`, `frontend/src/lib/planningPages.ts` (`filteredSectionsOf`, `withFilter`, `planningQuery`)                                                                                |
| The CLI and the planning rules                                                                                                                                  | `packages/vantage-check/src/commands/index.ts`, `packages/vantage-check/src/rules/planning.ts`; `--filter`'s parsing and help in `cli.ts` and `help.ts`                                                                                                           |

**Reads with:** [`repo-config.md`](repo-config.md) (the `.vantage.toml`
file both readers share), [`inline-markup.md`](inline-markup.md) (the `question`
directive this index counts, with `oq`, the deprecated name it replaces, and the
one-click answer it reuses),
[`technical_spec.md`](../design/technical_spec.md) (where the planning routes and
the scan worker sit in the whole system),
[`checker-version-skew.md`](checker-version-skew.md) (P0, which governs
what the planning filter reads from files and what the checker's JSON promises
scripts), [`agent-cli.md`](agent-cli.md#11-principles) (its P1, which is why the
checker's link to a filtered page is root-relative), and
[the brainstorm](../brainstorm/planning-index.md) (the ideas this was chosen from,
and the ones still parked). For readers rather than maintainers:
[Planning Documents](../../userguide/guides/planning.md), whose
[Filtering the page](../../userguide/guides/planning.md#filtering-the-page) teaches
the filter.

---

## 1. What it is for, and the rules it keeps

A roadmap goes stale because it copies each design document's state. If every
planning fact has exactly one home and every other mention of it is a plain
link, Vantage can show the current value beside the link, and the roadmap
shrinks to the one thing only a person can write: the order.

### 1.1 Principles

Numbered because code comments and sibling documents cite them.

- **P1. One home per fact.** A _derived_ fact (computable from the tree) is
  computed wherever it is shown. A _judged_ fact (someone has to decide it) is
  written once, and everything else links to it. Both terms were coined in
  [the brainstorm](../brainstorm/planning-index.md).
- **P2. Decorate and index; never generate.** Vantage may add a badge next to
  what an author wrote, and may build pages that are not documents. It never
  writes into a document, never transcludes one document into another, and has
  no template language.
- **P3. Only markup with a fixed meaning.** That means frontmatter keys, the
  question directives `question` and `oq`, and Markdown links. Prose conventions, such as the `**Status:**`
  line, and a roadmap's tables are never parsed. A Decision Ledger's or Decision
  Log's columns are read only for the hover preview (`ledgerEntries`,
  [§3.2](#32-what-a-document-contributes)), never for a badge or a section.
- **P4. One parser.** The planning scan lives in `vantage-md` and is shared by
  the viewer and `vantage-check`. It is internal to that package: both consume
  it from source, as they already consume the rest of the package, and it is not
  exported from the published entry point. The one public addition is an
  optional `linkIds` prop on `FrontmatterDisplay`, the component that draws a
  document's header, so that `next` can link its ids
  ([§3.4](#34-the-header-of-record-stage-next-depends-on)). The Go server serves
  files and reads TOML; it never parses Markdown ([`AGENTS.md`](../../AGENTS.md)).
- **P5. A roadmap owns priority, and nothing another document owns.** Its order
  and its one-clause reasons are the only judged facts it holds about a planning
  document. A repository may keep several roadmaps ([§4](#4-roadmaps-and-routing));
  each owns the order of what it links, and none is merged into another's. Prose
  kept beneath an entry holds only facts with no other home, such as an upstream
  blocker's unblock condition.
- **P6. Conventions plug in through `.vantage.toml`.** Nothing specific to one
  set of planning conventions is hard-coded. A repository that declares no
  stages still gets every surface that needs only directives and links.
- **P7. Agents see what the human sees.** Each surface has a `vantage-check`
  equivalent that is computed from the same scan.

> [!WARNING]
> **Do not answer staleness by generating a table into the roadmap**, or by a
> directive that renders a live table inside a document. Either writes into a
> document (P2), the second is a template language by another name and invisible
> on GitHub, and a badge beside each link already shows the same facts.

### 1.2 Principles at scale

The rules that keep `g p` and the index cheap on a repository of a thousand
planning documents, numbered for the same reason.

- **S1. A paint waits only on work bounded by what it shows.** No work on the way
  to a paint grows with the number of documents, apart from deriving the
  sections, which is a single cheap pass over facts.
- **S2. The main thread never holds the corpus's text.** It holds facts about
  planning documents and the Markdown of the cards on screen, and nothing else
  from the files.
- **S3. Only what changed crosses the wire.** A file whose content hash the
  browser already knows is answered with its hash, not its text.
- **S4. One parser, in TypeScript** (P4). The scan is vantage-md's, run inside a
  worker. The Go server lists, reads, hashes and streams bytes. It never parses
  Markdown.
- **S5. Late data never moves painted content** (the user's rule, 2026-09-29).
  What arrives after a paint goes into space reserved for it, room left over, or
  the next render the reader causes ([§12](#12-late-data-never-moves-painted-content)).
- **S6. The file name wins** (the user's ruling, 2026-09-28). No late item
  narrows a file name, in the header, the tree or a card.

### 1.3 Invariants

What a maintainer breaks by accident. Each is held by a test or by the shape of
the code, and each is the first thing to check when changing the area it names.

- **No partial index is ever shown.** A build either reaches the stream's `end`
  line and replaces the index in one step, or fails; a repository past
  `max-candidates` gets a visible refusal, never a smaller index. A partial index
  would quietly under-report questions.
- **The index and the contents column agree on every question and its state**,
  with one named exception, a directive inside a raw HTML block
  ([§3.3](#33-questions)). The index reads from source and the column from the
  rendered page, so `frontend/src/lib/planningAgreement.test.tsx` renders every
  document in `docs/` through the app's viewer and holds the two equal.
- **The server and the planning module apply one roadmap test and one candidate
  matcher.** `internal/repoconfig/testdata/` holds the shared fixtures
  (`planning-patterns.json`, `planning-config.json`, `planning-roadmaps.json`,
  `planning-candidates.json`, `version-skew-config.json`) that both readers' suites
  run, and
  `internal/planning/testdata/stream-lines.ndjson` holds the stream's line shapes
  to one spelling on both ends.
- **A badge is never part of the text a review anchor hashes**
  ([§5.3](#53-how-a-badge-behaves)), so a count that changes cannot move a comment.
- **The planning store owns ordering; the scan worker owns the scan cache.** The
  worker answers every request and decides nothing about which answer wins
  ([§8.3](#83-staying-fresh-change-pushes-reconnects-and-ordering)); only the
  worker writes the cache ([§11](#11-the-scan-cache)), or the inline client when
  it runs in the worker's place ([§10.6](#106-the-inline-client)), and never the
  planning store or the page.
- **No roadmap is ever answered `same` or kept in the scan cache**, so whether a
  file is a roadmap is never part of a cache key ([§9.1](#91-the-stream)).
- **Nothing the page shows is stored by the page.** No snooze, no assignment, no
  read state; comments live in the review store Vantage already has. The one
  thing remembered is the roadmap a reader picked ([§6.8](#68-several-roadmaps-on-the-page)).
- **The page and `vantage-check` derive from the same functions** (P7), so the
  page, `index` and the planning rules cannot disagree.
- **Two layouts of one index with the same roadmap, filter and page size show the
  same entries.** The applied filter's canonical text is part of every identity a page
  has: the cache of derived sections, the layout, the page-inputs key, the
  prefetches and the frame's own sections ([§6.16](#616-typing-and-the-url)). Miss
  one and two filters share a set.
- **A filter never reaches the index** (F2): it narrows sections derived from the
  whole index, and nothing in the scan worker, the scan cache or the index knows
  it exists ([§6.11](#611-the-planning-filter)).
- **The page and the checker read a filter alike within one release.** Both suites
  load one fixture of forms, `packages/vantage-md/src/planning/filterForms.json`,
  and the page's parity test holds what a filtered page's Copy agent request copies
  byte-equal to `vantage-check index --request --filter` for every understood text
  in it ([§6.19](#619-across-releases)).

### 1.4 Principles of the planning filter

The rules the [planning filter](#611-the-planning-filter) keeps, numbered F1 to F7
because code comments and tests cite them. They apply P1 to P7, and the
version-skew reference's [P0](checker-version-skew.md#1-principles),
to a filter. The planning-filter design coined them on 2026-10-05; its text is in
git.

- **F1. One text, three readers.** The planning page's Filter box, its `filter`
  URL parameter and `vantage-check index --filter` read one string through one
  parser in `packages/vantage-md/src/planning/` (P4, P7). The page reads and writes
  the parameter only in `frontend/src/lib/planningPages.ts`, beside `roadmap=`, and
  the parameter's name and the link the checker prints come from the planning
  module. So a link an agent prints is a filter the human could have typed, and the
  filter has no state anywhere but its text.
- **F2. Filter after derivation, and only remove.** A filter applies to the
  sections derived from the **whole** index and keeps their order. It never reaches
  into the index, the scan worker or the scan cache, so _Blocked_ and routing still
  see what it hides. An exclusion removes entries too; nothing in the language adds
  one.
- **F3. Malformed text applies nothing.** A text holding a term the language cannot
  read ([§6.14](#614-what-is-not-understood-and-canonical-text)) is not applied at
  all. Opened from a URL, or entered with Enter, the page shows every entry and
  names the term, and the checker exits `2`. While the reader types, the page keeps
  what it shows ([§6.16](#616-typing-and-the-url)). Dropping the unreadable term
  instead would hide entries the reader asked for, because terms of one key are
  OR'd: dropping `path:"b` from `path:a path:"b` leaves `path:a`.
- **F4. The filter's only state is its text.** Nothing is stored. Every control
  that changes the filter writes text into the box, the URL follows the box within
  the idle pause, and the URL outranks anything remembered. The roadmap the page
  shows is its own choice ([§6.8](#68-several-roadmaps-on-the-page)), and no part of
  the filter.
- **F5. The page and the checker agree on what a text means, and the checker is
  stricter.** They agree within one release, because they share the module and its
  fixture ([§6.19](#619-across-releases)). Where the page falls back and says why,
  the checker exits `2`, as `--roadmap` does: a not-understood filter shows every
  entry, and an unmatched term keeps nothing
  ([§13.4](#134-vantage-check-index---filter)).
- **F6. No address is guessed or kept.** The checker never contacts a server, and
  nothing stores the address the human opens Vantage at. Its link is always
  root-relative, and the page's Filter box applies it when it is pasted in
  ([§13.5](#135-handing-the-human-a-filtered-page)).
- **F7. Typing never waits on the results.** The box shows a keystroke at once. The
  results follow, swapped in whole, within the typing targets of
  [§18](#18-scale-targets-and-what-has-been-measured), and the newest text always
  wins. A text that keeps no entry at all waits for the idle pause instead, so the
  page does not empty under a half-typed word while the keys keep coming. The pause
  is 300 ms, and a gap that long between two keys is a pause too: the page then
  says _Nothing matches_ in place of its sections, and goes on saying it until a
  key types a text that keeps an entry ([§6.16](#616-typing-and-the-url),
  [§6.18](#618-the-filters-counts-the-notice-and-nothing-matches)).

---

## 2. Terms

Every term below is Vantage's own unless it links elsewhere. Most were coined by
the three designs this document replaced: the planning-index design (2026-09-28
to 2026-09-30), its amendment for large repositories (2026-09-29), and the
planning-filter design (2026-10-05 to 2026-10-06), whose terms close the table.
Their text is in git; this is now where the terms are defined.

| Term                        | Means                                                                                                                                                                                                                                                                                                                             | Is not                                                                                                                                                                          | Origin                                                                                                                                     |
| :-------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------- |
| **Planning index**          | The model of a repository's planning documents that every planning surface reads ([§3](#3-the-planning-index-what-it-reads-and-holds))                                                                                                                                                                                            | a stored database; it is assembled anew on each page load                                                                                                                       | the brainstorm, 2026-09-25                                                                                                                 |
| **Candidate**               | A Markdown file the server lists that `[planning]` includes ([§3.1](#31-candidates-and-planning-documents))                                                                                                                                                                                                                       | every file in the tree                                                                                                                                                          | the planning-index design                                                                                                                  |
| **Planning document**       | A candidate with a `status` or `stage` key, or a question directive, or that is a roadmap                                                                                                                                                                                                                                         | any Markdown file                                                                                                                                                               | the planning-index design                                                                                                                  |
| **Question directive**      | A `question` directive, on a question in any state, or an `oq`, the deprecated name it replaces ([§3.3](#33-questions))                                                                                                                                                                                                           | the prose convention around it                                                                                                                                                  | [`checker-version-skew.md` OQ-VS4](checker-version-skew.md#why-its-this-way), 2026-09-30, and the user's review of it, 2026-10-01 |
| **Question**                | A question directive on a block that could host the one-click button, identified by document path and id ([§3.3](#33-questions))                                                                                                                                                                                                  | a prose question with no directive                                                                                                                                              | the planning-index design                                                                                                                  |
| **Live** (question)         | Every question the index holds, whatever its state; compaction, which deletes the directive, is what ends it                                                                                                                                                                                                                      | _open_, which is one state of a live question                                                                                                                                   | the planning-index design                                                                                                                  |
| **Stage role**              | What a stage word means to the planning page: `open`, `ready`, `built` or `done` ([§3.4](#34-the-header-of-record-stage-next-depends-on))                                                                                                                                                                                         | the stage word itself, which is the repository's own                                                                                                                            | the planning-index design                                                                                                                  |
| **Roadmap**                 | A planning document whose links set an order ([§4.1](#41-which-files-are-roadmaps))                                                                                                                                                                                                                                               | the only roadmap: a repository may have several                                                                                                                                 | the planning-index design                                                                                                                  |
| **Roadmap test**            | The test on a path alone that says whether it is a roadmap: listed in `roadmap`, or, with none listed, named `roadmap.md`                                                                                                                                                                                                         | candidacy, which is decided separately                                                                                                                                          | the implementation plan for several roadmaps                                                                                               |
| **Roadmap order**           | Fewer path segments first, then path order ([§4.2](#42-roadmap-order-state-and-the-default))                                                                                                                                                                                                                                      | the order a configured list was written in                                                                                                                                      | the planning-index design                                                                                                                  |
| **Roadmap state**           | Whether a roadmap routes, and why not when it does not: `routes`, `done`, `skipped`, `unreadable`, `missing`                                                                                                                                                                                                                      | a document's status                                                                                                                                                             | the planning-index design                                                                                                                  |
| **Default roadmap**         | The first roadmap in roadmap order that routes                                                                                                                                                                                                                                                                                    | the first entry of a configured list                                                                                                                                            | the planning-index design                                                                                                                  |
| **Routed** (question)       | One some roadmap links, directly or through its document ([§4.3](#43-routing))                                                                                                                                                                                                                                                    | _on the page_: an unrouted question is listed too                                                                                                                               | the planning-index design                                                                                                                  |
| **Chosen roadmap**          | The one roadmap _Needs you_ follows: the reader's pick, `--roadmap`, or the default                                                                                                                                                                                                                                               | a merge of every roadmap                                                                                                                                                        | the planning-index design                                                                                                                  |
| **Section guide**           | Each section's title, the one line that explains it, and its actor, kept once in `packages/vantage-md/src/planning/guide.ts` ([§6.2](#62-sections-top-to-bottom))                                                                                                                                                                 | the section ids, which never change                                                                                                                                             | the section retitling, 2026-10-01                                                                                                          |
| **Actor** (of a section)    | Who acts next on its entries: `you`, the reader; `agent`, an agent given its request; or `nobody`                                                                                                                                                                                                                                 | who wrote the documents                                                                                                                                                         | the section retitling, 2026-10-01                                                                                                          |
| **Agent section**           | A section whose actor is `agent`: _Not on a roadmap_, _Ready to build_, _Ready to graduate_ and _Stage conflict_                                                                                                                                                                                                                  | the only sections an agent reads: `index` prints every one                                                                                                                      | the section retitling, 2026-10-01                                                                                                          |
| **Agent request**           | The self-contained instruction, for every entry of one or more agent sections or of `compact`'s ✅ questions, that the page copies and `vantage-check index --request` prints ([§6.2](#62-sections-top-to-bottom))                                                                                                                | a stored prompt: it is generated from the index each time it is asked for                                                                                                       | the section retitling, 2026-10-01                                                                                                          |
| **Roadmap line**            | The line holding the roadmap picker, shown only when two or more roadmaps route: on _Needs you_'s heading line, or at the outline's head ([§6.8](#68-several-roadmaps-on-the-page))                                                                                                                                               | the roadmap notice, which says why none routes                                                                                                                                  | the planning-index design                                                                                                                  |
| **Group** (folded)          | _Blocked_ or _Maintenance_ on the planning page: a heading line with its count, closed until opened, listing one row per item ([§6.2](#62-sections-top-to-bottom))                                                                                                                                                                | a section of the index, which _Maintenance_ holds several of                                                                                                                    | the to-do list design, 2026-10-08                                                                                                          |
| **Kind** (of _Maintenance_) | One sub-list of _Maintenance_: an agent section, _To fold into the ledger_ (`compact`), _Duplicate or stray id_ (`fix-ids`), _Too large_ or _Unreadable_ ([§6.2](#62-sections-top-to-bottom))                                                                                                                                                                          | a question's state                                                                                                                                                              | the to-do list design                                                                                                                      |
| **Item**                    | One question or one document row the page lists, counted once even where two groups list it: what the filter line's _N match · M hidden_ counts ([§6.18](#618-the-filters-counts-the-notice-and-nothing-matches))                                                                                                                 | an entry, which a document in two sections is twice                                                                                                                             | the to-do list design, 2026-10-08                                                                                                          |
| **Layout**                  | The page's arrangement of items: which it lists, in what order, as rows or cards. Only the reader's own actions make one ([§6.4](#64-needs-you-as-a-to-do-list))                                                                                                                                                                  | the data in hand, which late data changes                                                                                                                                       | the to-do list design, 2026-10-08                                                                                                          |
| **Answered row**            | A question answered by a comment, drawn as one line in _Needs you_ with its chip and Show ([§6.4](#64-needs-you-as-a-to-do-list))                                                                                                                                                                                                 | a ✅ question, which _Maintenance_ lists                                                                                                                                        | the to-do list design, 2026-10-08                                                                                                          |
| **Page size**               | How many questions that need you _Needs you_ shows as full cards: 10, 20, 30 or 50, remembered per browser ([§6.4](#64-needs-you-as-a-to-do-list))                                                                                                                                                                                | a page of a section, which no longer exists                                                                                                                                     | the to-do list design, 2026-10-08                                                                                                          |
| **Updates slot**            | The header's _Update · N_, counting the late changes a new layout would apply ([§6.4](#64-needs-you-as-a-to-do-list))                                                                                                                                                                                                    | a notification: nothing applies the updates but the reader                                                                                                                      | the to-do list design, 2026-10-08                                                                                                          |
| **App shell**               | The frame the viewer draws around a document — sidebar, pickers, dialogs, shortcuts — which the planning page is drawn in too ([§6.1](#61-the-url-the-route-and-the-app-shell))                                                                                                                                                   | the header alone                                                                                                                                                                | the planning-index design                                                                                                                  |
| **Planning outline**        | What the contents column shows on the planning page, titled _On this page_, in place of a document's table of contents ([§6.9](#69-the-planning-outline))                                                                                                                                                                         | a list of every section's documents, which it was until 2026-10-09                                                                                                              | the planning-index design                                                                                                                  |
| **Project root**            | The nearest ancestor of a directory holding `.git` or `.vantage.toml` ([§13.1](#131-the-project-root))                                                                                                                                                                                                                            | the directory a `--config` file sits in                                                                                                                                         | the planning-index design                                                                                                                  |
| **Unit** (of a question)    | The blocks a question is: its list item; or, outside a list, its host block and the blocks after it up to the next heading, rule or question ([§3.3](#33-questions))                                                                                                                                                              | the card block, which can hold several units                                                                                                                                    | the first implementation plan; outside a list, amended 2026-10-01                                                                          |
| **Single-path mode**        | The planning endpoint answering for one `?path=` ([§9.2](#92-one-path-the-single-path-mode))                                                                                                                                                                                                                                      | the content endpoint, which it deliberately is not                                                                                                                              | the first implementation plan                                                                                                              |
| **Post-pass**               | The planning rules' one run in `check`'s main thread, apart from the per-file work, whose findings join the report after it ([§13.3](#133-the-planning-rules))                                                                                                                                                                    | a per-file rule                                                                                                                                                                 | the first implementation plan                                                                                                              |
| **Narrow index**            | The index `check` builds from the roadmaps plus the run's own files, with no count of the tree                                                                                                                                                                                                                                    | the full index `index` builds                                                                                                                                                   | the first implementation plan                                                                                                              |
| **Content hash**            | The first 128 bits of [SHA-256](https://csrc.nist.gov/pubs/fips/180-4/upd1/final) over a file's bytes, as 32 lowercase hex digits                                                                                                                                                                                                 | a modification time                                                                                                                                                             | the at-scale amendment                                                                                                                     |
| **The stream**              | `POST …/planning/stream`'s answer, [NDJSON](https://github.com/ndjson/ndjson-spec): one JSON object per line ([§9.1](#91-the-stream))                                                                                                                                                                                             | the old batch, which was one JSON object                                                                                                                                        | the at-scale amendment                                                                                                                     |
| **Scan worker**             | The one dedicated [Web Worker](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API) per tab that runs vantage-md's planning scan ([§10](#10-the-scan-worker))                                                                                                                                                        | a Service Worker, or anything on the server                                                                                                                                     | the at-scale amendment                                                                                                                     |
| **Helper**                  | An extra worker the scan worker uses during a cold build, then discards ([§10.5](#105-helpers-for-a-cold-build))                                                                                                                                                                                                                  | a second scan worker; a helper writes nothing                                                                                                                                   | the at-scale amendment                                                                                                                     |
| **Scanner client**          | The main-thread object the planning store and page call to build, refresh and fetch cards                                                                                                                                                                                                                                         | the store, which still owns ordering                                                                                                                                            | the at-scale amendment                                                                                                                     |
| **Inline client**           | The scanner client that runs the same core on the main thread ([§10.6](#106-the-inline-client))                                                                                                                                                                                                                                   | a fallback for a worker that crashed                                                                                                                                            | the at-scale amendment                                                                                                                     |
| **Scan cache**              | The browser's [IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API) database of scan results, one per candidate, keyed by content hash ([§11](#11-the-scan-cache))                                                                                                                                          | an HTTP cache, or a store of the index                                                                                                                                          | the at-scale amendment                                                                                                                     |
| **Scan store**              | The storage interface the scan cache is written against, with an IndexedDB implementation and an in-memory test double                                                                                                                                                                                                            | the cache's policy, which is the cache's own                                                                                                                                    | the at-scale implementation plan                                                                                                           |
| **Scanner id**              | The version of the code that produced a scan result ([§11.2](#112-the-scanner-id-and-the-owner))                                                                                                                                                                                                                                  | the app's release version                                                                                                                                                       | the at-scale amendment                                                                                                                     |
| **Server id**               | An opaque name for the server answering at an origin ([§9.5](#95-the-server-id))                                                                                                                                                                                                                                                  | a repository's name: a daemon has one for all of them                                                                                                                           | the at-scale amendment                                                                                                                     |
| **Owner**                   | The scanner id and the server id together: whose results the scan cache holds                                                                                                                                                                                                                                                     | either half alone                                                                                                                                                               | the at-scale amendment                                                                                                                     |
| **Warm build**              | A build that starts with at least one scan-cache entry for its repository under the current owner. Any other build is **cold**                                                                                                                                                                                                    | a build that happens to be fast                                                                                                                                                 | the at-scale amendment                                                                                                                     |
| **Card block**              | The Markdown a question's card renders, with its line offset ([§10.4](#104-card-blocks))                                                                                                                                                                                                                                          | the question's unit                                                                                                                                                             | the at-scale amendment                                                                                                                     |
| **Frame**                   | The planning page's header, the outline with its picker while the column is drawn, and the notices, painted first ([§6.3](#63-the-frame-and-the-header))                                                                                                                                                                          | the sections                                                                                                                                                                    | the at-scale amendment                                                                                                                     |
| **Page inputs**             | What a layout's cards need before they may paint: their card blocks, their documents' reviews, and their Mermaid diagrams drawn ([§6.5](#65-page-inputs-and-one-commit))                                                                                                                                                          | the index                                                                                                                                                                       | the at-scale amendment                                                                                                                     |
| **Preview card**            | A card drawn from the index alone, for a question whose card block is too large to render unasked ([§6.6](#66-question-cards))                                                                                                                                                                                                    | a summary shown instead of every card                                                                                                                                           | the at-scale amendment                                                                                                                     |
| **Placement**               | Matching a comment to a listed question by the directive id it was filed under, for a card not rendered this visit ([§6.7](#67-answering-and-copy-answers))                                                                                                                                                                       | the card's own scoping, which reads the rendered block                                                                                                                          | the at-scale amendment                                                                                                                     |
| **Answered by a comment**   | A question with a comment pending for the agent on it, by scoping or placement: the human's answer, whatever its text ([§6.7](#67-answering-and-copy-answers))                                                                                                                                                                    | the ✅ _answered_ state, which only the document's marker gives                                                                                                                 | coined in this document, from the user's ruling of 2026-10-01                                                                              |
| **Counted** (document)      | One whose reviews the page's need-you numbers read: held when the page opened, when a set of sections committed, or answered from the page ([§6.7](#67-answering-and-copy-answers))                                                                                                                                               | every document whose reviews are held                                                                                                                                           | coined in this document, 2026-10-01                                                                                                        |
| **The hold**                | A document's first paint waiting briefly for data already on its way ([§12.3](#123-the-hold))                                                                                                                                                                                                                                     | a wait for a cold build                                                                                                                                                         | the at-scale amendment                                                                                                                     |
| **Limits module**           | `frontend/src/planningScan/limits.ts`: every number the worker, the page and the hold enforce, in one object tests configure down                                                                                                                                                                                                 | `[planning]`, which a repository sets                                                                                                                                           | the at-scale implementation plan                                                                                                           |
| **Scale fixture**           | The repository the scale targets are measured on: 15, 30, 45 or 60 planning documents, each a renamed copy of one of four real documents ([§18](#18-scale-targets-and-what-has-been-measured))                                                                                                                                    | a fixture in the tree, or a large input: it never holds more than 60 documents                                                                                                  | the at-scale amendment                                                                                                                     |
| **Entry**                   | One item a section lists: a question's card or a document's row                                                                                                                                                                                                                                                                   | a question only another roadmap routes, which is counted and never an entry                                                                                                     | the planning-filter design, defining a word this document already used                                                                     |
| **Planning filter**         | One line of text deciding which entries of the planning page's sections are shown: the same text in the Filter box, the `filter` URL parameter and `index --filter` ([§6.11](#611-the-planning-filter))                                                                                                                           | a ranked search, which never ranks or reorders (P5); a saved view; the roadmap choice; review mode's take filter ([§6.6](#66-question-cards)) or the file picker's fuzzy filter | the planning-filter design, 2026-10-05                                                                                                     |
| **Filter term** (a _term_)  | One piece of a planning filter, split at white space outside double quotes: a text term or a qualifier, either one with a leading `-` that makes it an exclusion ([§6.12](#612-the-filter-language))                                                                                                                              | a section id, or a line of a gitignore file                                                                                                                                     | the planning-filter design                                                                                                                 |
| **Text term**               | A word or a `"quoted phrase"` that is not a qualifier. It matches an entry when it is a substring of one of the entry's searched fields, whatever the case                                                                                                                                                                        | fuzzy: no typo tolerance, no word prefixes, no ranking                                                                                                                          | the planning-filter design, from the user's ruling of 2026-10-05                                                                           |
| **Searched fields**         | What a text term is compared with: a question's id, title, leaning and document path; a document row's path, `stage` and `next`; a _Too large_ or _Unreadable_ entry's path                                                                                                                                                       | a question's body or comments, or any other frontmatter: the index does not hold them                                                                                           | the planning-filter design                                                                                                                 |
| **Qualifier**               | A `key:value` term whose key is `path` or `is`                                                                                                                                                                                                                                                                                    | a text term that holds a `:`, such as `Note:` or `stage:ready`                                                                                                                  | the planning-filter design                                                                                                                 |
| **Key**                     | The word before a qualifier's first `:`: `path` or `is`, in lowercase                                                                                                                                                                                                                                                             | a frontmatter key, a `.vantage.toml` key, or a key on the keyboard                                                                                                              | the planning-filter design                                                                                                                 |
| **Unknown key**             | A lowercase word before a text term's first `:` that is not a key and has no `/` after the `:`, such as `stage` in `stage:ready`. The term is searched as text, and the notice says the word is not a filter key                                                                                                                  | a key; and not the `Path` of `Path:x` nor the `http` of `http://x`, which draw no hint                                                                                          | the planning-filter design                                                                                                                 |
| **Exclusion**               | A term with a leading `-`. It drops every entry the same term without the `-` would match                                                                                                                                                                                                                                         | a way to keep more: an exclusion only removes                                                                                                                                   | the planning-filter design                                                                                                                 |
| **Keep**, **kept entry**    | A filter _keeps_ an entry when it passes all four tests of [§6.12](#612-the-filter-language): path, state, text and exclusions. A kept entry is one a section then lists                                                                                                                                                          | routing: a kept entry has nothing to do with which roadmap links it                                                                                                             | the planning-filter design                                                                                                                 |
| **Kept document**           | A path the filter's `path:` terms keep: one of them matches it, or there are none, and no `-path:` term matches it. Text and `is:` terms choose among a kept document's entries and never change which documents are kept, so a kept document can have no kept entries                                                            | a kept entry                                                                                                                                                                    | the planning-filter design                                                                                                                 |
| **`is:` value**             | A question's state as the index reads it from the marker. `open`, the only value the language reads, keeps a marker holding neither 🔒 nor ✅: 💬, 💬 🤷 or none                                                                                                                                                                  | _answered by a comment_: the index reads no comments, so `is:open` keeps a question answered on the page                                                                        | the planning-filter design                                                                                                                 |
| **Not understood** (filter) | A filter holding at least one term the language cannot read ([§6.14](#614-what-is-not-understood-and-canonical-text)). It is not applied at all                                                                                                                                                                                   | an empty filter; a filter with an unmatched term, or one whose text terms match nothing, both of which are applied; the refusal past `max-candidates`                           | the planning-filter design                                                                                                                 |
| **Unmatched term**          | A `path:` term, with or without its `-`, that matches no path the index lists                                                                                                                                                                                                                                                     | a text term that matches nothing, which is an answer and not reported; a term that keeps a document with no entries                                                             | the planning-filter design                                                                                                                 |
| **Canonical text**          | The one spelling of a filter that the URL holds, Enter writes into the box and the checker echoes ([§6.14](#614-what-is-not-understood-and-canonical-text))                                                                                                                                                                       | the text as typed, which the box keeps while the reader types                                                                                                                   | the planning-filter design                                                                                                                 |
| **Applied filter**          | The filter whose results the page shows, or is bringing in. While the reader types, the box's newest understood text, unless that text keeps no entry, which waits for the idle pause; otherwise the URL's ([§6.16](#616-typing-and-the-url))                                                                                     | the box's text, which may not be understood; and not the URL's either, which lags the box by up to the idle pause                                                               | the planning-filter design, 2026-10-05; amended 2026-10-06                                                                                 |
| **Idle pause**              | The short stillness of the box's text after which the URL takes the box's newest understood text ([§6.16](#616-typing-and-the-url))                                                                                                                                                                                               | a wait before the page applies a text, except one that keeps no entry: no other text's results wait for it                                                                      | the planning-filter design                                                                                                                 |
| **Filter line**             | The fixed-height row at the top of the planning page that holds the Filter box ([§6.17](#617-the-filter-line))                                                                                                                                                                                                                    | the frame, or the header                                                                                                                                                        | the planning-filter design                                                                                                                 |
| **Filter notice**           | The sentences, shared by the page and the checker, saying a page is filtered and what that hides ([§6.18](#618-the-filters-counts-the-notice-and-nothing-matches)). The checker prints them; the page draws only _Not filtered_ as a line, and says the rest in the counts' tooltip                                               | the box, and the page's _N match · M hidden_                                                                                                                                    | the planning-filter design                                                                                                                 |
| _**Nothing matches**_       | What the page shows, and the checker prints, in place of the sections when an applied filter keeps no entry: a headline naming the filter, then one line saying why ([§6.18](#618-the-filters-counts-the-notice-and-nothing-matches)). Where all it keeps is on other roadmaps, the headline is _Nothing on this roadmap matches_ | _Nothing this filter keeps needs you_, said only where the filter keeps an entry; a filter that is not understood, which shows every entry                                      | coined for this page by the empty-state ruling of 2026-10-06 (`fdc6f06`)                                                                   |
| **Planning link**           | A URL to the planning page that carries a planning filter, as `--filter` prints it ([§13.5](#135-handing-the-human-a-filtered-page))                                                                                                                                                                                              | the address bar, which may also hold a roadmap or a fragment                                                                                                                    | the planning-filter design                                                                                                                 |
| **Root-relative link**      | A planning link that starts at `/.vantage/planning`, with no scheme, host or port, because the checker does not know them: what [RFC 3986 §4.2](https://www.rfc-editor.org/rfc/rfc3986#section-4.2) calls an absolute-path reference                                                                                              | a relative Markdown link; it is never resolved against the page it is opened from                                                                                               | the planning-filter design                                                                                                                 |
| **Pasted link**             | A planning link, whole or root-relative, pasted into the Filter box on its own or inside the lines the checker prints around it. The box applies its filter at once ([§6.17](#617-the-filter-line))                                                                                                                               | filter text: `filter=` and `--filter` never read a link                                                                                                                         | the planning-filter design                                                                                                                 |
| **Space id**                | One random id per checkout, kept as the single line of its `.vantage/space`, which a planning link carries as `space=` so a server serving many projects can open the one the link was made in ([§13.6](#136-the-space-id))                                                                                                       | a project's name, which is the server's; an address; anything committed                                                                                                         | coined for this feature from the user's word _space_, 2026-10-06                                                                           |
| **T1** to **T4**            | The planning filter's typing targets ([§18](#18-scale-targets-and-what-has-been-measured))                                                                                                                                                                                                                                        | measurements: they are requirements                                                                                                                                             | the planning-filter design, 2026-10-05                                                                                                     |
| **Action lists**            | The lists that propose work on a document — _Ready to build_, _Ready to graduate_, and the compaction offer (_To fold into the ledger_, plus `fix-ids`) — which `planning-actions: none` opts a document out of ([§3.4](#34-the-header-of-record-stage-next-depends-on), [§6.2](#62-sections-top-to-bottom))                     | question listing and counts, routing, dependency waiting, badges, _Stage conflict_, or the Work overview                                                                        | the action-eligibility design, 2026-11-16                                                                                                  |

A **long task** is a main-thread task over 50 ms
([Long Tasks API](https://w3c.github.io/longtasks/)). **CLS** is the browser's
score for how far painted content moved
([cumulative layout shift](https://web.dev/articles/cls)).

---

## 3. The planning index: what it reads and holds

The index is a model of the repository's planning documents, assembled on every
page load from the files. The index itself is never stored. What the viewer
keeps is each file's scan result, in the browser under the file's content hash,
and it never uses one without a matching hash ([§11](#11-the-scan-cache)).

Its shape is `PlanningIndex` in `packages/vantage-md/src/planning/model.ts`: the
resolved config, the candidate count of the last build, whether that build was
refused, and three path-sorted lists — the planning documents, the candidates
skipped for size, and the candidates that could not be read. Every function over
it is pure and returns a new index, and everything is plain JSON-able data: no
`Map`, `Set` or class crosses the module's boundary, so a result can be posted
between threads or printed as JSON without translation.

### 3.1 Candidates and planning documents

- **Candidate:** a Markdown file the server lists that is matched by
  `[planning] include` and not by `[planning] exclude`
  ([§14](#14-configuration)). A roadmap that `roadmap` lists
  ([§4.1](#41-which-files-are-roadmaps)) is a candidate whenever the server lists
  it, even when `include` or `exclude` would rule it out. A listed roadmap the
  listing leaves out — in a hidden directory, or matched by `.vantageignore` — is
  not read, and counts as missing. A roadmap found by its file name has no such
  exemption: it is a roadmap because it is a candidate, and `include` and
  `exclude` are how a reader hides one.
- **Patterns** use the gitignore-style matcher that `[starred] promote` uses,
  quirks included, and the planning module ports that matcher line for line
  (`compileIgnorePatterns`, with an [RE2](https://github.com/google/re2/wiki/Syntax)
  translator in `re2.ts`) rather than using a library. It is not git's: `?` is a
  literal character; a pattern with a slash inside it is not anchored to the
  root, so `docs/gallery/**` also matches `x/docs/gallery/a.md`, and only a
  leading `/`, or a `dir/…*.ext` shape the library anchors for itself, anchors;
  `[`, `(`, `\`, `{`, `+`, `|`, `^` and `$` keep their meaning in an RE2 regular
  expression, so a line RE2 cannot compile is ignored; and the last matching line
  wins, a `!` line clearing only a match an earlier line made. Keeping one
  matcher means a pattern means the same thing to the server, the checker and
  `promote`.
- **Planning document:** a candidate whose frontmatter has `status` or `stage`,
  or that contains at least one question directive, `question` or `oq`. Every
  roadmap is a planning document, even with neither.
- Only planning documents contribute anything: facts, questions, or links. Any
  other candidate is read, found to be neither, and dropped before its body is
  parsed, which is what keeps a full scan cheap: the scan tests the frontmatter
  keys and whether the body holds the `vantage:` sentinel before it parses.

By default everything is included and nothing is excluded, so a repository that
has never configured this still gets an index; it opts files out with `exclude`.

> [!WARNING]
> **Do not replace the ported matcher with npm's `ignore`, or copy
> `starred.Promote`'s split of literal lines.** `ignore` follows git's semantics
> and the server's matcher does not, so the two readers would disagree on every
> pattern; and as a pattern, `include = ["roadmap.md"]` also matches
> `docs/roadmap.md`, which a literal split would not.

> [!WARNING]
> **Another tool's top-level `stage` key makes a file a planning document.** A
> site generator's `stage: production` is shown as a stage on every link to that
> file. The checker holds `stage` to a vocabulary only when stages are declared,
> and a repository whose files use the key for something else lists them in
> `exclude`. A foreign `next` is read only in a file that is already a planning
> document.

### 3.2 What a document contributes

`PlanningDocument` in `packages/vantage-md/src/planning/scan.ts`:

| Field                        | Source                                                                                 | Notes                                                                                                                                                                                                                                   |
| :--------------------------- | :------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `path`                       | repo-relative                                                                          | identity                                                                                                                                                                                                                                |
| `status`                     | frontmatter `status`                                                                   | kept only when it is one of the four statuses; the key's presence still makes the file a planning document                                                                                                                              |
| `stage`, `next`, `dependsOn` | frontmatter ([§3.4](#34-the-header-of-record-stage-next-depends-on))                   | each with its problems in `headerProblems`                                                                                                                                                                                              |
| `planningActions`            | frontmatter `planning-actions` ([§3.4](#34-the-header-of-record-stage-next-depends-on)) | present as `"none"` only when the document opts out of action lists; absent otherwise, with invalid or roadmap uses recorded in `headerProblems`                                                                                        |
| `questions`                  | every question, in document order                                                      | [§3.3](#33-questions)                                                                                                                                                                                                                   |
| `links`                      | every Markdown link to a path inside the repository, with the nearest heading above it | links in code and HTML comments are not links, and neither is a link in a block a [fallback](inline-markup.md#fallback-blocks) withholds, which the page never shows; links to itself are kept in the index and dropped by every reader |
| `ids`                        | every `OQ-…`-shaped token anywhere in the text                                         | only to tell _ruled_ from _not found_ ([§5.2](#52-what-a-badge-says))                                                                                                                                                                   |
| `ledgerEntries`              | each Decision Ledger or Decision Log row with a filled column: its id, then each filled column paired with its header (a blank header reads `Detail`); the first row of an id wins, a value is capped at 600 characters and a row at six fields | the hover preview only, never a badge or a section; absent, not empty, when there is none |
| `directiveIds`               | every id a well-formed question directive carries, a question's or not                 | only to tell _not a question_ from _ruled_                                                                                                                                                                                              |

The index keeps every repo-relative link, because a target's candidacy can change
between scans; `vantage-check index` narrows each document's links to other
candidates only when it prints them.

### 3.3 Questions

A question is identified by **(document path, id)** and carries a **state**, a
**title**, the **directive** that declared it (`question` or `oq`), a
**leaning** (the directive's `leaning=`, which may be absent), its
**`blocked-on`** entries, and the lines it spans.

- **State** is the marker reconciled with the question's referents. The marker
  is the emoji before its bold title, with the map the directive vocabulary
  already defines: 💬 is _open_, 💬 🤷 is _open_ flagged as a preference, 🔒 is
  _blocked_, and ✅ is _answered_, awaiting compaction. A question with no marker
  counts as _open_. The marker is the author's claim; the referent decides, so a
  question is **blocked** exactly when one of its `blocked-on` entries still
  waits, and **open** otherwise. A 🔒 with nothing live to wait on is therefore
  unactioned — an open question with an owner, not a blocked one — and a 💬
  whose referent still waits is blocked. `vantage-check` reports the
  disagreement (`planning/blocked-on-disagrees`, [§13.3](#133-the-planning-rules)).
- **`blocked-on` names what a question waits on**, as a document's `depends-on`
  names what a document does. It is a comma-separated list on the `question`
  directive; an `oq` does not accept it, and a run holding an `oq` reads the
  `oq` alone. An entry that resolves like a repo-relative path — it holds a `/`
  or a `#`, or ends in `.md` — is a **target**, read exactly as a `depends-on`
  entry is: one naming a question waits while that question is open (💬), and
  one naming a document waits while that document has an open question. Any
  other entry is an **external blocker name**, a name the index shows and can
  never resolve, so it never clears itself: `blocked-on="the 1.0 release"`.
- **Two names declare a question, and the state is never the name's.** A
  `question` declares one in any state; an `oq` is the name it replaces,
  deprecated and still read, which every viewer before 0.8 offers to answer
  whatever its marker says. Both take `id` and `leaning`, and a 🔒 or ✅
  question may carry a leaning, which nothing offers to take. A run holding
  both is an `oq`, and only the `oq`'s keys apply, as it is to a viewer that
  predates `question` and drops the rest; the run's id stands when the first
  comment in the document to declare it is one of the run's own
  ([`inline-markup.md`](inline-markup.md#names-position-and-extent)).
  `vantage-check` reports an `oq` on a 🔒 or ✅ question as an error
  (`vantage/question-name`) and any other `oq` as a warning
  (`vantage/oq-deprecated`).
- **A question with no question directive does not exist to the index.** That
  is why a question keeps its directive in every state, until compaction.
- **No id, a malformed id, or a repeated one** still makes a question. It is
  counted, badged and listed like any other, with no id: a link to its document
  routes it, but no `#OQ-…` link can name it. An id that two
  question runs declare belongs to neither: every holder of it has no id, so a
  comment bound to it is credited to no question and stays unplaced. (A
  `question` and the `oq` beside it are one run, not two.)
- **Inside a raw HTML block,** where the directive and the paragraph after it are
  written as HTML and Markdown sees one opaque block, a question directive is not
  a question to the index, although the viewer stamps that paragraph and the
  contents column lists it. That is the one disagreement allowed between the
  index and the column, and the agreement test names it.
- **In a withheld block,** one a `<!-- vantage: fallback -->` run lands on, a
  question is no question: Vantage never renders the block
  ([fallback blocks](inline-markup.md#fallback-blocks)), so the page shows no
  button, the contents column no entry, and the planning page no card. A
  question directive written in the same run as the `fallback` goes with the
  block. A
  raw `<div>` with blank lines inside it is withheld whole, so the questions and
  links between its opening and closing tags are read by neither.
- **Outside a list item, the question starts at the block its directive lands
  on, and runs over the blocks after it** in the same parent, up to the first
  heading (for a question written as a heading, the first of its level or
  higher, so it runs to the end of its section), thematic break, or block that
  is or holds another question's host (`unitEnd` in the scan,
  `questionUnitBlocks` in the app, held equal by `planningAgreement.test.tsx`).
  Link definitions, comments and a withheld fallback render nothing there, so
  they neither end a question nor belong to one. Its marker and title are read
  from the block the directive lands on, as the column reads them: a directive
  written below a bold title marked ✅ lands on the block after it, so the
  index, like the column, reads that block's marker, which is none, and the
  question as open. `vantage-check` reports that layout under
  `vantage/question-name` when the title above is marked 🔒 or ✅, and says to
  put the directive above the title.
- **Live.** Every question the index holds is live, whatever its state.
  Compacting a question deletes its directive, so the index no longer holds it,
  and that is the only way a question stops being live.
- **Lines.** `line` is the block the in-page button anchors on (the paragraph
  after the directive, not the list item); `unitLine` and `unitEndLine` span the
  question's unit; `block` is the root-level block holding it, or, for a
  question outside a list at the root, its directive run to the unit's last
  line; and `cardChars` is the length of its card block, which the page pages
  by ([§6.4](#64-needs-you-as-a-to-do-list)). `unitEndLine` has no rendered twin — a rendered
  `<li>` carries only its start line — so it is tested against parse
  positions, and placement by it against the page's own reading of every
  block of every document under `docs/`. `unitText` is the unit as the page
  renders it (the DOM's `textContent`: bold, link and code contribute what they
  show, not their markup), which a server checks a reviewer's selected quote
  against.

Which directives are questions, and what their markers say, is the contents
column's own reading, predicted from the parse: the scan uses the same host-target
rules as `vantage/orphan` (`directiveTargets.ts`) and mirrors the column's
`questionLabel`. A directive above a list, a fence or a table yields no question,
and two directives on one block are one question.

### 3.4 The header of record: `stage`, `next`, `depends-on`

Three **top-level** frontmatter keys sit beside `status`. They are facts about the
document, while `vantage:` holds only Vantage chrome, and at the top level
GitHub's frontmatter table shows each as its own labeled row.
**`stage:` is the only place Vantage reads a stage**: a prose status line, where a
repository keeps one, carries the date and the reason, not the word, because a
frontmatter key can be read and held to a vocabulary and a prose line cannot (P3).

```yaml
status: in-review
stage: DESIGN
next: "Rule OQ-B2 — the payload's install step waits on it"
depends-on:
  - pypi-distribution.md
```

| Key          | Type                                                   | Rules                                                                                                                                                                                                                                                                                           |
| :----------- | :----------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stage`      | one word                                               | Displayed as written, trimmed; a value that is not a non-empty string is ignored. Matching against `[planning.stages]` is exact and case-sensitive, so `Decided` is not `DECIDED`. When stages are declared, a word outside them is a checker error, and its badge is drawn in the warning tone |
| `next`       | a string on one line                                   | Plain text; a value that is not a one-line string is ignored. A bare `OQ-…` id in it is linked to this document's question when one of this document's questions carries that id. An id found only in the text, such as a compacted one kept in the Decision Ledger, stays plain                |
| `depends-on` | a list of relative paths, each optionally with `#OQ-…` | A single path counts as a one-entry list, and an entry that is not a string is dropped. Resolved like links. A target that does not exist or lies outside the repository, or whose `#OQ-…` id appears nowhere in its text, is a checker error                                                   |
| `planning-actions` | one word: `all` (the default) or `none` | Read exactly, after trimming, so `None` is not `none` (words rather than `on`/`off` so YAML readers never coerce them to booleans). `none` keeps the document out of the action lists — *Ready to build*, *Ready to graduate*, the compaction offer (`compact`), and `fix-ids` ([§6.2](#62-sections-top-to-bottom)) — and sets `planningActions: "none"`; filters cannot re-add it, and a roadmap that links the document cannot override it. `all`, or no key, changes nothing. Any other value, including a non-string or an empty one, is read as `all` and reported by `planning/actions-value` so the document stays listed. On a document with no `status`, `stage`, or question, the key is inert and does not make it a contributor; on a `done`-role document it is inert and silent; on a roadmap it is inert and reported whatever its stage. It never removes a question, a count, handoff routing, a badge, the stage, *Stage conflict* (`disagrees`), a dependency, or `planning/unrouted`. Older viewers and checkers ignore the unknown key and show the lists without losing questions. |

A frontmatter block that does not parse — invalid YAML, an unterminated block, or
not a mapping — makes its whole file unreadable to the index, question
directives included ([§15](#15-failure-modes)). A value of the wrong shape is ignored with a
`HeaderProblem`, which the checker reports.

**A `depends-on` that still waits no longer puts a document under _Blocked_.**
_Blocked_ lists questions only ([§6.2](#62-sections-top-to-bottom)), so a waiting
`depends-on` marks its document's _Ready to build_ or _Ready to graduate_ row —
`blocked on docs/a.md` — where the row has an actor and the mark stops an agent
building something too early. A question names what it waits on with its own
[`blocked-on`](#33-questions).

**There is no `priority` key.** Priorities written separately into each document
cannot be compared with each other (P5).

**Stage roles.** Roles come from a closed set of four, and a repository maps its
own words onto them under `[planning.stages]`:

| Role    | Meaning             | On the planning page                                                                                                                                                                                                                                    |
| :------ | :------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `open`  | still being decided | nothing extra                                                                                                                                                                                                                                           |
| `ready` | decided, not built  | **Ready to build**, when it has no open questions                                                                                                                                                                                                       |
| `built` | built               | **Ready to graduate**, when it has no live questions                                                                                                                                                                                                    |
| `done`  | not a live proposal | **contributes to no section:** its questions are not routed and appear nowhere on the page, a `depends-on` naming it never makes its dependent wait, and a roadmap with this role routes nothing. Badges, Referenced by and the file tree still show it |

A document with no `stage`, or whose repository declares no stages (no
`[planning.stages]` table, or an empty one), has no role. Its questions still
appear under _Needs you_, _Not on a roadmap_ and _Blocked_, because those
sections depend only on questions and links.

### 3.5 What writers are told

Vantage's style guide (`vantage-check style-guide`, generated from
`packages/vantage-md/src/styleGuide.ts`) and the user guide's style-guide page
state these conventions to whoever writes the documents: `stage`, `next`,
`depends-on` and `planning-actions` as top-level keys, frontmatter as the stage's one home, a
`question` directive on every question, in every state, a question written in its
parts (a title line, short context, the options as a list, and the leaning and
the Answer as paragraphs of their own), a roadmap as ordered links with a
one-clause reason each, and the `[planning]` table, including that a file named
`roadmap.md` is a roadmap wherever it sits unless `roadmap` lists them instead.
`packages/vantage-check/test/styleGuidePlanning.test.ts` holds that text to this
behavior.

---

## 4. Roadmaps and routing

### 4.1 Which files are roadmaps

A repository may have no roadmap, one, or several, decided one of two ways:

- **Found by name, by default.** With no `roadmap` key under `[planning]`, every
  candidate whose file name is `roadmap.md` is a roadmap, in any directory. The
  file name, the path's last segment, is compared ASCII case-insensitively —
  only `A` to `Z` fold — so `ROADMAP.md` and `docs/plans/Roadmap.md` are
  roadmaps, and `roadmap.markdown`, `my-roadmap.md` and a directory named
  `roadmap.md` are not. Nothing needs configuring. The normal exclusions are how a
  reader hides one: a hidden directory, a `.vantageignore` match, and `include`
  and `exclude`.
- **Listed, when configured.** `roadmap` names exactly the roadmaps, as one path or
  a list, and finding by name is off: a `roadmap.md` the list leaves out is an
  ordinary document. A listed path need not be named `roadmap.md`, and it is read
  even when `include` or `exclude` would rule it out. `roadmap = []` names none.

Both readers implement this **roadmap test** — `isRoadmapPath` in the planning
module and `Planning.IsRoadmap` in `internal/repoconfig` — and
`planning-roadmaps.json` holds them to one answer. It is a test on a path, not
Markdown parsing, so the server may apply it without breaking P4.

> [!WARNING]
> **Finding by name looks only among candidates, and the default `include` is
> case-sensitive.** `**/*.md` does not match `ROADMAP.MD`, so the server lists that
> file but it is not a candidate, and so not a roadmap, until `include` matches
> it. The name alone never makes a roadmap.

> [!WARNING]
> **A stray `roadmap.md` — a vendored package's, a test fixture's, an old plan's —
> becomes a roadmap and takes the questions it routes off _Not on a roadmap_.** That is
> accepted: every roadmap is listed by the picker and by `vantage-check index`, so
> a stray one is visible; `exclude` hides it, and a `done` stage retires one kept
> on purpose.

### 4.2 Roadmap order, state and the default

**Roadmap order** is fewer path segments first, then path order: `roadmap.md`,
then `docs/roadmap.md`, then `docs/plans/roadmap.md`. Every list of roadmaps uses
it (`compareRoadmaps`), and the order a configured list is written in changes
nothing. The **default roadmap** is the first in roadmap order that routes.

Each roadmap has one **state** (`RoadmapState`, `roadmapsOf` in
`packages/vantage-md/src/planning/sections.ts`), which the notices, the picker and
`vantage-check index` all report:

| State        | When                                                                                                | Routes                                                                                                 |
| :----------- | :-------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------- |
| `routes`     | read as a planning document, and its stage has no `done` role                                       | yes                                                                                                    |
| `done`       | read, but its stage has the `done` role                                                             | no. This is how an archived roadmap stays in the tree without holding questions off _Not on a roadmap_ |
| `skipped`    | over `max-file-bytes`                                                                               | no                                                                                                     |
| `unreadable` | under _Unreadable_                                                                                  | no                                                                                                     |
| `missing`    | listed, and the index holds nothing at that path: it does not exist, or the server does not list it | no. A roadmap found by name is never missing                                                           |

### 4.3 Routing

Each roadmap that routes has its own order. Its links, taken in document order,
**route** questions:

- A link to a question (`x.md#OQ-X`) routes that question.
- A bare link to a document, with no fragment, routes every live question in it,
  in document order, at that position. Linking a whole document under a heading
  such as _Building_ is normal, and must not flag that document's questions as
  forgotten.
- A link to a heading (`x.md#some-heading`) routes nothing, although its badge is
  the document's. A compacted question is cited through its document's
  `#decision-ledger` heading, and routing that citation would route the
  document's unrelated open questions.
- A question one roadmap reaches twice keeps its first position in that
  roadmap's order.
- Links to non-planning documents are ignored, and so are the questions of a
  document whose stage has the `done` role. A roadmap's links to itself route
  nothing.
- **A link to another roadmap is an ordinary link.** A bare link from
  `roadmap.md` to `docs/plans/roadmap.md` routes the questions written in
  `docs/plans/roadmap.md`, not the questions that roadmap routes: routing never
  passes through a roadmap.

**A question is routed when any roadmap routes it,** and unrouted when none does.
The **chosen roadmap** is the one _Needs you_ follows: the reader's pick on the
page ([§6.8](#68-several-roadmaps-on-the-page)), `--roadmap` in
`vantage-check index` ([§13.2](#132-vantage-check-index)), and otherwise the
default roadmap.

---

## 5. Link badges

### 5.1 Which links get a badge

A link gets a badge when all of the following hold:

1. It is a rendered Markdown link, not text inside code.
2. Its target is a planning document in the same repository.
3. The badge has something to show. A badge for a document needs a `status`, a
   `stage`, or at least one open or blocked question, so a document with neither
   status nor stage whose only questions are ✅ answered gets no badge rather
   than an empty one. A badge for a question always has its state to show.
4. It points to another document. Links within a document get no badge, because
   the contents column already covers them.

Being a roadmap changes nothing here. A badge says what its target holds, never
who routes it. A link from one repository into another is never decorated:
`resolveRepoLink` refuses any path that climbs out of the repository's root, and
each repository is its own root.

### 5.2 What a badge says

`badgeFor` and `badgeText` in `packages/vantage-md/src/planning/badges.ts`:

| Link to                                                                                      | Badge                                                                                                                                                           |
| :------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a document                                                                                   | its status chip, then `stage`, then `💬 N` for open questions and `🔒 M` for blocked ones. Zero counts are left out, and a badge left with nothing is not drawn |
| `…#OQ-X`, and a question carries the id                                                      | that question's state: `💬 open`, `🔒 blocked` or `✅ answered`                                                                                                 |
| `…#OQ-X`, and a directive carries the id but is no question's: an orphan, or one in raw HTML | `⚠ not a question`. Nothing compacted it, so it is not ruled, and whoever reconciles must not compact it                                                        |
| `…#OQ-X`, no directive, but the id appears in the target's text                              | `✅ ruled`. The design-document compaction rule keeps a compacted id in the Decision Ledger, so the ledger never has to be parsed (P3)                          |
| `…#OQ-X`, and the id appears nowhere                                                         | `⚠ not found`. The checker's `link/dead-section-anchor` reports it too                                                                                          |
| `…#some-heading`                                                                             | the same as a link to the document                                                                                                                              |

A screen reader hears the badge as words after the link (`badgeSpeech`): status,
stage and counts, with no glyphs, such as _in review, design, five open
questions_; a stage outside the declared ones says so in words.

### 5.3 How a badge behaves

- **It is appended after the link**, as a sibling element. It is not part of the
  link's text, and clicking it does nothing, in review mode included.
- **Review comment anchors ignore badges.** A comment anchor hashes a block's
  visible text, so a badge that changed with the counts would move every comment
  on a roadmap line. Badges are left out of the anchor text, the contents column,
  copied selections, the delta flash's snapshots, and the visible text
  `vantage-check`'s agreement tests use.
- **Its spacing is a CSS margin inside the badge element.** A space text node
  beside it would survive the strip, so `x.` would hash as `x .` once badges
  appeared.
- **Badges appear once the index is ready, and change as it updates.** A
  document's first paint waits for them only during the hold
  ([§12.3](#123-the-hold)). A badge that arrives after the paint is drawn only in
  blocks that have not been on screen yet, so it never moves what the reader has
  seen; a block already seen gets its badges at the next render the reader causes.
- **In print**, a badge prints as plain text.
- **On GitHub there are no badges.** A roadmap there is ordered links with their
  reasons, which are the judged part; the derived part is one click away, in each
  document's frontmatter table. That is accepted as the cost of writing nothing
  into the file.

> [!WARNING]
> **Do not parse a rendered `href` back into a path.** It carries `/{repo}/` in
> daemon mode and an unnormalized `..`. The viewer stamps
> `resolveRepoLink(currentPath, href)` on each link as `data-vantage-link-target`,
> and the badge pass reads that.

### 5.4 The hover card on an Open Question link

A link to an `OQ-…` reference also opens a card. It is drawn by one layer,
`OqPreviewLayer`, for every rendered Markdown link in the document viewer and
on question cards, same-document links included. Its scope and card contents
are [`oq-hover-preview.md` §2](../design/oq-hover-preview.md#2-hover-card-layer-and-interaction).

- **Content comes from the index alone.** `resolveOqPreview` reads the planning
  index the page already holds, so hovering makes no request. A link whose ID
  the index does not hold, or a target that is not an indexed document, gets no
  card. Without an index there are no cards.
- **Timings.** A pointer opens the card after a 300 ms dwell. Keyboard focus
  opens it at once. Leaving the link and the card closes it after 150 ms, so
  the pointer can cross onto the card to scroll or select text.
- **Dismissals.** Escape, a press outside the card (including a press on the
  link itself), a viewport resize, a route change, and a scroll of any element
  outside the card close it. A press or a scroll inside the card does not.
- **Placement.** The card is `position: fixed` in a portal, kept 8 px inside the
  window, so it moves nothing on the page. Tab is not intercepted: from the
  link it moves to the page's next control and closes the card.
- **Colors** come from the semantic tokens only, so the card follows every color
  theme and dark mode.

---

## 6. The planning page

A page for each repository, built entirely from the index and the review comments
Vantage already keeps. It **stores nothing** of its own, and nothing a reader
does on it changes its order: filing an answer never reorders the page, which
changes only when the documents do.

### 6.1 The URL, the route and the app shell

Its URL is `/.vantage/planning`, and `/.vantage/planning/<repo>` in daemon mode,
reached by `g p` and by the planning entry in the sidebar's header. Viewer URLs
are `/<path>` and `/<repo>/<path>`, so a bare `/planning` would hide every
document under a top-level `planning/` directory, and a whole repository named
`planning`. The server never serves a `.vantage` path as a document, so this URL
hides nothing. The history and recents pages keep `/history` and `/recent`, and
the user guide says each hides a top-level directory of that name. In daemon mode
the repository segment is percent-encoded as one path segment (`planningPath`),
since a repository's name is a directory name and may hold a space, `#`, `?` or
`%`; the server's startup tip encodes it with Go's `url.PathEscape`, which writes a
few characters differently, and the route reads both as the same name. Under a
[planning filter](#611-the-planning-filter) the URL carries `filter=` too, written
first ([§6.16](#616-typing-and-the-url)).

**It is drawn in the app shell**, one layout route around the viewer and the
planning page (`frontend/src/components/AppShell.tsx`), so going from a document
to the planning page and back replaces the main column and nothing else: the
sidebar is not drawn again, its tree keeps its expanded folders and scroll
position, and nothing it shows is asked for again. The header is the viewer's,
fitted by the same yield steps: the sidebar button, the contents-column,
full-width and Expand all toggles, the breadcrumb with the page's name, the
updates slot, and **Review answers**, **Copy answers** and **Copy answers +
maintenance** ([§6.3](#63-the-frame-and-the-header)).

- A document's controls (Raw, Path, history, review) have no meaning here and are
  not drawn, and the keys that act on a document do nothing, so the shortcuts
  help (`?`) leaves them out. The page has one key a document does not: `/`
  focuses its Filter box, and the help lists it in a row of its own here
  ([§6.17](#617-the-filter-line)).
- **The [filter line](#617-the-filter-line) is the main column's first row**, above
  every state of the route, and the page's other content starts below it.
- In daemon mode, the route with no repository segment opens the project whose
  `.vantage/space` holds the URL's `space=`, as an agent's planning link carries
  it, with no chooser painted on the way ([§13.6](#136-the-space-id)). With no
  `space=` it shows _Choose a project_, and one with a wrong segment _Repository
  not found_. Both list each served project's planning page with the URL's query
  kept, but for `space=`, so a filtered link with no segment costs one click
  ([§13.5](#135-handing-the-human-a-filtered-page)).
- The two toggles are the viewer's own preferences, so the page stores nothing
  new for them. Cards keep a reading width, and full width widens them to the
  pane. The page's own preferences — **Expand all** / **Collapse all**
  ([§6.6](#66-question-cards)), the page size, which groups are open, and the
  kinds Copy answers + maintenance leaves out — are display preferences of the
  same kind, kept the same way ([Current values](#current-values)).
- The pane is what scrolls, so the page's saved and restored scroll position is
  the pane's, and a page opened with the focus on nothing gives the pane the
  focus, without scrolling it, so the browser's scrolling keys work.
- The page mounts the push socket as a page that is not the viewer: the planning
  index and the review epochs follow every push, and nothing reloads a document
  that is not on screen.

### 6.2 Sections, top to bottom

`derivePlanningSections` in `packages/vantage-md/src/planning/sections.ts` decides
what each section of the index holds, and `guide.ts` beside it holds the _section
guide_: each section's title, the line that explains it, and its actor. The page
arranges those sections as a to-do list
([OQ-TD1](#why-its-this-way)):
_Needs you_ first, then two folded groups, _Blocked_ and _Maintenance_, which hold
everything else (`layoutPlanningPage` in `frontend/src/lib/planningPages.ts`).
A third group, **Comments without a question (N)**, comes last and holds
comments rather than questions: those no question owns, and notes on text
outside every question ([`planning-ownership.md` §4.3](planning-ownership.md#43-how-the-page-reads-ownership)).
It is not part of the layout. It is drawn once the reviews are read and it has
an entry, open unless the reader closed it (`vantage:planningUnattachedOpen`),
and once drawn it stays, at 0, until the next layout — last, so appearing
late moves nothing.

| Section (id)                                                  | Contains                                                                                                                                                                                                                                                             | Order                      | Actor  | On the page                                                                                                                                                               |
| :------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------- | :----- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Needs you** (`needs-you`)                                   | Open questions the chosen roadmap routes                                                                                                                                                                                                                             | the chosen roadmap's order | you    | _Needs you_: its open questions only ([§6.4](#64-needs-you-as-a-to-do-list)), or every open question under `roadmap=all`; a ✅ one is under _Maintenance_ |
| **Not on a roadmap** (`unrouted`)                             | Open questions no roadmap routes                                                                                                                                                                                                                                     | path, then document order  | agent  | a kind of _Maintenance_                                                                                                                                                   |
| **Blocked** (`waiting`)                                       | Questions a live `blocked-on` referent blocks, each with the entries that still wait: a target waits as a `depends-on` entry does (a question while that question is open, a document while that document has an open question), and an external blocker name always | path                       | nobody | the _Blocked_ group                                                                                                                                                       |
| **Ready to build** (`ready`)                                  | Documents whose stage has the `ready` role and no open questions, whether or not a `depends-on` still waits, and unless the document opts out with `planning-actions: none`                                                                                                                                                          | path                       | agent  | a kind of _Maintenance_                                                                                                                                                   |
| **Ready to graduate** (`graduate`)                            | Documents whose stage has the `built` role and no live questions, whether or not a `depends-on` still waits, and unless the document opts out with `planning-actions: none`                                                                                                                                                          | path                       | agent  | a kind of _Maintenance_                                                                                                                                                   |
| **Stage conflict** (`disagrees`)                              | Documents whose stage says `ready` or `built` while they still have open questions                                                                                                                                                                                   | path                       | agent  | a kind of _Maintenance_                                                                                                                                                   |
| **Too large** (`skipped`) / **Unreadable** (`could-not-read`) | [§16](#16-limits-and-bounds), [§15](#15-failure-modes)                                                                                                                                                                                                               | path                       | you    | kinds of _Maintenance_                                                                                                                                                    |

_Maintenance_ holds one more kind that is not a section of the index: **To fold
into the ledger** (`compact`), the ✅ questions in documents whose stage does
not have the `done` role and that do not opt out with `planning-actions: none`
([§3.4](#34-the-header-of-record-stage-next-depends-on)), listed by `answeredQuestions`, the same function the
`compact` request reads (P7). Retired documents are historical records, not
maintenance requests; this applies to every configured `done` stage, including
`SUPERSEDED` and `GRADUATED`, and a filter cannot bring them back into Compact.
The index's sections and their JSON keep their meaning: ✅ questions await
agent compaction, not a human ruling, so neither the page nor the checker
counts them in _Needs you_ ([OQ-TD12](#why-its-this-way)). It holds a second:
**Duplicate or stray id** (`fix-ids`), each id in a live document that does not
opt out which a question directive carries and no question holds (the scan
leaves such an id unheld when several questions claim it), or which a
question's title names while no directive carries it. `idProblems` lists them,
the same function the `fix-ids` request reads, and each row links to the line
of the first question naming the id. It is a _document condition_
([`planning-ownership.md` §8](planning-ownership.md#8-update-reconcile-and-selection-anchors)):
only an edit clears it, and the agent is who edits.
_Maintenance_'s kinds, in its order: `unrouted`, `ready`, `graduate`,
`disagrees`, `compact`, `fix-ids`, `skipped`, `could-not-read`
(`MAINTENANCE_KIND_IDS`).

- **A title completes "these …" and is display text; the id is the interface.**
  URLs, heading anchors, `--request` and the JSON carry the id, and it never
  changes, because a release never gives existing notation a new meaning
  ([`checker-version-skew.md`](checker-version-skew.md), P0). The titles
  were Needs you, Unrouted, Waiting, Ready, Graduate, Disagrees, Skipped and Could
  not read until 2026-10-01; the ids are those names still.
- **Every section explains itself** in one line under its heading, painted with
  it (`sectionExplanation`), such as _Built, with no questions left. An agent
  turns it into a reference doc._ With no roadmap chosen, _Needs you_'s line is
  _Open questions, by document. Rule each, then Copy answers._, since there is no
  roadmap order for it to follow. _To fold into the ledger_'s is the page's own,
  _Ruled, and waiting to be folded into the body they govern. An agent compacts
  each._
- **On the planning page, `ready` is human information, not agent maintenance.**
  Its heading is _Not marked built_, with the same live count and document list:
  the saved stage has the `ready` role and there are no open questions. The
  explanation says _Decided, with no open questions, but not marked built.
  Vantage reads the document’s stage; it does not verify whether the work is
  built._ Documents not linked from any active roadmap section carry an **Off
  roadmap** badge. It has no Copy agent request button and is never included in
  Copy answers + maintenance, even through **All** or a saved preference;
  instead it offers a separate, read-first **Copy audit request** button
  (`readyAuditRequest`) asking an agent to verify built status against the
  codebase and git history without starting implementation. The CLI's existing
  section names and explicit request interface are unchanged; the page asks that
  interface only for the maintenance kinds it offers.
- **Each agent kind has an agent request** (`planningAgentRequest`), generated
  from the index each time it is asked for, so it names what the documents say
  now in the stage words `[planning.stages]` declares now, in code-unit order. It
  names the repository, then for each requested kind that holds an entry what the
  kind means, what to do and every entry — a question by path, line, id and title,
  a document by path and stage, a _Stage conflict_ document with its open
  questions' ids — and ends with how to verify: `vantage-check` on every changed
  Markdown file, then `vantage-check index`. Markdown only, because
  `vantage-check` reads any file it is given as Markdown, so a code file's `§N`
  comments would read as broken references. The six requests are the four agent
  sections, `compact` and `fix-ids`, in that order whatever order they are asked
  for in. What each asks:

  | Request                             | The agent is asked to                                                                                                                                                                                                                                                                                                                                                                                                                                   |
  | :---------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
  | Not on a roadmap                    | propose each question's place on a roadmap, with a one-clause reason, and leave priority to the human: show the proposals, and edit a roadmap only once they confirm the order                                                                                                                                                                                                                                                                          |
  | Ready to build                      | build each from its plan and give it a `built` stage; or, if one should not be built, ask the human and only with their agreement give it the `done` stage they choose                                                                                                                                                                                                                                                                                  |
  | Ready to graduate                   | write each as a reference document of the system as built, verified against the code, saying what it covers and the commit it was verified at, with the stage the repository's other reference documents carry (the `done` words are listed) or none; delete the design document and any plan written for it, repoint every link and citation of them in documents, code comments and tests, and keep every question id other documents cite resolvable |
  | Stage conflict                      | find which is wrong, the stage or the questions, and fix a wrong stage with an `open` one, or propose moving a follow-up question to a new document; rule and answer nothing, and ask the human for rulings                                                                                                                                                                                                                                             |
  | To fold into the ledger (`compact`) | compact each ✅ question: fold its ruling into the body it governs, add a Decision Ledger row keeping its id, remove its directive, and repair the links to its anchor                                                                                                                                                                                                                                                                                  |
  | Duplicate or stray id (`fix-ids`)   | make each listed id declared once, by its own question's directive: an id two questions declare stays on the question the comments and links mean and the other gets a new one, named in the reply; an id written in a title gets its directive. `idProblems` lists them, from the scan: a directive id no question holds, and an id a question's title names that no directive carries |

  **A waiting document is marked, not left out.** _Ready to build_ and _Ready to
  graduate_ keep a document whose own `depends-on` still waits, because
  `sections.ready` and `sections.graduate` mean that in the JSON and a published
  key keeps its meaning (P0). So the request says what holds it, as `(stage
DECIDED; blocked on docs/a.md)`: each `depends-on` entry that still waits, read
  from the index itself, never from the filter. When one of a kind's entries is so
  marked, the kind's paragraph ends _Skip any entry marked blocked: it waits on
  something else first._

  **The `done` role holds words that differ in meaning,** such as this
  repository's CURRENT for a reference and SUPERSEDED for a replaced design, so
  no request offers them as one choice: retiring a design leaves the word to the
  human, or names it when only one is declared, and a new reference document
  follows the repository's other reference documents.

  Each agent kind that holds an entry has a **Copy agent request** button on its
  sub-heading in _Maintenance_, for its own entries; the header's
  [Copy answers + maintenance](#67-answering-and-copy-answers) copies the requests
  of several kinds at once, after the answers. Both build the request in the
  browser when pressed, from the data in hand under the layout's roadmap and
  filter, the same data the kinds' live counts read
  ([§6.4](#64-needs-you-as-a-to-do-list)), so
  a request copies what its count says, offline and with nothing selected; print
  hides them. Their label reads _Copied_ for two seconds in room kept for the
  longer label, so nothing moves. The request names the repository by the root
  path `/info` reports, asked for once when the page opens and read only when a
  button is pressed; until it answers, by the repository's name in daemon mode,
  or `.`. `vantage-check index --request` prints the same text, naming the
  project root ([§13.2](#132-vantage-check-index)), so the two agree wherever the
  server serves a repository's root.

  **Under a [planning filter](#611-the-planning-filter), every request follows it.**
  The request covers the kept entries and gains one line after `Repository:`:

  ```text
  Filter: `path:/docs/design/x.md is:open`. Only the entries it keeps are listed.
  ```

  - **The line carries the canonical text with its unmatched terms left out.** An
    unmatched `path:` term keeps nothing, terms of one key are OR'd, and an
    unmatched `-path:` term excludes nothing, so leaving them out keeps the same
    entries, and the line stays a text `--filter` accepts. When every `path:` term
    without a `-` is unmatched, nothing is kept and there is no request; when only
    unmatched `-path:` terms are left, the text is empty and the request has no
    `Filter:` line.
  - **The text is a code span** (`codeSpan`), fenced with one more backtick than
    the longest run inside it and padded with a space where it starts or ends with
    a backtick, so the period after it is never read as part of a path.
  - **Every blocked-on fact comes from the index itself,** never from the
    filtered sections ([§6.15](#615-what-a-filter-does-to-the-sections)), so a
    kept Ready row is marked whatever the filter hides; `compact` reads the
    filter's test of each ✅ question (`keeps`), since no filtered section holds
    them.
  - **A not-understood filter is not applied,** so its request has no `Filter:`
    line and equals plain `--request`, and an unfiltered request gains nothing.
  - **The request is byte-equal to `vantage-check index --request --filter '<the
line's text>'`** for the same tree; the parity test runs Copy answers +
    maintenance, every kind checked and no answer pending, over every understood
    text in the fixture of forms whose request is not empty
    ([§6.19](#619-across-releases)).

- **An empty group or kind is not shown,** and neither is one a filter empties.
  Which groups and kinds there are is the layout's
  ([§6.4](#64-needs-you-as-a-to-do-list)): one that comes after it is counted in
  the updates slot until the next layout, and one whose count falls to 0 keeps its
  line. When a filter empties every section,
  [_Nothing matches_](#618-the-filters-counts-the-notice-and-nothing-matches) stands in their
  place.
- **The folded groups** are each a heading line with its count, closed until the
  reader opens it, its state remembered in this browser per group
  (`vantage:planningBlockedOpen`, `vantage:planningMaintenanceOpen`), read once a
  visit (`frontend/src/components/PlanningGroups.tsx`). _Maintenance_'s heading
  line names each of the layout's kinds with its live count, as _Maintenance 13 ·
  3 not on a roadmap · 4 not marked built_, on one line that never wraps. Opened, a
  group lists one row per item, never a card — a question by its document, id and
  title, a document by its path and badge, each a link — the first 100 of each
  list and then _Show all N_. The rows are the layout's: a row whose item has gone
  from the data in hand since is marked _Done_ and stays, and one that came after
  the layout is counted, not listed, until the next layout
  ([§6.4](#64-needs-you-as-a-to-do-list)). A _Blocked_ question row names what it waits on —
  an external blocker by its name, a target linked and badged — and the filter notice
  names each target a kept document waits on outside it
  ([§6.18](#618-the-filters-counts-the-notice-and-nothing-matches)). A
  question listed in a group is answered from its document.
- A document whose stage has the `done` role appears in no section.
- **Nothing needs you.** If no document outside the `done` role has an open
  question, the page says **Nothing needs you** among the notices; under a filter,
  _Nothing this filter keeps needs you_
  ([§6.15](#615-what-a-filter-does-to-the-sections)). Neither is said where the
  filter keeps no entry, since _Nothing matches_ says that. _Needs you_'s own end
  line says _Nothing needs you_ once no full card is painted
  ([§6.4](#64-needs-you-as-a-to-do-list)).
- **A question only another roadmap routes** is in neither _Needs you_ nor
  _Not on a roadmap_: it is routed, just not by the chosen roadmap. The page counts those
  questions beside its roadmap picker rather than listing them.
- If no roadmap routes — there is none, or every one is `done`, `skipped`,
  `unreadable` or `missing` — _Needs you_ lists every open question grouped by
  document, _Not on a roadmap_ disappears, and a single line says what the page looked
  for and how to point it at a roadmap ([§6.8](#68-several-roadmaps-on-the-page)).
- If no stages are declared, the three stage kinds disappear, and a single
  line says how to declare stages.

Every notice's wording is `PLANNING_NOTICES`, shared with `vantage-check index`
(P7).

### 6.3 The frame and the header

`g p` is slow if the page renders every card before it paints: React Router's
`BrowserRouter` wraps every navigation in a
[transition](https://react.dev/reference/react/startTransition), so the old page
stays on screen under the new URL until the new page's whole tree has committed.
So the route's first render is only the **frame** and an empty sections region,
and it commits inside the transition at once.

- **The header** is outside the pane that scrolls, so what is in it is always in
  view. It holds, left to right: the sidebar button and the view toggles — the
  contents column, full width, and **Expand all** / **Collapse all**
  ([§6.6](#66-question-cards)), which is drawn at every width, unlike the other
  two, and folds into the "⋯" with them; the repository breadcrumb in
  multi-repository mode (the redundant `root` crumb is omitted in a
  single-repository install to preserve room for the header controls; at narrow
  widths, the repository name remains available from the labeled
  collapsed-folders control); the **Overview** / **Questions** view selector, whose active label is the visible
  page identity and whose full page heading remains an accessible `h1` without
  repeated visible text; the **updates slot**, _Update · N_, whose
  room is kept from first paint and which never folds into the "⋯"
  ([§6.4](#64-needs-you-as-a-to-do-list)); **Review answers**,
  **Copy answers** and **Copy answers + maintenance**
  ([§6.7](#67-answering-and-copy-answers)). It is fitted by the viewer's yield
  steps (`frontend/src/lib/headerFit.ts`); at 1280 px with the sidebar open the
  shorthand labels go first — _Review answers_ and _Copy answers + maintenance_ —
  and the two copies' _Copy answers_ is the one that stays readable longest.
  _Update_'s word yields in the `labels` step with the other toolbar labels,
  which a phone's width reaches, so the repository's Folders control keeps its
  room; its list/check icon and count stay, and the icon is never an anonymous
  refresh arrow. While review reads have failed for 30 s the slot says
  _Offline since HH:MM · retrying_ with **Retry now** instead
  ([`planning-ownership.md` §8](planning-ownership.md#8-update-reconcile-and-selection-anchors)).
- **The frame** is the header, then, while the contents column is drawn, the
  planning outline with the roadmap picker at its head ([§6.9](#69-the-planning-outline));
  then the notices (_Not filtered_
  ([§6.18](#618-the-filters-counts-the-notice-and-nothing-matches)), first, then _Nothing
  needs you_, no roadmap, a listed roadmap not read, no stages, refused). The
  [filter line](#617-the-filter-line) stands above all of it, outside the frame,
  since the frame is not drawn in the error and refused states.
- **There is no section bar.**
  With the groups folded, the page's top is the filter line, _Needs you_'s heading
  and its first card, so a line naming the sections had nothing left to jump to. A
  link to a section's `#id`, or to a card's or a row's, still scrolls there once
  the sections render, unless the visit restores a scroll position of its own.
  Every count is written in one format, `1,200`.
- Once sections are on screen, the notices are drawn from the index those
  sections were laid out from, so they change in the commit of the next layout.
- **The sections fill the empty region** in one later commit
  ([§6.5](#65-page-inputs-and-one-commit)), below everything already painted,
  with the roadmap picker on _Needs you_'s heading line where the column is not
  drawn ([§6.8](#68-several-roadmaps-on-the-page)).
- **The first sections a visit shows start rendering only once the frame has
  painted** (`afterNextPaint`). On `g p`, the first layout's inputs were asked for
  on the `g` and are usually in hand when the frame commits, and rendering their
  cards at once would hold the main thread when the frame was due to paint.

### 6.4 Needs you as a to-do list

_Needs you_ holds the routed open questions of the chosen roadmap, in its order,
and nothing else: no open question no roadmap routes is appended. Those are
listed only when the reader scopes the page to them with `?roadmap=unrouted`, or
to every open question with `?roadmap=all`, both picker choices
([§6.8](#68-several-roadmaps-on-the-page)). Laid out in three parts
(`frontend/src/components/PlanningNeedsYou.tsx`,
`frontend/src/lib/planningLayout.ts`):

1. **Answered rows.** An _answered row_ _(coined by the to-do list design, 2026-10-08)_ is a question
   answered by a comment ([§6.7](#67-answering-and-copy-answers)), still waiting
   on the agent, drawn as its marker, id and title, then the answers it holds,
   and **Show**, which opens it into its card in place. The leaning a take filed
   is drawn apart from the comments the reader wrote — italic, behind a
   _Leaning_ label — because the reader did not write it, and it offers **Undo**
   while it is still the whole thread, muted once the agent has replied; each
   comment offers **Edit** while it is pending. Both are cut to `answerChars`,
   the whole of the text on hover. It has no chip: the answers themselves say what was answered. They
   come first, in roadmap order. The first 5 show, then _… N more answered · Show_
   opens the rest in place; the 5 is fixed ([OQ-TD9](#why-its-this-way)).
2. **Full cards.** The first _N_ questions that need you, as cards, _N_ the _page
   size_ _(coined by the same design)_: 10, 20, 30 or 50, default 10, remembered in this
   browser (`vantage:planningPageSize`) and read again at each layout
   ([OQ-TD8](#why-its-this-way)). The routed questions come first in roadmap
   order, then the unrouted ones, each card carrying the _Not on a roadmap_ mark.
   There is no character budget: the full cards of
   one layout paint in one commit, whatever the page size.
3. **The end line.** _M more need you · show 10 | 20 | 30 | 50_, choosing a size
   being both the setting and its effect. With nothing more, the sizes alone; with
   no full card painted, _Nothing needs you_. It follows the layout on screen, so
   it never says _Nothing needs you_ while a card is still shown.

The heading says _Needs you 12 · 15 answered_: the questions that need you, live,
whatever the page size shows, and the answered rows listed. A ✅ question is not in
_Needs you_ ([OQ-TD4](#why-its-this-way)), nor is a _Blocked_ one. A question no
roadmap routes is, at the end of the list, a card marked _Not on a roadmap_ and
counted with them, and it stays under _Not on a roadmap_ in _Maintenance_ as the agent's
routing worklist — the same question listed twice on purpose, once to rule and
once to route. The answered rows are not a read state: whether a
question is answered is read from the review store, and the page stores nothing
about which questions the reader has seen.

**There are no pages** ([OQ-TD5](#why-its-this-way), [OQ-TD11](#why-its-this-way)).
Page parameters in an address, such as `needs-you=3`, are ignored and dropped by
the in-place rewrite; no old link is honored.

**A layout** _(coined by the same design)_ is the page's arrangement of items: which items
it lists, in what order, as rows or as cards. Only the reader's own actions make
one: opening the page, a filter applied, a roadmap picked, a page size chosen, and
**Refresh**. The page lays out the load it last made a layout from, its _basis_
_(coined in `PlanningPage.tsx`)_, never the newest one; until the first layout is
on screen the basis follows the load. What the reader does in place changes only
the item they acted on ([OQ-TD9](#why-its-this-way)):

| Action                                                            | What it does                                                                                                                                                                          |
| :---------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A card's comment box closes holding text, or its leaning is taken | The card shrinks to an answered row where it is, and the first question past the page size, if any, joins the end of the cards. The focus, whose control went, goes to the row's Show |
| Undo on a take                                                    | The row opens back into its card where it is; the card that joined stays                                                                                                              |
| Edit on a row's comment, or a card comment's                      | The comment box opens on it; the row's, and the card's list, show the live reviews while it is open, and its text changes where it stands                                             |
| Show on a row, or its New reply                                   | Opens it into its card in place; the focus goes to the card's heading                                                                                                                 |
| _… N more answered · Show_                                        | Opens the rest in place; the focus goes to the first row it brought in                                                                                                                |
| A row opened by Show or Undo is answered again                    | It shrinks back to its row, and no second card joins                                                                                                                                  |
| Opening or closing a group, Expand all / Collapse all             | In place                                                                                                                                                                              |

A card shrinks when its box closes, never as it is typed in, and nothing the reader
does reorders _Needs you_: the next layout gathers the answered rows at the top.

The shrink is shown, not cut: answered in place, the card would otherwise be
replaced in one frame by its row and the next question, and the reader would see a
new question where they were reading with nothing to say the old one had gone. So
the carrier starts at the card's height, with a noninteractive copy of its
painted content. Its bottom edge sweeps up to the row's height while its title
moves toward the compact row's position and size and the rest dissolves. The
compact row takes over when the text handoff finishes. What is below moves up
with it, while its top and everything above it stay where they are on screen.
The green grows to a soft tint and stays; it never peaks and fades back.
Answered rows retain the same tint when a layout lists or remounts them.
The main app has this one fixed transition, with no user setting or URL override.
The read-only animation inspector at `/.vantage/planning-motion`
([`PlanningMotionPage.tsx`](../../frontend/src/pages/PlanningMotionPage.tsx))
can compare alternatives without changing it: it renders the page's own
`PlanningQuestionCard` and `AnsweredRow` from scanner-cut fixtures
([`planningMotionFixture.ts`](../../frontend/src/lib/planningMotionFixture.ts))
on an `inert` stage, captures their real `Animation` objects in a layout effect,
and writes no reviews. Frame 0 is the original question and frame 1 begins the
production effects; **Play from start** runs on the browser's native animation
clock, stepping at 60 fps pauses, backward seeks rebuild finished effects, and
`?t=<ms>` (`?t=before` for frame 0) opens paused on that clock.
`ForcedMotion` ([`forcedMotion.ts`](../../frontend/src/lib/forcedMotion.ts)) is
`true` inside the inspector and `false` elsewhere so the preview can show
full-motion frames on demand without changing the system preference.

A noninteractive copy of the already-painted card carries the text during the
collapse; it is hidden from assistive navigation and owns no review handlers or
state. Each element keeps its painted font metrics so the smaller row's styles
cannot move the text or controls before the collapse. Descendant IDs remain for
SVG references, but the copy has no navigable item identity. The copy is released
at the handoff; removing the row cancels its effects, and an explicit new layout
cannot replay an old departure. Focus waits for the visible **Show** control and
never takes it back from a reader who focused another control meanwhile.
For a reader whose system asks for reduced motion, or without browser animation
support, the final row and steady tint appear immediately. Only a card
answered here plays the transition, never a row a layout lists (`AnsweredRow` in
[`PlanningNeedsYou.tsx`](../../frontend/src/components/PlanningNeedsYou.tsx)).

Near the end of the list the page is shorter by the card once it has shrunk, and a
browser keeps a pane's scroll within what it holds: left alone, it would pull the
scroll back and slide everything on screen down as the row shrank. So the pane
holds the room the card gave up as padding at its end, only as much as the reader
was scrolled into, and gives it back as they scroll up, only once it is out of
view, so giving it back moves nothing either
([`scrollRoom.ts`](../../frontend/src/lib/scrollRoom.ts)). The row is drawn at the
card's height before any layout sees it, with reduced motion too: a layout that
saw it at one line first would already have pulled the scroll back. The browser's
scroll anchoring is left on throughout: with the row's top on screen it anchors on
the row or above it, neither of which moves. Turning it off for the shrink, as the
first version did, made it correct a stale anchor once it came back on, a jump of
the whole height the card gave up.

**Late data marks, and counts; it never lays out**
([OQ-TD10](#why-its-this-way), [§12](#12-late-data-never-moves-painted-content)).
An index update, reviews arriving, an agent's reply or an answer made elsewhere
changes text, numbers and marks on what is painted, never its layout. Each late
change marks the item it concerns (_New reply_, _Answered elsewhere_, _Done_,
_Newer than shown_, in the item's own line; the New reply mark adds a bar in
the item's left gutter), or is counted in the header's **updates slot**, _N updates
· Refresh_, or both. The count is one per item a new layout would bring in, take
out, change between row and card, or render again, and one for a reordered roadmap,
which is not counted again for the questions it moves; its title lists them by
kind, as _2 new replies, 1 new question, 1 done_ (`heldUpdates`). The reader's own
actions are never counted, nor marked: a question whose Answer… box is open on the
page, or closed there holding text this visit, is the reader's own answer, so its
card is never marked _Answered elsewhere_ while its box saves as they type; Undo,
and the card that joined for an answer, are no update. A card keeps the comment
list and the text it painted until the reader opens it or lays the page out again.
Blocks fetched for a row opened into its card are keyed by their document's content
hash as well as their place, so a row opened after an edit and a Refresh shows the
document as it is.

**Update** is refused while any comment box is open: the button is disabled
with "Close the open answer first — what you typed is saved"
([planning-ownership.md §8](./planning-ownership.md#8-update-reconcile-and-selection-anchors)),
and it never saves, restores or closes a box for the reader. Otherwise it
lays the page out from the data in hand, as opening it would, every mark
cleared, and reads every listed document's reviews again as its verification;
and keeps the
first item on screen at the same height, or _Needs you_'s top with none left, by a
scroll in a layout effect before the paint. Pressed from the keyboard, its button
goes as the count reaches 0, so the focus goes to the item it kept, or to _Needs
you_'s heading. Nothing applies held updates on its own: not a timer, not the tab
coming back into view, not a rescan finishing.

### 6.5 Page inputs, and one commit

- **The page inputs** of a layout are the card blocks of _Needs you_'s first page
  size of open questions and a few more ahead, from the scanner client, then of as
  many more as the answered ones among them leave short, once the reviews are in;
  the reviews of the documents their cards belong to, in one reviews request
  ([§9.3](#93-reviews-in-one-request)), asked for beside the blocks rather than
  before them; and every Mermaid diagram in those blocks, drawn into the viewer's
  SVG cache through `getMermaid()`, so the diagram renders at its full size on
  mount (`frontend/src/hooks/usePlanningPageInputs.ts`). A card that joins past
  the blocks fetched ahead is drawn as a preview card until asked for.
- **The sections render only from a complete set,** in one commit inside a
  transition: every full card of a layout in one commit, whatever the page size,
  since painting them in batches would push the end line and the groups down as
  later batches landed. A visit's first set also waits for the frame's paint, and on a page
  opened before its index was ready, for the Markdown pipeline's warm-up
  ([§6.10](#610-before-the-index-is-ready)).
- **A spinner** shows only if the wait passes a short delay, so an ordinary visit
  never flashes one.
- **Deadlines.** Reviews get a deadline of about a second: past it the sections
  paint without comments, and comments that arrive later go only into each card's
  reserved count. Mermaid gets the same: a diagram not drawn by then draws later
  into a fixed-height frame, scaled to fit.
- **A `stale` block** (one from another version of its file) refreshes its path,
  and the previous layout stays until the refresh lands and the blocks are asked
  for again.
- **An index update** (a push, a rescan) is late data
  ([§6.4](#64-needs-you-as-a-to-do-list)): it marks and counts, and the next
  layout the reader makes applies it.
- **Each set of inputs is cached** by repository, index version, chosen roadmap,
  applied filter and page size, a few kept. A set laid out for a filter the
  reader is typing is held apart, so typing never evicts a set another history
  entry was shown with ([§6.16](#616-typing-and-the-url)). A prefetch asks for the
  roadmap the page would choose: the remembered one, else the default, with no
  filter for `g p`, and the remembered page size. Returning to a history entry whose
  inputs are cached renders the frame and the sections in one commit and then
  restores the scroll, so the page never flashes at the top first.

> [!WARNING]
> **Pre-draw Mermaid through `getMermaid()`, never by importing `mermaid`.** The
> loader applies Mermaid's `secure` key list; a pre-draw that imported it directly
> would let a diagram's `themeCSS` rewrite the page's own keyframes.

### 6.6 Question cards

Each question appears as a card:

- **The question itself,** rendered by the viewer's own pipeline from its card
  block ([§10.4](#104-card-blocks)) in an embedded viewer, with everything outside
  the question's unit hidden, and laid out to be read
  (`frontend/src/lib/planningCardParts.ts`). Its bold title is the card's
  headline, after its status marker; its leaning paragraph — found by
  `LEANING_MARKER`, the one marker every reader of a leaning uses — is a block of
  its own; a filled-in `**Answer:**` is shown whole and an empty one not at all;
  the badges on links inside it are drawn muted. The rest is cut to a few lines
  while the card is folded (below). Every word shown is the document's, and what
  is not shown is hidden, not removed, so an answer's anchor reads the question as
  its document has it. The layout, and the fold the card opens with, are decided
  before the card paints, so nothing moves afterwards.
- **Its fold.** A folded card that hides anything — its first block runs past its
  lines, or blocks after it are folded away — fades its last shown line, which is
  the **cut** _(coined here)_: the end of that first block, where the reader sees
  the question stop. **Show full question** sits directly under it, in an element
  the card keeps at the cut inside the rendered question and that no anchor or
  hash reads (`REVIEW_UI_SELECTOR`); unfolded, the card offers **Show less** after
  the question instead. A question that fits its lines shows neither, and keeps
  no room for them. The fade is a mask over the text, so it dissolves into
  whatever the card is drawn on in every theme; in forced colors (Windows High
  Contrast) there is none, since it would dim the reader's own contrast. Both
  controls are buttons with `aria-expanded` and `aria-controls`, described by the
  card's headline, which tells one card's apart from another's in a list of the
  page's buttons. Pressing one keeps the card's top where it was on screen, unless
  folding would leave the whole card above the pane, when its top comes into view,
  and gives the focus the control had to what the press revealed: unfolding, the
  question itself, focusable for as long as it holds the focus, so reading goes on
  into the text it showed; folding, Show full question at the cut. Either is
  brought into the pane if the fold left it out — Show less, at the end of a long
  question with the card's top kept, would often be below it. A link in the cut-off
  lines that the reader tabs to unfolds the card, and nothing scrolls the folded
  block itself, so a folded card always opens on the start of its question. Paper
  prints every card unfolded, with no fade and no controls.
- **Its document,** by name, with that document's badge. The name opens the
  document in this tab, at its top, and saves the page's scroll position first
  (the card's `onOpenHere`), so **Back** returns to the same layout at the same
  scroll.
- **Its controls, which follow its state.** An open question offers **Take this
  leaning**, whichever name declared it, with the document row's default text
  when it states no leaning, **Answer…** and **Open document**. Only open
  questions are cards: a ✅ or 🔒 question is a row of _Maintenance_ or _Blocked_
  ([§6.2](#62-sections-top-to-bottom)), answered from its document.
- **Its marks** ([§6.4](#64-needs-you-as-a-to-do-list)): _New reply_, a button
  that opens the reply, with a bar in the card's left gutter; _Answered
  elsewhere_, _Done_ and _Newer than shown_, as text in the card's top
  line. Each is drawn in room the card already has, so a mark changes no card's
  height. The card's comment list is the one the layout painted until the reader
  opens it.
- **Whether it is answered by a comment** ([§6.7](#67-answering-and-copy-answers)),
  by the document row's own rule (`questionOffer`,
  [`inline-markup.md`](inline-markup.md#a-comment-on-a-question-is-its-answer)),
  so the card and the row never offer different controls for one question.
  While its own take is pending for the agent, _Leaning taken_ stands where
  Take this leaning would, with **Undo** while the take is the whole thread;
  while any other comment on it is, _Answered — waiting on the agent_, alone.
  Either way the answer is filed and Answer… goes. Once a take is no longer
  pending — the agent replied, or the reviewer dismissed it — the chip says
  so, _Leaning taken — the agent replied_ or _— dismissed_, and Answer… is back
  beside it, with Undo while the take is still the whole thread; Take this
  leaning is not offered again, which would file a duplicate. The comment is
  listed below, marked _waiting on the agent_ while it is pending.
- **Any comments already filed on it,** each marked _waiting on the agent_ while
  it is still pending, with **Edit** on a pending one that opens the comment box
  on it, painted with the card through the gate of
  [§6.5](#65-page-inputs-and-one-commit). Comments that arrive later go only into
  the card's comment count, which is always there, until it is opened.
- **Memoized.** A card re-renders only when its own question, block, badge or
  document's comments change: the page hands every card one stable callback
  taking the card's key, and badges are memoized per index version, so a review
  answer re-renders only its own document's cards.
- **Its id** is `pq-`, its document's path percent-encoded, `--`, and its
  question's `id=`, or `L` and its unit's first line when it has none
  (`planningCardId`). A question appears on the page at most once, so the id is
  unique.

**Expand all / Collapse all**, one of the header's view toggles
([§6.3](#63-the-frame-and-the-header)), unfolds or folds every card on the page
and sets how every card rendered later opens — in a new layout, on the next
visit. It is an icon with its name as its label, drawn at every width and folded
into the "⋯" with the other toggles. It is a display preference
like full width, not planning state: remembered under
`vantage:planningCardsExpanded` and followed across tabs, where another tab's
choice opens the cards rendered later its way and moves none on screen. Its label
names what a press does to the cards on screen, which the page's opening or this
tab's last press brought them to, so another tab's choice changes neither them
nor the label, and the first press here after it does what it says. A press is
announced to a screen reader, which does not read out a button's new name. A card
the reader folds or unfolds keeps that fold for the visit, across a new layout,
until the next press, which brings every card to the page's; with every card
unfolded by hand, Expand all still reads Expand all, and its press sets the
default and moves nothing.

**A preview card**, for a question whose card block is over the card limit, shows
its document's name and badge, the question's marker, title, state and leaning,
and two controls: **Show question** and **Open document**. _Take this leaning_
and _Answer…_ appear only once it is shown, since both need the rendered host
block for their anchor. Showing it renders the full card in place, unfolded —
the reader's own action, so the page may grow. Show question goes away with the
preview, so the focus it had moves to the card; while the block loads, the button
is inert rather than disabled.

**Open document opens the document in a new tab, at its top**, not at the
question. A new tab, because its icon, lucide's `ExternalLink`, says the link
opens elsewhere, and that is what a reader expects of it: it is a link with
`target="_blank"` and `rel="noopener noreferrer"`, whose accessible name adds a
visually hidden _(opens in a new tab)_. The planning page stays where it is in
its own tab, so Open document saves nothing on the way out; the document's name
above the question is the way to open it in this tab, with Back to return.
`AppLink` leaves a link with any `target` but `_self` to the browser, so a click
never navigates this tab as well. At the top, because a question that cannot be
answered from its own card usually needs the wider document, and no anchor can
point at "the context"; from the top, the contents column lists the question one
click away. Opening a document either way neither sets nor clears its persisted
review mode.

> [!WARNING]
> **A card's DOM holds its block's other questions.** A card renders the whole
> root-level block, and several questions are often items of one list, so a card
> must find its own host — the stamped element whose anchor block's line equals
> the question's `line` — and scope comments to its own unit, never by
> `getElementById` across the page. Hiding siblings also renumbers an ordered
> list, so the card sets `value` on the unit's `<li>` and its ancestors to their
> place in the document.

**The viewer's review mode follows the same rule.** It offers **Take this
leaning** and **Answer…** on open questions only, whichever name declared them,
never on a 🔒 or ✅ one, in one row at the end of the question, and the chip in
their place once a comment answers it. The Review toggle's count of questions
answerable in one click counts only the takes on offer. The contents column
still lists every question, in every state; the filter runs after
`documentQuestions`, never inside it
([`inline-markup.md`](inline-markup.md#the-one-click-open-question-answer)).

### 6.7 Answering, and Copy answers

**Answering** files a comment on the question in its own document. That comment is
**indistinguishable from one filed with the in-page button**: the same body, the
same anchor and the same fallback text, because the card takes that button's
route — `documentQuestions` over the rendered card, `buildWholeBlockAnchor`
over the host, the body read off the stamped element, and the request `addComment`
sends, posted for the card's document by `postCommentTo`. Filing does not reorder
the page.

**Copy answers** hands the answers to the agent in one trip. The button sits in the
header and shows how many answers are pending, in a slot reserved for a few digits
in tabular numerals that shows `–` until the count is known. It copies every
comment still pending for the agent on a question listed on the page — drawn as a
card or not, and under every roadmap: _Needs you_ under each
roadmap that routes, _Not on a roadmap_ and _Blocked_ — grouped by document. Choosing
another roadmap therefore never changes what it copies or its count. Under a
[planning filter](#611-the-planning-filter) it copies and counts the pending
comments on kept questions only (below). Each group
is the block that document's own Copy produces, and one set of responding
instructions closes the payload; a one-document payload is byte-identical to that
document's own Copy. The button is disabled when nothing is pending. Other
comments in the same documents are not included.

**Review answers** beside Copy answers explains that count without copying a
payload. `PlanningPendingAnswers` consumes the same pending groups, never a
second placement or reviews request. Its portaled menu groups comments by source
path, shows original text and the latest reviewer follow-up, and provides real
document links using the recorded source line when available. The line is a
historical location, not proof the block has not moved. Inspection changes no
review state; normal navigation saves the planning scroll position, and modified
clicks remain the browser's to open in another tab.

The menu bounds mounted previews with its own pagination; its current size is in
[Current values](#current-values). It uses `AnchoredMenu` for viewport placement
and keyboard navigation. In a folded toolbar it anchors to the persistent
Toolbar actions button, since entering a portaled panel closes that toolbar's
disclosure. Review answers is disabled while the pending count is unknown or
empty, but does not wait for the scanner's quote text needed by Copy answers.
Its list follows the same filter and reports excluded answers without listing
them as included. No read state, dismissal, or agent delivery is added.

Which comments belong to which listed question is decided two ways, never both for
one card:

- **A card rendered this visit** reports its exact scoping, from the rendered
  block. The report names what it was read from, the question and its document's
  comments, and it holds after the card leaves the page, until the index has
  another version of the question or the document's comments change.
- **Any other card** uses **placement**: a comment on document _d_ counts for listed
  question _q_ of _d_ when it carries a `question_id` and _q_ is the only listed
  question of _d_ with that id. A line never decides it, because a question's text
  can be replaced or moved and the line then names whatever now sits there. A
  comment without an id (every older one) is counted in `PendingAnswers.unplaced`
  and credited to no question until its card is rendered and verifies it by hash.

The page inputs' reviews request holds the full cards' documents and every
listed document holding a question that needs the human — open, or ✅ awaiting
compaction — drawn as a card or not, and under any roadmap (`needYouDocuments`), since a
comment in one of those can take a question off the numbers below. The reviews
of every other document any unfiltered section lists, the question documents and
every row's document too (`listedDocuments`), are fetched in a second reviews
request, once the sections paint or the reader changes the filter, whichever
comes first. So it covers every filter: opening a filtered link and then clearing
it, or typing any filter at all, makes no third request (D11), and a typed text's
page inputs wait for that request's answer rather than ask for their own.

**Copy answers follows the filter** ([OQ-PF2](#why-its-this-way)). With one agent
per piece of work, the agent for one piece gets that piece's answers and no one
else's.

- **Comments are placed over the unfiltered listed questions,** and only the
  groups and the set of answered questions are then narrowed to kept ones
  (`pendingAnswers`). Placement picks the innermost listed question whose unit holds
  a comment's line, so placing over kept questions alone would credit a comment on
  a hidden nested question, such as a ✅ one under `is:open`, to the kept question
  around it.
- **The payload and its count cover pending comments on kept questions only.** The
  button's tooltip and accessible name say how many pending answers the filter
  leaves out, and only when it leaves out some. Neither is visible text, so nothing
  in the header moves as reviews arrive, and the name still starts _Copy answers_.
- **The count is known once the listed questions' documents are read,** and is
  unknown only while one of them is: a row's document holds no listed question, so
  neither the second request's wait nor its failure holds the count back.

**A comment on a question is its answer** (the user's ruling of 2026-10-01). A
question is _answered by a comment_ _(coined here)_ while a comment pending for
the agent is on it, by the scoping or placement above: a take, an Answer…, or a
comment typed on any block of its unit in its document, which is how a reviewer
who does not take the leaning answers. Not the ✅ state, which the document's
marker gives; the question keeps its state and its place, and is answered for
exactly as long as the comment is pending. Then:

- **Its card says so** ([§6.6](#66-question-cards)), and Copy answers copies the
  comment, as it copies every pending comment on a listed question.
- **It stops counting as needing the human.** _Needs you_'s count, the picker's
  _(N need you)_, the line counting questions that need you on other roadmaps,
  and _Nothing needs you_ leave it out (`frontend/src/lib/planningAnswers.ts`),
  and _Needs you_ lists it as an answered row
  ([§6.4](#64-needs-you-as-a-to-do-list)), so the human sees what they answered;
  the heading counts those rows apart, as _Needs you 12 · 15 answered_.
- **A take no longer pending needs the human again.** Once the agent replies to
  a take, or the reviewer dismisses it, the take is not pending, so the
  question counts again; its card and its row say what became of the take and
  offer Answer… beside it ([§6.6](#66-question-cards)). Take this leaning is not
  offered again, which would file a duplicate: the question is answered again
  by a comment on it, or, while the take is the whole thread, by Undo and a
  fresh take.
- **`vantage-check index` does not subtract it.** The CLI reads documents and no
  reviews, so its counts are the index's alone; the page holds the reviews.

What these numbers read is late data on a page painted before its reviews, and
which reviews each reads depends on what it would move. **The picker's counts
and the other-roadmaps line** keep the room of the index's count, which an
answer only lowers ([§6.8](#68-several-roadmaps-on-the-page)), so they read
every review the page holds, the moment it arrives. _**Nothing needs you**_, which
adds a line, reads only the reviews of the **counted** documents _(coined here)_:
those whose reviews were held when the page opened, then every document whose
reviews are held when a set of sections commits — the first, a new layout — and
the document of an answer filed on the page. A document whose reviews first arrive
after its sections painted — past the reviews deadline, since every document
these numbers read is in the page inputs' request — waits for the next such
commit; a counted document's reviews changing is a change of data, which
applies at once ([§12.1](#121-the-rules), L1 and L2). Which items are answered
rows is decided when a layout is made, from the reviews in hand then; an answer
arriving later marks its card _Answered elsewhere_ until the next layout. Until 2026-10-01 every
number read the counted documents alone, and the documents another roadmap
routes came in the second request, so a cold visit counted none of their
answers until the reader picked another roadmap and came back.

**Copy answers + maintenance** (`frontend/src/components/PlanningCopyPanel.tsx`,
`frontend/src/lib/planningCopy.ts`) sits beside Copy answers and copies its
payload byte for byte, a blank line, then `planningAgentRequest` for the
_Maintenance_ kinds its panel checks, with the filter's `keeps`: what
`vantage-check index --request <kinds> --filter` prints for the same kinds and
filter, but for two things the checker cannot know. A release viewer names
itself in the request's _Verify:_ line, as `VANTAGE_VIEWER=<release> uvx
vantage-check`, where the checker writes `vantage-check`; and the page names the
repository by the root `/info` reports, `.` or a daemon's project name until it
answers, where the checker names its project root. With the same root and no
viewer release, as in a development build and the parity tests, the two are byte
for byte the same ([OQ-TD7](#why-its-this-way)). It replaced Copy all agent
requests.

- **Its count is the total it copies:** the pending answers and every checked
  kind's items, live and filtered as the groups count them, in room for four
  digits, left-aligned so a count that grows moves no painted text.
- **Its panel** opens below it. A **▾** at the button's right end, a button of
  its own, opens it by click, tap, Enter, Space or ↓, the focus going in when the
  keyboard opened it; hover opens it after the pointer has rested on the button
  for 200 ms, and it stays while the pointer is on the button or the panel,
  closing 300 ms after it leaves both; a touch never counts as hover. Esc, which
  gives the focus back to the ▾, or a press elsewhere closes it; focus alone never
  opens it. It reads the sentence _Your answers, the same as Copy answers, plus
  the maintenance this page found for the agent._, **All · None**, a row _Your
  answers_ with no checkbox, a checkbox row per kind (_Not on a roadmap_, _Stage
  conflict_, _To fold into the ledger_, _Ready to graduate_)
  with its live count, 0 shown with the checkbox kept, and a total row _Copied
  N_. _Not marked built_ is information for the human, never agent maintenance,
  so it is not offered. _Too large_ and _Unreadable_ have no request either.
- **The checkboxes are one preference,** the kinds left out, comma-separated,
  under `vantage:planningCopyLeftOut`, followed across tabs; absent, all offered
  kinds are checked. Unoffered ids, including an old `ready` choice, are ignored.
  **All** and saved choices cannot add not-marked-built documents to the copy.
- **Greyed out, never disabled:** with no kind checked, which would copy nothing
  Copy answers does not, or a total of 0, or while Copy answers' quoted lines are
  still on their way (below), when Copy answers is disabled, the button is
  `aria-disabled` and a press copies nothing; the panel still opens from it, or nothing could check a
  kind again. Its accessible name stays _Copy answers + maintenance N_, and a
  polite live region says it copied.

**Quoted context comes without the text.** The scanner client fetches only the
documents holding pending comments, returns only the lines each quote needs (the
anchor line and a couple either side), and drops the text. It does this when the
pending set changes, so the click stays synchronous: some browsers drop the user
activation a copy needs across an `await`. The button is disabled, never hidden,
while any group's lines are still coming.

### 6.8 Several roadmaps on the page

**The roadmap line** stands on _Needs you_'s heading line, the list the roadmap
orders, shown only when two or more roadmaps route; where _Needs you_ is not drawn, on a
line of its own at the top of the sections. With one roadmap, or none, there is no
line. While the contents column is drawn, the picker stands at the head of the
planning outline instead, so there is only ever one picker.

- **The picker** is a searchable popover with the visible label **Roadmap**
  (`frontend/src/components/RoadmapPicker.tsx`). Its choices are grouped under
  three headings, in this order:
  - **Scope**: _All open questions_ (`roadmap=all`), every open question across
    all roadmaps and off-roadmap documents, and _Not on a roadmap_
    (`roadmap=unrouted`), the open questions no roadmap routes. Each carries its
    count.
  - **Needs you · most first**: every roadmap that routes, ordered by its _Needs
    you_ count, highest first, each by its full repo-relative path followed by
    that count less the questions answered by a comment
    ([§6.7](#67-answering-and-copy-answers)).
  - **All clear · alphabetical**: the roadmaps that route and need no question
    from the reader, by path.

  Every such file is usually named `roadmap.md`, so the path is the only name that
  tells them apart, and it is never shortened. The drawn count keeps the room the
  index's count takes, so a count lowered after the line painted moves nothing.
- **After the picker,** when some questions need you only on other roadmaps, the
  line says so: _3 more questions need you on other roadmaps_. It counts the open
  questions another roadmap routes and the chosen one does not, each once, less
  those answered by a comment, and keeps the room its index count
  takes; with every one answered it says _No more questions need you on other
  roadmaps_. It is text, not a control.
- **Which roadmap is chosen,** in order: the URL's `roadmap=`, when it names one
  that routes; else the one this browser remembers for this repository, when it
  still routes; else the default roadmap. With two or more roadmaps the page then
  writes the choice into the URL in place, with no history entry, so a copied link
  shows the same roadmap to anyone; with fewer it removes the parameter. Both
  spellings of an escaped `/` are read.
- **Picking a roadmap** replaces the URL's `roadmap` with no history entry, and
  makes a new layout ([§6.4](#64-needs-you-as-a-to-do-list)). It also remembers the choice, in `localStorage`, per origin,
  keyed by the repository. Only a pick is remembered, never a visit to a URL that
  names one. The remembered choice is read once per visit, so another tab's pick
  never swaps _Needs you_ under a reader part-way through answering it, and
  storage that fails remembers nothing and says nothing. A pick keeps the filter:
  it writes the applied filter into the query it writes, so one the idle pause
  still owes is written in the same replace ([§6.16](#616-typing-and-the-url)). A
  pasted planning link that names a roadmap chooses it in the same replace as its
  filter, and, like a URL that names one, is not remembered
  ([§6.17](#617-the-filter-line)).
- **Under a filter, the counts are of kept questions.** Each roadmap's count in the
  picker, the page's recount of it less the answered, and the other-roadmaps line
  count only the questions the filter keeps, and the filter never changes which
  roadmap is chosen. Their room is the frame's unfiltered sections' counts
  (`frameRooms`), which no filter can raise, so a filter applied as the reader types
  moves nothing on the line, as answers lowering a count do not.
- **The end-of-roadmap handoff** stands below _Needs you_, not in the picker. It
  is drawn when the scope has questions waiting elsewhere, or a filter narrows
  the list: _End of_ the scope, or _All caught up on_ it once no question there
  needs you, with actions to the next roadmap with the most questions, to the
  picker, to _Not on a roadmap_ and to all open questions, and to clear the
  filter. A scope of _All open questions_ offers no question elsewhere.
- **The swap is a new layout.** The picker shows the roadmap asked for at once;
  _Needs you_ and the line's own count change together in one commit once the
  new layout's inputs are in hand, with the spinner beside the picker in room
  kept for it.
- **When the chosen roadmap stops routing** — deleted, renamed, excluded or given a
  `done` stage — the page falls back as above and rewrites the URL in place, at
  the next layout.

**The notice names what was looked for.** When no roadmap routes, one line says
why, in words the page and `vantage-check index` share (P7): that nothing named
`roadmap.md` was found, or which roadmaps were found or listed and why each does
not route, and the remedy that fits. When every roadmap was read and is retired by
a `done` stage, the remedy is its stage, since the path is right and finding by
name would find the same file. When at least one roadmap routes and a _listed_ one
is `missing`, `skipped` or `unreadable`, a notice names it; a
`done` listed roadmap gets no such line, since a `done` stage is a deliberate
retirement, and neither does one found by name, since _Too large_ and
_Unreadable_ already list it. The words are `PLANNING_NOTICES.roadmapNotice` and
`ROADMAP_STATE_PHRASES`.

### 6.9 The planning outline

The contents column shows the planning outline, titled **On this page**, since it
is no longer a document's contents,
drawn from the layout on screen (`frontend/src/lib/planningOutline.ts`,
`frontend/src/components/PlanningOutline.tsx`). Its navigation landmark is named
_On this page_ too.

- **The documents of _Needs you_'s full cards,** in list order, each by its file
  name with the folder under it and, after the name, how many of its questions
  need you in the layout, cards and the rest; up to a cap, then a line with how
  many more. Clicking one scopes the page to that document — it applies
  `path:/<its path>`, setting the document's filter as its own planning-page
  link does ([§6.14](#614-what-is-not-understood-and-canonical-text),
  [OQ-PF4](#why-its-this-way)) — and adds a history entry before scrolling
  to its first card, 16 px below the pane's top as the contents column brings a
  heading (`ANCHOR_MARGIN`), and focusing its first control. **Back**, beside
  the filter box, restores the preceding view's exact filter and query, not
  merely an unfiltered list; browser Back and Forward work too. A typed filter
  whose idle URL write is pending is saved into the preceding entry first.
  The Back control is offered only for scoping reached through the outline,
  not a document-filter link opened directly, and ordinary filter edits end
  that scope. A path no filter can name, or the filter already applied, is the
  scroll alone. The cards above it
  draw the fold controls at their cuts in a pass of their own
  (`afterClampMeasures`), so the scroll is made again once they have, before
  anything paints. The count wraps under the name rather than take its width:
  the file name wins (S6).
- **Then one line each** for the answered rows, _Blocked_ and _Maintenance_, with
  their counts: the answered rows while there are any, a group while the layout
  has it, its count live, so a group whose count falls to 0 keeps its line and a
  group that comes late adds none. Clicking the answered line goes to the first
  answered row; a group's goes to its heading and gives it the focus, opening the
  group first. _Blocked_'s line has _Blocked_'s explanation as its tooltip.
  _Maintenance_'s items are not listed.
- **It follows the scroll.** The document whose card is at the top of the pane,
  or the line whose part it is, is marked; scrolled to the end, the last on
  screen is.
- **Every entry is a link,** to the page with the entry's target as the fragment,
  as `#pq-plans%2Fb.md--L12` or `#maintenance`; a row's id, which a link may
  name, is `pr-`, its section, `--`, and its path encoded. A document's differs:
  it carries the filter that scopes the page to that document, so a modified
  click opens what the plain click would have shown. A page opened on such a link
  scrolls to that entry once its sections are in, where the click would have, and
  so does one whose query the page rewrites as it opens: the rewrite keeps the
  fragment. Under a filter every link carries the whole query, `filter=` in the
  link encoding ([§13.5](#135-handing-the-human-a-filtered-page)), so its address
  reads back whole when pasted into the box.
- **The milestone headers.** When the roadmap's milestones are headed (`##`), the
  outline groups its documents under one heading per milestone, each with its
  open-question count, _On this page_ ending with the last. Without headings it
  lists the documents flat, as before.
- **The roadmap picker** stands at its head when two or more roadmaps route, its
  path and count whole, wrapping in the column's width. On a narrow screen, where
  the column is not drawn, it is on _Needs you_'s heading line. Nothing of the
  column is drawn before the outline is, its head included: a label painted first
  was pushed down by the picker arriving above it.

### 6.10 Before the index is ready

- **One fixed-height progress line** stands where the sections will be: _Reading
  planning documents…_ until the stream's header arrives, then _Scanning planning
  documents: 412 of 1,000_, updated at the scanner's progress rate. The total is the
  header's candidate count.
- **When the index is ready**, the notices and the sections replace that line in
  one commit, the roadmap line with them. The box that held the progress line is
  removed, never reused: reused, it was a painted box the roadmap line, inserted
  above it, pushed down, which the browser scores as a layout shift on every cold
  load.
- **The Markdown pipeline is warmed once while the index builds**
  (`frontend/src/lib/warmMarkdown.ts`), after the progress line has painted, over
  a few short samples of what a card holds, one per task, and the first sections
  wait for that run. The pipeline's first run in a page load costs several times
  any later one — none of its code is compiled yet, and syntax highlighting builds
  its grammars — and React yields between cards but cannot split one, so without
  this the first card is a long task on a direct load. A page opened with its index
  ready skips it: `g p` comes from a document, which ran the pipeline.
- **A rescan** keeps a thin absolutely-positioned progress bar, which moves nothing.
- **Refused and failed** builds show their messages ([§15](#15-failure-modes)).

### 6.11 The planning filter

A **planning filter** is one line of text, such as `generator path:docs/design
is:open`, deciding which entries of the page's sections are shown. Words and quoted
phrases search what the index holds about each entry, as case-insensitive
substrings; `path:` narrows to the paths that hold its text and `is:open` to open
questions; a leading `-` excludes ([§6.12](#612-the-filter-language)). Three readers
read it with one parser (F1): the [filter line](#617-the-filter-line)'s Filter box,
the page's `filter` URL parameter, and `vantage-check index --filter`
([§13.4](#134-vantage-check-index---filter)).

- **One parameter, one flag, one box.** The URL parameter is `filter` and the flag
  is `--filter`, one word a person reads three times; neither collides with a
  section id or with `roadmap`. Given more than once, the values join with one
  space, in order, which is what typing both into the box gives. An empty or
  all-white-space value is no filter, and the page then removes the parameter, so
  an unfiltered URL never carries one.
- **Applied after derivation** (F2). The page derives the sections over the whole
  index, under the chosen roadmap, as it does unfiltered, and `applyPlanningFilter`
  then returns sections of the same shape with entries removed and none reordered.
  Every consumer that reads sections picks the filter up unchanged: the layout, the
  groups and their counts, the outline, the filter line's counts and the agent
  request. The filter notice still names
  the blockers a filter hides, and routing still uses the roadmaps it hides,
  because neither is recomputed ([§6.15](#615-what-a-filter-does-to-the-sections)).
- **Plain data across the module's boundary.** A parsed filter (`PlanningFilter`)
  is one of three kinds: none; understood, with its canonical text, its terms and
  its unknown keys; or not understood, with the first term it cannot read or,
  where there is no term to name, the reason. It holds no compiled matcher: the
  matchers are compiled once per filter object, and the searched fields are
  lowercased once per question, document and entry object of the index, each kept
  beside its object in a `WeakMap`. So typing lowercases nothing twice, and an index
  update that keeps an object keeps its fields.
- **The predicate is cheap and the cards are not.** Matching takes a few
  milliseconds even at 20,000 questions, so no keystroke waits on it; what a
  keystroke costs is laying the page out and rendering the cards it brings in
  ([§18](#18-scale-targets-and-what-has-been-measured)).

> [!WARNING]
> **Do not filter the index before deriving.** A `depends-on` target missing from
> the index never waits, and routing needs every roadmap and its link targets, so a
> trimmed index moves blocked questions out of _Blocked_; with the roadmap filtered
> out too, as `path:/docs/design/x.md` does, _Needs you_ loses its order and its ✅
> questions, and the page shows a false _No roadmap_ notice.
> [§8.4](#84-the-index-on-the-main-thread) forbids trimming the index for a reason
> of its own.

> [!WARNING]
> **Keep `filter.ts` out of a runtime import cycle.** It imports `sections.ts`,
> `guide.ts` and `model.ts`, and nothing but the module's `index.ts` imports it back
> at run time: `sections.ts` takes the filter's types with `import type` and its
> limits from `filterLimits.ts`, and `codeSpan` lives in `guide.ts`. A cycle builds
> `PLANNING_NOTICES` before its imports exist.

### 6.12 The filter language

```text
filter    = [sp] [ term *( sp term ) ] [sp]
sp        = 1*( SP / HTAB / CR / LF )
term      = [ "-" ] ( qualifier / text )   ; a leading "-" is always an exclusion's
qualifier = key ":" value                  ; when the part before the first ":" is a key
key       = "path" / "section" / "is"      ; lowercase only
value     = pattern / quoted               ; after "is:", only a bare "open"
text      = word / quoted
word      = 1*wchar
wchar     = any code point except SP, HTAB, CR, LF, DQUOTE and the excluded code points
pattern   = 1*wchar                        ; a "*" in it is a wildcard
quoted    = DQUOTE 1*( qchar / "\" DQUOTE / "\" "\" ) DQUOTE
qchar     = any code point except DQUOTE, "\" and the excluded code points
```

- **The colon rule.** A term is a qualifier exactly when the part before its first
  `:` is `path`, `section` or `is`, and it must then read as one, or it is not understood.
  Every other term is a text term, colon or not: `stage:ready`, `Note:`, `http://x`
  and `Path:docs` are all searched as text.
- **A `"` opens a quote anywhere in a term,** and white space inside quotes does not
  split. So `a"b c"` is one term, which is not understood, because a quote may only
  wrap a whole value.
- **One leading `-` is the exclusion's.** What follows it is read as a term on its
  own, so `--x` excludes the text `-x`, and a lone `-` is not understood.

Text the grammar does not produce is not understood, and so is text it produces
that [§6.14](#614-what-is-not-understood-and-canonical-text) lists. To name a term,
in the notice or in an exit-2 message, the text is split at white space outside
double quotes, and an unclosed quote runs to the end of the text.

| Term                                          | Matches                                                                                                                                    | Entries it can keep |
| :-------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------- | :------------------ |
| A text term: `generator`, `"command surface"` | An entry one of whose searched fields holds it as a substring, compared after `toLowerCase` on both sides                                  | Every kind          |
| `path:<pattern>` or `path:"<literal>"`        | The entry's path ([§6.13](#613-path-patterns)): for a question, its document's; for a row, a _Too large_ or an _Unreadable_ entry, its own | Every kind          |
| `section:<value>` or `section:"<phrase>"`     | A question a roadmap routes, when the `##` heading its link sits under (`heading`) holds the value as a case-insensitive substring. An entry no roadmap routes has no heading and matches no `section:` term: _Not on a roadmap_, a Blocked question the chosen roadmap does not route, and every row | Every kind          |
| `is:open`                                     | A question the index reads as open: its marker holds neither 🔒 nor ✅, so 💬, 💬 🤷 or no marker                                          | Questions only      |

**An entry is kept when it passes all five tests** (`filterKeepsQuestion` for a
question; the row tests inside `applyPlanningFilter` for the rest):

1. **Path.** The filter has no `path:` term, or one of them matches the entry's
   path. Terms of one key are OR'd, because a document has one path.
2. **Section.** The filter has no `section:` term, or the entry's roadmap heading
   holds one of them. Terms of one key are OR'd, as `path:` terms are: `section:v0.9
   section:v1.0` is either milestone. An entry with no heading fails it, so a
   positive `section:` term keeps no unrouted question and no row.
3. **State.** The filter has no `is:` term, or the entry is a question whose state
   one of them matches. A row has no state, so any `is:` term drops it.
4. **Text.** Every text term matches the entry, in any order, each in a field of
   its own choosing. Text terms are AND'd, as words in a search box are.
5. **Exclusions.** No exclusion matches the entry: a `-path:` term its path,
   a `-section:` term its heading, `-is:open` an open question, and a `-` text term one of its searched fields.
   `-is:open` never drops a row, which has no state, and `-section:` never drops
   an entry with no heading: it keeps every unrouted question and every row.

**How a text term is compared:**

- **Substring, case-insensitive, literal.** The term and each field are lowercased
  with JavaScript's `String.prototype.toLowerCase`, and the term must occur in the
  field. Nothing is a wildcard: `*` and `?` are themselves. Nothing is normalized,
  so an NFD `é` does not match an NFC one, and `ß` is not `ss`.
- **A quoted phrase is one substring,** spaces included: `"command surface"` matches
  a title holding those two words together, and not one holding them apart.
- **One field at a time.** A term never spans two fields, so the phrase `"x.md
design"` cannot match a row by the end of its path and its stage together.
- **The index's own strings.** A question's title is its bold title as the scanner
  flattens it, and its leaning the directive's `leaning=` as the index holds it; a
  document's `stage` and `next` are its frontmatter values as the index holds them.
  A field the index holds as `null` matches nothing. A question the index cannot
  resolve is matched by its reference's id and path alone, and any `is:` term drops
  it.
- **No match is an answer, not an error.** A text term that matches nothing leaves
  an empty result, which the notice counts and _Nothing matches_ explains
  ([§6.18](#618-the-filters-counts-the-notice-and-nothing-matches)); it is never an unmatched
  term.

**The rest of the rules:**

- **An unknown key draws a hint.** A text term whose part before its first `:` is
  one or more lowercase ASCII letters, is not a key, and is not followed by a `/`
  gets a line in the notice saying that word is not a filter key, which the page
  says in its counts' tooltip
  ([§6.18](#618-the-filters-counts-the-notice-and-nothing-matches)). So `stage:ready` and
  `-title:x` draw one; `http://x`, `Note:` and `Path:x` do not, and neither does a
  quoted phrase.
- **`is:open` keeps a question answered by a comment.** The index reads no
  comments, so the question stays in _Needs you_, as an answered row
  ([§6.4](#64-needs-you-as-a-to-do-list)). That collision is also why a value for ✅
  questions would never be `answered`: the page already calls a question with a
  pending comment _answered_.
- **`path:<doc> is:open` is every question the human needs to answer** for
  `<doc>`. It keeps the 💬 and 🤷 questions under _Needs you_ and under _Not on a
  roadmap_, counts those on other roadmaps, whose roadmaps the notice names, and
  leaves out ✅ questions, which are the agent's to compact, and 🔒 ones, which cannot
  be answered yet and which the notice counts. Under `path:` alone the same link
  also lists the document's rows and its ✅ questions.
- **`path:` searches the path alone.** A word holding a path's text matches that
  path too, and a question's id, title or leaning and a row's `stage` or `next`
  besides. What `path:` adds is pinning to the path's start, wildcards, and being a
  [kept document](#2-terms)'s test, which the unmatched rule and the notice's paths
  clause count.

> [!WARNING]
> **Lowercase each field on its own, and never join the fields into one string:** a
> term would then match across two of them. **Split at space, tab, CR and LF
> only:** JavaScript's `\s` also matches U+00A0 and U+2000 to U+200A, which are
> characters a term holds, in a word and a bare `path:` value alike.

### 6.13 Path patterns

**A `path:` value is found anywhere in the path, case-insensitively; `*` stands for
any characters within one folder or file name and `**` for any characters across
folders, except that a `**` that is a whole folder name, as in `docs/**/x.md` or a
leading `**/`, stands for zero or more folders; a leading `/` (or `./`) pins it to
the start of the path.** A quoted value is the same with every character literal,
`*` included, and spaces allowed. That is the `path:` qualifier of
[GitHub's code search](https://docs.github.com/en/search-github/github-code-search/understanding-github-code-search-syntax#path-qualifier),
without its `?` and its regular expressions ([OQ-PF1](#why-its-this-way)).

| Form                      | Keeps                                                                                                                                                                                      |
| :------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `path:docs/des`           | `docs/design/a.md`, `x/docs/design/a.md` and `docs/designx/d.md`: every path holding that text. So each keystroke of a path keeps what the finished path does, and more                    |
| `path:filter`             | Every path holding `filter`, in a folder's name or a file's                                                                                                                                |
| `path:/roadmap.md`        | The root's `roadmap.md`, and any path that starts with that text, such as `roadmap.md.bak`; not `docs/roadmap.md`, which `path:roadmap.md` keeps too                                       |
| `path:/docs/design/x.md`  | That file: what Vantage and the checker write for one document ([§6.14](#614-what-is-not-understood-and-canonical-text))                                                                   |
| `path:*.md`               | Every Markdown file                                                                                                                                                                        |
| `path:/docs/*.md`         | The `.md` files directly in the root's `docs`: a `*` stays within one name. A value need not reach the path's end, so it also keeps `docs/a.md/inner.md`, under a folder named like a file |
| `path:/docs/**.md`        | Every `.md` under the root's `docs`, at any depth: `**` crosses folders                                                                                                                    |
| `path:/docs/**/x.md`      | `docs/x.md`, `docs/a/x.md` and `docs/a/b/x.md`: a `/**/` is zero or more folders                                                                                                           |
| `path:**/x.md`            | The root's `x.md` and every `x.md` in a folder, and not `ax.md`: a leading `**/` is zero or more leading folders                                                                           |
| `path:DOCS/Design`        | What `path:docs/design` keeps: case is folded on both sides                                                                                                                                |
| `path:"docs/my notes.md"` | That text, the space included. Quoted, a `*` is a `*`                                                                                                                                      |

- **How it is compared** (`pathMatcher`). The value and the path are both lowercased
  with `toLowerCase`, as a text term and its fields are. Quoted, or with no `*`, the
  value must occur in the path, or start it when it has a leading `/`. Bare, each
  lone `*` matches any run of characters holding no `/`, each run of two or more `*`
  any run at all, and the rest is literal, with one exception. A run of two or more
  that is a whole folder name, between two `/` or leading the value with a `/` after
  it, matches together with that `/` zero or more whole folders, each with its `/`;
  leading the value, those folders lead the path, as a leading `/` would pin it.
- **The match never backtracks** (`globSteps`, `globMatcher`). A bare value with a
  `*` becomes a list of steps, one per UTF-16 code unit of its literal text and one
  or three per run of `*`, and every step the path could have reached so far is
  tracked at once, one code unit of the path at a time. So a match takes time in
  proportion to the path's length times the value's, whatever the value holds, and
  no short value can stall the page or the checker. A value of 2,041 code
  points, about as long as the code-point limit lets a filter be, took 301 ms over
  1,000 paths of 200 characters, in one run on a shared machine on 2026-10-06. Until
  `b5a0860` the value was one regular expression, which backtracks, and a short one
  such as `**a**a…**b` over one path of repeated letters took seconds.
- **Nothing else is special.** `?`, `[`, `#`, `!`, `\` and `+` are themselves, and
  so are `//`, `.` and `..`. A `/` that does not lead is a character of the text:
  `path:docs/` keeps every path holding `docs/`, at any depth.
- **A whole-folder `**` is zero or more folders,** as gitignore and GitHub's code
  search read it. `path:docs/**/x.md` keeps `docs/x.md` as well as `docs/a/b/x.md`,
  and not `docs/ax.md`; `path:**/x.md` keeps the root's `x.md` and not `ax.md`, nor
  `docs/ax.md`. Beside other characters, or with no `/` after it, it is still any
  characters: `path:docs/**x.md` keeps `docs/ax.md` and `docs/a/x.md`,
  `path:de**/c.md` keeps `docs/design/sub/c.md`, and `path:docs/**` keeps what
  `path:docs/` keeps. At its least a whole-folder `**` is none, so a trailing `/**/`
  adds nothing (`path:docs/design/**/` keeps what `path:docs/design/` keeps), and
  `path:**/` keeps every path. Until `b5a0860` a whole-folder `**` was any
  characters too, so `path:docs/**/x.md` needed a folder between `docs` and `x.md`,
  which neither gitignore nor GitHub asks for.
- **A value has no end.** It only has to occur in the path, so a trailing `*` adds
  nothing: `path:/docs/design/search*` keeps exactly what `path:/docs/design/search`
  keeps, `docs/design/search/old.md` and `docs/design/searchlight/x.md` included. A
  `*` stays within one name only where text follows it.
- **A leading `/` pins, and one leading `./` reads as `/`,** as `roadmap=` reads it.
  A value pinned to the start still keeps a longer path: `path:/docs/x.md` keeps
  `docs/x.mdx` too.
- **Only case is folded.** An NFD spelling does not keep an NFC path, and `ß` is not
  `ss`. Where a repository holds `Docs/x.md` beside `docs/x.md`, a value keeps both;
  the notice counts the kept paths, and a planning tree that tells two paths apart
  by case alone is rare.
- **An exclusion matches the same way.** `-path:<value>` drops exactly what
  `path:<value>` keeps.
- **Matched in the filter module alone.** `[planning] include` and `exclude` stay
  gitignore patterns, read through the port of the server's matcher
  ([§3.1](#31-candidates-and-planning-documents)), which `path:` does not use:
  `include` decides what is indexed, and `path:` what is shown of it. A filter keeps
  each path's verdict beside its compiled terms, since a page tests one path once per
  entry it holds.

> [!WARNING]
> **Do not route `path:` through `compileIgnorePatterns`, nor read a last `path:`
> value as a prefix while it is typed.** The first build matched whole folder and
> file names, gitignore-style, and kept nothing while a path was typed: `path:d` …
> `path:docs/desig` each kept no entry ([OQ-PF1](#why-its-this-way)). A prefix
> reading of the last term would make the page read a text one way and the URL and
> the checker another (F5).

### 6.14 What is not understood, and canonical text

Each of these makes the whole filter **not understood**, and so applied not at all
(F3). They are texts whose meaning the reader cannot have spelled clearly; none is
held back for a later release ([OQ-PF7](#why-its-this-way)).

- **Quotes and escapes:** an unclosed quote; a quote that does not wrap a whole
  value, as `a"b"`, `"a"b` or `path:docs/"a".md`; inside quotes, a `\` followed by
  anything but `"` or `\`; and an empty quoted value, `""` or `path:""`.
- **A lone `-`**, an exclusion of nothing.
- **A qualifier whose value the language cannot read:** an empty value, `path:`,
  `section:` or `is:`; and an `is:` value other than a bare `open`, such as `is:closed`, `is:Open`
  or `is:"open"`. Any other `path:` or `section:` value is understood, whatever it holds.
- **An excluded code point in any term:** a control or an invisible format
  character, or a lone surrogate. Tab, CR and LF outside quotes are white space,
  which separates terms, so only inside quotes do they count. They are a fixed table
  in the filter module ([Current values](#current-values)), never the engine's
  Unicode data, so a browser and the checker agree on every one. A word holding a
  zero-width space would otherwise match nothing, and say nothing about why.
- **Too long:** more terms, or more code points, than the filter module's limits
  ([Current values](#current-values)). Tests configure the limits down rather than
  build long inputs, and only the code points within the limit are ever split.

A not-understood filter names the first term it cannot read, and gives a reason only
where there is no term to name: past the code-point limit, then past the term limit
(repeats counted), then an unclosed quote. It is never rewritten, never partly
applied and never read as text. Once applied, by an Enter or from a URL, the page
keeps it in the URL and the box exactly as written, so it can be fixed.

**Canonical text.** The URL holds an understood filter in its canonical text, and
the checker echoes the same text. The box shows it after an Enter, and never
rewrites what the reader is typing ([§6.16](#616-typing-and-the-url)).

1. Each term is written by the rules below. The terms are then joined by one
   space, in the order written, and a repeat of an earlier term is dropped.
2. In a bare or quoted `path:` value, one leading `./` becomes `/`, which means the
   same. A leading `/` stays, since it pins the value to the path's start; its case
   stays too.
3. A quoted `path:` value is written bare when bare it reads the same: it holds no
   white space, no `"`, and no `*`, which bare is a wildcard.
4. A bare word is written as typed, in its own case, so `Generator` and `generator`
   are two terms. A quoted phrase is written bare when, bare, it reads as the same
   text term and draws no hint: it holds no white space, no `"` and no `:`, and does
   not start with `-`.
   A `section:` value is written as a text phrase is, but for the `:`: bare unless
   it holds white space or a `"`, or starts with `-`. It has no wildcard and no `./`
   rule.
5. An exclusion is a `-` followed by its term's canonical text.
6. Inside quotes, only `"` and `\` are escaped.
7. No terms means no parameter.

A filter that Vantage or the checker generates names a document as `path:/<its
path>` (`documentFilter`), quoted where the path holds a space, a `"` or a `*`. It
keeps that document, and any path that starts with its text, and it is `null` for a
path no filter can name, such as one holding a control character. The canonical
text holds no control characters, so it can sit in any newline-joined cache key.

### 6.15 What a filter does to the sections

| Value                                                                                                                                                   | Under a filter, on the page and in the checker's `filter.sections`                                                                                                                                                                                                                                                         |
| :------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every section's entries: _Needs you_, _Not on a roadmap_, _Blocked_, _Ready to build_, _Ready to graduate_, _Stage conflict_, _Too large_, _Unreadable_ | The kept entries, in the same order. A section the filter empties is not shown, and when it empties every one, _Nothing matches_ stands in their place ([§6.18](#618-the-filters-counts-the-notice-and-nothing-matches))                                                                                                   |
| _Needs you_, the groups and their kinds, their counts, the outline                                                                                      | From the filtered sections. Under _Nothing matches_, none of them                                                                                                                                                                                                                                                          |
| The filter line's _N match · M hidden_                                                                                                                  | Items the filtered layout lists, and those of the unfiltered layout it does not ([§6.18](#618-the-filters-counts-the-notice-and-nothing-matches))                                                                                                                                                                          |
| `onOtherRoadmaps`, and the line counting questions on other roadmaps                                                                                    | Kept questions only. They stay counted questions, never entries, and the filter notice names each roadmap that holds them, in the page's counts' tooltip ([§6.18](#618-the-filters-counts-the-notice-and-nothing-matches))                                                                                                 |
| Each roadmap's `needsYouCount`, the picker's count and the page's recount of it                                                                         | Counted over kept questions; the recount (`frontend/src/lib/planningAnswers.ts`) applies the same predicate                                                                                                                                                                                                                |
| The roadmap list, each roadmap's state, `chosenRoadmap`, `stagesDeclared`                                                                               | Unchanged. A filter never changes which roadmap is chosen                                                                                                                                                                                                                                                                  |
| `nothingNeedsYou`                                                                                                                                       | True when no open question in a live document is kept, so a kept question on another roadmap counts. The frame's line then reads _Nothing this filter keeps needs you_, unless the filter keeps no entry, where _Nothing matches_ is said instead                                                                          |
| The head-of-sections line saying every open question has the human's answer                                                                             | Over kept questions; not drawn under _Nothing matches_                                                                                                                                                                                                                                                                     |
| A document whose `depends-on` still waits                                                                                                               | Kept when the filter keeps its row, since a _Ready to build_ or _Ready to graduate_ row is kept by its own test. Its blockers are read from the index, never from the filter, and the notice's _Waits on_ clause names each target the filter leaves out ([§6.18](#618-the-filters-counts-the-notice-and-nothing-matches)) |
| The roadmap notice, the no-stages notice, the refusal past `max-candidates`                                                                             | Unchanged: they are facts about the repository                                                                                                                                                                                                                                                                             |
| Copy agent request, and the requests Copy answers + maintenance copies                                                                                  | The kept entries, with a `Filter:` line ([§6.2](#62-sections-top-to-bottom))                                                                                                                                                                                                                                               |
| Copy answers                                                                                                                                            | Pending comments on kept questions only ([§6.7](#67-answering-and-copy-answers))                                                                                                                                                                                                                                           |

The checker's JSON keeps `sections` unfiltered and carries these values as
`filter.sections` ([§13.4](#134-vantage-check-index---filter)).

**An agent request's blocked-on facts come from the index itself, always.**
A request marks a _Ready to build_ or _Ready to graduate_ row with what it is
blocked on — each of the document's own `depends-on` entries that still waits
(`blockedOn`) — so a kept row is marked whatever the filter keeps. The filtered
sections the request lists supply its entries; its marks never come from them.

### 6.16 Typing, and the URL

- **On open.** The page reads `filter`. If it is understood and not canonical, the
  in-place rewrite ([§6.4](#64-needs-you-as-a-to-do-list)) writes the canonical text as one parameter, in
  the same replace that clamps pages, with the fragment kept. A not-understood
  filter is left exactly as written. Page parameters in a filtered link are read
  against the filtered sections.
- **Typing applies** ([OQ-PF6](#why-its-this-way)). The page parses the box's text on
  every change to it.
  - **An understood text** whose canonical text is not the applied filter's becomes
    the applied filter. The page lays out its sections, every section on its first
    page and the roadmap kept, and asks for their page inputs. The old results stay
    on screen until those inputs are in, and then everything changes in one commit.
  - **An empty text** is no filter, and applies the same way.
  - **A text that keeps no entry at all waits for the idle pause.** Until the URL
    takes it, on the pause or at once on an Enter, ✕, paste or the focus leaving the
    box, the page goes on showing the filter it applied last (`lastApplied`). So
    `-m`, which every `.md` path holds, or a half word that matches nothing, does not
    empty the page between two keystrokes less than 300 ms apart. A longer gap is the
    pause, and the page then shows
    [_Nothing matches_](#618-the-filters-counts-the-notice-and-nothing-matches) in place of its
    sections, and goes on showing it until a key types a text that keeps an
    entry, since the filter it applied last is now one that keeps none: at about 30
    words a minute, a key every 400 ms, it can say _Nothing matches_ at `pat` on the
    way to `path:`, where no entry holds either word, and go on saying it through
    `path` and `path:`, never showing the results from before `pat` between two keys.
    The first key whose text keeps an entry applies at once, as any other does. Once
    typing stops, the notice says the filter keeps 0 entries, and _Nothing matches_
    under it says why. A page test holds both halves (_keeps Nothing matches up
    through a further key that keeps nothing_ in
    `frontend/src/pages/PlanningPage.test.tsx`). The page judges a text in the
    render the keystroke's transition runs, through the same cache its sections come
    from, never in the keystroke's own task (F7). A text whose only matches are
    questions on other roadmaps keeps no entry, since those are counted and not
    listed, and its _Nothing matches_ reads _Nothing on this roadmap matches_.
  - **A text with the canonical text the box typed last,** such as one with a space
    added, changes nothing, and the page inputs are not told of it: `followFilter`
    runs only when a keystroke changes the canonical text. While a text is held back,
    that is what keeps its page on screen. Until `b5a0860` such a key told the inputs
    the held text was the newest, so the page of the filter applied last was turned
    down when it came in, and the page went on showing the filter before that one,
    with the spinner running.
  - **A not-understood text changes nothing on the page.** The results on screen
    stay, and the hint slot says the text is not applied
    ([§6.17](#617-the-filter-line)), so nothing snaps to every entry because a quote
    was just opened.
- **The URL follows the box.** One replace navigation writes the applied filter
  after the idle pause, a short stillness of the box's text. It is written at once
  instead on Enter, on ✕, on a paste, and when the focus leaves the box. Every write
  does what Enter does:
  - it sets `filter` to the applied filter's canonical text, or removes it for no
    filter;
  - it writes `filter` first, in the link encoding
    ([§13.5](#135-handing-the-human-a-filtered-page)), so the address bar shows what
    an agent's link shows, and every other parameter after it as the page writes it;
  - it deletes every section's page parameter, as a roadmap pick deletes
    `needs-you`;
  - it keeps `roadmap` and every unknown parameter;
  - it drops the fragment.

  A write that would change nothing is not made. **Typing never adds a history
  entry**, so Back from a filtered page goes where it went before the reader typed.

- **A write never rewrites the box's text.** The box is left alone, caret and
  selection included, even where the box holds `./docs/x.md` and the URL
  `/docs/x.md`. What does rewrite it is an Enter, and a navigation the box did not
  cause ([§6.17](#617-the-filter-line)).
- **On Enter.** The box's text is applied at once and written at once, and the box
  then shows its canonical text. A not-understood text is applied as written: the
  URL takes it, and the page shows every entry under the _Not filtered_ notice, as
  it does when a URL holds one on open. Enter on the text already applied and
  written rewrites the box to canonical text and writes nothing, and a notice the
  idle pause's write still owes is kept, to be said as the box loses the focus.
  Then, on any text but a not-understood one, the focus leaves the box for the
  results ([§6.17](#617-the-filter-line)). **✕** applies as Enter on an empty
  text does, and keeps the focus in the box.
- **On a paste.** A pasted planning link applies its filter at once, and its roadmap
  when it names one ([§6.17](#617-the-filter-line)). Other pasted text changes the
  box as typing does, and is written at once rather than after the pause.
- **The newest text wins.** The applied filter has one writer at a time: the box,
  from the reader's first change until the URL has taken the text, and the URL
  otherwise.
  - A text superseded before its page inputs are in is never shown. Its inputs may
    finish, but they are never shown unasked.
  - A navigation the box did not cause, a push or a pop, wins over the box. It drops
    a write the idle pause still owes, and the box and the applied filter both take
    its URL's filter.
- **While the results are on their way,** the outline's entries go nowhere,
  since they are the old filter's. Past the spinner delay a spinner
  shows in the filter line's own slot. It is drawn in the commit of the reader's
  change and shown by the browser once the delay has passed (the `planning-reveal`
  class), because the router commits the URL, and the page its new inputs, in
  transitions, and an update a timer makes meanwhile commits only with them. Typing
  past an Enter, ✕ or paste whose page is still on its way hands the spinner to the
  typed text's page.
- **An index update while filtered** is late data: the counts follow it at once,
  and the next layout applies the same text to the new index.
- **A roadmap pick and the outline's links keep the filter.** Each carries
  the applied filter, so one the idle pause still owes is written in the same
  replace, and each writes `filter` in the link encoding, so the address bar never
  shows the form encoding's bare `*`, and a copy of it pasted into the box reads back
  whole. A press that lands before the render of the reader's last keystroke carries
  that keystroke's text instead (`typedPast`), and so does a press while a typed text
  that keeps no entry is held back, which the press then applies. So the URL never
  takes an older filter than the page goes on to show: a pick keeps its roadmap, and
  an outline jump goes nowhere, since its target is the old filter's.
- **Clearing the filter adds a history entry** ([OQ-TD6](#why-its-this-way),
  [OQ-TD13](#why-its-this-way)): ✕, _hidden_ beside the counts, and _Nothing
  matches_' Clear the filter each push the cleared URL, so Back brings the filter
  back. A clear pressed inside the idle pause first writes the typed filter the
  page is showing, in place, then pushes the clear, so Back brings back that
  filter rather than the one the URL held before. The page tells its own push from a navigation the box did not cause by the
  announcement it asked for on the way, so the live region still says what the
  clear brought in. Typing still replaces the entry, so a filter typed after a
  clear replaces the cleared page, and Back from it returns to the filter before.
- **`g p` and the sidebar entry open the bare page** and drop the filter, as they
  drop `roadmap=`. A filter belongs to a link, never to the
  document the reader came from; Back returns to the filtered URL, and the box
  follows it.
- **Before the index is ready,** there are no sections: the applied filter is
  recorded and the URL written, and the first layout uses it. In the load error,
  the refusal, _Choose a project_, _Repository not found_, the wait for a space's
  answer and the page saying no project here holds it
  ([§13.6](#136-the-space-id)), the box still reads and writes the URL, typing
  included; there are simply no sections to filter.
- **Nothing is remembered** (F4).

**Identities, and what typing must not churn.** The applied filter's canonical text
joins every identity a page has: the cache of derived sections, keyed by index, then
roadmap, then filter; the layout (`PlanningLayout.filter`); the page-inputs key; the
outline's links; and the frame's re-derivation of its sections from the shown
layout. A not-understood filter shows the same entries as no filter, so its
identity is no filter's. Typing lays out a page per keystroke, and none of that may
cost what Back relies on:

- **No set of page inputs another history entry was shown with is evicted by
  typing.** Sets laid out for a typed text the URL has not taken live in a typing
  slot of their own, which keeps two, the set on screen and the newest, outside the
  page-inputs cache. When the URL takes the text, its set moves into the cache and
  the same visit's earlier typed set leaves it, so a visit's typing costs one place,
  as an Enter does. Typed sets still lend their blocks to the next keystroke.
- **The other caches keyed by filter are bounded too.** Each derivation keeps the
  filtered sections of the filters it used last, and the parsed filters are kept the
  same way ([Current values](#current-values)), so neither grows with keystrokes.
- **Typing adds no review request** ([§6.7](#67-answering-and-copy-answers)).

> [!WARNING]
> **The echo is urgent and the results are not.** The box's text is local state, so
> a keystroke's own render is the box alone; the page sets its applied filter inside
> `startTransition`. A plain `setState` of it in the change handler puts the whole
> layout into the keystroke's task and fails T1, and jsdom cannot time that: only
> the browser runs, `frontend/e2e/planning_filter.spec.ts` and the typing flow of
> `just planning-perf`, catch it.

> [!WARNING]
> **Take the shown set only in the render that would show it.** `usePlanningPageInputs`
> keeps the shown set in a `useReducer`, which React runs only in the render, where
> `useState` may run an update as it is dispatched. The reducer takes a set only
> while that render's wanted set is its own and no newer text is ahead of it. The
> page tells the hook each change's filter as it is made (`follow`), but only for a
> change of canonical text, and a held render calls it again with the filter it goes
> on applying, so a set of it turned down meanwhile is offered again. Taken as it
> arrived instead, a set offered while its text was the newest was shown by a render
> that ran after later keys, and the page painted an earlier text's results for one
> frame.

> [!WARNING]
> **Do not key the sections' box by the filter.** A filter change used to mount the
> sections anew, which rendered every card it shows again, Markdown and all, on each
> keystroke. A layout effect now removes the box and puts it back in the same place
> before the browser paints: Chromium scores a re-inserted node as new rather than
> moved, so the layout shift stays 0, while every card both filters show stays
> mounted. The notices and the outline are still drawn anew. And do
> not lean on the layout-shift score's input exclusion, which forgives a shift only
> within 500 ms of an input: results that land later count.

> [!WARNING]
> **`navigate({ search })` writes the string as given,** so every write goes through
> `planningQuery`, which writes `filter` in the link encoding; the form encoding of
> `useSearchParams`' setter leaves a bare `*`, where the paste reader stops. And write
> once per pause, never per keystroke: the scroll saver carries the scroll position
> to each replaced history key, so a write per keystroke would grow its map per
> keystroke.

### 6.17 The filter line

**The filter line** is a fixed-height row at the top of the page's main column,
above every state of the planning route: _Choose a project_, _Repository not
found_, the wait for a space's answer and the page saying no project here holds it
([§13.6](#136-the-space-id)), loading, building, ready, the load error and the
refusal past `max-candidates` (`PlanningFilterLine`, drawn first in
`PlanningPage`). The shell draws no page until the repository list has loaded, and,
on a first load of a link naming a space in daemon mode, until the server says
which project holds it or the hold's deadline passes, so which state shows is known
at the page's first paint. It is not drawn in a static export, which has no planning
page ([OQ-PF5](#why-its-this-way)).

- **Why there.** Not the header, whose yield steps a box would bring on sooner until
  it narrowed the file name, and which is hidden in print. Not the frame, which is
  not drawn in the error and refused states. Not _Needs you_'s heading line, which
  is not drawn before the sections, and not the outline's head, which exists only
  on wide screens.
- **It never moves anything.** Its height is fixed and nothing is ever inserted above
  it. Its text comes from the URL synchronously, so it is complete at first paint.
  Its ✕, its hint-and-counts slot and its spinner each have a slot that is always
  present.
- **Contents.** A `<form role="search">` named _Filter Questions_, holding a
  visible label, _Filter_; a `type="text"` input, never `type="search"`, because
  Chrome clears that kind on Esc; a placeholder that is a real filter, in ink dark
  enough to read on a light panel; the ✕ slot, empty while there is no text; the
  hint slot, which holds the counts; and the spinner slot.
- **The counts** ([§6.18](#618-the-filters-counts-the-notice-and-nothing-matches)):
  under an applied, understood filter, the hint slot reads _18 match · 379
  hidden_, _1 matches_ for one. While the box holds a text that is not applied,
  the hint wins the slot. Each part has room of its own — the number in room for
  four digits, its word in the room of _matches_, then _hidden_ — and each grows to
  the right, so a count changing as the reader types moves nothing painted.
  _**379 hidden**_ is a button that does what ✕ does: it clears the filter as a
  new history entry and puts the focus in the box, preventing its own `mousedown`
  as ✕ does.
- **At narrow widths** the hint slot gives way first, to a narrow slot of its own
  that holds the hint's icon, whose title holds the words, or _379 hidden_ alone,
  the part the reader can act on; then the visible label gives way, and stays the
  accessible name. The input keeps a minimum width, the ✕ and spinner keep their
  slots, and the row never wraps.

**How the box behaves:**

- **On open,** the box holds the URL's text exactly, and it never takes the focus. A
  not-understood filter marks the input `aria-invalid` and gives it an amber ring
  from first paint.
- **Typing applies** ([§6.16](#616-typing-and-the-url)). The box shows each
  keystroke at once, in the same frame, whatever the results are doing (F7).
- **While an input method composes,** between its composition's start and end, the
  box hands the page nothing; the composed text applies when the composition ends,
  so a reader writing in Japanese or Chinese never sees the page chase the
  unconverted letters. React fires `onChange` mid-composition, so the box tracks the
  composition itself.
- **A text that is not applied** is a not-understood text the reader has not
  entered. While the box holds one, the hint slot reads _Not applied: Enter says
  why_, and the input's description names the hint while it shows, so a screen
  reader hears it at every width. While the page applies a text typed since, a
  not-understood text is not applied even where the URL holds that same text. The
  amber ring and `aria-invalid` come only with an applied not-understood filter,
  from the URL or an Enter, so opening a quote does not flash the box.
- **Enter applies at once,** and the box then shows the canonical text. Besides ✕
  and a pasted link, which put their own text in the box, it is the one way the
  reader's own action rewrites the box's text while it has the focus. The form's
  submit is prevented, or Enter would reload the page.
- **Enter then takes the reader to the results** ([OQ-PF9](#why-its-this-way)),
  unless the text is not understood. The pane is scrolled to its top, where the
  results start under the box, and given the focus, as Esc gives it. So the
  box's focus ring goes, the scrolling keys and the page's shortcuts go through
  the results, and a phone's keyboard closes. A not-understood text keeps the
  focus in the box and the pane where it was, because the notice Enter brings up
  names what to correct. Leaving the box says any notice still owed, as below.
- **The box follows every navigation it did not cause.** The box is local state,
  reset from the URL when the location's key changes, because `BrowserRouter`
  commits a location in a transition and a box controlled from the URL would drop
  keystrokes. A push (`g p`, the sidebar entry) or a pop (Back, Forward) resets it
  even while it has the focus, dropping any text not yet written: the planning page
  is not remounted by those navigations, so this has to be a rule. The page's own
  replaces never reset it while it has the focus, and without the focus only while
  it still holds the text the URL held before, so no write of the reader's own text
  touches it, and a link written in a spelling of its own still shows its canonical
  text once the page rewrites it.
- **✕ clears and applies in one step, as a new history entry,** and the focus stays
  in the box: ✕ is a control a reader aims at, and Back brings the cleared filter
  back ([OQ-TD13](#why-its-this-way)). It prevents its own `mousedown`, so pressing
  it does not take the focus from the box and write what it is about to clear.
  _hidden_ and _Nothing matches_' Clear the filter are the same action: the filter
  line hands the page its handler (`clearRef`)
  ([§6.18](#618-the-filters-counts-the-notice-and-nothing-matches)).
- **Esc puts back the box's newest understood text** when the box holds a text that
  is not applied: the one the idle pause is about to write, else the URL's.
  Otherwise it returns the focus to the pane. **Esc never clears:** it is pressed by
  reflex to leave a field, and a clear by reflex is one the reader did not mean.
- **Leaving the box** writes the URL at once when the idle pause still owes a write,
  so an address copied right after typing holds the filter on screen. A text that is
  not applied stays in the box, with its hint.
- **The page's shortcuts** turn off while the box has the focus, so `/` typed there
  is a path character. The box is reachable by Tab and by click whether shortcuts
  are on or off.

**`/` focuses the box** ([OQ-PF4](#why-its-this-way)) wherever the planning page's
shortcuts work: with them on and the focus outside a text field. It closes the
shortcuts help if it is open, and selects the box's text, so a paste replaces it.
The shortcuts help lists it in a row of its own on the planning page. On a document
`/` does nothing and is left to the browser, whose quick find in Firefox it opens,
so the shell never prevents its default there.

**A pasted link applies at once** ([OQ-PF3](#why-its-this-way)). When the text
pasted into the box holds a planning link, the box applies that link's filter as
Enter does, and shows it as its text (`readPastedPlanningLink`).

- **What counts as one.** The first run of characters up to white space that holds
  `/.vantage/planning`, with or without a scheme, host, port and repository segment
  in front, and its query after. The link ends earlier, at the first character a
  planning link never holds unencoded, so a backtick, quote, parenthesis or angle
  bracket a chat wraps it in is not read as part of it. In its query that is any
  character but those the link encoding and the page's form encoding write bare,
  which keeps `*`; in its repository segment, any character but a URL path's, since
  the page writes the segment with `encodeURIComponent`, which leaves `! ' ( ) *`
  bare, and the server's startup tip with `url.PathEscape`, which leaves
  `$ & + : = @` bare. Then the trailing `?`, `.`, `,`, `:`, `_` and `~` that
  GitHub's [extended autolinks](https://github.github.com/gfm/#autolinks-extension-)
  leave out are dropped, so a sentence's period after it is too, and so is a
  trailing `*` for each `*` before the link in its run, which opened emphasis around
  it. So the bare link, a whole URL, and the checker's `Planning page:` line with the
  lines around it all count.
- **What is read from it.** Its `filter` values, joined and decoded as the page
  decodes its own URL, and its `roadmap` when it names one, which the same replace
  navigation chooses. Like a URL that names a roadmap, that choice is not
  remembered. A link with no `filter` clears the filter.
- **What is ignored.** The scheme, host, port and repository segment, its page
  parameters and its fragment: the filter applies to the repository on screen.
- **Anything else** pasted is text, applied as typed text is and written at once. A
  link whose filter is not understood is applied as written, so the notice names its
  term.

So _press `/`, paste_ reaches the filtered page from any origin, in any mode and
through any tunnel, and nothing stores an address.

- **For screen readers.** The input's `aria-describedby` names the counts, as _18
  match, 379 hidden._ with what the summary adds, or the _Not filtered_ notice, and
  with them, while one shows, the filtered _Nothing needs you_ or
  [_Nothing matches_](#618-the-filters-counts-the-notice-and-nothing-matches)' headline and
  reason line. A polite live region speaks the same, the counts where it spoke the
  notice, followed by whichever of those shows, when the URL takes the reader's
  text: at once on an Enter, a ✕ or a
  paste, and for typing once the box has been still for longer than the idle
  pause, or when the focus leaves it. The idle pause is shorter, so a slow
  typist's every key is followed by a write, and speaking at each write would speak
  per keystroke. It never speaks per keystroke, and never as the page opens; a push
  or a pop clears it, but for the page's own push clearing the filter, whose
  clear it says.
- **In print,** the input row is hidden, and with no filter the whole line, margin
  and all. A print-only line reads _Filter: `<canonical text>`, 18 match, 379
  hidden_, so a printout always says it is filtered and by how much. _Nothing matches_ and
  its reason line print too, and its buttons do not.

> [!NOTE]
> **A known gap.** The _Comments could not be loaded_ alert sits inside the sections'
> box, which a filter change re-inserts ([§6.16](#616-typing-and-the-url)), so when
> the reviews request has failed, a screen reader may announce it again on every
> filter change.

### 6.18 The filter's counts, the notice, and Nothing matches

**On the page, an applied filter's counts say what it keeps**, in the
filter line's hint slot ([§6.17](#617-the-filter-line)): _18 match · 379 hidden_.
An **item** _(coined by the to-do list design, 2026-10-08)_ is one question or one document row the
page lists, counted once even where two groups list it, so a document in both
_Ready to graduate_ and _Blocked_ is one item; items in folded groups count, and so
do _Needs you_'s questions past the page size (`layoutItemKeys`,
`filterItemCounts` in `frontend/src/lib/planningLayout.ts`). _18 match_ is the
items the filtered layout of the data in hand lists; _379 hidden_ is those of the
same page unfiltered that it does not. They replace the notice's _entries_, which
counted a document in two sections twice, and _paths_, neither of which a reader
could check by looking. Being numbers, they change live with the data in hand
([§6.4](#64-needs-you-as-a-to-do-list)). The counts' wording is the page's own:
the checker's notice is unchanged.

**The notice line under the filter line stays only for what the counts cannot
say:** _Not filtered: this Vantage cannot read …_, for a filter it does not
understand, and _Nothing matches_ with its reason, which stands in place of the
sections (below). What else the summary says — an unmatched term, an unknown key,
the questions on other roadmaps, the blocked questions left out — is the counts'
tooltip and part of the box's description, never a line that moves. _A document
waits on something the filter leaves out_ is drawn in _Blocked_, beside that
document: its row adds _(which this filter leaves out)_ after each such target
([§6.2](#62-sections-top-to-bottom)).

**The filter notice** is what the checker prints, and the sentences the page's
tooltip and _Not filtered_ line are cut from. It describes the results rather than
the box's text. Its words are `PLANNING_NOTICES`' (`filtered`, `notFiltered`), so
the page and the checker share them, and each reader ends it in its own words. The
filter text in it is set off as code, on the page as code and in the checker
between backticks, so the `:` after it cannot be read as part of it. It takes four
forms:

| Form                  | Says                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| :-------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Applied               | A first line: the canonical text, then entries shown of the unfiltered total, kept documents of the paths the index lists when its path terms leave a path out, and how many kept entries are open questions, as ``Filtered by `path:/docs/design/x.md is:open`: 5 of 15 entries, in 1 of 20 paths, 5 of them open questions.`` Then one line per clause below that applies. Last, the checker's _Run without --filter to see the other 10._, or _It hides no entry._ when it hides none. The page draws none of this as a line: the counts replace the first line, the tooltip carries every clause, and _hidden_ does what the last line said |
| Applied, nothing kept | The same, with none shown, and _Nothing matches_ after it. It leaves out what _Nothing matches_' reason line says: the _Other roadmaps_ clause when the questions it keeps are all on other roadmaps, and the unmatched lines when they are why it keeps no document. _Nothing this filter keeps needs you_ is not said                                                                                                                                                                                                                                                                                                                         |
| Unmatched term        | One line per term, under the first: `` `path:docs/desing` matches no path the index lists. ``, unless the filter keeps nothing for that reason, which _Nothing matches_ then says                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Not understood        | ``Not filtered: this Vantage cannot read `<term>`.``, then what the language reads, with a real example, and _Every entry is shown._ Where there is no term to name, the reason stands in its place: an unclosed quote, or a filter past the term or code-point limit. The page draws this as a line under the filter line, in amber                                                                                                                                                                                                                                                                                                            |

The clauses of the applied form, after its unmatched lines:

- **Not a key.** One line per unknown key, in the order written: `` `stage:` is not a filter key, so `stage:ready` is searched as text. The keys are
`path:`, `section:` and `is:`. ``
- **Other roadmaps.** ``2 more questions it keeps are on other roadmaps:
`docs/a/roadmap.md` (1), `docs/b/roadmap.md` (1).``, which the page ends _Choose
  one to see them; the filter stays._ and the checker _Rerun with --roadmap naming
  one._; with one such roadmap, _Choose that roadmap_ and _naming it_. It names
  every roadmap but the chosen one that routes a kept question, so a question two of
  them route counts under both, while the total counts it once.
- **Blocked.** _3 of its questions are blocked and will need you later._ It counts
  the blocked questions that every term of the filter but its `is:` terms keeps, and an
  `is:` term leaves out, so a human told "nothing needs you" knows whether a later
  round will come.
- **Waits on.** _docs/design/x.md waits on docs/design/y.md, which this filter leaves
  out._ One line for each kept document whose own `depends-on` still waits on a
  target this filter does not keep, naming every such target. A
  `#OQ-…` target is named with its fragment, and adding `path:` for it brings in its
  whole document, since no key selects one question.

"Paths" counts every path the index lists: its planning documents and its _Too
large_ and _Unreadable_ paths. A filter with no `path:` or `-path:` term keeps every
path, so the _Waits on_ clause never applies to it, and the first line leaves the
paths out whenever the path terms keep every path: said of a word that keeps
nothing, _in 20 of 20 paths_ reads as a contradiction. The checker's JSON still gives
both counts. The total of entries is the sum over the unfiltered sections, and a
question on another roadmap is never an entry. "Not understood" is the words chosen
so as to collide with none of the roadmap state `unreadable`, the _Unreadable_
section and the refusal past `max-candidates`.

**Nothing matches.** An applied filter that keeps no entry in any section says so in
place of the sections, on the page and in the checker, in the words of
`PLANNING_NOTICES.nothingMatches` (P7): a headline, then one reason line. Until
`fdc6f06` such a filter left a blank page under a notice that counted 0 entries and
said _Nothing this filter keeps needs you_, which reads as though something were
kept, and the ruling of 2026-10-06 was that an empty result must say nothing
matches. No filter, and a filter that is not understood, which shows every entry,
never show it.

- **The headline** is ``Nothing matches `zqxj`.``, the canonical text set off as code.
  Where all the filter keeps is questions only other roadmaps route, which are
  counted and never listed, it does match something, so the headline is
  ``Nothing on this roadmap matches `oq-b1`.`` instead. The two share no words past
  _Nothing_, so a search for _Nothing matches_ never finds the second.
- **The reason line** is the first of these that holds. `applyPlanningFilter` works
  it out, as the summary's `nothingMatches`, only for a filter that keeps no entry,
  so typing pays for it only on an empty result:

| Reason         | When                                                                        | The line says                                                                                                                                                                                                                                                                                                                                                                                                   |
| :------------- | :-------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Other roadmaps | A question it keeps needs the human, and only other roadmaps route it       | ``1 question it keeps is on another roadmap: `docs/plans/roadmap.md` (1).``, then the page's _The filter stays when you choose that roadmap._ or the checker's _Rerun with --roadmap naming it._ With two or more roadmaps, ``2 questions it keeps are on other roadmaps: `a/roadmap.md` (1), `b/roadmap.md` (1).``, then _The filter stays when you choose one of them._ or _Rerun with --roadmap naming one._ |
| No entries     | The sections list no entry even without a filter                            | The page's _The page lists no entry without a filter either._, the checker's _The index lists no entry without --filter either._                                                                                                                                                                                                                                                                                |
| Documents      | It has `path:` or `-path:` terms, and they alone keep nothing               | _It keeps 1 document, and it has no question or next step listed here._, _It keeps 3 documents, and none of them has a question or a next step listed here._, or _It keeps no document the index lists._ Where it keeps no document and a term matches no path, which only the page applies, the term is the reason instead: `` `path:docs/desing` matches no path the index lists. ``                          |
| Sections       | Its `section:` and `-section:` terms leave out every entry the rest of it keeps | ``Without `section:later` it would keep 4 entries.`` |
| State          | Its `is:` terms leave out every entry the rest of it keeps                  | ``Without `is:open` it would keep 1 entry, and it is not an open question.``, or _4 entries, and none of them is an open question_. For `-is:open`, _and it is an open question_ or _and every one of them is an open question_; for both, the count alone                                                                                                                                                      |
| Excluded       | Its `-` words and phrases leave out every entry the rest of it keeps        | ``Without `-m` it would keep 12 entries, and every one of them matches `m`.``, or ``Without `-a -b` it would keep 1 entry, and it matches `a` or `b`.`` Where neither its `-` terms nor its `is:` terms alone empty the result and both together do, it names both and gives the count alone: ``Without `-graduate is:open` it would keep 1 entry.``                                                            |
| Words          | Anything else: its words and phrases keep none of what the rest of it keeps | _Words and quoted phrases are matched only against a question's id, title and leaning, and a document's path, stage and next step._                                                                                                                                                                                                                                                                             |

Each reason after the first two runs the filter again with terms left out: without
its words, phrases, `section:` and `is:` terms for _Documents_, without its `section:` terms for _Sections_, without its `is:` terms for
_State_, and without its `-` words and phrases, then without those and its `is:`
terms, for _Excluded_. Each rerun counts a question only another roadmap routes as
kept, since the left-out terms would bring it back, and where a rerun keeps only
such questions the _State_ and _Excluded_ lines count them instead: _it would keep 1
question on another roadmap_. So `path:/docs/b.md zz`, whose word leaves out the one
question of a document another roadmap routes, gets the _Words_ line and not the
_Documents_ one. A word that matches nothing at all, such as `zqxj`, gets the
_Words_ line too.

**On the page,** _Nothing matches_ is drawn in the sections' box, in the commit that
would have drawn the sections, so it moves nothing painted
([§12](#12-late-data-never-moves-painted-content)). Its headline is a heading at the
page's own text size and in no warning's color, its reason line is under it, and its
buttons are the way on:

- **Choose `<roadmap>`,** one for each roadmap the _Other roadmaps_ line names, comes
  first. It chooses that roadmap as the picker does, keeping the filter, in a
  replace navigation, and puts the focus in the box.
- **Clear the filter** does exactly what the box's ✕ does, through the filter line's
  own handler ([§6.17](#617-the-filter-line)): it clears and applies the empty
  filter at once, as a new history entry, and puts the focus in the box. Like ✕, both buttons prevent their
  `mousedown`, so pressing one does not take the focus from the box first and write
  the box's text.

Nothing stands between the box and it: no row held room for controls there, which
read as something that failed to load. The counts read _0 match_, and _Nothing
needs you_ is not drawn. _Nothing matches_ prints without its buttons, and a screen
reader hears its headline and reason line after the counts, which describe the box
with it ([§6.17](#617-the-filter-line)).

**In the checker,** the headline and the reason line are one block where the sections
would be, after the notices and the Roadmaps block, and the run exits `0`
([§13.4](#134-vantage-check-index---filter)). No section prints, so neither does an
`Agent requests:` line. The notices still count the questions that need the human on
other roadmaps, as the page's roadmap line does. The JSON is as for any other filter,
with `filter.entries.shown` at `0` and no key for the reason, and `--request` prints
nothing and says why on stderr.

### 6.19 Across releases

**Older readers.** A planning link reaches readers that predate the filter:

| Reader                                 | Given                                                                               | Does                                                                                                                                                                                    |
| :------------------------------------- | :---------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A 0.7.x viewer                         | Any planning URL                                                                    | It has no planning page                                                                                                                                                                 |
| A 0.8.0 or 0.8.1 viewer                | A planning link the checker printed                                                 | Keeps `filter=`, ignores it, and shows every entry with no notice. The link carries no page parameters, so nothing is read against the wrong sections, and `roadmap=` keeps its meaning |
| A 0.8.x viewer                         | An address-bar URL copied from a newer page, holding a filter and page parameters   | Reads the page parameters against the unfiltered sections and clamps them: a true page of the whole list, not the one the sender saw                                                    |
| A 0.8.x viewer                         | Copy agent request, or Copy all agent requests, which 0.8.x had, on a filtered link | Copies the whole request, with no `Filter:` line: what that page shows. An agent taught that a filtered page's request carries a `Filter:` line can tell                                |
| A 0.8.x viewer                         | Copy answers, on a filtered link                                                    | Every pending answer                                                                                                                                                                    |
| A 0.8.x checker                        | `--filter`                                                                          | Exits `2` with `unknown option for index: --filter`                                                                                                                                     |
| Agent text frozen in a released viewer | —                                                                                   | Nothing frozen runs `--filter`: the `Verify:` line is unchanged, and `Filter:` is data                                                                                                  |

That is the degradation P0 allows, not a misreading. P0 gives a new meaning a new
key, "which older viewers already drop without harm"
([`checker-version-skew.md` P0](checker-version-skew.md#1-principles)),
and `filter` is that key. A 0.8.x viewer drops it whole, as a release before 0.8
drops a `question` directive whole; every entry it shows is true, none is hidden,
and every control does what it does on 0.8.x's own page. What is lost is the
narrowing: the human sees more than they were sent for, and the _Filtered by_ notice
the agent mentioned is missing. When `.vantage.toml`'s `target` names a release
before the filter's, the checker cautions under its link
([§13.5](#135-handing-the-human-a-filtered-page)).

**Later releases.** Nothing freezes the filter language across releases
([OQ-PF7](#why-its-this-way)). A later release may change what any filter text
keeps, its canonical text, the notice's words, and which texts are not understood: a
new key, a fuzzy term, a case fold, a wider `path:` dialect. A filtered link is for
handing over now, and an agent reruns `--filter` rather than keeping a link. Some
things stay, for reasons of their own:

- **What P0 governs.** The directives, markers and frontmatter the index reads,
  `.vantage.toml`, the section-id URL parameters and `roadmap=`, and the checker's
  JSON keys, including `filter`'s subkeys and what each one means, follow P0 as they
  always have. A filter only reads them.
- **The names.** `filter=` and `--filter` keep their names, and a repeated one still
  joins with a space: a new name would silently unfilter every link and script that
  uses the old one, to buy nothing.
- **Order never changes** (P5). No release ranks a filter's results.
- **The page and the checker agree within one release** (P7, F5). Across releases
  they may not, and the page's notice states its own counts.

**How the language is checked, within one release.**

- **A fixture of forms,** `packages/vantage-md/src/planning/filterForms.json`, holds a
  small index (its stages, files and _Too large_ entries), `read` entries, each with
  its `text`, its `canonical` text, the `documents` it keeps, the index's `questions`
  it keeps in whatever section or none, the entries the sections then list
  (`keeps`), its `unmatched` terms and its `unknownKeys`, and `notUnderstood`
  entries, each with the `term` it names or, where there is none, the `reason`. Its
  index tells each clause of the path rule from a wrong reading of it, and holds a
  🔒 question, a ✅ question nested inside an open one, a 💬 🤷 question on a routed
  path and one with no marker on an unrouted path, two roadmaps, a path with a
  space and a non-ASCII path in NFC. Its `path:` entries' `documents` were drawn by a
  matcher written apart from the module, from the path rule's one sentence alone,
  and the page suite holds every entry's `questions` and `keeps` to a plain second
  reading of the four tests. The page's tests and the checker's both load it, which
  is what holds P7. Any entry may be edited, moved or removed when the language
  changes; nothing compares it with an earlier release's.
- **The path rule, written a second way.** The page suite writes
  [§6.13](#613-path-patterns)'s rules apart from the module, as one regular
  expression per value, and holds `pathMatcher` to it over every value of up to five
  characters from `a`, `/` and `*` and every path of up to five from `a`, `b` and
  `/`. A second test holds four wildcard-heavy values, each of which took seconds as
  a regular expression, to under 250 ms on one path.
- **A written model of 0.8.x's URL handling,** `frontend/src/compat/planningLink.test.ts`,
  copies that release's page-parameter code and asserts that every link the checker
  prints for a `read` text passes 0.8.x's rewrite with `filter` untouched and holds
  no page parameter for it to misread, following the hand-written model of 0.7.1's
  review mode in `frontend/src/compat/notation.ts`. No 0.8.x build is run.

> [!WARNING]
> **An edit to `filterForms.json` alone runs none of the suites that read it at
> commit.** `just check-fast` sees a `.json` under `packages/vantage-md/src/` as no
> module, so of the unit tests it runs only the frontend's that read files with
> `node:fs`, and leaves out those that read the repository through
> `frontend/src/test/planning.ts`, which is how every frontend suite loads the
> fixture. Run them by hand: the checker's
> (`packages/vantage-check/test/index.test.ts`) and each frontend suite that calls
> `filterForms`, `frontend/src/lib/planningFilter.test.ts` and the page's parity
> test in `frontend/src/pages/PlanningPage.test.tsx` among them. The file is hashed
> into the scanner id too ([§11.2](#112-the-scanner-id-and-the-owner)), so each edit
> costs one cold scan, in a release that pays one anyway.

---

## 7. Referenced by, and the file tree

Both come from the index; neither needs anything of its own from the server.

### 7.1 Referenced by

One line below a planning document's frontmatter card, or first in the document
when it has no card. It answers the two questions a reader asks of a document on
its own page, _is this on the roadmap?_ and _who depends on it?_, and the list of
who links to it waits behind the line until someone asks for it. The line has up
to four parts, joined by _·_ in this order (`referenceSummary` in
`packages/vantage-md/src/planning/sections.ts`, worded in
`frontend/src/components/ReferencedBy.tsx`, with the last part's address built in
`MarkdownViewer.tsx`):

| Part             | When                                                                                                                        | It reads                                                                                                                                                                                                                                                                                                                                        |
| :--------------- | :-------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Count            | A planning document links here                                                                                              | _Referenced by N documents_                                                                                                                                                                                                                                                                                                                     |
| Roadmap          | A roadmap routes the document or one of its questions                                                                       | With one roadmap that routes: _on the roadmap under Building_, naming the roadmap heading of the first link that routes it, or _on the roadmap_ when that link sits above every heading. With several: _on plans/roadmap.md under Building_, naming the first roadmap in roadmap order that routes it, then _and N other roadmaps_ when more do |
| Not on a roadmap | The document has open questions no roadmap routes                                                                           | _K open questions not on the roadmap_, in the warning tone; with several roadmaps, _…not on any roadmap_. The page's section of that name lists the same questions                                                                                                                                                                              |
| Planning page    | Its stage has no `done` role and it holds at least one question, in any state (`hasLiveQuestions`), outside a static export | _its questions on the Questions page_: a link to the planning page filtered to the document, `path:/<its path>` in canonical text ([§6.14](#614-what-is-not-understood-and-canonical-text)), [OQ-PF4](#why-its-this-way)                                                                                                                        |

- **The not-on-a-roadmap part says what the roadmap leaves out, not that the
  document is off it,** because both can be true at once: a roadmap may link the
  document only by heading, which routes nothing, and a roadmap's own page holds
  questions it does not route without being off itself. It counts questions, not
  the document, which is why _K open questions not on the roadmap_ can follow
  _on the roadmap under Building_ on one line. When nothing links to the
  document the part stands alone, because the line is then the only place the
  document says so.
- **N** counts the planning documents that link to this one or to one of its
  questions, once each however many links they hold; each roadmap counts as one.
  The document's links to itself are not counted. When nothing links to it and
  every one of its open questions is routed, there is no line, unless it has the
  planning-page part: such a document, one whose questions are all settled, say,
  or any live document holding a question in a repository no roadmap routes, gets
  a line holding only the link.
- **Routing is read exactly as the planning page reads it,** so the line and the
  page cannot disagree. A `done` document contributes nothing, so its line is the
  count alone, and so is every line when no roadmap routes, the planning-page part
  aside. A roadmap is never on itself, though it may be on another roadmap that
  links it.
- **The line never reads the page's chosen roadmap,** so every reader, in every
  browser, sees the same line for a document. With several roadmaps, a roadmap is
  named by the fewest trailing directories that tell it from the other roadmaps
  that route, compared ASCII case-insensitively, as a roadmap's file name is found.
- **Opening the line** shows one row per linking document: the roadmaps that route
  first, in roadmap order, and then the rest by path. A row is the document's file
  name, with its full path on hover (two documents with the same file name each
  show the fewest trailing directories that tell them apart), then the headings its
  links sit under, in document order and each once, up to a few and then _+M more_,
  which opens that row. Each heading links to the first line under it that links
  here, and the file name to the link above every heading, or else to the top of
  the document. A roadmap's row names it exactly as the line does.
- **The line is a disclosure button** when a document links here, collapsed on every
  document load, with nothing stored. In print, the line prints, and the list prints
  only when it is open, with every heading of every row.
- **From the `sm` width up the line is one line,** cut off at its end, with the
  whole of it on hover; below that it wraps, since the end is the roadmap's answer
  and a touch screen has no hover. When it fills the line reserved for it at first
  paint ([§12.2](#122-every-late-datum-and-where-its-space-comes-from)) it is one
  line at every width.
- **The planning-page part is a link of its own,** after the disclosure button and
  after a plain-text line, never inside either, since a link inside a `<button>` is
  invalid nested interactive content. It never shrinks: where the line is one line
  and cut off at its end, the words before it give way. Below `sm`, unless it fills
  a reserved line, it takes a line of its own under the words, starting where they
  start and without the separator. It is an `AppLink`, so a Ctrl-click or a middle
  click opens a new tab, and it prints as text. Its address is the page's own
  planning path, the repository segment encoded in daemon mode
  ([§6.1](#61-the-url-the-route-and-the-app-shell)), with the query `planningLink`
  writes. Following it is the reader choosing this document's filter, so `g p` still
  opens the bare page whatever document it is pressed on. A document with a
  question is a planning document by its directives, so the link arrives into the
  line reserved at first paint and moves nothing.
- **It sits inside the prose container** and is built from elements nothing there
  reads as the document: no heading, which the contents column would list; no
  question attribute (`[data-vantage-question]`, `[data-vantage-oq]`); no `p` or
  `li`, which review mode would offer to comment on;
  and no `data-source-line`, so no review anchor can land on it.

### 7.2 The file tree's badge

A planning document's row shows a badge after its name. **The file name has the
first claim on the row's width** (S6), and four rules follow from that:

1. **A name is never narrower than it would be with no badge.** It gets the width
   it had before the tree had badges, and a name too long for its row truncates
   exactly as it did then.
2. **The badge uses only the room the name leaves, and is drawn only when all of it
   fits there.** It is never cut off. When it does not fit, it is not drawn, and
   the name's tooltip and the row's accessible name still say what it would have
   said.
3. **The badge is compact:** a dot in the color of the document's status chip, and
   `💬 N` in small muted text when it has open questions.
   - A stage outside the declared words draws the dot as a ring in the warning
     tone, so it does not read as `in-review`, whose chip is the warning tone too.
   - A declared stage with no status draws a muted dot.
   - A document whose only state is its open questions shows the count alone.
   - In forced colors every dot and ring is drawn in the text color: the ring still
     marks an undeclared stage, and the status is in the words.

   The words are the tooltip of the name and of the badge, and the badge's
   accessible name, heard once after the file name. They are phrased as a link's
   badge is — status, stage and open questions — and the tooltip spells a stage
   outside the declared words as written, _stage “design” is not a declared stage_,
   because matching is exact and a lowercased word would hide why. Blocked questions
   are not counted here. The full status chip stays where there is room for it:
   beside links, and in the document's header when it asks for one.

4. **A row with no badge is unchanged.** That is every file that is not a planning
   document, every directory, and every planning document with nothing to show.

The dot's only visual cue for the status is its color, and it takes the chip's
tones, so amber and green are colors the tree also uses for a modified and an
untracked file; the git-change dot is the smaller one, and always the last thing in
the row. Both are accepted to keep the badge a few pixels wide; a shape for each
status, or the words on focus, would be a new ruling.

---

## 8. How the index is built

### 8.1 Components, and who writes what

| Component        | Runs in                                 | Owns, as the one writer                                                                                        |
| :--------------- | :-------------------------------------- | :------------------------------------------------------------------------------------------------------------- |
| Stream endpoint  | Go server                               | nothing: it reads files and writes lines                                                                       |
| Single-path mode | Go server                               | nothing                                                                                                        |
| Reviews batch    | Go server                               | nothing: it reads the review store                                                                             |
| Server id        | Go server                               | nothing                                                                                                        |
| Scan worker      | a dedicated worker                      | the scan cache                                                                                                 |
| Helpers          | a few workers, during a cold build only | nothing                                                                                                        |
| Scanner client   | main thread                             | the scan worker's lifetime; as the inline client, the scan cache in the worker's place                         |
| Planning store   | main thread                             | the index on screen, and every ordering decision                                                               |
| Planning page    | main thread                             | its page parameters and its filter (in the URL), its page-inputs cache and its typing slot                     |
| Scan cache       | IndexedDB, per origin                   | written only by the scan worker, or by the inline client in its place; never by the planning store or the page |

```mermaid
sequenceDiagram
    participant S as Planning store (main)
    participant W as Scan worker
    participant C as Scan cache (IndexedDB)
    participant G as Go server
    participant P as Planning page (main)
    S->>W: build(repo, seq)
    W->>G: GET /planning/server-id
    W->>C: this repo's stamps, if held for that server
    W->>G: POST /planning/stream {have}
    G-->>W: header, then one line per candidate, then end
    W->>C: facts for each "same" line
    W->>C: write each fresh result
    W-->>S: started, header, documents in chunks, ready
    S->>S: finish the index, set the store once
    P->>W: cards for the layout's full cards
    P->>G: POST /planning/reviews for their documents
    W-->>P: card blocks
    P->>P: one commit of the sections
```

### 8.2 A build, step by step

A full build runs once per repository per page session, on first need, and the
index is kept while the reader moves between pages. First need is opening any
document, the planning page, or the file tree. Nothing waits on it but the planning
page, which shows its progress, and a document's first paint, which may hold
briefly for a build the cache has made nearly free ([§12.3](#123-the-hold)). The
store does not start one until the repository list has loaded, nor in daemon mode
before a repository is current; in a static export it fails at once with no
request.

Warm and cold builds are one algorithm; a cold build simply has nothing to send as
`have`.

1. The store numbers the build (`seq`) and calls the scanner client.
2. The scan worker asks the server for its server id ([§9.5](#95-the-server-id)),
   binds the scan cache to it, and reads this repository's stamps (path, hash and
   kind, no facts). It reports `started`, saying whether the build is warm, which
   is what the hold reads. A tab without a cache asks for no server id.
3. It posts the stamps as `have` to the stream, and meanwhile reads this
   repository's stored facts.
4. The header line carries the config, the candidate count and the refusal; the
   store starts a builder from it.
5. For each later line:
   - `same`: the stored result is used. If it is missing — another tab collected it
     in between — or the path is a roadmap, the file is fetched through the
     single-path mode and scanned;
   - `file`: the file is scanned once, for its facts and its card blocks, and the
     result is queued for the cache;
   - `skipped` or `unreadable`: recorded as it is.
6. Results reach the store in chunks bounded in entries and in bytes (a single
   larger document travels alone), so no message costs the main thread more than a
   few milliseconds to receive. A file that is not a planning document sends
   nothing.
7. At `end` the worker reports `ready`. Once idle, it deletes this repository's
   cache entries that the stream did not name, except those a refresh newer than the
   build wrote ([§11.3](#113-writes-collection-and-failure)).
8. The store finishes the index with one sort, replays the changes it held while
   the build was out, and sets the store once, so no subscriber re-renders per
   chunk and no partial index is ever shown.

**A superseded build** — a rescan sent while it was out — is cancelled: the worker
aborts its fetch and drops anything not yet posted. Cache writes already made stay,
because every one is a pure function of the file.

### 8.3 Staying fresh: change pushes, reconnects and ordering

- **A change push.** When the push socket's `files_changed` names a path, only that
  file is asked about: the store numbers a refresh, the worker fetches the
  single-path mode, scans the file, writes the cache and answers with a _scanned
  entry_ — the one-path answer with the text replaced by the scan result
  (`ScannedEntry`, applied by `applyScanned`). A new or deleted file joins or leaves
  the index. A path joins only when the server answers `file`, which carries the
  listing rules, the patterns, the size limit and the UTF-8 test, so there is no
  matcher on the client. An answer that changes nothing returns the index itself,
  so a save of a file that is not a planning document is not a new index.
- **A directory renamed or removed** arrives in `removed_dirs`, and every entry under
  it leaves the index (`withoutDirectory`).
- **A change to the root `.vantage.toml`** triggers a full rescan, which still uses
  the scan cache: no setting changes a scan result.
- **A reconnect.** Pushes sent while the socket is down are lost, so when it drops
  and comes back while a page is open, a ready index is rescanned in full and stays
  shown (`rescanning: true`) until the new scan lands. Only a genuine reconnect does
  this; a page's first connection is not one. A push lost while moving between
  pages stays lost until that file changes again or the index is rescanned.
- **Retry** rescans with `bypassCache`: no `have`, and every entry for the
  repository is rewritten.
- **Ordering.** The store numbers every request per repository, builds and
  refreshes from one sequence. A refreshed entry is discarded when a newer request
  covering its path has been sent; a build is discarded whole — config, count and
  refusal included — when a later rescan has been sent; and an entry newer than a
  build still in flight is held and applied on top of that build when it lands.
  Scanning is a pure function of file contents, so re-running it is always safe.

The scan worker makes no ordering decision of its own: it answers each request, and
the store decides which answer wins. A worker is one thread, so a refresh that
arrives during a build runs between two files, waiting at most one slice of
scanning; once its answer is back the build lets it finish its body read, scan and
cache write before it scans another file. Builds for different repositories in
daemon mode interleave the same way.

### 8.4 The index on the main thread

- **The ready index is facts only**, plus one content hash per planning document,
  which card and quote requests name so the scanner client answers from exactly the
  version the index read (`PlanningLoad` in `usePlanningStore.ts`). It is
  proportional to planning documents, capped by `max-candidates`, and never to
  bytes of text.
- **Every consumer reads the same index**: link badges, Referenced by, the file
  tree, the `next` link and the planning page's sections.
- **vantage-md's model** builds one file at a time (`planningIndexBuilder`, with
  `add`, `addResult` and `addScanned`) and applies one path's answer
  (`applySource`, which scans and then `applyScanned`), so the checker's own walk
  and the viewer's worker share one model. `parseStreamLine` reads a stream line
  and refuses any other shape: a missing field, a wrong type, an unknown kind, a
  non-object, or a header whose config lacks `roadmaps`.

> [!WARNING]
> **Do not trim the main thread's index**, for instance by dropping links.
> Referenced by needs them, and a second shape of the index saves only facts, which
> are already small.

---

## 9. The server

The planning routes are repo-scoped: `/api/planning/…` in single-repo mode and
`/api/r/{repo}/planning/…` in daemon mode. Every one reads the repository's
`[planning]` with `SettingsNow`, past the config's reload throttle, because the
request it most often answers is the rescan a `.vantage.toml` push just caused. A
table that cannot be used is logged and the defaults are served, so one
contributor's typo costs the reader their exclusions, never the index.

### 9.1 The stream

`POST …/planning/stream` (`Handlers.PlanningStream` in `internal/api`, the lines
written by `Stream.Write` in `internal/planning`).

**Request.** `{"have": {"docs/a.md": "<content hash>", …}}`. No body, `{}`, or an
empty or null `have` asks for a cold build. The body is capped in proportion to
`max-candidates`, with a floor, and a larger one is refused with `413`; a body that
is not exactly that shape is a `400`. The candidates are listed before the body is
read, and the body is read one entry at a time, keeping only an entry that could
make a line `same` (`Stream.Wants`): a path that is a candidate and no roadmap,
with a value spelled as a content hash.

**Response.** `200`, `Content-Type: application/x-ndjson`, `Cache-Control:
no-store`, gzipped at the fastest level when the request accepts gzip.

```json
{"kind":"header","config":{"roadmaps":null,"include":["**/*.md"],"exclude":[],"max_file_bytes":1048576,"max_candidates":5000,"stages":null},"candidate_count":41,"refused":false}
{"kind":"same","path":"AGENTS.md","hash":"9f86d081884c7d659a2feaa0c55ad015"}
{"kind":"file","path":"docs/design/a.md","hash":"60303ae22b998861bce3b28f33eec1be","content":"---\nstatus: draft\n---\n…"}
{"kind":"skipped","path":"docs/big.md","size":2097152}
{"kind":"unreadable","path":"docs/bad.md","reason":"not UTF-8"}
{"kind":"end","candidates":41}
```

- **One line per candidate, in listing order**, which is path order. A candidate
  that vanished between the listing and its read is left out; the watcher reports
  its removal.
- **Every candidate is sent, whatever it holds.** The server never judges which
  files are planning documents: the scan's early exit does, in the worker, where a
  file that is not one costs microseconds (S4).
- **`same`** means the file was read within the limits, is UTF-8, and hashes to
  exactly what `have` gave for it. **No roadmap is ever `same`**: every roadmap is
  always sent as `file`, so whether a file is a roadmap never has to be part of a
  cache key. The cost is accepted: every warm load sends every roadmap whole.
- **Which paths are roadmaps is the header's to say, and no line's.** The header's
  config carries `roadmaps`: `null` when they are found by name, or the configured
  list, `[]` included. The server applies the roadmap test to it, and the worker
  applies the same test to the same header. A `same` line for a path the worker
  holds to be a roadmap is never answered from the cache: the worker fetches that
  file and scans it, which keeps a disagreeing server from putting a stored
  non-roadmap result where a roadmap belongs.
- **The config** is the resolved `[planning]` table, `repoconfig.Planning`, with
  snake_case keys.
- **Refused** past `max-candidates`: the header says `"refused":true`, then comes
  `end`, and nothing is opened.
- **A name that is not UTF-8** makes its candidate `unreadable`, _its name is not
  UTF-8_, and nothing is opened. JSON carries only UTF-8, so the name would arrive
  with U+FFFD in place of each invalid byte: a path the single-path mode never
  finds, and a result kept under it that never matches.
- **`end` is mandatory**, refused or not. A body without it, such as a dropped
  connection, is a failed build, never a smaller index.
- **Flushed** after the header and then every so many KiB of lines, so the first
  line reaches the worker at once and what is unflushed is bounded. Behind gzip the
  compressor is flushed before the response.
- **A client that goes away** stops the reading before the next candidate: the
  request's context is asked before each read. A failed write would say so too
  late, since behind gzip the lines reach the connection only at the next flush.
- **No write deadline.** A worker that reads slowly, because it scans each line
  before reading the next, holds the server back by TCP, which is the stream's
  backpressure.
- **Go's JSON encoder escapes every newline**, so a newline in the body always ends
  a line; `<`, `>` and `&` are written as themselves.

> [!WARNING]
> **Do not add a byte sieve that sends only files that look like planning
> documents** ([OQ-PS2](#why-its-this-way)). A Go copy of the scan's early exit makes
> Go a second judge of what a planning document is, the thing S4 exists to prevent,
> and every new frontmatter form or sentinel would have to be taught to it too.
> With the cache, a non-planning file already costs one `same` line per warm load.

> [!WARNING]
> **Do not decode a planning request's body with `decodeBody`.** It answers `400`
> for every decode error, but an empty body (`io.EOF`) must be a cold build and a
> body past the cap (`*http.MaxBytesError`) must be `413`. `readObject` reads the
> body token by token and tells them apart.

**The old batch.** `GET …/planning/sources` without `path` was the whole corpus in
one body, which the stream replaced. It answers `410 Gone` with a detail meant for a
direct API caller, and reads nothing. No release ever requested the batch, so only
a tab of an unreleased build can still ask; that tab shows its store's own load
error with Retry, and a reload fixes it.

### 9.2 One path: the single-path mode

`GET …/planning/sources?path=` (`Handlers.PlanningSources`, `planning.Lookup`)
answers for one path, applying the stream's own tests to it: it must be listed, it
must be a candidate, and then it is read within the size limit exactly as the stream
reads it. It answers one entry of four kinds — `file` (with `hash` and `content`),
`skipped`, `unreadable`, or `absent` (missing, or not a candidate, so the answer
never says whether a file the listing keeps out exists). The candidate limit is not
applied: refusal is a property of the whole stream. An empty `path` is a `400`.
Change pushes, Show question and quoted context use it.

> [!WARNING]
> **A per-file refresh never uses the content endpoint.** `/content` serves paths the
> listing never yields — the watcher pushes edits to files such as
> `.github/pull_request_template.md`, which would then be indexed until the next
> rescan — has no size limit, and answers a missing file and an unreadable one with
> the same `400`.

### 9.3 Reviews in one request

`POST …/planning/reviews` with `{"paths": [...]}` answers
`{"reviews": [{"path": "…", "review": {…}}]}`: one entry for each distinct path that
has a stored review, in request order, each `review` exactly what `GET /review`
returns. `reviews` is `[]`, never null.

- The body is capped in proportion to `max-candidates`, with a floor, and at
  `max-candidates` paths; the path past that is a `413` as soon as it is read. A
  body that is not exactly that shape, an empty one included, is a `400`.
- Each path is validated as `GET /review` validates it, and one that fails is left
  out. A store read error leaves that path out with a warning, as `GET /review`
  degrades to `null`.

It replaces one `GET /review` per listed document. A `review_changed` push
refetches its one document with a single-path `POST …/planning/reviews`, and so
does a `files_changed` push naming a listed Markdown document: an edit leaves
the reviews held for it paired with the version before it, so its cards would
read *Unknown* until something read them again, and the server pushes
`review_changed` only when a review changes (until 2026-11-20, a document
edited by an agent kept its cards *Unknown* until the next visit). It uses
`POST …/planning/reviews`, not `GET /review`, because only this answer carries
the reading the pair is keyed on (each
entry's `evidence`: `boot_id`, `document_generation`, `content_hash`,
`mutation_revision`, `sample_changed`).
[planning-ownership.md §2](./planning-ownership.md#2-evidence-which-reading-a-pair-belongs-to)
defines them, and the session, bind and evidence endpoints beside this one.

### 9.4 What the server holds

- **Memory:** one file, its JSON encoding, the gzip window, the kept `have` and the
  candidate list. Nothing is proportional to the corpus's bytes, nor to the
  request body's: an entry that could not make a line `same` is dropped as it is
  read, so the kept `have` is at most one path and 32 digits per candidate. A Go
  test with `max-file-bytes` and the flush interval configured down asserts that no
  more than one file and one flush interval are ever buffered (D13).
- **CPU:** it reads and hashes every candidate on every build — the reads the batch
  made, plus a hash.
- **No state between requests**, apart from a small bounded cache of compiled
  matchers, keyed by the roadmaps, include and exclude as they marshal, so `null`
  and `[]` are two keys.

> [!NOTE]
> A stat-keyed hash memo on the server would make warm builds stat-only. It is
> deferred until a measurement asks for it: reading and hashing measured cheap
> beside the scan.

### 9.5 The server id

`GET …/planning/server-id` answers `{"server_id": "<32 hex digits>"}`, sent
`no-store` (`Handlers.PlanningServerID`): the first 128 bits of SHA-256 over the
host name and, after a NUL, the key the server's bookmarks are filed under
(`starred.RootKey`): a single-repo server's repository root, or a daemon's config
file. The scan cache files every result under it.

- **One per server, not per repository.** Every repository a daemon serves answers
  the same id, so moving between them empties nothing. Another repository started
  on the same port, or a local tunnel port pointed at another machine, answers
  another.
- **The same across a restart**, so a warm cache survives one, the dev server's
  included.
- **Asked before every build, never remembered.** The server at an origin can
  change under an open tab, and a reconnect's rescan is the first thing the new
  server hears from it. A tab without a cache does not ask.
- **It is no secret, and no proof.** `/info` already answers the root path. What the
  id prevents is the viewer's own code handing one server what it kept from
  another. Two machines with the same host name serving the same path look like one
  server, and only that protection is lost between them: a result is still used
  only under a matching hash.

---

## 10. The scan worker

`frontend/src/planningScan/`: `core.ts` is the one implementation, and `worker.ts`
and the inline client are thin adapters over it.

### 10.1 Lifecycle

- **Created once per tab at boot** (`startPlanningScanner` in `main.tsx`), beside
  the app's first requests, unless the page is a static export, which never makes
  one. One worker serves every repository in daemon mode.
- **Its own chunk.** A module worker built by Vite from the same
  `vantage-md/planning` source alias the app uses, so there is still one
  implementation (S4). It carries remark and yaml a second time, and none of KaTeX,
  highlight.js, React or Mermaid; the production build fails if it does
  ([§11.2](#112-the-scanner-id-and-the-owner)).
- **If it cannot be created**, the scanner client is the inline one. In practice
  that is a worker whose code never loads — a network error, a chunk the server no
  longer has, a content security policy, a browser without module workers — and the
  browser reports that only later, as an `error` event. So the worker posts `hello`
  once its code has loaded, and the client counts an `error` or `messageerror`
  before that `hello` as _cannot be created_; the requests already sent move to the
  inline client, and so does everything after them.
- **If it dies mid-build** (an `error` or `messageerror` after its `hello`), that
  build fails with _The planning scan stopped_, and Retry starts a new worker. A
  refresh in flight answers `null`, and the next push for that path asks again.
- **If it dies with no build out**, the index stays ready and the next request
  starts a new worker. That worker has read no header, so it would not know which
  files are roadmaps; each `refresh` therefore carries the config of the index it is
  for, and each `cards` request the config of the last header relayed for its
  repository. A worker that has seen a header uses the header's.
- **Never terminated** while the tab lives. Idle, it holds its code and no
  documents.

> [!WARNING]
> **Vite finds a worker only from `new Worker(new URL("./worker.ts",
import.meta.url), { type: "module" })` written literally.** The app compiles
> against the `DOM` library, and adding `WebWorker` beside it clashes, so
> `worker.ts` types `self` with a minimal local interface.

### 10.2 Messages

Every message is plain JSON-able data. The full set is `WorkerRequest` and
`WorkerReply` in `core.ts`; the shape is:

- **Main to worker:** `build`, `cancel`, `refresh`, `cards` and `quotes`, each
  numbered so its answer can be matched, plus `helpers` (the ports of the helpers a
  build asked for) and `helper-lost`.
- **Worker to main:** `hello` once, then each build's events — `started`, `header`,
  `documents` (repeated), `progress` (throttled), then `ready` or `failed` — and the
  answers `scanned`, `cards`, `quotes`, or `refused` for a cards or quotes request
  that could not be answered; and `helpers`, asking the main thread to make that
  many helpers for a build.
- **A dev build's worker also takes `limits`**, so the end-to-end tests can configure
  its own copy of the limits module down; a production build ignores it.

### 10.3 Reading the stream

- The body goes through a fatal UTF-8 text decoder into a line splitter. Each
  complete line is parsed, handled and dropped, so the worker holds at most the
  chunk being handled and the start of the next line. A line is at most
  `max-file-bytes` plus JSON escaping.
- **The next chunk is not read until the line is handled**, so while a large file is
  scanned, TCP holds the server back rather than anything buffering.
- **Cancellation is checked between lines.**
- **Any of these fails the build:** a line that does not parse, a kind it does not
  know, a missing header (a first line that is not one is a _shape_ failure, as a
  static host's `index.html` is), invalid UTF-8, or a body that ends without `end`.
  None of them is ever read as a smaller index.

### 10.4 Card blocks

A **card block** is the Markdown a question's card renders, with its line offset, the
number of file lines before its first line, so every `data-source-line` in the card
is the document's own (`CardBlock`, cut by `cutCardBlocks` in
`packages/vantage-md/src/planning/cardSource.ts`).

- **The scan cuts each block from the root it already parsed**, before it rewrites
  blockquotes into alerts, so nothing parses a document a second time for its cards.
  The rules:
  - the root-level block holding the question; a root-level directive's block
    starts at its run's first comment, so the slice keeps the directive;
  - then the document's link reference definitions outside it, after one blank line,
    since a definition directly after a paragraph is lazy continuation text;
  - a block holding a footnote reference gets the whole document, at offset 0,
    because footnotes are numbered in document order and a slice would renumber them
    and change the anchor hash.
- **One block per distinct root-level block**, shared by every question in it.
- **The blocks are not facts.** They live in the scan cache, and in the worker's
  memory when there is no cache or the file is a roadmap.
- **A block over the card limit is not kept.** Its card is a preview card, and Show
  question asks for it in full: the worker fetches the file through the single-path
  mode, scans it, and cuts the block.
- **A request names its document's content hash.** A block from a different version
  of the file comes back `stale`, and the page refreshes that path.
- `frontend/src/lib/planningCard.test.ts` keeps the old parse-based cut as an oracle,
  and holds the scan's blocks equal to it, byte for byte, over `docs/`, the gallery
  and the end-to-end fixtures.

### 10.5 Helpers for a cold build

A cold build of a large repository is seconds of scanning on one thread, so helpers
divide it.

- **When:** during a build, once the `file` lines the scan worker has received and
  not yet scanned pass a threshold.
- **How many:** a few at most, leaving two cores to the main thread and the scan
  worker, and so none on a machine reporting two cores or fewer (`helpersFor`).
- **Made by the main thread** at the worker's request, from the same chunk — a
  worker whose first message is a `helper` start serves as a helper, so it runs
  exactly the code whose scanner id the results are stored under — and connected to
  the scan worker by a
  [`MessageChannel`](https://developer.mozilla.org/en-US/docs/Web/API/MessageChannel).
  The main thread never sees their data, and nothing relies on nested workers.
- **Scheduling:** the scan worker hands each `file` line to whichever of itself and
  its helpers has the fewest bytes queued and room for it, each helper's queue
  capped. When every queue is full, the scan worker stops reading the stream, which
  holds the server back. A line handed to a helper is held by that helper alone.
- **Helpers return results only.** The scan worker alone writes the cache and posts
  to the store; the store sorts at finish, so the order results arrive in does not
  matter.
- **A helper whose code never loads is dropped, and the build goes on.** The main
  thread sees an `error` before that helper's `hello` and sends `helper-lost`,
  naming the helper by its place among the build's ports; the scan worker hands it
  nothing more and fetches each line it had handed that helper again, one at a
  time, through the single-path mode. A helper that dies after its `hello` fails its
  build, as the scan worker's own death does.
- **Ended with the build**, whether it is ready, failed or cancelled.

### 10.6 The inline client

- **The same core** runs on the main thread — the stream reader, the scan and the
  cache — sliced so the page can paint.
- **It serves** the unit tests (jsdom has neither `Worker` nor IndexedDB) and
  browsers where the worker cannot be created or its code cannot be loaded.
- **It is not a fallback for a worker that crashed.** A crash on some file would
  crash the page the same way.

---

## 11. The scan cache

`frontend/src/planningScan/cache.ts` holds the policy; `store.ts` is the storage
interface (`ScanStore`) and its one production implementation, `idbScanStore`, a
thin adapter over IndexedDB; `memoryStore.ts` is an in-memory implementation for
unit tests only.

### 11.1 What it keeps, and under which key

One IndexedDB database per origin. A daemon and a dev server on different ports
each have their own; servers that answer at one origin in turn share it, which is
why it is filed under the server id as well.

- **It keeps derived facts and card text** ([OQ-PS1](#why-its-this-way)): each
  planning document's titles, headings, link targets and question state, and each
  question's card block, which is the document's own text. For a remote daemon that
  text sits in the browser profile on the reader's machine. It is text the same
  reader can already open from the one server it came from, kept per origin and per
  server, cleared whenever the owner changes, never used without a matching hash,
  and gone when the reader clears the site's data.
- **What is kept is per file, never the index.** The index is still assembled on
  every page load, from the stream and these results.

| Store       | Key                     | Value                                                | Read                                                    |
| :---------- | :---------------------- | :--------------------------------------------------- | :------------------------------------------------------ |
| `meta`      | `"scanner"`, `"server"` | the owner: the scanner id and the server id          | when the database opens, and in every other transaction |
| `stamps`    | `[repo, path]`          | `{hash, kind}`, plus `reason` for an unreadable file | every build, to make `have`                             |
| `documents` | `[repo, path]`          | the planning document's facts                        | every warm build                                        |
| `cards`     | `[repo, path]`          | `{hash, blocks}`                                     | for a layout's full cards only                          |

- **A result is used only when the stream answers `same`** with the hash it was
  stored under. The key is content, so there is no modification-time race, a
  `git checkout` that rewrites every mtime costs nothing, and two repositories
  holding identical files are both right.
- **No roadmap is ever stored.** The stream never answers `same` for one, so a
  `roadmap` setting that changes, or a file that becomes a roadmap or stops being
  one, needs nothing special; a roadmap's card blocks are kept in the worker's
  memory only, and a stored record from before a file became a roadmap is
  collected.
- **`repo`** is `""` in single-repo mode and the repository's name in daemon mode. A
  daemon restarted with a different repository under the same name is still served
  correctly, because a result depends only on the path and the content.
- **A record's stamp, document and cards are written in one transaction**, so they
  never disagree.

> [!WARNING]
> **An IndexedDB transaction commits once a task ends with no request pending.**
> Awaiting anything else inside one — a fetch, a scan, a message — ends it, and the
> next request throws `TransactionInactiveError`. Gather a batch, then write it in
> one transaction with no other `await` inside. The in-memory store cannot show
> this; only the Chromium end-to-end tests over real IndexedDB do, and no test runs
> another engine's IndexedDB. Its keys are
> `[repo, path]`, and arrays sort after strings, so
> `IDBKeyRange.bound([repo], [repo, []])` spans exactly one repository.

> [!WARNING]
> **The in-memory store is a test double, never the fallback.** A tab without
> IndexedDB sends no `have` ([§11.4](#114-without-it)); a memory-backed cache would
> make its rescans warm, which Vantage deliberately does not do. It `structuredClone`s on
> every read and write, so a test cannot pass on a shared reference IndexedDB would
> have copied, and it lives beside the interface rather than in `src/test/`, so
> `tsc --build` checks it against `ScanStore`.

### 11.2 The scanner id, and the owner

- **The scanner id is three parts, joined:** a schema number, bumped by hand when a
  stored shape changes; a source hash; and `navigator.userAgent`.
The schema is 5 (`SCAN_CACHE_SCHEMA`): a planning document may carry `planningActions`
([§3.4](#34-the-header-of-record-stage-next-depends-on)) and `ledgerEntries`
([§3.2](#32-what-a-document-contributes)), so a cache of schema 4 or older is not read.
- **The source hash** is SHA-256 over every file the worker's code comes from:
  `packages/vantage-md/src/`, `frontend/src/planningScan/` (tests aside) and
  `package-lock.json`, which stands for every package under `node_modules`. A Vite
  plugin (`frontend/src/planningScan/scannerId.ts`) serves it as the virtual module
  `virtual:planning-scanner-id`. A production build computes it once; the dev server
  recomputes it and invalidates the module whenever one of those files changes, so
  a dev session never trusts results from the code before an edit and still keeps a
  warm cache between edits.
- **The production build fails** if the worker's build loads a module outside those
  roots and outside `node_modules`, since a change to such a module would change
  what the scan produces without changing the id. It looks at the build's whole
  module graph, because a module whose one export is a constant is inlined into its
  importer and then sits in no chunk. It fails too when the worker's bundle holds
  KaTeX, highlight.js, React or Mermaid, which the scan never needs, or a package's
  DOM build (`*.dom.js`), which throws in a worker the moment it loads.
- **The user agent** is in the id because the scan's `\p{L}` follows the browser's
  own Unicode tables, so a browser upgrade gives a new id.
- **The owner** is the scanner id and the server id together. The worker asks for the
  server id before each build and binds the cache to it (`ScanCache.bind`). Until a
  build has had one, and for a build that could not, nothing is read or written: the
  build is cold, sends no `have`, and keeps its card blocks in memory, without
  turning the cache off. A change of server also forgets every block held in memory.
- **A mismatch of either when the database opens clears every store,** and one cold
  build follows.
- **Every read and write checks the owner again,** in its own transaction. A tab that
  opened the database before another tab cleared it — for newer code, or for another
  server — is refused from its next request on, and runs without the cache until it
  reloads. Checked only at open, it would go on writing its results under the new
  owner's name and reading the new owner's as its own.

> [!WARNING]
> **Keep every worker-side module in `frontend/src/planningScan/` or
> `packages/vantage-md/src/`,** and keep `virtual:planning-scanner-id` out of
> `core.ts` and `cache.ts`. The virtual module resolves only under `vite.config.ts`,
> not in `vitest.config.ts`, so the core takes the scanner id as an argument, and
> only the worker's entry and `main.tsx` import it.

### 11.3 Writes, collection and failure

- **Writes** go in transactions of a fixed batch of records, at most one in flight,
  overlapped with scanning.
- **Collection:** after `end`, the entries of this repository that the stream did not
  name are deleted with a cursor once the worker is idle. An entry a refresh newer
  than the build wrote is kept, such as one for a file made after the listing. A
  refused build collects nothing.
- **Writes follow the store's numbering.** The worker keeps a write only where the
  store keeps the answer it comes from: a build's record is dropped if a newer
  refresh has written its path, checked when its batch is written; a refresh's
  result is dropped if a newer refresh has written the path or a newer build has
  begun; and a card request's own read of a file is dropped if either has happened
  since the request looked. So within a tab the cache holds the version of each file
  that the index on screen holds, whichever answer lands last.
- **If IndexedDB is missing, over quota or throws** (private windows, storage
  disabled), the worker logs it once and runs without a cache for the rest of the
  tab. An evicted database is simply a cold build.
- **A database this code cannot use is made again** — one at a later version, as a
  newer Vantage leaves it, or one lacking a store, which would otherwise fail to open
  in every tab on every load until the reader cleared the site's data. It is only a
  cache, so the open deletes it and opens once more; the tab runs without a cache
  only if that fails too, as when another tab holds the database open.
- **Two tabs** may build the same repository at once. Every write is a pure result,
  so the last write wins and every write is right; one tab may leave an older version
  than the other's index holds, and that tab's card request is then answered `stale`
  and its page refreshes the path.
- **Two tabs on different code, or reading different servers,** hold different
  owners: the second to open clears the database and stamps its own, and every read
  and write of the first is then refused. The app reloads on a new server version,
  which makes this rare.

### 11.4 Without it

A tab whose IndexedDB is missing, over quota or throwing runs without the cache, and
the rest stands:

- `have` is always empty, so every full page load is a cold build, in the worker.
- Moving between pages without a reload keeps the index.
- Card blocks from this tab's builds stay in the worker's memory, in a bounded cache
  of text, least recently used first out. A miss fetches and scans the file.

---

## 12. Late data never moves painted content

### 12.1 The rules

The user's rule of 2026-09-29 (S5), as the code applies it. Code comments cite these
by number.

- **L1.** Whatever arrives after a surface's first paint goes into space reserved for
  it at first paint, or into room left over that exists anyway, or it waits for the
  next render the reader causes: a navigation, a new layout, Show question. It never
  moves or narrows anything painted.
- **L2. A change of data is not late data, but on the planning page it waits.** A
  push saying that a file or a review changed re-renders a document in place, as
  the viewer re-renders a document it live-reloads. On the planning page it marks
  and counts, and changes no item's height, position or presence until the reader
  makes a new layout ([§6.4](#64-needs-you-as-a-to-do-list),
  [OQ-TD10](#why-its-this-way)): only the reader's own action changes an item's
  height, position or presence, and their own actions may move anything.
- **L3. Nothing is shown on a guess.** The header never says _Untracked file_ before
  git status has answered, nor when the request failed: a failure ends the hold like
  an answer, and the header shows neither that label nor a date until a push or the
  next visit asks again.
- **L4. A first paint may wait briefly for data already on its way**
  ([§12.3](#123-the-hold)), and never for work of unknown length.

### 12.2 Every late datum, and where its space comes from

| Datum                                                                                                            | Surface                            | Its space                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| :--------------------------------------------------------------------------------------------------------------- | :--------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The sections                                                                                                     | planning page                      | the empty region below the frame, filled in one commit: every full card of a layout at once                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| _Needs you_'s heading count, the groups' and kinds' counts, the filter line's counts, the header buttons' counts | planning page                      | live, in slots sized for them: _Needs you_'s count three digits wide, the groups' counts in theirs, the filter line's number in room for four digits and its word in the room of _matches_, Copy answers' and Copy answers + maintenance's in four digits, each growing to the right; _Maintenance_'s heading line never wraps ([§6.4](#64-needs-you-as-a-to-do-list))                                                                                                                                                              |
| An agent's reply on a painted item                                                                               | planning page                      | the _New reply_ mark in the item's own line, and a bar in its left gutter, room the item already has; pressed, it opens the reply, the reader's action                                                                                                                                                                                                                                                                                                                                                                              |
| An answer made elsewhere, a ✅ or a gone question, a changed question                                            | planning page                      | _Answered elsewhere_, _Done_, _Newer than shown_ in the item's own line; the card keeps the text and the comment list it painted                                                                                                                                                                                                                                                                                                                                                                                             |
| A new question, a reordered roadmap, a group or kind that came or went                                           | planning page                      | counted in the header's updates slot only, whose room is kept from first paint; a group the layout did not have is not drawn, and one it had keeps its line at a count of 0                                                                                                                                                                                                                                                                                                                                                         |
| Held updates                                                                                                     | planning page                      | the next layout the reader makes: **Update**, a filter, a roadmap, a page size, or opening the page; Update keeps the first item on screen at its height                                                                                                                                                                                                                                                                                                                                                                          |
| The roadmap line                                                                                                 | planning page                      | ready at first paint in the outline's head, from the index and the remembered choice, which is read synchronously; where the column is not drawn, on _Needs you_'s heading line, which arrives with the sections                                                                                                                                                                                                                                                                                                                    |
| The filter line                                                                                                  | planning page                      | drawn at first paint from the URL alone, one fixed-height row above every state of the route; its ✕, hint-and-counts and spinner have slots of their own; its _Not filtered_ notice is the frame's ([§6.17](#617-the-filter-line))                                                                                                                                                                                                                                                                                                  |
| A typed filter's results                                                                                         | planning page                      | the next render the reader causes: the old results stay until the new set's inputs are in, then change in one commit, the sections' box put back in place before the paint; the roadmap line's counts keep the unfiltered sections' room ([§6.16](#616-typing-and-the-url))                                                                                                                                                                                                                                                         |
| _Nothing matches_                                                                                                | planning page                      | the sections' box, in the commit that would have drawn the sections ([§6.18](#618-the-filters-counts-the-notice-and-nothing-matches))                                                                                                                                                                                                                                                                                                                                                                                               |
| Which project a link's space id names                                                                            | planning page, daemon mode         | on a first load, the app shell's loading state, held for the answer at most the hold's deadline after the repositories are in, so the project's page is the first paint; past it, or followed inside the app, the sidebar's column, the header's buttons and the filter line until the answer, which keeps them all where they are: the project's page, or the page saying no project here holds it, or that several do, below them ([§13.6](#136-the-space-id))                                                                    |
| The other-checkout notice                                                                                        | planning page, single-project mode | ready at the frame's first paint, which waits for the answer at most the hold's deadline; an answer after that is not drawn ([§13.6](#136-the-space-id))                                                                                                                                                                                                                                                                                                                                                                            |
| Comments filed before the visit                                                                                  | cards                              | ready at first paint, through the gate                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Comments past the reviews deadline                                                                               | cards                              | a fixed-width _N comments_ count in the card's control row, which is always there, expanding on click; nothing inline                                                                                                                                                                                                                                                                                                                                                                                                               |
| The planning outline, its head included: its label and the roadmap picker                                        | planning page, contents column     | drawn with the outline, from the first layout; the column's width is held by its empty frame meanwhile; its group lines follow the layout's groups, with live counts                                                                                                                                                                                                                                                                                                                                                                |
| Whether a question runs past its folded lines                                                                    | cards                              | measured before the card paints, and again when its size changes, which a reader's resize does, all cards of a page in one pass of reads before any write; the fade and _Show full question_ at the cut are drawn in that pass, and the clamp is on from the first paint                                                                                                                                                                                                                                                            |
| The fold a card opens with                                                                                       | cards                              | ready at first paint: the reader's own fold from earlier in the visit, else the remembered _Expand all_ / _Collapse all_, read synchronously; another tab's change opens only the cards rendered after it                                                                                                                                                                                                                                                                                                                           |
| The pending count, and Copy answers + maintenance's total                                                        | planning page header               | a slot reserved for four digits each                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Questions answered by a comment, in the need-you numbers                                                         | planning page                      | every document holding a question that needs you is in the page inputs' reviews request, so a cold visit paints with their answers as answered rows; the picker's count and the other-roadmaps line keep the room of the index's count, which an answer only lowers, and read every review as it arrives; _Nothing needs you_ reads the counted documents' reviews alone, so one arriving after its sections painted waits for the next commit of sections; an answer arriving after the layout marks its card _Answered elsewhere_ |
| A question's controls in review mode                                                                             | documents                          | a layout effect, so the row is in the document's first paint; comments arriving later change what the row holds, one line high in every state, and the controls a state drops are its last                                                                                                                                                                                                                                                                                                                                          |
| Mermaid in a card                                                                                                | cards                              | drawn before the commit; past its deadline, a fixed-height frame                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| KaTeX and highlighting                                                                                           | cards                              | synchronous, so never late                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Link badges, index ready within the hold                                                                         | documents                          | ready at first paint                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Link badges, index later                                                                                         | documents                          | drawn only inside blocks that have not yet been on screen; a block the reader has seen waits for the next render                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Referenced by                                                                                                    | documents                          | one line reserved at first paint when the document is a planning document by its own frontmatter or directives. It fills when the index lands, cut to that one line at every width, or stays empty if it has nothing to say. With no reservation, it waits for the next render                                                                                                                                                                                                                                                      |
| Referenced by's link to the filtered planning page                                                               | documents                          | the same reserved line, since a document holding a question is a planning document by its directives; the link never shrinks, and the words before it give way ([§7.1](#71-referenced-by))                                                                                                                                                                                                                                                                                                                                          |
| Tree badges                                                                                                      | file tree                          | the room the name leaves ([§7.2](#72-the-file-trees-badge))                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `next` link ids                                                                                                  | frontmatter card                   | the same text becoming a link, at the same size                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Header git data (status, history, the file's date, _N commits_, and the copy-path control's root)                | viewer header                      | requested together with the content, not after it renders. Within the hold, it is in the first paint. Later, an item takes only the room the header has left, or the slot its label reserved at first paint (`frontend/src/lib/headerFit.ts`); where that is not room enough, the item is not drawn until the header next has room for it. It never collapses a painted folder, folds a painted action or narrows the file name (S6)                                                                                                |
| An index update from a push                                                                                      | documents, the file tree           | L2: applied live                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| An index update from a push                                                                                      | planning page                      | L2: marked and counted, laid out at the next layout the reader makes                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

Two other sources of layout shift fall under the same rules and are not the planning
index's: a folder in the file tree filling late, and review mode's 4 px bar. Each is a
fix of its own, which is why D12 holds only planning decorations and the header to
zero; `frontend/e2e/stable_paint.spec.ts` records both without asserting them.

### 12.3 The hold

**The hold** is a document's first paint waiting, at most a short fixed time after its
content arrives, for data already on its way (`useFirstPaintHold`, with what it waits
on in `ViewerPage`'s `firstPaintWaiting`). It waits only for:

- the planning index, while a warm build for this repository is under way, or a build
  whose `started` has not yet said whether it is cold — git's answers usually arrive
  before `started` does, and a hold that read that silence as cold ended on them and
  missed a warm index by milliseconds;
- the header's git status and history, once requested;
- on a first load, the recent-files list, which the header takes an untracked file's
  date from, and the repository's `/info`, which the copy-path control's root comes from.

It never waits for a cold build — the moment `started` says so the wait ends — and
never on the planning page, which has its own gate. Two first paints hold the same
way, for the same time, for one datum each, the server's answer about a link's space
id ([§13.6](#136-the-space-id)): the app shell's, on a first load of a planning link
that names a space and no project in daemon mode, and the planning page's frame in
single-project mode (`usePlanningSpaceHold`). Nor for a live reload, a
directory or an error, which show at once. Moving to a document when everything is
already in hand waits for nothing. While it holds, the previous document stays up
when moving between documents in the app, or the app's shell on a first load.

> [!NOTE]
> **Measured, and kept.** The hold was to be removed if, on warm loads of the scale
> fixture, the index and the git data were nearly always in hand when the content
> arrived. On 2026-10-01 they never were. On 60 warm loads (15 at each size: the
> roadmap's reload and the first copy of each source document), the index was set
> ready 18 to 57 ms after the content arrived, 35 at the median. Git status, history,
> the recent-files list and `/info` were in hand on 3, 12, 0 and 8 of the 60 loads,
> and otherwise arrived within 7 ms. Every datum arrived inside the hold, so all 60
> first paints held the index and the header's git data. Without the hold, each
> would have painted without them, and its link badges in the blocks on screen would
> have waited for the next render
> ([§12.2](#122-every-late-datum-and-where-its-space-comes-from)). The hold costs that
> wait, and it moves the held document's first render into the task that sets the
> index ready, which is where D6's counted tasks come from
> ([§18](#18-scale-targets-and-what-has-been-measured)).

---

## 13. `vantage-check index`, and the planning rules

### 13.1 The project root

`vantage-check index [--format text|json] [--request [<section>…]] [--roadmap <path>]
[--filter <text>] [--config <path> | --no-config]` scans the **project root**: the nearest ancestor of the current
directory holding `.git` or `.vantage.toml`, or the current directory itself when
there is none (`repositoryRoot` in `packages/vantage-check/src/core/projectRoot.ts`).
`check` finds its roadmaps from the same kind of root, looking up from each file it
checks, so the two commands agree on the project. With no root, `check` finds no
roadmap and `planning/unrouted` reports nothing.

`--config` chooses which config is read, never which project is scanned, so a config
file kept outside the tree — the gate's `_self-check` passes one from `mktemp` — does
not move the scan with it. Without `--config` or `--no-config`, both commands read
`[planning]` from the project root's own `.vantage.toml` and nothing above it, the one
file the server reads for the repository
([`repo-config.md` §3.2](repo-config.md#32-the-server-reads-the-repository-roots-file-only)).
`check` still finds its own `[check]` table by walking up from its first target, and a
file found that way above the root rules nothing about this project's planning.

**Candidates are found as the server finds them, from the repository's own rules
only** (`packages/vantage-check/src/core/candidates.ts`): `.md` files,
case-insensitively, skipping hidden directories, the default excluded directories such
as `node_modules` and `dist`, linked worktrees, `.vantageignore` matches and symlinks,
with a directory matched as `rel` and again as `rel/` so directory-only patterns prune.
The server's list is also shaped by settings that belong to one reader rather than to
the repository, such as its `exclude_dirs` setting and the user ignore file. The
checker cannot see those, so where they are set, `index` can list a file the planning
page does not. This walk is not `discover`, which takes `.markdown`, descends into
`dist/` and `build/`, and ignores `.vantageignore`.

### 13.2 `vantage-check index`

`index` prints the planning page's sections as text, each under its title and count
with its explanation line beneath, unindented, so only an entry is ever indented. A
section whose actor is `you` adds _· for the human_ to its heading, as in _Needs you
(4) · for the human_: on the page _you_ is the reader, and this output's reader is
usually an agent, which must not take _Rule each_ as meant for it:

```text
Ready to graduate (1)
Built, with no questions left. An agent turns it into a reference doc.
  docs/d.md  [accepted · BUILT]
```

A _Blocked_ question's line names it and what it waits on, as `docs/a.md:20  🔒
The retry budget?  blocked on the 2.0 release`, each entry by its external name
or by its target as `dependsOnLabel` writes it. When an agent section holds an
entry, a line after the sections says
`Agent requests: vantage-check index --request`. Then comes the chosen roadmap's own
source with each link's badge written inline in brackets. With `--format json` it
prints the whole index plus those sections, with a format `version`, which is not the
tool's: the tool's version is `toolVersion`. It exits `0` when it ran, `2` for bad
arguments or a bad config, and `3` when it could not run, which includes a project
past `max-candidates`. It never exits `1`, because `index` reports and does not judge.
`index` is a command word, so `vantage-check index` no longer checks a path named
`./index`. With `--filter` it prints only what a planning filter keeps, and a link to
the planning page filtered the same way ([§13.4](#134-vantage-check-index---filter)).

**Several roadmaps, for an agent.** Every roadmap is listed and one is chosen, as on
the page, with no memory between runs:

- **`--roadmap <path>`** chooses the roadmap _Needs you_ follows and whose source is
  printed. The path is repo-relative, as every path `index` prints is, with one
  leading `./` dropped; given twice, the last wins. Without it the default roadmap is
  chosen. A path that is not a roadmap that routes exits `2` with a message naming
  the roadmaps that do, or saying there is none. Past `max-candidates` the exit is `3`
  whatever `--roadmap` says, since nothing was read to check it against.
- **Text** puts the notices first, including the page's line for questions on other
  roadmaps followed by _Choose one with --roadmap \<path\>_. With two or more roadmaps
  in any state it then prints a block before _Needs you_:

  ```text
  Roadmaps (3)
    roadmap.md  3 need you  (chosen)
    docs/old/roadmap.md  ignored: has a stage with the done role
    docs/plans/roadmap.md  4 need you
  ```

  A roadmap that does not route says why: _ignored_ for one a `done` stage retires,
  which was read, and _not read_ for one that is `missing`, `skipped` or
  `unreadable`. The other roadmaps' sources are not printed; `--roadmap` prints any
  one of them.

- **JSON** is format version 3:

  ```json
  {
    "tool": "vantage-check",
    "toolVersion": "0.8.0",
    "version": 3,
    "root": "/home/me/project",
    "index": { "config": { "roadmaps": null, "…": "…" }, "…": "…" },
    "sections": {
      "roadmaps": [
        { "path": "roadmap.md", "state": "routes", "needsYouCount": 3 },
        { "path": "docs/old/roadmap.md", "state": "done", "needsYouCount": 0 },
        {
          "path": "docs/plans/roadmap.md",
          "state": "routes",
          "needsYouCount": 4
        }
      ],
      "chosenRoadmap": "roadmap.md",
      "needsYou": [
        { "path": "docs/a.md", "id": "OQ-1", "line": 12, "heading": "Now" }
      ],
      "onOtherRoadmaps": [
        {
          "path": "docs/b.md",
          "id": "OQ-4",
          "line": 30,
          "heading": "Later",
          "roadmap": "docs/plans/roadmap.md"
        }
      ],
      "unrouted": [],
      "…": "…"
    },
    "sectionGuide": [
      {
        "id": "needs-you",
        "key": "needsYou",
        "title": "Needs you",
        "explanation": "Open questions on this roadmap, in its order. Rule each one, then Copy answers.",
        "actor": "you"
      },
      {
        "id": "unrouted",
        "key": "unrouted",
        "title": "Not on a roadmap",
        "…": "…"
      }
    ],
    "roadmaps": [
      { "path": "roadmap.md", "state": "routes", "chosen": true, "links": [] },
      {
        "path": "docs/old/roadmap.md",
        "state": "done",
        "chosen": false,
        "links": []
      },
      {
        "path": "docs/plans/roadmap.md",
        "state": "routes",
        "chosen": false,
        "links": []
      }
    ]
  }
  ```

  `index` is the index with each document's links narrowed to other candidates.
  `sections` is `derivePlanningSections` as it serializes: `roadmaps` lists every
  roadmap in roadmap order with its state and how many _Needs you_ entries it gives
  when chosen, `chosenRoadmap` is `null` when none routes, and `onOtherRoadmaps` holds
  the questions the page counts beside its picker, each with the first roadmap that
  routes it. The top-level `roadmaps` has one entry per entry of `sections.roadmaps`,
  in the same order, each with its links, badges included, and `links` empty unless
  the file was read, which is the `routes` and `done` states. `sectionGuide` is
  `planningSectionGuide`: every section in page order with its `id`, the `key` of
  `sections` that holds its entries, its `title`, its `explanation` line and its
  `actor` (`you`, `agent` or `nobody`). A refused project prints `null` for
  `sections`, `sectionGuide` and `roadmaps`. Version 1 had a single top-level
  `roadmap` and `index.config.roadmap`. A change to an existing key's shape or meaning
  bumps the version; a new key does not, which is why `sectionGuide` came in version 2
  and `filter` ([§13.4](#134-vantage-check-index---filter)) came in it too. Version 3
  changed `sections.waiting`: an entry is a question with the `blocked-on` referents
  that made it blocked, where version 2 also held a document row with its `depends-on`
  entries.

A document whose `planning-actions` is `none` carries `"planningActions": "none"` on its
`index.documents` entry, and no other document carries the key. The key came without a version
change, since a new key does not bump the version, so an unkeyed tree prints the bytes it always did.

**`--request` prints an agent request instead** ([§6.2](#62-sections-top-to-bottom)):
for the agent sections named after it — `unrouted`, `ready`, `graduate`,
`disagrees`, by id — or for all four when none is named, the words up to the next
option. The text is `planningAgentRequest` over the index the command built, with the
project root as the repository, then a newline: what the page's buttons copy for
the same tree when the server reports the same root, but that a release viewer's
copy names its release in the _Verify:_ line
([§6.7](#67-answering-and-copy-answers)). Sections are covered in page
order however they are named, and an empty one is left out; when no section asked for
has an entry, being empty or not shown for want of a roadmap or of stages, stdout stays
empty, as the page shows no button, and stderr says so, with exit `0`. Any other word
after `--request` and `--format json` are bad arguments (exit `2`); the help and that
message pair each id with its title, since the two differ.
`--roadmap` is checked as usual, though no request depends on it: the agent sections are
the same under every roadmap.

### 13.3 The planning rules

`check` has seven planning rules (`packages/vantage-check/src/rules/registry.ts`;
`vantage-check help` prints their ids, summaries and defaults):

| Rule                            | Reports                                                                                                                                                                                                                                                                                                                                                                            |
| :------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `planning/stage-vocabulary`     | a `stage` outside the declared words; inert when no stages are declared, even at `error`                                                                                                                                                                                                                                                                                           |
| `planning/depends-on-missing`   | a `depends-on` entry whose target does not exist or lies outside the repository, or whose `#OQ-…` id appears nowhere in its target                                                                                                                                                                                                                                                 |
| `planning/stage-disagrees`      | the page's _Stage conflict_ section                                                                                                                                                                                                                                                                                                                                                |
| `planning/blocked-on-disagrees` | a question whose marker disagrees with its `blocked-on` referent: a 🔒 with nothing that still waits, or a 💬 whose referent does                                                                                                                                                                                                                                                  |
| `planning/unrouted`             | the page's _Not on a roadmap_ section: an open question no roadmap routes. Off by default; this repository runs it as a warning, so the gate lists those questions without failing                                                                                                                                                                                                 |
| `planning/question-length`      | a question whose text, less its leaning and its Answer, runs past `max-words`, well past the few lines its card shows folded. off by default, including in strict runs. Its opt-in threshold's calibration is in `rules/questionLength.ts` and the [vantage-check guide](../../userguide/guides/vantage-check.md#what-it-checks); enable it only when a word-count check is useful |
| `planning/actions-value`        | a `planning-actions` that is not `all` or `none`, which is read as `all`, and the key on a roadmap, where it does nothing. A warning, so `--strict` fails on it; the document stays listed |

The first five are the same derivations the page uses, so the page and the gate cannot
disagree (P7); the sixth measures the questions the same scan finds; the seventh reports the
scan's `planning-actions` header problems, which change no list.

- **They run in the post-pass** (`checkPlanning` in
  `packages/vantage-check/src/rules/planning.ts`), once, in `check`'s main thread, apart
  from the per-file rules: while the worker threads check the files, or before the
  per-file rules in a one-thread run, and their findings join the report after the
  files' ([`check-performance.md` §5.1](check-performance.md#51-how-a-run-is-arranged)).
  A worker shard is handed rule settings and hands back findings, and
  neither the `[planning]` table nor the roadmaps cross, and running once, outside both
  the sequential and the parallel path, keeps `--jobs 1` and `--jobs 4` byte-identical.
  The cost is a second parse of each planning document the run checks, and a third of
  each one with a question for `planning/question-length` to measure. Findings are
  reported only for the run's own files, and a pass that throws reports an environment
  failure rather than reading as clean.
- **They read a narrow index**: the roadmaps plus the run's own candidates, with no
  count of the tree, so a one-file check costs one parse per roadmap and has nothing to
  refuse. The sections derived from that batch give each of the run's documents exactly
  the membership the full index would.
- **Finding roadmaps by name costs one walk of the listing.** A listed roadmap is found
  with the listing's one-path test. With nothing listed, the pass walks the project
  root's listing once and reads only the candidates named `roadmap.md` — and only when
  `planning/unrouted` is on and a checked document has an open question and no `done`
  stage. The walk counts nothing and refuses nothing. The message says routing in
  plain words and names the roadmap, _is not on a roadmap: the roadmap (roadmap.md)
  links neither to it nor to this document as a whole_, or with several, _no roadmap
  (roadmap.md, docs/plans/roadmap.md) links to it or to this document as a whole_.
  It then leaves the placing to the human and points at `vantage-check index --request
unrouted`, since a roadmap's order is theirs to decide; `planning/stage-disagrees`
  likewise says _Have it ruled_, never _Rule it_, because the agent reading it may not
  rule.
- **A bad value in `[planning]` fails every `check` with exit 2**, as a bad `[check]`
  value does. An unknown key is warned about and ignored ([§14](#14-configuration)).

### 13.4 `vantage-check index --filter`

`vantage-check index --filter <text>`, or `--filter=<text>`, shows only the entries
a [planning filter](#611-the-planning-filter) keeps, and prints a link to the planning
page filtered the same way. It works with `--format json`, `--request` and
`--roadmap`, and it reads every term the page's box does, through the same parser
(F1): `--filter 'generator is:open'` keeps the open questions whose fields hold
_generator_.

- **Given twice,** the values join with one space, in order, as the URL's do.
- **`--filter ''`,** or white space alone, is no filter, and the output is byte for
  byte a run without it, in text, in JSON and with `--request`.
- **`--filter -path:x` is a value.** The flag takes the next argument whatever it
  is, so an exclusion is never read as an unknown option. A trailing `--filter` with
  no value is a usage error.
- **It is a flag, not an environment variable, on purpose.** An older checker that
  ignored a `VANTAGE_FILTER` would print the whole index to an agent that believes
  it filtered. A flag makes that checker exit `2` with _unknown option_, which is the
  right failure here.

**Exit codes.** It never exits `1`.

| Exit                 | When                                                                                                                                                                                                                                                       |
| :------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`                  | It ran. That includes a filter keeping documents that have no entries, a text term that matches nothing, an unknown key, and an empty `--request`                                                                                                          |
| `2`, before the scan | The filter is not understood: _--filter: this checker cannot read_ the term, or the reason where there is none, then what the language reads. The message is the whole answer, as `--roadmap`'s is. Also `--filter` with no value                          |
| `2`, after the scan  | An unmatched term: a `path:` term, with or without its `-`, that matches no path the index lists, each named on stderr in the notice's own words (`PLANNING_NOTICES.filterUnmatched`). Nothing is printed to stdout. `--roadmap` is held to the tree first |
| `3`                  | Past `max-candidates`, whatever the filter says, since nothing was read to hold its terms to. A filter that is not understood still exits `2`, since its meaning depends on nothing in the tree                                                            |

An unmatched term is an error here and only a notice on the page, because a mistyped
path is an agent's likeliest mistake, and exit `2` stops it before the human is
handed an empty page, or a fuller one than the agent meant (F5). A text term that
matches nothing is not one: a search that finds nothing is an answer, and the page
shows it the same way.

**Text output.** The [filter notice](#618-the-filters-counts-the-notice-and-nothing-matches)
comes first, its clauses included, in the checker's words. Then the
`Planning page:` line and its hint lines
([§13.5](#135-handing-the-human-a-filtered-page)). Then the output a run without the
filter prints, over the filtered sections: the notices, with _Nothing needs you_ in
its filtered form, the Roadmaps block with the filtered counts, the filtered
sections, and, when an agent section has entries, `Agent requests: vantage-check
index --request --filter '<canonical text>'`, shell-quoted, each `'` written
`'\''`, since a quoted path can hold one. The chosen roadmap's source follows
unchanged. A filter that keeps no entry prints no section: its
[_Nothing matches_](#618-the-filters-counts-the-notice-and-nothing-matches) headline and
reason line stand where the sections would be, _Nothing this filter keeps needs
you_ is not printed, and there is no `Agent requests:` line.

**JSON.** Without `--filter` it is byte-identical. With it, **every existing key keeps
its meaning:** `index` is the whole index, `sections` the unfiltered derivation, and
the top-level `roadmaps`, badges included, unchanged, all byte for byte what a run
without the flag prints. A filter changes each roadmap's `needsYouCount` and
`nothingNeedsYou`, which [§13.2](#132-vantage-check-index) defines over the whole
index, so filtered values in `sections` would change existing keys' meaning. The
filtered view is a new last key, present only with `--filter`:

```json
{
  "filter": {
    "text": "path:./docs/design/x.md is:open",
    "canonical": "path:/docs/design/x.md is:open",
    "link": "/.vantage/planning?filter=path:/docs/design/x.md+is:open&space=q4zmuykxw2a7hbne",
    "documents": { "kept": 1, "of": 20 },
    "entries": { "shown": 5, "of": 15 },
    "openQuestions": 5,
    "blockedLeftOut": 0,
    "otherRoadmaps": [{ "path": "docs/b/roadmap.md", "count": 1 }],
    "waitsOutside": [
      { "path": "docs/design/x.md", "target": "docs/design/y.md" }
    ],
    "unknownKeys": [],
    "sections": { "needsYou": ["…"], "…": "…" }
  }
}
```

`text` is the text as given, every `--filter` value joined; `canonical` its
canonical text; `link` the root-relative link, always, ending with the checkout's
[space id](#136-the-space-id) when it has one. `documents` counts kept
documents of every path the index lists, and `entries` kept entries of the
unfiltered total. `blockedLeftOut`, `otherRoadmaps` and `waitsOutside` are the
notice's _Blocked_, _Other roadmaps_ and _Waits on_ clauses, `waitsOutside[].target`
written with its fragment. `unknownKeys` lists each unknown key's word once, in the
order written, so a script sees the hint the text prints. `filter.sections` has the
shape of `sections` and the values of
[§6.15](#615-what-a-filter-does-to-the-sections). A refused project prints `null` for
`filter`, as it does for `sections`. The format version does not change for a new
key, and the summary's other names (`requestText`, `unmatched`,
`onOtherRoadmaps`, `nothingMatches`) are no keys of it.

**`--request --filter`** prints the filtered request with its `Filter:` line
([§6.2](#62-sections-top-to-bottom)), byte-equal to what a filtered page's Copy agent
request copies. With nothing to ask for, stdout stays empty, stderr says the
sections asked for _have no entries the filter keeps_, and it exits `0`.

`help` names the filter's terms in a row of its own (`help.ts`), and its exit-code
lines name a `path:` or `-path:` term that matches no path.

### 13.5 Handing the human a filtered page

**The checker cannot know the address the human opens Vantage at.** It may not ask
a server ([`agent-cli.md` P1](agent-cli.md#11-principles)); the default port falls
forward when it is busy; a daemon's repository names carry `-2` suffixes and fold
case on some systems ([`serve-clones-directory.md`](serve-clones-directory.md));
tunnels exist; and an agent may run in a container, whose `localhost` is its own
loopback and whose checkout may sit under another directory name than the host's.
So the checker never builds an origin and never guesses a port or a repository
name, and nothing stores an address (F6, [OQ-PF3](#why-its-this-way)): an address is
a fact about a machine, with no home that is right, and one machine can open one
repository at several addresses at once.

**The link it prints:**

```text
Planning page: /.vantage/planning?filter=path:/docs/design/x.md+is:open&space=q4zmuykxw2a7hbne
  Press / on the planning page and paste this line, or put the scheme, host and port you open Vantage at in front of the link.
  space= is this checkout's id, kept in .vantage/space: with an address in front, the link opens this project's page even where one Vantage serves several.
```

- **One line, two ways to use it.** Pasted into the Filter box
  ([§6.17](#617-the-filter-line)), the line works on any origin, in any mode and
  through any tunnel, because the box reads only the link's query. With an address
  in front it is a link to click. Its `space=` names the checkout it was made in
  ([§13.6](#136-the-space-id)), so in daemon mode the page opens that project's
  page, with no chooser; a 0.9.0 viewer, which ignores it, reaches _Choose a
  project_, which keeps the filter (below). The filter's readable text is in the notice above it, for
  typing.
- **The query** carries `roadmap=<chosen>` whenever two or more roadmaps route, so
  the human's _Needs you_ follows the roadmap the agent checked, whatever they last
  picked; pasting the link chooses that roadmap too. Then it carries
  `space=<id>`, last, whenever the checkout has a space id, with the hint line
  that says what it does. The link never carries a page parameter or a fragment.
- **A linked worktree.** When the project root's `.git` is a file, a hint line
  sets the root off as code and says it is a linked worktree, whose page shows the
  checkout the human's Vantage serves, which may not hold these documents as they
  are here. The checker cannot tell which checkout a server serves, but it can tell
  when its own is not a repository's main one. Its link names the worktree's own
  space id, which a Vantage serving only the main checkout finds through it
  ([§13.6](#136-the-space-id)). A submodule's `.git` is a file too,
  so the caution names a submodule a linked worktree as well; a root found by its
  `.vantage.toml` alone gets none.
- **An older viewer.** When `.vantage.toml`'s `target` names a release before the
  filter's, a hint line says a viewer before that release ignores the filter and
  shows every entry, using `target`'s meaning: the oldest release the repository's
  readers use. A `target` before 0.8, such as `target = "0.7"`, names readers whose
  viewer has no planning page at all, so the line says that first: _A Vantage viewer
  before 0.8 has no planning page, and one before 0.9 ignores this filter and shows
  every entry._ The releases are `PLANNING_PAGE_RELEASE` and `FILTER_RELEASE`
  ([Current values](#current-values)). Both cautions are text only, with no JSON key.

**What the handoff says, and where the contract lives.** The six-step agent
handoff contract is stated once, in the printed style guide
(`packages/vantage-md/src/styleGuide.ts`, `vantage-check style-guide`); this page
does not restate it, and the two user guides point to it. What the checker adds
to it:

- **Two counts, two names.** The CLI's count is _open in Markdown_: what
  `is:open`, `index` and the JSON `openQuestions` report from the saved files,
  for the documents the scan read and the chosen roadmap routes. It never sees a
  review comment, so a question answered only in review still counts. _Waiting on
  you_ is the Planning page's count after it subtracts answers pending in review,
  and only the served app can compute it. A CLI count is never worded as waiting.
- **The readout.** Under a filter the text output says once: _The count is open in
  Markdown: answers pending in review are not subtracted here, and the Planning
  page shows them._ (`PENDING_REVIEW_NOTE` in `commands/index.ts`).
- **Exit 2 for an unmatched `path:` term** adds, per term, what was checked: the
  term matched none of the documents the scan indexed, skipped or could not read,
  and several `path:` terms combine in one filter. For a root-anchored literal path
  with no wildcard, no `..` segment, it also says whether a file, a folder or
  nothing is at that path inside the project root; a pattern is reported as a
  pattern that matched nothing, never as a missing file. Why an existing file went
  unlisted (excluded, ignored, not recognized) is not determined, and it says so.
  The exit code, the JSON shape and the scan perimeter are unchanged.
- **`vantage/question-candidate`** is a default-on warning ([OQ-AH1](#why-its-this-way)),
  `packages/vantage-check/src/rules/questionCandidate.ts`. It reads the shared parse and
  reports two shapes with no `question` directive: a list item whose first inline
  run is a 💬 or 🔒 marker followed by an `OQ-` id (excluding every item
  `vantage/oq-missing` already reports), and a GFM table with a `Leaning` or
  `Answer` header, `OQ-` ids as plain text or inline code in a body column, and a
  first header that is not `ID`, once per table. Never reported: a table whose first
  header is `ID` (the ledger form, so an `ID`-first question table is a known miss),
  ids in fenced code, links, inline code in prose or bare mentions, a row whose id
  is a link, and ✅ items. `--strict` fails on it. It never edits or infers.
- **Not built, by decision:** a review-aware CLI query, browser export, or
  filesystem review receipts ([OQ-ER2](#why-its-this-way),
  [`agent-cli.md` §10](agent-cli.md#10-non-goals)), a readiness flag for
  concurrent writers, and any reply-outcome vocabulary
  ([OQ-AP1](../design/answer-publication.md#OQ-AP1)). The CLI stays offline
  against the filesystem, keeping its _open in Markdown_ count, existing note,
  and generated handoff. Were a review-aware observation tool ever added later,
  it would have to be a separate explicit invocation (never default, never
  silently falling back to Markdown counts under a review-aware label), bound to
  a trustworthy checkout identity and local content-hash verification, return
  per-question status and evidence only (no comment bodies) using the shared
  ownership lifecycle rules ([`planning-ownership.md` §4](planning-ownership.md#4-ownership)),
  stamp observation time and `boot_id`, report incomplete or mismatched
  documents as unknown, and remain purely observational.

**The encoding.** One function in the planning module, `encodePlanningQueryValue`,
holds how a filter's value is written, and `planningLink` writes the parameter's
name with it. It percent-encodes everything except `A–Z a–z 0–9 - . _ ~ : /` as
UTF-8, and writes a space as `+`:

- `*` is written `%2A`, so Markdown and chat clients cannot read it as emphasis;
- `#`, `&`, `+` and `"` are encoded, so the value cannot be cut short;
- `:` and `/` stay bare, so the human can read the filter in the link before
  clicking it;
- the link's last character is encoded too when it is `.`, `_`, `~` or `:`, which a
  pasted link loses at its end as a sentence's punctuation, so `path:docs/x_` ends
  the link as `path:docs/x%5F`.

`URLSearchParams` on the page reads that query back to exactly the canonical text,
so opening the link triggers no rewrite, and a round trip over every understood form
in the fixture of forms pins it. Every write of the page's URL uses the same
encoding (`planningQuery`), a roadmap pick's and the outline's links
included, and a change of the filter writes `filter` first (`withFilter`), so a
typed filter's address matches an agent's link. Other writes keep the order the URL
has. One difference from an agent's link remains: the page writes a roadmap in a
folder with its `/` as `%2F`, and both spellings read alike.

> [!WARNING]
> **`encodeURIComponent` leaves `! ' ( ) *` bare**, so it is not the link encoding:
> a bare `*` reads as emphasis in Markdown and ends a pasted link where the paste
> reader stops. Write a filter into a URL with `encodePlanningQueryValue` alone, and
> never by hand: a raw `+`, `#` or `&` cuts the filter short.

**Daemon mode.** A root-relative link has no repository segment; its `space=` is
how the page finds the project: it asks the server which project holds the id and
opens that project's filtered page in place, in one replace navigation
([§13.6](#136-the-space-id)). A link with no `space=`, which a checker before it
prints, and so does one whose `.vantage/space` holds no id, shows _Choose a
project_ in daemon mode, and a wrong segment shows _Repository not found_. Both
list each served project as `/.vantage/planning/<encoded name>?<the same query>`,
`space=` dropped, so such a link with an address in front costs the human one click
instead of losing its filter. Pasted into the Filter box of a project's page, it
needs no click at all.

**The loop an agent runs:**

1. **The human asks** for the questions one piece of work needs answered.
2. **The agent lists that work's planning documents,** each by its path from the root
   with a leading `/`, since without it a value is found anywhere in a path and
   `path:docs/x.md` keeps `y/docs/x.md` too: the design, its `-plan.md` if one
   exists, and every document a kept one names in `depends-on`. A `depends-on` entry
   naming one question by its `#` fragment brings in all of that question's
   document, since no key selects one question.
3. **In the checkout the human's Vantage serves, it runs `vantage-check index
--filter 'path:/<design> path:/<plan> is:open'`.** A link made in a linked
   worktree opens the worktree's documents where the human's Vantage serves the
   worktree, and the main checkout's where it serves only that one. A word
   narrows it further when the human asked about one part of the work. Exit `2`
   names the bad term; `unknown option for index: --filter` means the checker
   predates the filter, and a current one is the fix. If the notice, or the line
   under _Nothing on this roadmap matches_, names other roadmaps, the agent reruns
   with `--roadmap` naming each and hands over each link; if the notice names a
   blocker the filter leaves out, it adds that document and reruns.
4. **It hands over the `Planning page:` line, the filter text in a code span, and
   the counts,** and tells the human to press `/` on their planning page and paste
   the line. It puts an address in front only when the human has told it theirs:
   that is the agent's knowledge, not Vantage's, and the checker never reads it.
5. **The human answers on the page** and presses Copy answers, which follows the
   filter ([§6.7](#67-answering-and-copy-answers)).
6. **The agent applies the answers** and reruns the scan only for what Markdown
   says: it makes no claim about review. Source-open questions the filter keeps
   may remain while their answers are already in review, so it stops when no
   entry the filter keeps asks the human for another answer, or, once no entry is left at all,
   [_Nothing matches_](#618-the-filters-counts-the-notice-and-nothing-matches), as the last
   round can: with every question ruled, `is:open` keeps none, and the line reads,
   for one, ``Without `is:open` it would keep 3 entries, and none of them is an
open question.`` _Nothing on this
   roadmap matches_ is not the end, since the questions it keeps still need the
   human on the roadmaps its line names: the agent reruns with `--roadmap` naming
   each. The _Blocked_ clause says whether another round will follow.

The loop also runs the other way: a human who filtered the page by hand and presses
Copy agent request hands the agent the `Filter:` line, whose text `--filter` takes as
it is. Agents learn the loop from the `--filter` row of the checker's help, from the
style guide's _Planning documents_ bullet (`packages/vantage-md/src/styleGuide.ts`,
held to a filter the parser understands by
`packages/vantage-check/test/styleGuidePlanning.test.ts`), which ships inside the
checker and so never teaches a flag the reader's checker lacks, from the
[vantage-check guide](../../userguide/guides/vantage-check.md#handing-the-human-a-filtered-planning-page),
and from [`agent-cli.md` §3.3](agent-cli.md#33-index-version-and-help).

### 13.6 The space id

A **space id**, a term coined for this feature from the user's word _space_, is one
random id per checkout: 16 characters of lowercase
[RFC 4648](https://www.rfc-editor.org/rfc/rfc4648#section-6) base32 (`a` to `z`,
`2` to `7`), 80 bits from a cryptographic source, kept as the single line of
`<checkout>/.vantage/space`. A planning link carries it as `space=`. The checker
cannot learn the name a server gives a project ([§13.5](#135-handing-the-human-a-filtered-page)):
an agent in a container sees `/workspace` where the host's daemon names the
directory `vantage`. But it already writes into the checkout, as an agent delivers
review answers into `.vantage/inbox`, and the server reads that checkout, so the id
travels through the filesystem alone and nothing matches names or contents.

**The file** is the id and one newline. A reader drops one trailing `\n`, and a `\r`
before it, and takes what is left only when it is an id whole: white space around
it, a second line or a byte order mark holds none. A file over 64 bytes is not
read, and a symlink is not followed. The names live in
`packages/vantage-md/src/planning/space.ts` (`PLANNING_SPACE_PARAM`,
`PLANNING_SPACE_ID_PATTERN`, `PLANNING_SPACE_FILE`); the server has its own reader
(`internal/spaceid`), and `internal/spaceid/testdata/space-files.json` holds the two
to one answer.

**`vantage-check index --filter` writes it**, and only when it prints a link: the
text and the JSON, never `--request`, an exit `2` or an exit `3`. It contacts no
server ([`agent-cli.md` P1](agent-cli.md#11-principles)).

- **No file:** it makes one. When `.vantage` is not there either, it makes the
  directory with a `.gitignore` holding `*` after a one-line comment, so nothing in
  it is committed and every clone makes an id of its own.
- **A `.vantage` that is there with no `.gitignore`**, as an agent leaves it after
  delivering into the review inbox, gets one holding `/space`, `/space.*.tmp` (the
  scratch names below) and `/.gitignore`, after a one-line comment. So a `git add
-A` cannot commit the id for every clone to inherit, and whatever else the
  directory holds keeps the ignore state it had. A `.gitignore` that is there is
  its owner's and is left as it is. A missing one is made on every run that prints
  a link, so a run stopped between making `.vantage` and writing its `.gitignore`
  leaves nothing to commit either.
- **A file holding an id:** reused, and never rewritten, since every link already
  handed over names it.
- **A file holding none:** left as it is, and the link is printed without `space=`,
  with a warning on stderr. So it is when the file cannot be made.
- **Two runs at once** never overwrite or half-read each other's id: it is written to
  a scratch name and hard-linked into place, which fails where a file already is.
- **In a linked worktree** the id is the worktree's own, in its own
  `.vantage/space`, so the link names the checkout it was made in: a Vantage
  serving the worktree opens it, and one serving only the main checkout finds the
  id through the main checkout's `.git/worktrees` (below) and opens that. Both are
  normal: plain `vantage` run inside a worktree serves it. The hint line says so
  and names the main checkout, the parent of git's common directory when the
  worktree's gitdir has a `commondir`; the worktree caution still prints. A
  submodule, whose gitdir has no `commondir`, and a worktree of a bare repository,
  kept elsewhere or as a folder's `.git` (`git clone --bare url proj/.git`, whose
  `core.bare` is true), have no main checkout to name.

**The link** ends with `space=<id>`, after `roadmap=` when there is one. The id is
then the link's last value, so it is the one whose end
[the encoding](#135-handing-the-human-a-filtered-page) would escape, and an id
never needs it. The hint line under `Planning page:` says what it does, and in a
linked worktree it names the main checkout too: _space= is this worktree's id, kept
in its own .vantage/space: with an address in front, the link opens this worktree's
page even where one Vantage serves several, or the page of its main checkout `/…`
where only that is served._ The JSON's `filter.link` carries it too. The
paste reader ignores it: pasted into a project's Filter box, the link applies its
filter there.

**The server** answers `GET /api/spaces/{id}`, a global route
(`Handlers.Space`, `Server.spaceRepo`):

| Request                     | Answer                                                                                                                  |
| :-------------------------- | :---------------------------------------------------------------------------------------------------------------------- |
| `{id}` is not an id         | `400` `{"error": "Not a space id"}`, before any file is looked at                                                       |
| One served project holds it | `200` `{"repo": "<name>"}`; in single-project mode `{"repo": ""}`, the single-repo sentinel                             |
| Two or more do              | `200` `{"repo": null, "repos": ["<name>", …]}`, in registration order: a reader that knows only `repo` reads it as none |
| None does                   | `200` `{"repo": null}`                                                                                                  |

**A served project holds an id** in its own `.vantage/space`, or, when its root is
a main checkout, through a linked worktree of it. For that the server lists
`<root>/.git/worktrees/*/gitdir`, each naming a worktree's `.git` file, and counts a
worktree only when that file names the same directory back: a main checkout copied
whole, whose `.git/worktrees` still name the original's worktrees, answers for none
of them, and a root whose `.git` is bare (`core.bare`, read as git reads it) for
none at all. A project's own file beats a worktree's, so a worktree served beside
its main checkout opens for its own links, whichever is registered first. The
same `internal/spaceid/testdata/space-files.json` holds the server's and the
checker's reading of `core.bare` to one answer.

Every answer but the `400` is sent `no-store`. Each file is stat'ed on every
lookup and read again only when its size, modification time or inode changed, and
the worktrees are listed again each time, so a file a checker made a moment ago is
found and one that was removed is not. Two or more projects holding one id, at the
same level, is a checkout copied whole with its `.vantage`, or an id committed and
cloned: nothing in the request can choose, so all are named, and the log says so
once for each set of projects, not on every lookup. It parses no Markdown and
writes nothing.

**The page** (`frontend/src/lib/planningSpace.ts`, read by `PlanningPage` and
`AppShell`) asks the endpoint when its URL's `space=` holds an id and, in daemon
mode, names no project, or, in single-project mode, at all. A static export asks
nothing.

| Where                           | The answer                                 | What the page does                                                                                                                                                                                                                                                                                                                                |
| :------------------------------ | :----------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Daemon mode, no project segment | a project's name                           | It is that project's page from its first render, its sidebar drawn, and one replace navigation makes the URL `/.vantage/planning/<encoded name>?<the same query>`, `space=` dropped, every other parameter and the fragment kept, the query written as the page writes its own. No history entry; nothing stored                                  |
| the same                        | `null`                                     | _This link was made in a checkout this Vantage does not serve: no project here holds its space id._ The box keeps the filter, and only then come each project's planning pages with the query, `space=` dropped. The URL stays as it is, and the page asks again whenever the server's projects change, opening the project once one holds the id |
| the same                        | two or more names                          | _N projects here hold this link's space id, so it names none of them: a checkout copied whole keeps the original's. Remove .vantage/space in the copy, and its next link gets an id of its own._ Then only those projects' planning pages, with the query, `space=` dropped                                                                       |
| the same                        | the request fails                          | _This Vantage could not say which project holds this link's space id_, then the same list                                                                                                                                                                                                                                                         |
| the same                        | `space=` holds no id                       | No request; _This link's space= is not a space id, so it names no project_, then the same list                                                                                                                                                                                                                                                    |
| Daemon mode, a project segment  | not asked                                  | `space=` is ignored, and the in-place rewrite drops it                                                                                                                                                                                                                                                                                            |
| Single-project mode             | `""`                                       | The in-place rewrite drops it, and nothing is said                                                                                                                                                                                                                                                                                                |
| Single-project mode             | `null`                                     | One notice line after the filter notice: _This link was made in another checkout: this page shows the checkout this Vantage serves._ `space=` stays, so the address still says where the link was made                                                                                                                                            |
| Single-project mode             | the request fails, or `space=` holds no id | Nothing is said, and `space=` is left as written, as an unknown parameter is                                                                                                                                                                                                                                                                      |

**No chooser paints while the page asks, and the answer moves nothing painted.**
On a first load the app shell asks beside `/api/repos`, and in daemon mode its
loading state holds the first paint for the answer too, at most the hold's deadline
after the repositories are in ([§12.3](#123-the-hold)): the page then opens on the
project's page, sidebar and all. Past that deadline, or for a link followed inside
the app, the page draws the sidebar's column, the header's buttons and the filter
line until the answer, and paints the crumbs and the toolbar only with it, since
the crumbs name the project and the toolbar's box starts where they end. Every
answer keeps that column: the project's sidebar fills it, and an answer that opens
no project leaves it as it was, the shell's project's sidebar or, with none open, a
sidebar whose project row's room is kept unpainted. So the page for a link naming a
space has the sidebar's column on every outcome, even one that opens no project:
a sidebar that is not the link's project's is the price of nothing moving under the
reader. The e2e holds the
answer 900 ms and records no layout shift outside the sidebar; with the column
dropped on the wait, the main column moved by 0.225. In single-project mode the frame waits the same way, so the notice paints with it, and
an answer that comes later says nothing (L1).

**Answers are kept for the tab's session,** at most 16 ids, the oldest out first.
One that names the project holds: a checkout's id never changes, and the checker
makes the file before it prints the link. One that names none, or several, is kept
so a page opened again paints it at once, but only until the server's projects
change: a daemon finds a new clone seconds after the agent in it printed its link,
so every change of the repository list after the first load marks such an answer
to be asked again, and the page showing it, or the next one to open it, follows the
new answer, painting the old one until it comes. A request in flight is shared, so
the shell and the page ask once. A failed request is kept by nobody, and the next
visit asks again.

**A planning link in a document** opens as written when clicked, in daemon mode
too: `/.vantage/planning…` is an app route rather than a path in the repository, so
the viewer does not read it under the document's project, and the click goes where
the link's `href`, its hover and _Copy link_ already say.

`frontend/e2e/planning_space.spec.ts` serves four clones in daemon mode, two of
them holding one id, and opens links with no project segment: one carrying a
clone's own id lands on that project's filtered page, with no layout shift, no
chooser ever inserted, one request and no history entry; one held by two names
both and opens neither; one whose answer is held 900 ms past the hold, and links
clicked in a document, found or not, move nothing painted outside the sidebar.

**Older viewers** ignore `space=`: 0.9.0 keeps it in the URL and reads no meaning
into it, so the link opens as a 0.9.0 link does.

### 13.7 One document's index: `--document`

`vantage-check index --format json --document <path>` prints the JSON envelope
of [§13.2](#132-vantage-check-index) with `index.documents` holding at most the
one document at `<path>`, relative to the project root (one leading `./`
dropped). It is for the server's review commands, which prove one document's
questions per take or edit
([planning-ownership §3](planning-ownership.md#3-the-scanner-bridge)) and used
to read the whole project to do it.

- **What it reads.** It does not walk the tree. It asks whether `<path>` is a
  candidate as the walk would answer, then reads and scans that file alone, as
  the whole run reads and scans it. A document's questions depend only on its own
  text and the config, so its entry equals the whole run's entry for it. That
  includes its links, narrowed to candidates by asking each link target the same
  question.
- **What it does not read.** Any other file. So `sections`, `sectionGuide` and
  `roadmaps` are `null`, because one document cannot derive the page, and a
  top-level `document` key names the path asked for.
- **No refusal.** `max-candidates` bounds what a whole run reads, and one
  document is bounded already, so a project past it still answers, with
  `index.refused` false. A path that is not a candidate lists no document and
  still exits 0. A candidate past `max-file-bytes` is listed in `index.skipped`,
  as the whole run lists it.
- **Usage.** JSON only. It takes no `--request`, `--roadmap` or `--filter`,
  which shape a page it does not print; each of those, or a missing
  `--format json`, exits 2.

---

## 14. Configuration

One table in `.vantage.toml`, read by both the server (for the roadmaps, `include`,
`exclude` and the two limits) and the checker (for all of it). The server reads
`roadmap` for two reasons: a listed roadmap is a candidate whatever `include` and
`exclude` say, and the stream sends every roadmap whole.

```toml
[planning]
# roadmap absent, the default: every candidate named roadmap.md is a roadmap
# roadmap = "plans/roadmap.md"                       # exactly this one
# roadmap = ["roadmap.md", "docs/plans/roadmap.md"]  # exactly these; [] is none
include  = ["**/*.md"]         # gitignore syntax, as [starred] promote
exclude  = []
max-file-bytes = 1048576
max-candidates = 5000

[planning.stages]              # optional; absent or empty = no vocabulary, no roles
SKETCH = "open"
DECIDED = "ready"
BUILT = "built"
SUPERSEDED = "done"
```

- **Validation is whole-or-nothing for a value.** A role outside the four, or a limit
  below 1, rejects the whole file in both readers, `[starred]` and `theme` included.
  The server logs it and falls back to the defaults; the checker exits `2`, as it does
  for bad `[check]` values.
- **An unknown key is a warning in both readers.** Each warns, ignores the key and
  reads the rest of the file, because to a reader older than the key every key a later
  release adds looks like a typo: the checker on stderr, the server in its log, once
  per version of the file ([Keys From a Newer Release](../../userguide/reference/configuration.md#keys-from-a-newer-release)).
  `theme`, `target` or `starred` written inside the table is misplaced rather than
  unknown, and rejects the whole file in both.
- An empty `[planning.stages]` table is the same as none.
- `planning-config.json` holds both readers to one answer for every case, and each
  reader words its errors in its own voice. `version-skew-config.json` holds each
  reader's own answer to a key it does not know and to the top-level `target`, which
  agree for this table and differ where only one reader reads a table at all.

**`roadmap` takes a string or a list, and both readers hold it to one set of rules:**

- **Absent** means found by name. **A string** is a list of one, so a file written
  before lists existed keeps its meaning. **A list of strings** names exactly those
  roadmaps, and `[]` names none. The key stays `roadmap` in both forms; `roadmaps` is
  an unknown key, which both readers warn about and ignore.
- **Each path** is text, with one leading `./` dropped, and must then be non-empty,
  must not start with `/`, and must hold no `..` segment.
- **No path twice.** Two entries that are one path once `./` is dropped are an error.
  Paths are compared exactly, so `Roadmap.md` and `roadmap.md` are two roadmaps.
- **Anything else is refused whole:** a number, a boolean, an inline table, an array
  of tables (`[[planning.roadmap]]`), a list holding anything but text, and a list
  entry that breaks a path rule. The error names `planning.roadmap`, the entry's
  position counted from 1, and its value.
- **The resolved table** carries the setting as `roadmaps`: `null` when the key is
  absent, otherwise the list in the order written, each path with its `./` dropped.
  That is the shape both readers produce, the shape the stream's header carries, and
  the shape the fixture compares.

> [!WARNING]
> **BurntSushi/toml accepts TOML 1.0's mixed arrays.** `roadmap = ["a.md", 3]` decodes
> without complaint, so `RoadmapSetting.UnmarshalTOML` checks every element's type
> itself, and refuses an array of tables and an inline table, which reach it as maps.

> [!WARNING]
> **Upgrading to roadmaps found by name changed two edge cases.** A repository with no
> `roadmap` key that narrowed `include` or `exclude` — `include = ["docs/**"]`, say —
> used to have its root `roadmap.md` read whatever the patterns said; found by name,
> that file is a candidate like any other, so the repository shows _No roadmap_
> until it sets `roadmap = "roadmap.md"`. And a listed roadmap whose stage has the
> `done` role used to route and now routes nothing; its notice says so and gives the
> remedy. No tagged release carried the earlier behavior.

**This repository's own** [`.vantage.toml`](../../.vantage.toml) sets no `roadmap`, so
its roadmap is found by name; excludes `docs/gallery/**`, whose specimen questions
outnumber the real ones, and `frontend/e2e/fixtures/**`, the end-to-end tests' own
planning repositories, whose `.vantage.toml` files configure their own roadmaps;
declares its stage vocabulary; and runs `planning/unrouted` as a warning.

---

## 15. Failure modes

| Failure                                                                                                                                                     | Behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| :---------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The stream request fails, its first line is not a header (a static host answering with `index.html`), a line does not parse, or the body ends without `end` | The build fails: no badges and no Referenced by line, and documents render exactly as they do without the index. The planning page shows the error with Retry, which scans again without the cache. Cache writes already made stay valid. A build that stopped part way is never shown as a smaller index                                                                                                                                                              |
| A static export ([`vantage build`](../../userguide/guides/static-sites.md))                                                                                 | No worker, no planning request, no scan: no badges, no hover cards and no Referenced by line, and the planning page says it is a static export                                                                                                                                                                                                                                                                                                                                         |
| The worker cannot be created, or its code never loads (an `error` before its `hello`)                                                                       | The inline client, with what was sent to the worker                                                                                                                                                                                                                                                                                                                                                                                                                    |
| The worker dies during a build                                                                                                                              | That build fails with _The planning scan stopped_; Retry starts a new worker                                                                                                                                                                                                                                                                                                                                                                                           |
| The worker dies with no build out                                                                                                                           | The index stays; the next request starts a new worker, with the config it needs                                                                                                                                                                                                                                                                                                                                                                                        |
| A helper's code never loads                                                                                                                                 | The build goes on without it; the scan worker reads that helper's lines again                                                                                                                                                                                                                                                                                                                                                                                          |
| A helper dies after loading                                                                                                                                 | Its build fails, as the scan worker's death does                                                                                                                                                                                                                                                                                                                                                                                                                       |
| IndexedDB is unavailable, full or throws                                                                                                                    | No cache for the tab; every page load is cold                                                                                                                                                                                                                                                                                                                                                                                                                          |
| The database is at a later version, or lacks a store                                                                                                        | Deleted and made again, once; one cold build                                                                                                                                                                                                                                                                                                                                                                                                                           |
| The scanner id changed (a release, a browser upgrade, a vantage-md edit in dev)                                                                             | Every store cleared; one cold build                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| The server id changed (another repository on the same port, a tunnel to another machine)                                                                    | Every store cleared before anything is read or sent; one cold build                                                                                                                                                                                                                                                                                                                                                                                                    |
| The server id cannot be had                                                                                                                                 | That build reads and writes no cache: cold, with no `have`                                                                                                                                                                                                                                                                                                                                                                                                             |
| Another tab cleared the database (newer code, or another server)                                                                                            | This tab's next read or write is refused, and it runs without the cache until it reloads                                                                                                                                                                                                                                                                                                                                                                               |
| One file cannot be read, or its frontmatter does not parse                                                                                                  | Listed under _Unreadable_ and contributing nothing, its question directives included. Everything else is unaffected                                                                                                                                                                                                                                                                                                                                                    |
| A file changes between the stream and the next push                                                                                                         | The stream line carries its own hash; the push refreshes it                                                                                                                                                                                                                                                                                                                                                                                                            |
| A card block comes back `stale`                                                                                                                             | The path refreshes; the previous page stays until it lands                                                                                                                                                                                                                                                                                                                                                                                                             |
| A card's document is gone from the index                                                                                                                    | The card says it is not in the planning index any more                                                                                                                                                                                                                                                                                                                                                                                                                 |
| The reviews request fails                                                                                                                                   | The sections paint without comments, with one line at the top of the region in the same commit (_Comments could not be loaded_), and Copy answers is disabled. A push retries                                                                                                                                                                                                                                                                                          |
| The second reviews request fails, after the sections painted                                                                                                | A line above the sections would move them, so it is said where nothing moves: the pending count stays `–`, Copy answers stays disabled with a warning icon in place of its own and a tooltip, and a screen reader hears _Comments could not be loaded_ once. A push retries                                                                                                                                                                                            |
| A Mermaid diagram misses its deadline                                                                                                                       | The fixed-height frame                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| An old page parameter, such as `needs-you=3`                                                                                                                | Ignored, and dropped by the in-place rewrite ([§6.4](#64-needs-you-as-a-to-do-list))                                                                                                                                                                                                                                                                                                                                                                                   |
| A tab of an unreleased build asks for the old batch                                                                                                         | `410`; the page shows its store's own error with Retry, and a reload fixes it                                                                                                                                                                                                                                                                                                                                                                                          |
| A tab from before several roadmaps reads a header with `roadmaps`                                                                                           | Its build fails with the stream's shape error and Retry; a reload fixes it. No released tab has ever read the stream                                                                                                                                                                                                                                                                                                                                                   |
| More candidates than `max-candidates`                                                                                                                       | No scan at all. The planning page says how many files there are and to narrow `include`; `vantage-check index` prints the same and exits `3`                                                                                                                                                                                                                                                                                                                           |
| Multi-repo mode                                                                                                                                             | One index per repository; a link from one repository into another is never decorated                                                                                                                                                                                                                                                                                                                                                                                   |
| A planning filter that is not understood                                                                                                                    | Applied not at all (F3). Opened from a URL or entered with Enter, the page shows every entry under the _Not filtered_ notice, naming the first term it cannot read or the reason, and keeps the text in the box and the URL as written, with the box marked invalid; typed, it keeps the page as it was, and the hint says the text is not applied. `vantage-check index --filter` exits `2` before the scan ([§6.14](#614-what-is-not-understood-and-canonical-text)) |
| A filter's `path:` or `-path:` term matches no path the index lists                                                                                         | The page applies it, keeping nothing or excluding nothing, and names the term in the notice, or in _Nothing matches_ when the term is why it keeps no document ([§6.18](#618-the-filters-counts-the-notice-and-nothing-matches)); the checker exits `2` with stdout empty, naming each such term ([§13.4](#134-vantage-check-index---filter))                                                                                                                          |
| A filter past `max-candidates`                                                                                                                              | No sections, so nothing is applied: the page shows its refusal, with the filter line still reading and writing the URL, and `index --filter` exits `3`, never holding a term to the tree                                                                                                                                                                                                                                                                               |
| A 0.8.x viewer opens a planning link                                                                                                                        | It keeps `filter=`, ignores it and shows every entry, with no notice; its Copy agent request has no `Filter:` line ([§6.19](#619-across-releases))                                                                                                                                                                                                                                                                                                                     |
| A 0.8.x checker is given `--filter`                                                                                                                         | `unknown option for index: --filter`, exit `2`                                                                                                                                                                                                                                                                                                                                                                                                                         |
| A link's `space=` is held by no project the server serves (made in a checkout it does not serve)                                                            | Daemon mode, no project segment: the page says so, keeps the filter in the box, and lists each project's planning page with it, `space=` dropped, and asks again whenever the server's projects change, so a clone the daemon finds a moment later opens; single-project mode: one notice line says the page shows the checkout this Vantage serves ([§13.6](#136-the-space-id))                                                                                       |
| A link's `space=` is held by two or more served projects (a checkout copied whole, `.vantage` included)                                                     | Daemon mode, no project segment: the page opens none of them, says how many hold it and that the copy's `.vantage/space` should go, and lists only their planning pages with the filter; the server logs it once for each set of projects ([§13.6](#136-the-space-id))                                                                                                                                                                                                 |
| The space request fails (a server error, or a server without `/api/spaces`)                                                                                 | Daemon mode, no project segment: _This Vantage could not say which project holds this link's space id_, then the same list; single-project mode: nothing is said. No answer is kept, so the next visit asks again                                                                                                                                                                                                                                                      |
| A 0.9.0 viewer opens a link with `space=`                                                                                                                   | It keeps `space=` and reads nothing into it: in daemon mode, _Choose a project_, which keeps the filter                                                                                                                                                                                                                                                                                                                                                                |
| A static export                                                                                                                                             | No filter line and no Referenced by link to a filtered page, since there is no planning page                                                                                                                                                                                                                                                                                                                                                                           |

---

## 16. Limits and bounds

**Two limits, both `[planning]` settings.** A candidate larger than `max-file-bytes`
is stat'ed and never opened: it is listed under _Too large_ on the planning page and by
`vantage-check index`. Past `max-candidates` there is no scan at all and the refusal
is visible. Both are decided before any read, and every answer about many files is
written one file at a time, since thousands of files at the size limit is a valid
config and a marshaled slice would hold all of it.

**The planning page's render bounds,** from the limits module: the page size, which
bounds _Needs you_'s full cards in one layout, and a per-card size past which a
question is drawn as a preview card. There is no character budget across cards
([OQ-TD8](#why-its-this-way)), so at the largest page size a layout's cards may
hold the card limit times the page size in Markdown, all painted in one commit
([§6.5](#65-page-inputs-and-one-commit)). Answered rows and the groups' rows are
text, with no Markdown to render, bounded by their own row counts. There is no
total-bytes cap: the stream makes one unnecessary, since nothing holds the corpus.

**A planning filter is bounded too:** a few dozen terms and a couple of thousand code
points, past which it is not understood (`PLANNING_FILTER_LIMITS`), and every cache
keyed by a filter keeps a fixed number of them, so typing grows nothing
([§6.16](#616-typing-and-the-url)).

**Facts are what grows.** At the `max-candidates` ceiling, the facts the main thread
holds are its largest planning cost: tens of megabytes for a link-heavy mix, by
estimate. That is accepted because `max-candidates` bounds it; D9 is the target that
would measure it, and has not been run.

What each place holds, independent of the repository's size where it can be:

| Where                               | Bound                                                                                                                                                                                                |
| :---------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Main thread                         | facts per planning document, no text; a bounded number of rendered cards and of card Markdown per commit; the reviews of listed documents (the reader's own data); quoted lines for pending comments |
| Scan worker                         | its code, one stream line, one file's parse, one batch of queued cache writes, and the facts of a chunk not yet posted                                                                               |
| Helpers                             | cold builds only: each holds its code, one capped queue and one parse, and is ended with the build                                                                                                   |
| Scan cache (disk)                   | facts plus distinct card blocks within the card limit, plus a stamp per candidate                                                                                                                    |
| Server, per request                 | one file and its encoding, the gzip window, the candidate list, and the kept `have`, at most one entry per candidate; the body is read as it arrives, under its cap                                  |
| Wire, warm                          | the server id's request, a `have` of one path and hash per candidate, one short `same` line per unchanged candidate, plus every roadmap and the changed files                                        |
| Wire, cold                          | every readable candidate once, streamed and never held whole                                                                                                                                         |
| Work before the frame paints        | the section derivation                                                                                                                                                                               |
| Work before a section's cards paint | the page size's cards, each within the card limit, independent of the repository                                                                                                                     |

> [!NOTE]
> **Every limit is tested by configuring it down,** through the limits module
> (`setPlanningLimitsForTests`), a package variable in Go, or `.vantage.toml`. No test
> grows an input to a default, and a limit is read where it is used, never copied into
> a module-level constant a test override could not reach. A worker has its own copy
> of the limits module, which the dev build's `limits` message configures.

---

## 17. Non-goals

- **Writing into any document.** That rules out a generated table, transclusion and
  templates (P2).
- **Deciding priority, or tracking tasks.** No board and no task state (P5).
- **Parsing prose conventions,** including status lines, roadmap tables and Decision
  Ledgers (P3).
- **Linking across repositories,** and any planning page covering several projects.
- **Merging several roadmaps into one order.** Each roadmap's order is its author's;
  interleaving two would be a priority nobody wrote. The page shows one at a time and
  counts what the others route.
- **Routing through a roadmap.** A roadmap that links another routes the questions
  written in it, never the ones it routes.
- **Choosing a roadmap from the document the reader came from.** The page's choice is
  the URL's, then the remembered one, then the default, whatever document `g p` was
  pressed on.
- **A server that builds the index,** whether a `vantage-check` sidecar or a scan in
  Go. A sidecar would hold hundreds of megabytes per repository, keep two modes
  correct, and need a version handshake, and an install with only the server would
  lose its planning page.
- **Infinite scroll, windowing, or pages** ([OQ-TD5](#why-its-this-way)). The reader
  chooses the page size; a virtualized list is infinite scroll by another name.
- **For the to-do list** ([§6.4](#64-needs-you-as-a-to-do-list)):
  - **One count, and no second one for the checker.** ✅ questions are in no
    section, so _Needs you_ counts what the page shows; the page alone subtracts
    the answers a comment gives, which the checker cannot read
    ([OQ-TD12](#why-its-this-way)).
  - **No default filter.** _Needs you_ holding only what needs the reader is the
    page's default view, not a filter ([OQ-TD3](#why-its-this-way)).
  - **No read state, snooze or dismissal.** Update applies held updates; it never
    hides anything that still belongs on the page, and a reply comes back as a card
    when it needs the reader.
  - **Nothing applies held updates but the reader:** not a timer, not the tab
    coming back into view, not a rescan finishing.
  - **No sticky headings.** With one list of cards, the heading the reader is under
    is always _Needs you_.
  - **No request for _Too large_ or _Unreadable_ files,** which the index lists but
    cannot describe beyond their size or error.
  - **No reply box on the planning page.** A question the agent answered back is
    answered again with **Answer…**, or in its document's thread
    ([`comment-autosave.md`](comment-autosave.md#8-non-goals)). **Edit** on an
    answered row's comment, and on a card comment, opens the comment box on it
    ([§6.4](#64-needs-you-as-a-to-do-list), [OQ-TD14](#why-its-this-way)); a
    reply is still its document's.
- **Coordinating tabs.** Two tabs may scan the same repository once each.
- **Paging Referenced by's list**, which is one document's and collapsed by default.
- **The other layout-shift sources** named under
  [§12.2](#122-every-late-datum-and-where-its-space-comes-from)'s table: the file
  tree filling a folder late, and review mode's bar.
- **For the planning filter** ([§6.11](#611-the-planning-filter)):
  - **Not a ranked search.** It never ranks, sorts or reorders, so roadmap order
    survives every filter (P5).
  - **No fuzzy matching:** no typo tolerance, word prefixes, stemming, diacritic
    folding or Unicode normalization. A later release may add a fuzzy term as a key
    of its own; every library that offers one decides membership by thresholds of
    its own, and several changed what a query keeps between their own releases.
  - **Not stored.** No remembered last filter, no named filters in `.vantage.toml`,
    no preference: a filter lives in a link and in the box (F4).
  - **Not a stable query language across releases**
    ([OQ-PF7](#why-its-this-way)). A filtered link is for handing over now, not for
    keeping.
  - **Never filled in from the document the reader came from.** `g p` on a document
    opens the bare page, as it chooses the roadmap without regard to that document.
  - **Nothing beyond index facts.** It never searches question bodies, comments,
    frontmatter `title` or `tags`, or a document that is not a planning document, so
    counts and page bounds stay exact at first paint (S1, S2).
  - **No link-graph keys and no `depends-on` closure:** over this repository's
    planning documents, the transitive link closure of one design reached nearly
    all of them. And **no selecting one question by id**: ids are unique only
    within a document, and a text term finds an id in every document.
  - **No merging of roadmaps.** A filtered page still lists only the chosen
    roadmap's _Needs you_; questions other roadmaps route are counted and named,
    never interleaved.
  - **No evaluation on the server.** Go is unchanged by the filter, and still parses
    no Markdown.
  - **No pushing a filter to an open page** through `.vantage/inbox`: an older
    server would consume the message and report it delivered.
  - **No new route to stop older viewers,** which would give one page two addresses
    forever against a bounded harm ([§6.19](#619-across-releases)), and no filter in
    a static export, which has no planning page.
  - **No change to unfiltered output.** `vantage-check index` without `--filter`
    prints the same bytes, in text, in JSON and with `--request`.
  - **Not task state.** There are no "done" or "seen" marks: what is left is what the
    filter keeps.
- **No genre taxonomy or inferred action eligibility** ([OQ-ER1](#why-its-this-way)).
  No `kind:` classification (`record`, `task`, `proposal`), no inference from
  titles, directories or document shape, no UI toggle, and no per-document
  `planning: false` switch that hides questions. Action opt-out is explicit
  through `planning-actions: none`.
- **No review-aware CLI mode, browser export, or filesystem review receipts**
  ([OQ-ER2](#why-its-this-way)). The CLI reads the filesystem only
  ([`agent-cli.md` §10](agent-cli.md#10-non-goals)).
- **Later ideas, not built:** _Moved since Monday_
  ([brainstorm #5](../brainstorm/planning-index.md#5-this-week)), and staleness
  warnings for reference documents based on `covers:`
  ([brainstorm #11](../brainstorm/planning-index.md#11-freshness-of-reference-docs)).

---

## 18. Scale targets, and what has been measured

The targets the scale work was built against, kept here because they are what a
measurement is held to; code and tests cite them by id. They are requirements, not
measurements, so the exact numbers are stated in the table.

- **The harness** is the production bundle in headless Chromium at 1440×900, three
  runs per cell: `just planning-perf`, in
  [`frontend/perf/planning/`](../../frontend/perf/planning/README.md), whose README
  says how each target is read and what it cannot see.
- **The scenarios** D1 and D2 name all start from a document whose index is ready.
  **Cold** is `g p` in a new browser profile, so the scan cache was empty;
  **revisit** is `g p` again after going back to that document in the same tab; and
  **warm** is `g p` after reloading the document, so its index was built from the
  scan cache.
- **The scale fixture** is a repository of 15, 30, 45 or 60 planning documents, never
  more, so no run builds a large input. Each document is a renamed copy of one of
  four real documents, 20.4 KB and 3.75 cards per document on average. D3 and D9 are
  slopes over that mix, so a fixture of another mix measures something else.
- **The scale fixture is the sole pass/fail gate** for benchmarked targets
  (D1–D7, D9, D10, T1–T4). This repository's own document count moves as designs
  open, graduate, and retire, so `--repo` and `first-build` runs are
  informational rather than pass/fail targets, while test-held invariants (D8,
  D11, D12, D13) continue to hold on this repository.
- **Both are in the tree.** The harness writes the scale fixture to a temporary
  directory on every run, from four documents read at a pinned commit, and checks
  its averages and its sections before it measures anything. The 2026-09-30 run
  recorded below came before either, from scratch scripts and fixtures kept in
  worktrees of their own.

| #   | Target                                                                                                                                                                                                                                                                | This repository                                                                                                                             | Scale fixture                                                             |
| :-- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------ |
| D1  | `g p`, index ready: the frame painted, ms after the `p` keydown                                                                                                                                                                                                       | —                                                                                                                                           | ≤ 60 at every size                                                        |
| D2  | `g p`, index ready: the first section's cards painted                                                                                                                                                                                                                 | —                                                                                                                                           | ≤ 250 at every size                                                       |
| D3  | How D2 grows with documents, at a fixed number of cards                                                                                                                                                                                                               | —                                                                                                                                           | slope ≤ 0.5 ms per document from 45 to 60, where every shown page is full |
| D4  | Dev server, index ready: frame / cards                                                                                                                                                                                                                                | —                                                                                                                                           | ≤ 120 / ≤ 450                                                             |
| D5  | `g p` while the index builds: the frame, with its progress line                                                                                                                                                                                                       | —                                                                                                                                           | ≤ 80                                                                      |
| D6  | Main-thread long tasks from planning code (scan, index assembly, section commit), any scenario, production                                                                                                                                                            | —                                                                                                                                           | none                                                                      |
| D7  | Index ready after first need, production, off the main thread                                                                                                                                                                                                         | —                                                                                                                                           | warm ≤ 150 ms, cold ≤ 2 s with one thread                                 |
| D8  | A warm reload's stream                                                                                                                                                                                                                                                | no `file` line but the roadmaps'                                                                                                            | same                                                                      |
| D9  | Main-thread JS heap after GC, planning page open                                                                                                                                                                                                                      | —                                                                                                                                           | ≤ 14 MB at 60, slope ≤ 0.05 MB per document                               |
| D10 | DOM elements on the planning page                                                                                                                                                                                                                                     | —                                                                                                                                           | ≤ 3,000 at every size                                                     |
| D11 | Review requests per visit                                                                                                                                                                                                                                             | at most 2 POSTs, no per-document GET                                                                                                        | same                                                                      |
| D12 | CLS after first paint                                                                                                                                                                                                                                                 | 0 on the planning page in every scenario; 0 from planning decorations and the header on warm loads of the roadmap and of planning documents | 0 on the planning page                                                    |
| D13 | Server memory per stream                                                                                                                                                                                                                                              | no more than one file and one flush interval ever buffered                                                                                  | —                                                                         |
| T1  | A filter keystroke's own echo: the Event Timing duration of its interaction, from the keydown to the next paint, the measure [INP](https://web.dev/articles/inp) uses                                                                                                 | —                                                                                                                                           | p95 ≤ 32 ms, none over 50, at 60 documents                                |
| T2  | Keystroke to results painted: from the keydown's `timeStamp` to the first frame that paints the sections of the text it made, for each keystroke that changes the applied filter. One whose results never paint, because a later text superseded them, counts as over | —                                                                                                                                           | p95 ≤ 100 ms at 60 documents                                              |
| T3  | Main-thread long tasks from a keystroke until its results are painted                                                                                                                                                                                                 | —                                                                                                                                           | none over 50 ms at 60 documents                                           |
| T4  | Layout shift while typing, as D12 reads CLS                                                                                                                                                                                                                           | —                                                                                                                                           | 0 at 60 documents                                                         |

**What has been run against the build:**

- **Every target not held by a test, on 2026-10-01,** with `just planning-perf` on
  `46c4091`'s code (the harness's own commit changes no app code). The machine has
  32 cores and is shared with other agents. Every batch but one began below a
  one-minute load average of 4; one of the two first-build batches began at 4.55.
  Other agents' Vitest and Playwright runs overlapped some batches. The browser
  was headless Chromium 151. A cell is a median of three runs
  unless it names more, cold / revisit / warm, at 15 · 30 · 45 · 60 documents on
  the fixture; times are in ms. A heap is in MiB (2²⁰ bytes), the unit this project's
  earlier heap readings used. _Over_ counts the runs past the target. This
  repository's tree held 19 planning documents of 47 candidates.

| #           | Scale fixture                                                                                                                                                                                                                                                          | This repository                                                                                                                                         | Result                                                                                                                           |
| :---------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------- |
| D1          | 29 / 10 / 16 · 30 / 11 / 16 · 27 / 13 / 14 · 30 / 14 / 14, from 3 runs at 15 and 30 and 21 at 45 and 60; over: 0 of 144                                                                                                                                                | 28.5 / 13.0 / 14.9 over 15 runs: 3 alone, 6 alternating with `9507cac`, and 6 alternating with this build serving `9507cac`'s tree; over: 1 cold (50.3) | Met                                                                                                                              |
| D2          | 160 / 123 / 117 · 170 / 130 / 128 · 172 / 133 / 133 · 176 / 135 / 138, from the same runs; over: 1 of 144 (259, cold at 45)                                                                                                                                            | 131.9 / 110.9 / 109.1 over the same 15 runs; over: 8, 13 and 7 of 15                                                                                    | Met on the fixture. **Missed** here, cold and revisit; warm met, just under its line                                             |
| D3          | 0.27 / 0.12 / 0.35 ms per document from the 21 runs a size without the heap step, one size after the other; −1.48 / 0.33 / 0.03 from 40 runs a size alternating 45 and 60                                                                                              | —                                                                                                                                                       | Met for revisit and warm. **Not resolved** for cold (below)                                                                      |
| D4          | Frame 78 / 64 / 71 · 76 / 85 / 86 · 94 / 87 / 95 · 73 / 71 / 92; cards 397 / 330 / 346 · 372 / 324 / 370 · 401 / 337 / 370 · 364 / 302 / 364; over: 0                                                                                                                  | Frame 82 / 94 / 75, over: 1 of 9; cards 319 / 324 / 292, over: 9 of 9                                                                                   | Met on the fixture. **Cards missed** here                                                                                        |
| D5          | 25 · 15 · 15 · 15; over: 0                                                                                                                                                                                                                                             | 26; over: 0                                                                                                                                             | Met; the index was still building in every run                                                                                   |
| D6          | No long task in the first 180 `g p`, nor in 12 while the index built; 4 in 240 more (below). During builds, 33 tasks of 50 to 100 ms, each handling the scan worker's messages: in 25 of 48 warm loads of planning documents, and in 8 of 60 cold loads of the roadmap | The same kind, in 8 of 11 cold loads, 52 to 144 ms                                                                                                      | **Missed as the harness counts it.** Profiles on the dev server put none in the scan, index assembly or a section commit (below) |
| D7          | Cold 251 · 380 · 486 · 650 with one thread and no helper; warm 43 · 44 · 33 · 51                                                                                                                                                                                       | Cold 561 over 11 runs, the first build's; over: 3 (776, 939 and 1,263, the last two during another agent's Vitest run); warm 37                         | Met                                                                                                                              |
| D9          | 12.1 / 12.6 / 12.1 · 12.7 / 13.1 / 12.7 · 13.0 / 13.4 / 13.0 · 13.2 / 13.5 / 13.1; from 15 to 60, 0.020 to 0.024 per document                                                                                                                                          | 12.2 / 12.6 / 12.2; every run over                                                                                                                      | Met on the fixture in MiB only: in 10⁶-byte MB the revisit at 60 is over (below). **Missed** here in either unit                 |
| D10         | 1,598 · 1,881 · 1,976 · 1,986, in every scenario                                                                                                                                                                                                                       | 1,838                                                                                                                                                   | Met                                                                                                                              |
| First build | —                                                                                                                                                                                                                                                                      | 561 over 11 cold loads; over a second: 1                                                                                                                | Met                                                                                                                              |

- **D1 and D2 come from runs without D9's heap step.** Two batches read D9 and D10
  in the same flow as D1 and D2, and D9's garbage collection slows every later `g p`
  of the page: in paired runs at 15 and 60 documents, six a cell, it added about 34
  ms to warm D2, 18 to 26 to revisit D2 and 14 to 17 to warm D1, while cold, read
  before the first collection, was unaffected. Those batches' D1 and D2 are left
  out: the fixture's cells above come from the batches without the step, and this
  repository's from 15 of its 18 runs. The harness now reads D9 and D10 in a flow of
  their own.
- **D3 takes many runs, and cold cannot yet be read from medians.** The 95%
  intervals, bootstrapped from the runs, are −0.21 to 0.28 ms per document for
  revisit in the first pool and −0.51 to 0.59 in the alternating run (−0.10 to
  0.49 taken as the median of each run's own difference); for warm, −0.16 to 1.80
  and −0.40 to 0.33. Cold D2 has two modes, near 140 and near 180 ms, and the share
  of runs in each moves the slope more than 15 documents do: −0.65 to 1.73 in the
  first pool, and −2.38 to −0.16 in the second, where 22 of 40 cold runs at 60 fell
  in the lower mode against 14 of 40 at 45. A three-run cell cannot resolve any of
  the three: five batches of three or nine runs read from −0.52 to 2.43.
- **The alternating run,** 40 runs a size at 45 and 60 on the same code, with the
  harness as it now is, began at a load average of 2.5 and ended at 8.9, so other work
  reached the machine before it finished; its 39th run was its slowest.
  Its D1 medians were 30 / 13 / 15 and 27 / 13 / 15, none over. Its D2 medians were
  179 / 130 / 138 and 156 / 135 / 138, and 4 of its 240 `g p` were over 250, all
  cold: 267 and 293 at 45, and both sizes' in that 39th run. Each of those four ran
  a long task of 51 to 68 ms after the `p`, in React's scheduler, which is the
  planning page's own render and counts against D6. CLS was 0 throughout.
- **What D6's counted tasks hold is known from the dev server.** The production
  runs show only that each counted task's script is the scan worker's message
  handler. Profiles of three warm loads of fixture documents, made on the Vite dev
  server rather than the production bundle, show that task to be the document's
  own first render: react-markdown and, in a document with a diagram, Mermaid,
  with planning code's share under 3 ms. It runs in the task that sets the index
  ready, or that brings a cold build's `started`, because that is where the hold
  ends ([§12.3](#123-the-hold)). In production, when the content arrives after the
  hold has ended, the same render is a task of 42 to 57 ms that the harness does
  not count.
- **Production-bundle D6 profile (2026-12-15, `cd9d1e5`) and separated
  attribution.** CDP `Profiler` captures across warm loads of the 60-document
  scale fixture's four source documents on a production bundle with source maps
  confirmed that planning code's share in `Worker.onmessage` build-window long
  tasks stays well below 50 ms (4.7 to 8.7 ms across `client.ts` message
  deserialization and `usePlanningStore` / `vantage-md/planning` under
  shared-machine load ~36.5), while the held document's first render
  (`react-markdown`/micromark and Mermaid) accounted for the 65 to 156 ms long
  tasks. The harness (`frontend/perf/planning/`) now separates held-document
  first renders (`heldRender`, where `documentCommitted` falls inside a
  worker-backed `build`-window `Worker.onmessage` task) from planning-code tasks
  (`planning`) in both JSON and printed `D6` summaries, while keeping every
  post-`p` (`page`-window) long task and any inline-client main-thread build
  task counted against D6.
- **The build this reference was verified at, `9507cac`,** run in alternation with
  this one on this repository through the harness's own flow, misses D2's revisit
  and D9 too. Over six runs each, it measured D2 at 116.7 / 105.4 / 103.8 against
  this build's 122.0 / 110.0 / 105.5, a gap inside the runs' spread. Over three
  runs each, with the planning page open, it measured D9 at 12.03 to 12.05 against
  this build's 12.20 to 12.22: this build adds 0.17, and the two ranges do not
  overlap. The 2026-09-30 run's own script, run on that build on 2026-10-01, read
  D2 at 129 / 108 / 108, where on 2026-09-30 it recorded 104 / 86 / 87 for the
  build then current.
- **D9 in 10⁶-byte megabytes** puts the fixture's revisit at 60 documents at 14.2,
  over its target; every other fixture cell stays under.
- **CLS** was 0 after all 243 `g p` of the first batches, on the production and the
  dev server alike, and after the alternating run's 240.
- **The hold** was measured too, and stays ([§12.3](#123-the-hold)).
- **D1 and D2, on this repository's tree only,** on 2026-09-30, after the page moved
  into the app shell: twelve runs a scenario, interleaved with the build before the
  shell (`372fef3`), on one shared machine. D1's medians were 13 ms warm and revisit
  and 25 ms cold. D2's were 86 ms revisit, 87 warm and 104 cold, past the target in
  2, 1 and 0 of the twelve runs. CLS was 0 and no long task was seen in any run.
- **D8, D11, D12 and D13 are held by tests:** `frontend/e2e/planning_cache.spec.ts`
  (D8), the page's and the reviews hook's tests (D11),
  `frontend/e2e/stable_paint.spec.ts` and `planning_page.spec.ts` (D12), and a Go
  stream test with `max-file-bytes` and the flush interval configured down (D13).

The first build's target, under a second for this repository, is the first
design's (informational only; the main-thread scan it was set against met it
too).

Repository-column pass/fail targets for D2, D4, and D9 were dropped in favor
of the fixed-size scale fixture, and D6 and D3's cold slope were resolved by
the 2026-12-15 CPU-time pass below.

**The planning filter's typing targets, T1 to T4,** were set by the planning-filter
design on 2026-10-05 (F7) and are read by the harness's typing flow, `just
planning-perf --targets typing`:

- **The flow.** The planning page is open with its index ready, its first layout
  painted and the visit's second review request answered, with no filter. The
  harness presses `/`, then types `generator is:open` one key every 150 ms through
  the browser's own input pipeline, so Event Timing sees real key events, waits a
  second, and presses ✕. 150 ms a key is a fast typist's pace. A second visit types
  the same query at 30 ms a key, the _burst_, to show that the newest text wins with
  no backlog.
- **Which keystrokes count.** All 17 count for T1. For T2, the keys whose text
  changes the applied filter, as `vantage-md`'s own parser decides
  (`frontend/perf/planning/filterText.ts`): 12 of the 17, since the space changes
  nothing and `is:`, `is:o`, `is:op` and `is:ope` are not understood. A key whose
  text keeps no entry on the tree is held back until the idle pause
  ([§6.16](#616-typing-and-the-url)), so T2 does not count it; the harness finds such
  texts before its runs, from the index `vantage-check index` builds, and `T2.held`
  says how many keys they were, none for the default query on either tree. Before
  any run, `vantage-check index --filter` checks that the query narrows each tree's
  page.
- **Painted** means what the rest of the harness means: an element present in an
  animation-frame callback is drawn in that frame. The sections' box carries the
  shown layout's canonical filter (`data-planning-filter`), and T2's moment is the
  first frame in which it is the keystroke's.
- **T3** is read with Long Animation Frames, every task from the first keydown to the
  last results painted, attributed as D6's tasks are. **T4** is reported both as the
  browser scores it and counting the shifts it forgives after an input.
- **Runs.** At least ten runs a cell on the scale fixture at 60 documents (this
  repository's `--repo .` may be interleaved as informational context), and the
  p95s are over the pooled keystrokes: 170 or more for T1, 120 or more for T2.
  The `< 4` starting load-average gate used by the 2026-10-01 and 2026-10-06
  runs is retired: verdicts use load-independent Chromium thread CPU time
  (`Performance.getMetrics` deltas and CDP `Tracing` per-task `tdur >= 50 ms`)
  and deterministic work counters, while wall-clock timings and starting load
  average are recorded as informational metadata. A comparison between two
  builds alternates their runs in one batch.
- **What it cannot see:** a typist's irregular rhythm, typing on a page whose index
  is still building, and an input method composing.

**What has been run, for typing, on 2026-10-06.** Three batches of 10 runs a cell,
at 15 and 60 documents and on this repository: one at `64abc49`, which began at a
load average of 14.0, and two at `5013844`. The second of those began at 3.83, rose
to about 18 midway and ended at 10.8; it is the one batch that could be judged, so
its verdict is a weak one. Times are in ms.

| #   | This repository      | Scale fixture at 60 documents                                                                                            | Result                      |
| :-- | :------------------- | :----------------------------------------------------------------------------------------------------------------------- | :-------------------------- |
| T1  | p95 under 16         | p95 under 16, the longest 24                                                                                             | Met                         |
| T2  | p95 30.8             | p95 98.8; 4 of 120 keystrokes over 100, the longest 163. Pooled over the three batches, p95 90.7, with 9 of 360 over 100 | Met, at 60 documents by 1.2 |
| T3  | no long task over 50 | no long task over 50                                                                                                     | Met                         |
| T4  | 0                    | 0                                                                                                                        | Met                         |

- **In every batch** no run added a history entry, the address took the filter in
  every run, and no visit made more than two review requests (D11).
- **The burst's stale frame, since closed.** At 60 documents the burst painted an
  earlier text's results for one frame, 12 to 17 ms, before the last text's, in all
  30 runs, against F7's _the newest text always wins_: a set offered while its text
  was the newest was shown by a render that ran after later keys. Since `8995acb`
  the shown set is taken only in the render that would show it
  ([§6.16](#616-typing-and-the-url)). In one batch of 10 runs after the fix, which
  began at a load average of 10.8 and so is reported and not judged, no burst
  painted an earlier text after its last key on either tree, and T2's p95 was 79.4
  at 60 documents and 26.6 on this repository. In a burst, the page still paints no
  results between the first key's and shortly after the last key.
- **Where a slow keystroke goes.** Only a keystroke that brings in cards not on
  screen before is slow. A profile at 60 documents, on an unminified build, puts
  about half of one in the Markdown pipeline of the cards it mounts and a fifth in
  style, layout and paint, which re-inserting the sections' box costs every
  keystroke; most of the rest is the cards' clamp measurement and React's commit,
  and the filter itself took 0.3 ms or less. The first keystroke that needs card
  blocks from the worker also waits on IndexedDB, cold on first use. In a paired
  run, a per-card cache of rendered Markdown, which is not built, took T2's p95 at
  60 documents from 85.8 to 64.1 and the burst's stale frame from 8 runs of 8 to
  none.
- **Not read again since `63323e1`,** the two rulings of 2026-10-06: `path:` as a
  substring, and a typed text that keeps no entry waiting for the idle pause. The
  default query keeps entries at every keystroke on both trees, so no key of it is
  held back. Nor since `b5a0860`, whose `path:` matcher replaced a regular
  expression; the default query holds no `path:` term.
- **At each page size, since _Needs you_ lost its pages.** `just planning-perf`
  takes `--page-size`, seeded into each run's browser profile before the page's
  scripts run, so the typing targets are read with _Needs you_ drawing 10 to 50
  full cards. A page size whose first layout misses them is a risk to report, never
  a reason to put the character budget back ([OQ-TD8](#why-its-this-way)). One
  batch of 10 runs a cell, on `18dd06f4`'s code at a load average of 9 to 13, so
  reported and not judged: at page size 10, T2's p95 was 57.7 at 15 documents,
  84.6 at 60 and 32.1 on this repository, 1 of 120 keystrokes over 100 at 60, no
  long task and T4 0; at page size 50, 33.3, 130.2 and 28.2,
  15 of 120 over 100 at 60 with one long task of 64 ms, and T4 0. UNMEASURED: page
  size 50 on a quiet machine, where T2 at 60 documents is the one target at risk.
- **Load-independent CPU-time verification pass, on 2026-12-15,** against
  `c1e7ccc4`'s code (plus the CPU-time harness instrumentation in
  `frontend/perf/planning/`) in headless Chromium `158.0.8127.36` on the
  32-core shared host without waiting for an idle machine. Three runs:
  1. **40 alternating runs at 45 and 60 documents** (`--size 45,60 --targets
     D1,D2,D3,D6 --runs 40`, starting load `22.1 15.4 12.8`):
     - **D1** (wall medians, cold / revisit / warm): `43.8 / 27.2 / 33.3` ms at
       45; `41.8 / 31.0 / 34.9` ms at 60 (**Met**, target `<= 60`).
     - **D2** (CPU `TaskDuration` medians): `196.4 / 117.8 / 140.9` ms at 45
       (`ScriptDuration 151.1 / 90.5 / 104.6`, `LayoutDuration 10.3 / 4.0 /
       4.0`, `RecalcStyleDuration 9.1 / 6.4 / 9.6`, `LayoutCount 3 / 4 / 3`,
       `RecalcStyleCount 7 / 6 / 7`; wall `185.0 / 119.0 / 135.1`); `194.9 /
       122.9 / 139.3` ms at 60 (`ScriptDuration 149.4 / 90.4 / 105.4`,
       `LayoutDuration 9.6 / 3.9 / 4.0`, `RecalcStyleDuration 9.6 / 6.3 / 9.8`,
       `LayoutCount 3 / 4 / 3`, `RecalcStyleCount 7 / 6 / 7`; wall `183.7 /
       116.9 / 133.1`) (**Met**, target `<= 250`).
     - **D3** (45 to 60 slope): CPU `TaskDuration` slope `-0.10 / 0.34 / -0.11`
       ms/doc (cold / revisit / warm; wall `-0.09 / -0.14 / -0.13`) (**Met**,
       target `<= 0.5`; cold D3 is now resolved).
     - **D6** (`tdur >= 50 ms`): `0` planning CPU long tasks across all 80 runs
       (`0` build, `0` page; `wallPlanning` `3` at 45, `1` at 60, longest 71 ms
       were OS-preempted with `tdur < 50 ms`; `heldRender` `0` at 45, `1` at 60
       with `tdur 50.4 ms`, wall 60 ms) (**Met**, target `none`).
  2. **Full scale-fixture baseline at 15, 30, 45, and 60 documents** (`--size
     15,30,45,60 --targets D1,D2,D4,D5,D6,D7,D9,D10,hold`, 3 runs/cell,
     starting load `25.3 25.0 21.2`):

| #    | Scale fixture (15 · 30 · 45 · 60 documents; cold / revisit / warm)                                                                                                                                                              | Result                  |
| :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------- |
| D1   | Wall `42.5 / 25.9 / 31.2` · `46.2 / 19.7 / 33.9` · `51.5 / 27.0 / 28.8` · `50.2 / 45.1 / 39.9`                                                                                                                                 | Met                     |
| D2   | CPU `TaskDuration` `191.1 / 131.7 / 151.4` · `201.9 / 108.6 / 117.2` · `235.2 / 144.0 / 163.0` · `229.6 / 154.8 / 209.5` (`LayoutCount` `3/4/3`); wall `176.6 / 123.0 / 140.6` · `190.4 / 105.8 / 115.6` · `222.1 / 140.7 / 147.3` · `216.3 / 163.1 / 199.1` | Met                     |
| D4   | Frame wall `104.7 / 91.5 / 92.3` · `119.9 / 104.7 / 110.0` · `115.9 / 105.0 / 109.4` · `114.9 / 103.9 / 113.8`; cards CPU `TaskDuration` `390.8 / 311.1 / 331.8` · `396.1 / 302.3 / 365.1` · `388.8 / 311.0 / 333.6` · `361.3 / 334.2 / 348.9` (wall `389.1 / 318.6 / 327.8` · `393.6 / 307.5 / 367.8` · `384.9 / 312.7 / 332.4` · `359.0 / 321.2 / 347.7`) | Met                     |
| D5   | Wall `37.2` · `40.5` · `47.9` · `44.1` (CPU `TaskDuration` `289.5` · `274.9` · `358.5` · `430.5`, `building: true` in all 12 runs)                                                                                            | Met                     |
| D6   | `0` planning CPU long tasks (`tdur >= 50 ms`) at every size (`wallPlanning` `0 · 1 · 0 · 2`, longest 61 ms; `heldRender` `5 · 5 · 6 · 6`, longest `tdur` `134.0 · 146.2 · 140.4 · 179.3` ms)                               | Met                     |
| D7   | Cold wall `353` · `616` · `1092` · `1243` (CPU `TaskDuration` `323.4` · `324.8` · `424.4` · `397.5`, `helpers: 0`, `inlineClient: false`); warm wall `58` · `55` · `67` · `73`                                                 | Met                     |
| D9   | `12.2 / 12.6 / 12.2` · `12.6 / 13.1 / 12.6` · `12.9 / 13.4 / 12.9` · `13.1 / 13.6 / 13.2` MiB (`0.020–0.022` MiB/doc)                                                                                                          | Met (in MiB)            |
| D10  | `1,013` · `1,134` · `1,134` · `1,134` DOM elements                                                                                                                                                                            | Met                     |
| hold | `0 of 15` `allInHand` at every size (`lastAfterContentMs` medians `65.4 · 60.8 · 78.7 · 103.3` ms)                                                                                                                             | The hold stays          |

  3. **Typing at `--page-size 50`, 10 runs at 15 and 60 documents** (`--targets
     typing --size 15,60 --page-size 50 --runs 10`, starting load `22.6 21.6
     18.9`):

| #   | 15 documents (`--page-size 50`)                                                                                        | 60 documents (`--page-size 50`)                                                                                                                                               | Result at 60 |
| :--- | :--------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------- |
| T1  | `p50 <16`, `p95 16`, `max 24`, `over50 0` (`echo` `p95 17.3`)                                                          | `p50 <16`, `p95 16`, `max 56`, `over50 1` of `170` (`echo` `p95 21.3`, `max 55.8`); burst `p95 32`, `max 56`, `over50 1`                                                     | **Missed**   |
| T2  | `p50 29.2`, `p95 76.6`, `max 85`, `over100 0`, `superseded 0` (`committed` `p95 57.2`)                                 | `104` of `120` over `100`, `84` superseded (`p50/p95/max` `never painted`), `committed` `p50 109.8`, `p95 178.4`, `max 194.0` ms; burst `settledMs` `265.4` (`p95 358.9`)      | **Missed**   |
| T3  | `0` CPU long tasks (`tdur >= 50 ms`; `wallLongTasks 0`, `afterTyping 0`); burst `0` CPU long tasks                     | `2` typing CPU long tasks (`tdur` max `54.6` ms; `wallLongTasks 3`, max `57` ms); burst `7` CPU long tasks (`tdur` max `60.8` ms; `wallLongTasks 8`, max `61` ms)            | **Missed**   |
| T4  | `cls 0`, `clsAll 0`, `runsShifted 0`                                                                                   | `cls 0`, `clsAll 0`, `runsShifted 0`                                                                                                                                          | Met          |

     - **Re-measured typing at `--page-size 50` after `pm4` fixes, on
       2026-12-16,** over `1ab988f3` (embedded HAST cache in
       `MarkdownViewer`, `.hdr-reserve` mutation skip in `useHeaderFit`,
       `more`-known clamp skip in `PlanningQuestionCard`, and
       `requestAnimationFrame` scheduling in `measureClampSoon`), 10 runs at
       15 and 60 documents (`--targets typing --size 15,60 --page-size 50 --runs
       10`, starting load `6.8 7.4 8.9`):

| #   | 15 documents (`--page-size 50`)                                                                                        | 60 documents (`--page-size 50`)                                                                                                                            | Result at 60 |
| :--- | :--------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------- |
| T1  | `p50 <16`, `p95 <16`, `max <16`, `over50 0` (`echo` `p95 11.3`, `max 14.0`)                                            | `p50 <16`, `p95 16`, `max 16`, `over50 0` of `170` (`echo` `p95 15.8`, `max 24.0`); burst `p95 40`, `max 56`, `over50 8` (`echo` `p95 57.7`)              | Met          |
| T2  | `p50 23.8`, `p95 47.3`, `max 57.4`, `over100 0`, `superseded 0` (`committed` `p95 19.2`)                               | `p50 41.9`, `p95 93.8`, `max 119.2`, `over100 2` of `120`, `superseded 0`, `committed` `p50 17.3`, `p95 57.4`, `max 78.0`; burst `settledMs` `61.8` (`p95 74.6`) | Met          |
| T3  | `0` CPU long tasks (`tdur >= 50 ms`; `wallLongTasks 0`, `afterTyping 0`); burst `0` CPU long tasks                     | `0` typing CPU long tasks (`tdur >= 50 ms`; `wallLongTasks 0`, `afterTyping 0`); burst `0` CPU long tasks (`wallLongTasks 0`)                             | Met          |
| T4  | `cls 0`, `clsAll 0`, `runsShifted 0`                                                                                   | `cls 0`, `clsAll 0`, `runsShifted 0`                                                                                                                       | Met          |

     - Over the 60-document typing window (`Performance.getMetrics` medians),
       `TaskDuration` dropped from `1,952.2` to `682.0` ms (`ScriptDuration`
       `1,635.9` to `274.2` ms, `LayoutDuration` `70.7` ms,
       `RecalcStyleDuration` `164.6` ms, `LayoutCount` `41`, `RecalcStyleCount`
       `51`, `Nodes` `53,531`, `JSHeapUsedSize` `28,107,848` bytes), vs
       `344.5` ms `TaskDuration` (`124.4` ms `ScriptDuration`, `39.1` ms
       `LayoutDuration`, `64.8` ms `RecalcStyleDuration`, `34.5` `LayoutCount`,
       `40.5` `RecalcStyleCount`, `5,190` `Nodes`, `19,824,594` bytes
       `JSHeapUsedSize`) at 15 documents. Every scale-fixture target (D1–D7,
       D9, D10, T1–T4, and the hold) is now met and resolved.

- **In the browser on the end-to-end fixture,** `frontend/e2e/planning_filter.spec.ts`
  holds criteria 13 and 14 below, and that a cold filtered link and an Enter shift
  nothing painted and leave `history.length` as it was. It reports criterion 8's long
  tasks rather than assert them, since a CI runner's are noise; a cold dev-server
  load showed 2 to 5 long tasks of up to about 180 ms that no run could pin on the
  filter.

**The planning filter's criteria.** The filter was built to sixteen criteria,
numbered because test names and code comments cite them as _criterion N_. Criteria
1 to 4 and 8 to 14 are held by the tests that name them. 5 to 7 and 15 are
covered by the checker's and the page's tests of the same behavior, on trees of
their own, which do not name them, and 16 by this document's Status. The tree is a
copy of the end-to-end fixture
[`frontend/e2e/fixtures/test_repo/`](../../frontend/e2e/fixtures/test_repo/), checked
and served as its own root, whose roadmap routes `plans/design.md`'s two open
questions, [OQ-E1](../../frontend/e2e/fixtures/test_repo/plans/design.md#OQ-E1) and
[OQ-E2](../../frontend/e2e/fixtures/test_repo/plans/design.md#OQ-E2).

1. `vantage-check index --filter 'path:/plans/design.md is:open'` exits `0`. It
   prints the notice, the line `Planning page:
/.vantage/planning?filter=path:/plans/design.md+is:open` and its hint line, with
   exactly those two questions under _Needs you_.
2. Opening that link shows those two cards and nothing else. _Needs you_ counts
   them, the box holds the text, and the counts beside it say what is hidden.
3. Typing the same text into the box on the unfiltered page gives the same page
   without an Enter, and once the idle pause has passed, the same `filter` value and
   the same address.
4. Copy agent request on a filtered page is byte-equal to `--request --filter` with
   its `Filter:` line's text, for every understood text in the fixture of forms whose
   request is not empty.
5. With no filter, the page, the text output, the JSON and `--request` are
   byte-identical to a run without the flag. With one, the JSON's `index`, `sections`
   and `roadmaps` are too.
6. `path:plans/desing` exits `2` naming the term. On the page, it keeps nothing and
   names the term.
7. `path:plans/design.md is:closed`, entered with Enter, shows every entry under
   _Not filtered_ on the page, and exits `2` before scanning.
8. A filtered link opened cold, and Enter on the box, shift nothing that is painted,
   and `history.length` is unchanged. Opening a filtered link and then clearing the
   filter makes at most two review requests in the visit, and no long task runs over
   50 ms; that last clause is reported, not asserted.
9. `g p` from a filtered page opens the bare page with an empty box, and Back
   returns to the filtered one with the box holding its text.
10. In daemon mode, a root-relative link reaches the filtered page in one click from
    _Choose a project_, and _Repository not found_ lists the projects with the
    filter kept. Since 2026-10-06 a link carrying its checkout's `space=` needs no
    click: the page opens the project holding it
    ([§13.6](#136-the-space-id), `frontend/e2e/planning_space.spec.ts`).
11. On the unfiltered page, `/` and then pasting the checker's whole output for
    criterion 1 shows the page of criterion 2, in single-repository and daemon mode
    alike.
12. A live document holding a question shows _its questions on the Questions page_
    in its Referenced by line with zero layout shift as the index lands, and
    following it shows that document's entries, with the box holding
    `path:/<its path>`. The end-to-end test runs it through `plans/paged.md`, since
    another spec rewrites `plans/design.md` while it runs.
13. Typing `oq-e` into the box on the unfiltered page, one key at a time, narrows the
    page at each key until it shows exactly those two questions, with no Enter.
    `history.length` is unchanged, nothing painted shifts, the address holds
    `filter=oq-e` once the idle pause has passed, the visit makes at most two review
    requests, and the caret stays where the reader typed.
14. Typing `path:plans/design.md "is` keeps the page of `path:plans/design.md` on
    screen while the quote is open, with the hint saying the text is not applied.
    Enter then shows every entry under _Not filtered_, naming the unclosed quote.
15. `vantage-check index --filter 'stage:ready'` exits `0` with the notice saying
    `stage:` is not a filter key, `--filter 'nosuchword'` exits `0` keeping no entry,
    and `--filter '-path:plans/desing'` exits `2` naming the term.
16. T1 to T4 are met on the scale fixture at 60 documents (the sole pass/fail
    gate; this repository is informational), or this document's Status says
    which are not, by how much, and on what machine load.

---

## Current values

Verified at `3fbfaa4`; the planning page's rows from the to-do list design at
`cf28344a`. The prose above explains what each of these is for; this table
is the only place most of the numbers are stated.

| Value                                                                                                                                                                  | Setting                                                                                                                                                                          | Defined in                                                                                                                                                                    |
| :--------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `max-file-bytes` default                                                                                                                                               | 1 MiB (1,048,576)                                                                                                                                                                | `DEFAULT_PLANNING_CONFIG` (vantage-md), `repoconfig.DefaultPlanning`                                                                                                          |
| `max-candidates` default                                                                                                                                               | 5,000                                                                                                                                                                            | same                                                                                                                                                                          |
| `include` / `exclude` defaults                                                                                                                                         | `["**/*.md"]` / `[]`                                                                                                                                                             | same                                                                                                                                                                          |
| The file name a roadmap is found by                                                                                                                                    | `roadmap.md`, ASCII case-insensitive                                                                                                                                             | `ROADMAP_FILE_NAME`, `repoconfig.RoadmapFileName`                                                                                                                             |
| Stage roles                                                                                                                                                            | `open`, `ready`, `built`, `done`                                                                                                                                                 | `STAGE_ROLES`                                                                                                                                                                 |
| Planning page URL                                                                                                                                                      | `/.vantage/planning`, `/.vantage/planning/<repo>`, the repository segment percent-encoded                                                                                        | `PLANNING_PAGE_PATH` in `packages/vantage-md/src/planning/filter.ts`, which `PLANNING_ROUTE` in `frontend/src/lib/planningRoute.ts` re-exports; `planningPath` there          |
| Keyboard chord                                                                                                                                                         | `g p`                                                                                                                                                                            | `useKeyboardShortcuts`                                                                                                                                                        |
| The Filter box's key                                                                                                                                                   | `/`, on the planning page only                                                                                                                                                   | `onFocusFilter` in `useKeyboardShortcuts`, the row in `KeyboardShortcuts.tsx`                                                                                                 |
| Section ids, which name the headings, and the URL parameters                                                                                                           | `needs-you`, `unrouted`, `waiting`, `ready`, `graduate`, `disagrees`, `skipped`, `could-not-read`; the parameters `roadmap`, `filter` and `space`, an old page parameter dropped | `PLANNING_SECTION_IDS` in `packages/vantage-md/src/planning/guide.ts`; `PLANNING_ROADMAP_PARAM`, `PLANNING_FILTER_PARAM` in `filter.ts`; `PLANNING_SPACE_PARAM` in `space.ts` |
| A space id, and where a checkout keeps it                                                                                                                              | 16 characters of `a–z 2–7` (80 random bits); `.vantage/space`                                                                                                                    | `PLANNING_SPACE_ID_PATTERN`, `PLANNING_SPACE_FILE` in `packages/vantage-md/src/planning/space.ts`; `internal/spaceid`                                                         |
| The space endpoint                                                                                                                                                     | `GET /api/spaces/{id}`, sent `no-store`                                                                                                                                          | `Handlers.Space` in `internal/api/space_handlers.go`                                                                                                                          |
| Space answers kept per tab                                                                                                                                             | 16 ids, the oldest out first; a failure never                                                                                                                                    | `KEPT` in `frontend/src/lib/planningSpace.ts`                                                                                                                                 |
| The page's lines where a space opens no project                                                                                                                        | `notServed`, `notAnId`, `failed`, `otherCheckout`                                                                                                                                | `PLANNING_SPACE_MESSAGES`, same file                                                                                                                                          |
| The planning filter's URL parameter and flag                                                                                                                           | `filter`, `--filter`                                                                                                                                                             | `PLANNING_FILTER_PARAM` in `filter.ts`; `parseIndex` in `packages/vantage-check/src/cli.ts`                                                                                   |
| Filter keys, and the one `is:` value                                                                                                                                   | `path`, `is`; `open`                                                                                                                                                             | `PLANNING_FILTER_KEYS` in `filter.ts`                                                                                                                                         |
| Filter limits                                                                                                                                                          | 64 terms, repeats counted; 2,048 code points, white space included                                                                                                               | `PLANNING_FILTER_LIMITS` in `packages/vantage-md/src/planning/filterLimits.ts`                                                                                                |
| Excluded code points                                                                                                                                                   | U+0000–U+001F, U+007F–U+009F, U+00AD, U+061C, U+180E, U+200B–U+200F, U+202A–U+202E, U+2060–U+206F, U+FEFF, and a lone surrogate                                                  | `EXCLUDED`, `isLoneSurrogate` in `filter.ts`                                                                                                                                  |
| Characters a planning link writes bare                                                                                                                                 | `A–Z a–z 0–9 - . _ ~ : /`, and a space as `+`; a last `.`, `_`, `~` or `:` escaped                                                                                               | `BARE_IN_QUERY`, `DROPPED_AT_END` in `filter.ts`                                                                                                                              |
| Trailing characters a pasted link drops                                                                                                                                | `? . , : _ ~`, and a `*` for each `*` before it in its run                                                                                                                       | `TRAILING` in `filter.ts`                                                                                                                                                     |
| The Filter box's placeholder / the Not filtered notice's example                                                                                                       | `path:docs/design/*.md is:open` / `generator path:docs/design/*.md is:open`                                                                                                      | `FILTER_PLACEHOLDER` in `PlanningFilterLine.tsx` / `FILTER_EXAMPLE` in `sections.ts`                                                                                          |
| The hint for a text not applied                                                                                                                                        | _Not applied: Enter says why_                                                                                                                                                    | `FILTER_HINT` in `PlanningFilterLine.tsx`                                                                                                                                     |
| The `Filter:` line of an agent request                                                                                                                                 | ``Filter: `<text>`. Only the entries it keeps are listed.``                                                                                                                      | `planningAgentRequest` in `guide.ts`                                                                                                                                          |
| Parsed filters kept / filtered sections kept per derivation                                                                                                            | 16 / 16, the last used last out                                                                                                                                                  | `FILTERS_KEPT`, `FILTERED_KEPT` in `frontend/src/lib/planningPages.ts`                                                                                                        |
| The typing slot                                                                                                                                                        | 2 sets: the one on screen and the newest                                                                                                                                         | `dropTyped` in `frontend/src/hooks/usePlanningPageInputs.ts`                                                                                                                  |
| The release a filtered link's caution names                                                                                                                            | 0.9.0                                                                                                                                                                            | `FILTER_RELEASE` in `packages/vantage-check/src/core/target.ts`                                                                                                               |
| The release before which the caution says a viewer has no planning page                                                                                                | 0.8.0                                                                                                                                                                            | `PLANNING_PAGE_RELEASE`, same file                                                                                                                                            |
| _Nothing matches_' headlines                                                                                                                                           | ``Nothing matches `<filter>`.``; where all it keeps is on other roadmaps, ``Nothing on this roadmap matches `<filter>`.``                                                        | `PLANNING_NOTICES.nothingMatches` in `packages/vantage-md/src/planning/sections.ts`                                                                                           |
| The fixture of forms                                                                                                                                                   | 179 `read` and 47 `notUnderstood` entries, over an index of 18 files and one _Too large_ path                                                                                    | `packages/vantage-md/src/planning/filterForms.json`                                                                                                                           |
| The typing flow                                                                                                                                                        | `generator is:open`, a key every 150 ms; the burst, a key every 30 ms                                                                                                            | `--query`, `--type-gap` and `--burst-gap` defaults in `frontend/perf/planning/run.ts`                                                                                         |
| Section titles                                                                                                                                                         | Needs you, Not on a roadmap, Blocked, Ready to build, Ready to graduate, Stage conflict, Too large, Unreadable                                                                   | `PLANNING_SECTION_GUIDE`, same file                                                                                                                                           |
| Agent sections                                                                                                                                                         | `unrouted`, `ready`, `graduate`, `disagrees`                                                                                                                                     | `PLANNING_AGENT_SECTION_IDS`, same file                                                                                                                                       |
| Agent requests                                                                                                                                                         | the agent sections, then `compact`                                                                                                                                               | `PLANNING_REQUEST_IDS`, same file                                                                                                                                             |
| Remembered roadmap                                                                                                                                                     | `localStorage` key `vantage:planningRoadmap:<repo>`                                                                                                                              | `PLANNING_ROADMAP_FAMILY` in `frontend/src/lib/preferences.ts`                                                                                                                |
| Cards open unfolded                                                                                                                                                    | `localStorage` key `vantage:planningCardsExpanded`, `"true"` or `"false"`; absent, folded                                                                                        | `PREFERENCE_KEYS` in `frontend/src/lib/preferences.ts`                                                                                                                        |
| The page size                                                                                                                                                          | `localStorage` key `vantage:planningPageSize`, one of the page sizes; absent, the default                                                                                        | same                                                                                                                                                                          |
| Which groups are open                                                                                                                                                  | `localStorage` keys `vantage:planningBlockedOpen`, `vantage:planningMaintenanceOpen`, `"true"` or `"false"`; absent, closed; `vantage:planningUnattachedOpen`, absent, open                                                      | same                                                                                                                                                                          |
| The kinds Copy answers + maintenance leaves out                                                                                                                        | `localStorage` key `vantage:planningCopyLeftOut`, request ids comma-separated, `""` for none; absent, `ready`                                                                    | same                                                                                                                                                                          |
| _Maintenance_'s kinds, in its order                                                                                                                                    | `unrouted`, `ready`, `graduate`, `disagrees`, `compact`, `skipped`, `could-not-read`                                                                                             | `MAINTENANCE_KIND_IDS` in `frontend/src/lib/planningPages.ts`                                                                                                                 |
| Lines a folded card shows                                                                                                                                              | 3                                                                                                                                                                                | `CARD_CLAMP_LINES` in `frontend/src/lib/planningCardParts.ts`                                                                                                                 |
| Card and row ids                                                                                                                                                       | `pq-<path>--<id or L<line>>`, `pr-<section>--<path>`                                                                                                                             | `planningCardId`, `planningOutline.ts`                                                                                                                                        |
| Badge and link attributes                                                                                                                                              | `data-vantage-planning-badge`, `data-vantage-link-target`, `data-vantage-referenced-by`                                                                                          | `PLANNING_BADGE_ATTR`, `LINK_TARGET_ATTR`, `REFERENCED_BY_ATTR`                                                                                                               |
| Stream body cap                                                                                                                                                        | 1 KiB per `max-candidates`, never below 4 MiB                                                                                                                                    | `bodyBytesPerCandidate`, `streamBodyFloor` in `internal/api`                                                                                                                  |
| Reviews body cap                                                                                                                                                       | 1 KiB per `max-candidates`, never below 1 MiB; at most `max-candidates` paths                                                                                                    | `bodyBytesPerCandidate`, `reviewsBodyFloor`                                                                                                                                   |
| Stream flush interval                                                                                                                                                  | 64 KiB of lines                                                                                                                                                                  | `flushEvery` in `internal/planning`                                                                                                                                           |
| Stream compression                                                                                                                                                     | gzip, `gzip.BestSpeed`, when accepted                                                                                                                                            | `PlanningStream`                                                                                                                                                              |
| Compiled matchers kept                                                                                                                                                 | 16                                                                                                                                                                               | `matchersKept`                                                                                                                                                                |
| The old batch's `410` detail                                                                                                                                           | "The planning index moved to a stream; reload the page."                                                                                                                         | `planningBatchGone` in `internal/api/planning_handlers.go`                                                                                                                    |
| Scan cache database                                                                                                                                                    | `vantage-planning`; stores `meta`, `stamps`, `documents`, `cards`                                                                                                                | `SCAN_DATABASE` in `frontend/src/planningScan/store.ts`                                                                                                                       |
| Scan cache schema number                                                                                                                                               | 5                                                                                                                                                                                | `SCAN_CACHE_SCHEMA` in `cache.ts`                                                                                                                                             |
| Scanner id roots                                                                                                                                                       | `packages/vantage-md/src/`, `frontend/src/planningScan/`, `package-lock.json`                                                                                                    | `scannerRoots` in `scannerId.ts`                                                                                                                                              |
| `documents` chunk                                                                                                                                                      | 100 entries or 256 KiB of facts                                                                                                                                                  | `chunkEntries`, `chunkBytes` in `limits.ts`                                                                                                                                   |
| `progress` interval                                                                                                                                                    | 100 ms                                                                                                                                                                           | `progressMs`                                                                                                                                                                  |
| Cache write batch                                                                                                                                                      | 100 records                                                                                                                                                                      | `cacheBatch`                                                                                                                                                                  |
| Card limit (a longer block is a preview card, never stored)                                                                                                            | 32,000 characters                                                                                                                                                                | `cardChars`                                                                                                                                                                   |
| In-memory card blocks, without a cache and for roadmaps                                                                                                                | 8 Mi characters, least recently used out                                                                                                                                         | `memoryCardChars`                                                                                                                                                             |
| Inline client's slice                                                                                                                                                  | 8 ms                                                                                                                                                                             | `sliceMs`                                                                                                                                                                     |
| Helpers                                                                                                                                                                | after 2 MiB unscanned; each queue 2 MiB; at most 3; 2 cores reserved                                                                                                             | `helperThresholdBytes`, `helperQueueBytes`, `maxHelpers`, `helperReservedCores`                                                                                               |
| Page sizes of _Needs you_, and the default                                                                                                                             | 10, 20, 30, 50; 10                                                                                                                                                               | `pageSizes`, `defaultPageSize`                                                                                                                                                |
| Answered rows shown before _… N more answered_                                                                                                                         | 5                                                                                                                                                                                | `answeredRowsShown`                                                                                                                                                           |
| Rows a group's list shows before _Show all N_                                                                                                                          | 100                                                                                                                                                                              | `groupRows`                                                                                                                                                                   |
| Blocks fetched past the page size, for cards that join                                                                                                                 | 5                                                                                                                                                                                | `cardsAhead`                                                                                                                                                                  |
| Copy answers + maintenance's panel: hover rest before it opens, and its close after the pointer leaves                                                                 | 200 ms, 300 ms                                                                                                                                                                   | `OPEN_MS`, `CLOSE_MS` in `frontend/src/components/PlanningCopyPanel.tsx`                                                                                                      |
| Copy answers + maintenance's kinds, in the panel's order                                                                                                               | `unrouted`, `disagrees`, `compact`, `graduate`, `ready`                                                                                                                          | `COPY_KINDS` in `frontend/src/lib/planningCopy.ts`                                                                                                                            |
| The filter line's counts' room                                                                                                                                         | 4 digits, and the word _matches_                                                                                                                                                 | `COUNT_DIGITS` in `PlanningFilterLine.tsx`                                                                                                                                    |
| Spinner delay                                                                                                                                                          | 150 ms                                                                                                                                                                           | `spinnerMs`                                                                                                                                                                   |
| The Filter box's idle pause, before the address takes the filter ([§6.16](#616-typing-and-the-url))                                                                    | 300 ms                                                                                                                                                                           | `filterIdleMs`                                                                                                                                                                |
| The Filter box's stillness before the live region speaks what the idle pause wrote, from the same keystroke ([§6.17](#617-the-filter-line)); a number the build coined | 1 s                                                                                                                                                                              | `filterSpeechMs`                                                                                                                                                              |
| Reviews deadline / Mermaid deadline                                                                                                                                    | 1 s / 1 s                                                                                                                                                                        | `reviewsDeadlineMs`, `mermaidDeadlineMs`                                                                                                                                      |
| Late Mermaid frame                                                                                                                                                     | 240 px tall                                                                                                                                                                      | `mermaidFramePx`                                                                                                                                                              |
| Page-input sets kept                                                                                                                                                   | 8                                                                                                                                                                                | `pageInputsKept`                                                                                                                                                              |
| Pending count slot, and Copy answers + maintenance's                                                                                                                   | 4 digits                                                                                                                                                                         | `pendingCountDigits`                                                                                                                                                          |
| Review answers previews per page                                                                                                                                       | 20 comments                                                                                                                                                                      | `ANSWERS_PER_PAGE` in [PlanningPendingAnswers](../../frontend/src/components/PlanningPendingAnswers.tsx)                                                                      |
| Quote context                                                                                                                                                          | 2 lines either side                                                                                                                                                              | `quoteContextLines`                                                                                                                                                           |
| Documents in the outline                                                                                                                                               | 50                                                                                                                                                                               | `outlineDocuments`                                                                                                                                                            |
| Characters of a leaning or a comment an answered row shows                                                                                                             | 160, then cut                                                                                                                                                                    | `answerChars`                                                                                                                                                                 |
| The hold                                                                                                                                                               | 150 ms after the content arrives; for a space's answer, after the repositories arrive, or the page mounts                                                                        | `holdMs`; `usePlanningSpaceHold` in `frontend/src/lib/planningSpace.ts`                                                                                                       |
| Referenced by headings per row                                                                                                                                         | 4, then _+M more_                                                                                                                                                                | `HEADINGS_SHOWN` in `ReferencedBy.tsx`                                                                                                                                        |
| `planning/question-length` opt-in threshold                                                                                                                            | 120 words (`max-words`)                                                                                                                                                          | `QUESTION_WORDS_DEFAULT` in `rules/questionLength.ts`                                                                                                                         |
| A question answered by a comment, its chip                                                                                                                             | _Leaning taken_ for its own take, else _Answered — waiting on the agent_                                                                                                         | `OQ_TAKEN_LABEL`, `OQ_ANSWERED_LABEL` in `frontend/src/hooks/useOpenQuestionButtons.ts`                                                                                       |
| `index` JSON format version                                                                                                                                            | 3                                                                                                                                                                                | `INDEX_FORMAT_VERSION` in `commands/index.ts`                                                                                                                                 |

---

## Why it's this way

Rulings a maintainer reading only the text above might undo on purpose, each with the
id that code comments and sibling documents cite. `OQ-PL`, `OQ-PS` and `OQ-PF` rows
ruled the three designs' open questions, the last the planning filter's; `OQ-TD` rows
ruled the to-do list design's (2026-10-08 to 2026-10-09, its text in git), whose
comment-autosave half is in [`comment-autosave.md`](comment-autosave.md#why-its-this-way);
`OQ-AH` rows ruled the agent-handoff design's (2026-11-03, its text in git);
`OQ-ER` rows ruled the action-eligibility and review-context design (2026-11-16, its
text in git); _Plan Q_ rows
ruled the questions the first implementation plan raised. Ids not listed were absorbed
into the text above or are in git.

| ID       | Ruling                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Date                   |
| :------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------- |
| OQ-PL1   | `stage:` is the stage's only home; a prose status line carries the date and the why. Decided on generic grounds, not to fit one set of conventions ([§3.4](#34-the-header-of-record-stage-next-depends-on))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 2026-09-28             |
| OQ-PL2   | A planning document is any file with planning frontmatter or a question directive; everything is included by default, with an exclude list. Requiring declared roots was rejected: nothing would appear until someone wrote the config ([§3.1](#31-candidates-and-planning-documents))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 2026-09-28             |
| OQ-PL3   | A roadmap fully readable only in Vantage is acceptable: GitHub keeps the order and the reasons ([§5.3](#53-how-a-badge-behaves))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 2026-09-28             |
| OQ-PL4   | One **Copy answers** button on the planning page, grouped by document: answering three documents from one page must not take three trips ([§6.7](#67-answering-and-copy-answers))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 2026-09-28             |
| OQ-PS1   | The browser keeps each file's derived facts _and_ its card blocks, under the content hash, cleared when the owner changes and never used without a matching hash. Keeping facts but no card text would cost a fetch and scan of each shown page's documents on every first visit; keeping nothing makes every load cold ([§11.1](#111-what-it-keeps-and-under-which-key))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 2026-09-29             |
| OQ-PS2   | No byte sieve in Go: every candidate is streamed, and the scan stays the only judge of what a planning document is. Ruled an implementation matter, on the condition that the reader's experience does not degrade for it ([§9.1](#91-the-stream))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 2026-09-29             |
| OQ-VS4   | A 🔒 or ✅ question is declared with a `question` directive, never an `oq`, which every viewer before 0.8 offers to answer in one click. A release never gives existing notation a new meaning, so the closed states got a name older viewers drop ([`checker-version-skew.md`](checker-version-skew.md#why-its-this-way), [§3.3](#33-questions))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 2026-09-30             |
| OQ-VS6   | One `question` directive declares a question in any state, and its marker alone is its state, so a question that changes state changes its marker and nothing else. `oq` is deprecated, never removed: every Vantage reads it with its 0.7 meaning, and the index counts it as before. Two names split by state made every change of state a rename, and a rename forgotten as a question closed is the misreading `question` exists to stop ([`checker-version-skew.md`](checker-version-skew.md#why-its-this-way), [§3.3](#33-questions))                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 2026-10-01             |
| OQ-PF1   | The filter is a search box's language, overturned in conversation from one that read only `path:` and `is:open`: a word without a colon is free text, searched over index facts alone, in planning documents alone, by a question's id, title, leaning and document path, a row's path, `stage` and `next`, and a _Too large_ or _Unreadable_ entry's path. Every word must match, in any case and any order; a quoted phrase is one substring; a leading `-` excludes; a term is a qualifier only when the word before its first `:` is `path` or `is`, and an unknown lowercase word there is searched as text with a hint. `is:open` stays the one `is:` value. Amended on 2026-10-06: a `path:` value is found anywhere in the path, case-insensitively, `*` within one name and `**` across folders, a leading `/` or `./` pinning it; quoted, every character is literal. The gitignore-style matching it replaced kept nothing while a path was typed ([§6.12](#612-the-filter-language), [§6.13](#613-path-patterns)) | 2026-10-05, 2026-10-06 |
| OQ-PF2   | Copy answers follows the filter: its payload and count cover kept questions only, and its tooltip says how many pending answers the filter leaves out. With one agent per piece of work, that piece's agent gets that piece's answers ([§6.7](#67-answering-and-copy-answers))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 2026-10-05             |
| OQ-PF3   | No address is stored or printed, so there is no `VANTAGE_PLANNING_URL` and the server prints no ready-to-paste address: an address is a fact about a machine, with no right home, and one machine may open a repository at several. The checker prints a root-relative link, and pasting it into the Filter box, alone or with the lines around it, applies its filter ([§13.5](#135-handing-the-human-a-filtered-page), [§6.17](#617-the-filter-line))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 2026-10-05             |
| OQ-PF4   | Besides typing, `/` focuses the box, and a document's Referenced by line links to the page filtered to that document. No per-card _show only this document_ toggle, which would add a control to every card and row ([§6.17](#617-the-filter-line), [§7.1](#71-referenced-by))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 2026-10-05             |
| OQ-PF5   | The filter line is always on the page: one fixed-height row in every state, from first paint. Behind a Filter button it would be a state of its own and a layout-shift case, and a filter a person operates has to be seen to be learned ([§6.17](#617-the-filter-line))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 2026-10-05             |
| OQ-PF6   | The page applies the filter as the reader types, basically instantly, ruled in conversation over applying it on Enter only. Typing never adds a history entry; the URL follows after the idle pause and at once on Enter or a paste, and ✕ adds an entry since [OQ-TD13](#why-its-this-way); the box is never rewritten while the reader types; a text not understood mid-typing keeps the results on screen; and "instant" is held to T1 to T4. Amended on 2026-10-06: a typed text that keeps no entry at all applies only once the idle pause ends, the last results staying until then, so `-m` or a half word does not empty the page between keys less than the pause apart; Enter, ✕, a paste and leaving the box apply at once, empty or not. No debounce of the results otherwise: matching takes a few milliseconds, so any wait would be the whole delay ([§6.16](#616-typing-and-the-url), [§18](#18-scale-targets-and-what-has-been-measured))                                                                   | 2026-10-05, 2026-10-06 |
| OQ-PF7   | No freeze across releases, ruled in conversation: a filter text may match differently in a later release, so nothing compares the fixture of forms with an earlier release's, and "not understood" keeps no form free for later. P0 still governs what lives in files or feeds scripts, roadmap order never changes, and the page and the checker agree within one release ([§6.19](#619-across-releases))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 2026-10-05             |
| OQ-PF8   | A link names the checkout it was made in by a random space id the checker keeps in `.vantage/space` and the server reads, ruled in conversation over matching the checker's root against served names or contents: an agent is already in the checkout, as the review inbox shows, so the filesystem carries the id and _Choose a project_ need never show for an agent's link ([§13.6](#136-the-space-id))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 2026-10-06             |
| OQ-PF9   | Enter leaves the box for the results, ruled in conversation: typing already applies the text, so an Enter that only applied it changed nothing on screen and read as a key that does nothing. On a text the page reads, or none, Enter scrolls the pane to its top and gives it the focus; a not-understood text keeps the focus in the box, where the reader corrects what the notice names. ✕ and a paste still keep the focus ([§6.17](#617-the-filter-line))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 2026-10-08             |
| OQ-TD1   | The page is a to-do list: what needs you comes first, and everything that is not a question for you is folded, with counts ([§6.2](#62-sections-top-to-bottom), [§6.4](#64-needs-you-as-a-to-do-list))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 2026-10-08             |
| OQ-TD2   | _Needs you_ keeps its name, and holds only questions waiting on your reply; _your turn_, _on your plate_ and the other names offered were rejected ([§6.4](#64-needs-you-as-a-to-do-list))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 2026-10-08             |
| OQ-TD3   | This is the page's default view, not a default filter: the checker cannot read reviews, so a filter meaning _needs you_ would mean one thing on the page and another in an agent's link; an agent never needs to link to finished questions ([§6.4](#64-needs-you-as-a-to-do-list))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 2026-10-08             |
| OQ-TD4   | A ✅ question is never shown in _Needs you_; it should go away as fast as possible, so _Maintenance_ lists it to fold into the ledger and the `compact` request asks the agent to compact it ([§6.2](#62-sections-top-to-bottom))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 2026-10-08             |
| OQ-TD5   | No infinite scroll, and no pages: a to-do list fills in as you work, so there is never a next page to go to ([§6.4](#64-needs-you-as-a-to-do-list))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 2026-10-08             |
| OQ-TD6   | Pressing _hidden_ clears the filter, and Back undoes it ([§6.16](#616-typing-and-the-url), [§6.17](#617-the-filter-line))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 2026-10-08             |
| OQ-TD7   | Two copy buttons side by side: Copy answers, the same on every page, and Copy answers + maintenance, which adds the maintenance requests, with a panel of live counts and remembered checkboxes, All and None, opened on hover with a visible ▾; no checked kind greys it out; its count is the total it copies. One button with answers behind a checkbox would make the planning page's Copy answers behave unlike every other page's; a hover-only panel has no way in on a touch screen ([§6.7](#67-answering-and-copy-answers))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 2026-10-08             |
| OQ-TD8   | _Needs you_ holds a fixed number of cards, never a character budget; the number is a setting remembered in this browser. A page size whose first layout misses the typing targets is a risk to report, not a reason to put the budget back ([§6.4](#64-needs-you-as-a-to-do-list), [§18](#18-scale-targets-and-what-has-been-measured))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 2026-10-08             |
| OQ-TD9   | Answering shrinks a card to a row in place, and the list fills in to keep the page size; answered rows gather at the top at the next layout, the first 5 shown, and the 5 is fixed until it proves to need a setting. Removing an answered card was rejected: the next card would jump up under the pointer, and Undo would have nowhere to be ([§6.4](#64-needs-you-as-a-to-do-list))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 2026-10-08             |
| OQ-TD10  | Late changes never change an item's height, position or presence: they mark it, a reply with visual weight, and Refresh in the header applies them, rather than a dismiss, which would hide a reply that may need you. Comments save as you type, with a _Saved_ indicator and a Close button, no Save, no Cancel and no draft state: Copy answers copies what is saved ([§6.4](#64-needs-you-as-a-to-do-list), [§12](#12-late-data-never-moves-painted-content))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 2026-10-08             |
| OQ-TD11  | Old links do not matter: page parameters are dropped by the in-place rewrite, and none is honored ([§6.4](#64-needs-you-as-a-to-do-list))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 2026-10-08             |
| OQ-TD12  | **Superseded 2026-11-01.** It had the checker count ✅ and answered questions in _Needs you_ while the page did not, and called the two views acceptable. A ✅ question waits on an agent's compaction, not on the human, so it counts nowhere: _Maintenance_ lists it, `compact` asks for it, and the index's sections, JSON and text count open questions only, so the checker and the page agree ([§6.2](#62-sections-top-to-bottom))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 2026-11-01             |
| OQ-TD13  | ✕ adds a history entry when it clears the filter, as _hidden_ does, so Back undoes either; Esc still never clears ([§6.17](#617-the-filter-line))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 2026-10-09             |
| OQ-TD14  | An answered row shows the leaning it filed and the comments the reader wrote, each cut to `answerChars`, with **Undo** on a leaning that is still the whole thread and **Edit** on a pending comment; the leaning is italic behind a _Leaning:_ label, since the reader did not write it. It replaces the row's chip. This overrules the [§17](#17-non-goals) non-goal _No reply or edit box on the planning page_ for edits only: a reply is still its document's, and a question the agent answered back is still answered again with **Answer…**. A card's pending comments get the same **Edit**. Ruled in conversation over editing the first pending comment alone, since the row can show them all ([§6.4](#64-needs-you-as-a-to-do-list), [§6.7](#67-answering-and-copy-answers))                                                                                                                                                                                                                                     | 2026-10-11             |
| OQ-PF10  | A click on a document in the planning outline scopes the page to it, applying `path:/<its path>` as the document's own planning-page link does, rather than scrolling to its card in the whole list; its link carries that filter for a modified click. [OQ-PF4](#why-its-this-way)'s rejection of a per-card _show only this document_ control stands: this is the outline's entry, not a control on the card or row, and it keeps the scroll. Ruled in conversation ([§6.9](#69-the-planning-outline), [§6.11](#611-the-planning-filter))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 2026-10-11             |
| OQ-AH1   | Ship `vantage/question-candidate` as a default-on warning covering the two narrowly scoped unfiled-question shapes `vantage/oq-missing` does not report (💬/🔒 list items with an `OQ-` id, and non-`ID`-first GFM tables with a `Leaning` or `Answer` header). Existing `--strict` runs can fail on new findings; the documented false-positive boundaries remain, including leaving `ID`-first tables alone ([§13.5](#135-handing-the-human-a-filtered-page))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 2026-11-03             |
| OQ-ER1   | Author-controlled `planning-actions: none` removes a document only from the action lists (_Ready to build_, _Ready to graduate_, and the compaction offer). Questions, counts, badges, _Stage conflict_, routing and dependencies remain unchanged; no genre taxonomy, no inference, no `planning: false` switch and no UI toggle ([§3.4](#34-the-header-of-record-stage-next-depends-on), [§6.2](#62-sections-top-to-bottom))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 2026-11-16             |
| OQ-ER2   | Retain the offline CLI, its existing _open in Markdown_ explanation (`PENDING_REVIEW_NOTE`) and the generated handoff. Add no review-aware CLI mode, live query, browser export or filesystem review receipts ([§13.5](#135-handing-the-human-a-filtered-page), [`agent-cli.md` §10](agent-cli.md#10-non-goals))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 2026-11-16             |
| —        | _Blocked_ lists questions, not documents; the change is at the derivation so the page, its counts, the outline and the checker agree, and `INDEX_FORMAT_VERSION` goes to 3 ([§3.3](#33-questions), [§6.2](#62-sections-top-to-bottom), [§13.2](#132-vantage-check-index))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 2026-10-10             |
| —        | A question's block is a reference (`blocked-on`), the question-level twin of `depends-on`; an entry that is not repo-relative-path-shaped is an allowed external blocker name ([§3.3](#33-questions))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 2026-10-10             |
| —        | A 🔒 with no live referent is unactioned, not blocked; it is an open question with an owner, and the checker reports it ([§6.2](#62-sections-top-to-bottom), [§13.3](#133-the-planning-rules))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 2026-10-10             |
| —        | Unrouted open questions are cards at the end of _Needs you_, marked _Not on a roadmap_, which stays in _Maintenance_ as the agent's routing worklist ([§6.2](#62-sections-top-to-bottom), [§6.4](#64-needs-you-as-a-to-do-list))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 2026-10-10             |
| Plan Q1  | Patterns keep the server's matcher, its quirks and RE2 dialect included; the checker ports it, and one shared fixture pins both readers ([§3.1](#31-candidates-and-planning-documents))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 2026-09-28             |
| Plan Q2  | A listed roadmap is read whenever it exists, even when `include` or `exclude` rules it out — per entry, since several roadmaps ([§4.1](#41-which-files-are-roadmaps))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 2026-09-28             |
| Plan Q3  | A static export gets no badges and no planning index; its planning page says so ([§15](#15-failure-modes))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 2026-09-28             |
| Plan Q4  | This repository runs `planning/unrouted` as a warning ([§13.3](#133-the-planning-rules))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 2026-09-28             |
| Plan Q5  | A question directive with no id, a malformed id or a repeated one is still a question, counted with no id. **Take this leaning** is not offered on 🔒 or ✅ questions, neither in review mode nor on the planning page, where 🔒 questions sit under _Blocked_ with no Take or Answer…; the contents column still lists them ([§3.3](#33-questions), [§6.6](#66-question-cards))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 2026-09-28             |
| Plan Q6  | Every question the index holds is live; a `depends-on` naming a question waits only while that question is open ([§6.2](#62-sections-top-to-bottom))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 2026-09-28             |
| Plan Q7  | `vantage-check index` exits `3` past `max-candidates`; `check` is unaffected, because its narrow index counts nothing ([§13](#13-vantage-check-index-and-the-planning-rules))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 2026-09-28             |
| Plan Q9  | The checker mirrors the repository-level listing rules only; per-reader settings stay invisible to it ([§13.1](#131-the-project-root))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 2026-09-28             |
| Plan Q11 | A `done` document contributes nothing to any section, and a `depends-on` on it never makes its dependent wait ([§3.4](#34-the-header-of-record-stage-next-depends-on))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 2026-09-28             |
| Plan Q12 | Only a bare document link and a `#OQ-…` link route; a heading link routes nothing, so a ledger citation never routes a document's unrelated questions ([§4.3](#43-routing))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 2026-09-28             |
| Plan Q13 | The planning page lives at `/.vantage/planning`; `/recent` and `/history` stay, and the user guide documents what they hide ([§6.1](#61-the-url-the-route-and-the-app-shell))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 2026-09-28             |
| Plan Q14 | A genuine reconnect rescans a ready index and keeps it shown until the new scan lands; a page's first connection is not a reconnect ([§8.3](#83-staying-fresh-change-pushes-reconnects-and-ordering))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 2026-09-28             |
| Plan Q15 | A per-file refresh asks the planning endpoint for one path, never the content endpoint ([§9.2](#92-one-path-the-single-path-mode))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 2026-09-28             |
| Plan Q16 | One project root for both commands, the nearest ancestor holding `.git` or `.vantage.toml`; `--config` never moves it, and `index` falls back to the current directory ([§13.1](#131-the-project-root))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 2026-09-28             |
| Plan Q17 | A question directive inside a raw HTML block is not a question to the index; the agreement test pins that one divergence ([§3.3](#33-questions))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 2026-09-28             |
| Plan Q19 | The planning module is internal to `vantage-md`; `FrontmatterDisplay`'s optional `linkIds` is the one public addition (P4)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 2026-09-28             |
| Plan Q20 | The degenerate cases: a header that does not parse makes its file unreadable; a non-string or empty `stage` and a non-string or multi-line `next` are ignored; a single `depends-on` path is a one-entry list and a non-string entry is dropped; stage matching is exact and case-sensitive; an empty stages table is none; a `depends-on` target outside the repository, or whose id appears nowhere in it, is a finding; a skipped or unreadable roadmap does not route; an empty document badge is not drawn; `next` links only an id a question carries ([§3.4](#34-the-header-of-record-stage-next-depends-on))                                                                                                                                                                                                                                                                                                                                                                                                          | 2026-09-28             |
| —        | **Open document** lands at the top of the document, not at the question ([§6.6](#66-question-cards))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 2026-09-28             |
| —        | An empty result says so: an applied filter that keeps no entry shows _Nothing matches_ and the one reason that applies in place of the sections, with the way on, rather than a blank page under a notice whose _Nothing this filter keeps needs you_ reads as though something matched. Where all it keeps is on other roadmaps it says _Nothing on this roadmap matches_, and offers each roadmap before Clear the filter ([§6.18](#618-the-filters-counts-the-notice-and-nothing-matches))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 2026-10-06             |
| —        | **Open document** opens a new tab, as its `ExternalLink` icon says, and the planning page stays where it is; the document's name above the question opens it in this tab, with Back to the same pages and scroll. A plain click on Open document took this tab, which a reader did not expect of that icon ([§6.6](#66-question-cards))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 2026-10-01             |
| —        | A comment pending for the agent on a question is the human's answer, whatever its text: a take, an Answer…, or a comment typed anywhere in the question. The question's card and its row in the document show it answered, and it stops counting as needing the human while it stays listed. A reviewer who does not take the leaning comments on the question, and that comment is the action the agent gets; offering Take beside it, or counting the question as still needing them, asked twice for what they had given ([§6.7](#67-answering-and-copy-answers))                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 2026-10-01             |
| —        | A question outside a list runs from its host over the blocks after it, up to the next heading, rule or question, in the scan and the page alike. The user asked for a question's controls at its end whether it is a list item, a paragraph or a title with blocks under it, and for a comment anywhere around a question to answer it; as the one block its directive stamped, such a question put its row between its title and its context, and a comment on its leaning answered nothing ([§3.3](#33-questions))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 2026-10-01             |
| —        | The need-you numbers that keep their room, the picker's counts and the other-roadmaps line, read every review as it arrives, and every document holding a question that needs you is in the page inputs' reviews request. Reading the counted documents alone, a cold visit left out every answer in a document another roadmap routes until the reader picked another roadmap and came back ([§6.7](#67-answering-and-copy-answers))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 2026-10-01             |
| —        | No npm dependency for the scan cache. It sits behind a storage interface; unit tests run it over an in-memory implementation written in this repository, and the Chromium end-to-end tests over real IndexedDB. Do not add `fake-indexeddb`, `idb` or any other package for it ([§11](#11-the-scan-cache))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 2026-09-29             |
| —        | The file name wins: a tree badge takes no width from a file name, is drawn whole or not at all, and is a compact dot and count whose words are its tooltip and accessible name. It replaced a full status chip that cut long names to their first letter ([§7.2](#72-the-file-trees-badge))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 2026-09-28             |
| —        | Referenced by is one collapsed line that says whether the roadmap routes the document and how many documents link to it, and always counts the open questions no roadmap routes; it replaced an always-open list that pushed a heavily cited document's body a screen down ([§7.1](#71-referenced-by))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 2026-09-29             |
| —        | Roadmaps are found by name, and several can be listed and picked; a question is routed when any roadmap routes it. One roadmap at the root unless configured gave _No roadmap_ to a repository that keeps its roadmap elsewhere ([§4](#4-roadmaps-and-routing))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 2026-09-30             |

---
title: "Checker version skew — forward-compatible notation, fallback blocks, and target"
status: accepted
stage: CURRENT
verified: 2026-12-14
verified_commit: 9c27dbfe
covers:
  - packages/vantage-check/src/core/target.ts
  - packages/vantage-check/src/core/config.ts
  - packages/vantage-check/src/version.ts
  - packages/vantage-check/src/commands/styleGuide.ts
  - packages/vantage-check/src/rules/directives.ts
  - packages/vantage-check/src/rules/vantageFrontmatter.ts
  - packages/vantage-md/src/vantageDirectives.ts
  - packages/vantage-md/src/styleGuide.ts
  - packages/vantage-md/src/planning/guide.ts
  - frontend/src/lib/viewerRelease.ts
  - frontend/src/stores/useReviewStore.ts
  - frontend/src/compat/notation.ts
  - frontend/src/compat/previousRelease.ts
  - frontend/src/test/compat/previousRelease.compat.ts
  - internal/buildinfo/buildinfo.go
  - internal/repoconfig/repoconfig.go
  - internal/repoconfig/testdata/version-skew-config.json
  - Justfile
  - .github/workflows/ci.yml
  - .github/workflows/publish.yml
tags: [vantage-check, versioning, release, agents, config, forward-compatibility]
summary: "An agent's checker is whatever PyPI released last, while its readers' viewer may be releases behind. Vantage keeps them compatible by never giving existing notation a new meaning (P0), pairing new capabilities with fallback blocks (P1), warning on unknown config keys instead of failing, baking VANTAGE_VIEWER into release payloads, and reserving top-level target so older checkers refuse newer repositories."
---

# Checker version skew — forward-compatible notation, fallback blocks, and `target`

**Status:** Verified 2026-12-14 against `9c27dbfe`. Inside the `covers:` perimeter, the graduating commit updated only comments and the error-message doc path in [`notation.ts`](../../frontend/src/compat/notation.ts) to point at this document, so the behavior described is `9c27dbfe`'s, unchanged. MEASURED: the unit suites for `target`, `version`, `config`, `directives`, `vantageFrontmatter`, `viewerRelease`, `notation`, `buildinfo` and `repoconfig` pass on this tree; `just compat-previous` runs on every push to `main`, every pull request and every `just release`. UNMEASURED: no 0.7.1 *app* was run; its review-mode affordance is the written model in [`notation.ts`](../../frontend/src/compat/notation.ts).

An agent running bare `uvx vantage-check` gets whichever release PyPI published last, while the humans reading its documents may run a Vantage viewer that is releases behind. Vantage keeps the two compatible without version negotiation: a release never gives existing notation a new meaning ([P0](#1-principles)), a capability older renderers lack is paired with a fallback block they show and newer ones remove ([P1](#1-principles)), both `.vantage.toml` readers warn about and ignore keys they do not know ([§3.3](#33-config-an-older-checker-and-server-can-read)), release viewers name themselves in review payloads via `VANTAGE_VIEWER` ([§5](#5-the-viewers-version-in-the-review-payload)), and a top-level `target` key lets older checkers refuse repositories written for a newer release ([§4](#4-the-target-key)).

| Component | Lives in |
| :--- | :--- |
| Top-level `target` parsing, refusal, stderr notes and older-reader holds | `packages/vantage-check/src/core/target.ts`, `packages/vantage-check/src/core/config.ts` |
| Release vs. development-build identity for `vantage-check` | `packages/vantage-check/src/version.ts` (`RELEASE`, `VERSION`, `DEVELOPMENT_BUILD`, `checkerName`, `viewerName`) |
| `style-guide` release header line and target check | `packages/vantage-check/src/commands/styleGuide.ts` (`styleGuideHeader`, `styleGuideCommand`) |
| `question`, `oq` deprecation, `fallback`, and two-branch unknown-name messages | `packages/vantage-md/src/vantageDirectives.ts`, `packages/vantage-check/src/rules/directives.ts`, `packages/vantage-check/src/rules/vantageFrontmatter.ts` |
| Server release identity and unknown-key warnings in `[starred]` and `[planning]` | `internal/buildinfo/buildinfo.go` (`Release`), `internal/repoconfig/repoconfig.go` (`Parse`, `Config`) |
| Shared forward-compatibility config fixtures | `internal/repoconfig/testdata/version-skew-config.json` |
| Viewer release baked into release bundles and `VANTAGE_VIEWER` in payloads | `frontend/src/lib/viewerRelease.ts`, `frontend/src/stores/useReviewStore.ts`, `packages/vantage-md/src/planning/guide.ts` |
| Previous-release compatibility check (`just compat-previous`) | `frontend/src/compat/notation.ts`, `frontend/src/compat/previousRelease.ts`, `frontend/src/test/compat/previousRelease.compat.ts` |
| Release stamping and CI enforcement | `Justfile` (`compat-previous`, `release`), `.github/workflows/ci.yml`, `.github/workflows/publish.yml` |

**Reads with:** [`inline-markup.md`](inline-markup.md) (the directive vocabulary, whose D3 is scoped to renderers by [§4.1](#41-the-key)), [`planning-index.md`](planning-index.md) (which counts a question under either `question` or `oq`, and uses `target` for `index --filter` cautions), [`repo-config.md`](repo-config.md) (whose [OQ-RC5](repo-config.md#why-its-this-way) is amended by [OQ-VS5](#why-its-this-way)), [`agent-cli.md`](agent-cli.md) (whose R6 points here), [`pypi-distribution.md`](pypi-distribution.md) (how `uvx` fetches `vantage-check`), [`agent-bootstrap.md`](../design/agent-bootstrap.md) (whose [OQ-B6](../design/agent-bootstrap.md#decision-ledger) wording [§5](#5-the-viewers-version-in-the-review-payload) amends), and for repository maintainers: [`vantage-check.md`](../../userguide/guides/vantage-check.md) and [`configuration.md`](../../userguide/reference/configuration.md).

---

## 1. Principles

Every term below was coined by the design this document replaced (2026-09-30); this document is now where they are defined:

- **target** — the Vantage release a repository's documents are written for, declared at the top of `.vantage.toml` ([§4.1](#41-the-key)). Not a tool pin, and no viewer reads it.
- **fallback block** — the block after `<!-- vantage: fallback -->`, shown by renderers that lack a capability and removed by Vantage 0.8.0 and later ([§3.2](#32-a-fallback-block-for-a-capability)).
- **`VANTAGE_VIEWER`** — environment variable naming a reader's viewer release as `X.Y.Z`, carried in release review payloads as an input for checkers, never as a pin ([§5](#5-the-viewers-version-in-the-review-payload)).
- **development build** — any checker or viewer build not stamped with a plain `X.Y.Z` release tag ([§4.2](#42-which-release-a-checker-is-and-when-it-refuses), [§5](#5-the-viewers-version-in-the-review-payload)).
- **misreading** — a place where an older release's viewer shows the reader something other than what the current tree means by the same bytes ([§3.4](#34-the-compatibility-test)).

The two directions of skew, and how Vantage handles each:

| Direction | Mechanism |
| :--- | :--- |
| **Newer checker, older viewer** | New notation that older viewers drop harmlessly ([§3.1](#31-questions-one-question-directive-and-oq-deprecated)), and a fallback block for a capability they lack ([§3.2](#32-a-fallback-block-for-a-capability)). Release payloads name the viewer via `VANTAGE_VIEWER` for future checkers ([§5](#5-the-viewers-version-in-the-review-payload)). |
| **Older checker, newer repository** | Checkers from 0.8.0 warn about config keys and rule ids they do not know instead of exiting 2 ([§3.3](#33-config-an-older-checker-and-server-can-read)), and refuse with one clear message when a repository declares a newer `target` ([§4](#4-the-target-key)). |

The six governing principles, numbered so sibling documents can cite them:

- **P0. Notation is forward compatible.** A release never gives existing notation a new meaning. A new meaning gets a new directive name, key or value, which older viewers already drop without harm (unknown directive names drop whole; unknown keys or values drop pair by pair). The same holds for `.vantage.toml`: a new meaning gets a new key, which older readers warn about and ignore ([§3.3](#33-config-an-older-checker-and-server-can-read)). Review enforces P0 at design time, and `just compat-previous` enforces it on every push and release ([§3.4](#34-the-compatibility-test)). There is no exception: a change that truly cannot get a new name is a declared breaking change, which `target` exists for ([§4](#4-the-target-key), [OQ-VS3](#why-its-this-way)).
- **P1. A capability older renderers lack comes with a fallback they show and newer ones swallow.** Like HTML's `<noscript>`, inline `<svg>` is a drawing an older sanitizer cannot keep, so the document carries a fallback block explaining what an older reader is missing.
- **P2. What cannot be retrofitted ships first.** Whatever a released viewer or checker freezes ships before the machinery that will rely on it: the review payload format, unknown-key tolerance in config readers, and `target` refusal.
- **P3. A mismatch fails once, clearly, and names the fix.** One message naming the version needed replaces a flood of `vantage/unknown-name` errors or a false pass.
- **P4. Whoever knows the viewer's version passes it along, and never pins a checker to it.** An old checker cannot see what came after it, so the newest checker gets the viewer's version as an input ([§5](#5-the-viewers-version-in-the-review-payload)).
- **P5. The checker never asks anyone.** [`agent-cli.md` P1](agent-cli.md#11-principles) holds: no server, no network, and no fetching of a different version.

**Boundaries (what this does not guarantee):**

- **A capability used without its fallback.** The style guide teaches pairing inline `<svg>` with a fallback block; `vantage/orphan` checks misplaced `fallback` directives without enforcing that every `<svg>` carries one (`rg -n '<svg' packages/vantage-check/src/rules` returns 0 matches).
- **0.7.x checkers.** They report `question` and `fallback` as unknown directive names, exit 2 on unknown config keys or rule ids, and ignore top-level `target`. Nothing reaches shipped 0.7.x binaries.
- **A breaking change.** If a future release breaks P0, older viewers misread documents that use it; `target` protects only through checkers, which refuse ([§4.2](#42-which-release-a-checker-is-and-when-it-refuses)).

---

## 2. How skew happens in practice

### 2.1 How an agent gets its checker

- **Bare `uvx vantage-check` runs the newest PyPI release, with short lag.** `uv` consults PyPI's simple index (which sends `max-age=600`), so a newly uploaded checker reaches agents within minutes. `uv tool install vantage-check==X` pins a machine, and `@latest` bypasses that pin.
- **`uvx` never consults `PATH`, and no project-level `uv` config pins it.** A Homebrew `vantage-check` matching a Homebrew viewer is invisible to `uvx`.
- **The two Python wheels are independent.** [`build-wheel.py`](../../scripts/build-wheel.py) writes no `Requires-Dist` between `vantage-md` and `vantage-check`, so installing the checker never pulls a viewer.

### 2.2 Where versions are visible

| Signal | What it reports |
| :--- | :--- |
| `vantage --version` | `vantage-md, version X.Y.Z` for a release archive, or `vX.Y.Z` for `go install …@vX.Y.Z`. Local builds (`just build`, `just deploy`) stamp only the commit and report a Go pseudo-version or `dev` ([`buildinfo.go`](../../internal/buildinfo/buildinfo.go)). |
| Browser tab | Release bundles bake `VANTAGE_RELEASE` into `__VANTAGE_RELEASE__` at build time ([`viewerRelease.ts`](../../frontend/src/lib/viewerRelease.ts)). `GET /api/perf/diagnostics` also exposes `app_version`; `/api/version` returns the served repository's `HEAD`. |
| `vantage-check version` | `vantage-check X.Y.Z` for a release build; `vantage-check development build` (with its commit when known) for any other build ([§4.2](#42-which-release-a-checker-is-and-when-it-refuses)). |
| `vantage-check style-guide` | Its first line names the release whose conventions follow ([§6.1](#61-the-style-guide-names-its-release)). |
| `.vantage.toml` | Top-level `target = "X.Y"` or `"X.Y.Z"` ([§4.1](#41-the-key)). |

---

## 3. Forward-compatible notation and config

### 3.1 Questions: one `question` directive, and `oq` deprecated

Settled by [OQ-VS4](#why-its-this-way) and [OQ-VS6](#why-its-this-way).

- **One directive declares every question:** `<!-- vantage: question id=OQ-… leaning="…" -->`, in any state. It takes `oq`'s keys with `oq`'s grammar, both optional: `id` (the question's anchor) and `leaning` (the comment **Take this leaning** files).
- **The state comes from the marker only.** 💬, 💬 🤷 or no marker is open; 🔒 is blocked; ✅ is answered. Changing a question's state changes its marker and nothing else, its `leaning` included. Because every marker other than 🔒 and ✅ reads as open to every 0.8+ viewer (`questionOffersTake`), any non-open state added later must carry 🔒 or ✅ in its marker (`🔒 ⏸`) or use a new directive name.
- **Viewers from 0.8.0 offer "Take this leaning" on open questions under either name** (filing `leaning`, or the default `"Take the stated leaning."` when omitted), and never on a 🔒 or ✅ question. A `leaning` on a closed question is allowed and simply not offered.
- **`oq` is deprecated, never removed.** Every Vantage keeps reading `oq` with its 0.7 meaning (an open question to answer in one click). `vantage-check` gives each `oq` one finding:
  - on a 🔒 or ✅ question, an error (`vantage/question-name`), because every viewer before 0.8 offers to answer every `oq` regardless of its marker;
  - anywhere else, a warning (`vantage/oq-deprecated`), suppressed under a `target` before 0.8 ([§4.3](#43-a-target-the-checker-meets)).

  Both quote the `question` directive to write, keys unchanged. A `question` on an open question gets no finding.
- **Both names declare a question** to the planning index, contents column, planning outline and checker. They share one id grammar and one uniqueness scope per document. A directive run containing both is merged by `mergeQuestionRun` in [`vantageDirectives.ts`](../../packages/vantage-md/src/vantageDirectives.ts) as a single question matching what a 0.7.x viewer sees (it drops `question` and reads `oq`, so only `oq`'s keys apply); the checker advises deleting the `oq` rather than renaming it into a duplicate declaration.
- **Rendered attributes never gain a new meaning.** `data-vantage-question` marks every question under either name; `data-vantage-oq` still means "declared with `oq`" and nothing more. Viewer controls key off the question and its state, never off the directive name ([`inline-markup.md`](inline-markup.md#names-position-and-extent)).
- **Misplaced directive detection.** Outside a list item, viewers read a question's marker from the block its directive lands on. When a question directive lands on a block with no title and the preceding block carries a title marked 🔒 or ✅, `vantage/question-name` advises moving the directive above the title or writing the question as a list item.

> [!WARNING]
> **Why a key on `oq` (such as `oq state=blocked`) could not work.** A 0.7.x viewer drops unknown keys pair by pair, keeps the `oq`, and offers **Take this leaning** anyway. When a new meaning must *stop* an older viewer from acting on notation it already knows, only a new directive name works, because an unknown name drops the whole directive.

### 3.2 A fallback block for a capability

A **fallback block** is the block immediately following `<!-- vantage: fallback -->`. Vantage 0.8.0 and later never render it; 0.7.x viewers and GitHub drop the HTML comment and display the block. It holds only what a reader *without* the capability needs.

```markdown
<div>
<svg viewBox="0 0 120 40" role="img" aria-label="Weekly builds">…</svg>
</div>

<!-- vantage: fallback -->

This drawing needs Vantage 0.8 or later; [view the image](weekly-builds.svg).
```

- **Placement and target.** Found by the same rules as `block`: the one block after the directive, on its own line with a blank line after it, indented inside a list item.
- **Closed target list (part of notation).** Withholds a paragraph, list, blockquote, code block, table, thematic break (`---`) or `<div>`, and never a heading. Raw HTML counts by its opening tag, so a `<div>` with blank lines inside it is withheld whole up to `</div>`. Raw `<img>`, `<figure>` and `<details>` are not on the list and remain visible (`vantage/orphan` advises wrapping in a `<div>`). Once released, the list cannot grow without violating P0.
- **Removed, not hidden.** The block is stripped from the rendered output in the app, static exports and `vantage-md`: nothing in it is painted, printed, searched, copied, outlined or offered for review comments.
- **No keys.** Unknown keys drop pair by pair (D2) and are reported by the checker while the block is still withheld.
- **Headings are never withheld.** `vantage/orphan` warns on a `fallback` above a heading or on another directive in a `fallback`'s run.
- **Links inside the block are still checked.** Readers who see the fallback follow those links.
- **SVG text caveat.** Older viewers and GitHub still print an inline SVG's `<text>` elements as loose words (and GitHub prints `<title>` and `<desc>` tags literally, whereas 0.8+ strips `<title>` and `<desc>`). The style guide therefore teaches short `<text>` labels, `aria-label` instead of `<title>`/`<desc>`, and a fallback block after every inline `<svg>`.

### 3.3 Config an older checker and server can read

Both `.vantage.toml` readers tolerate unknown keys in tables they own ([OQ-VS5](#why-its-this-way)).

- **In `vantage-check`:** an unknown key in `[check]` or `[planning]`, an unknown rule id or family under `[check.rules]`, an unknown option key in a rule's table, or a table for a rule that takes no options in this release prints a warning on stderr (once per message per run, outside findings, never affecting the exit code — even under `--strict` or `check.strict`) and is ignored while the rest of the table still applies. The warning gives [§6.2](#62-what-a-checker-says-about-a-name-it-does-not-know)'s two-branch advice, and for `[planning]` notes that a server of the same release ignores the key too.
- **In the server (`internal/repoconfig`):** `Parse` returns one warning per unknown key in `[starred]` or `[planning]` (an unknown sub-table is named once), and `Config` logs each once per file version rather than per request, naming `buildinfo.Release()` (or development build) with the same two branches. The rest of the file still applies. Top-level keys the server does not decode (including `target`) are already ignored.
- **What stays fatal (exit 2 in the checker; whole-file ignore in the server):**
  - invalid TOML;
  - a wrong type or invalid value for a known key or known rule option;
  - top-level keys (`theme`, `target`, `starred`) misplaced inside a claimed table (including a release-shaped `target` inside `[planning.stages]`, or `target` inside `[starred]`), with the message: *"TOML reads a key written after a [table] header as part of that table: move it above the first [table]"*.
- **Consequence for future config changes.** A closed-set value (such as a severity or stage role) cannot gain a member without failing older readers, so a new config meaning is always a new key, never a new value.
- **Shared fixture.** [`version-skew-config.json`](../../internal/repoconfig/testdata/version-skew-config.json) pins both readers' answers side by side, file by file.

### 3.4 The compatibility test

`just compat-previous [version]` enforces P0 mechanically. Its logic lives in [`notation.ts`](../../frontend/src/compat/notation.ts) and [`previousRelease.ts`](../../frontend/src/compat/previousRelease.ts), driven by [`previousRelease.compat.ts`](../../frontend/src/test/compat/previousRelease.compat.ts).

- **Inputs:** every notation example in `STYLE_GUIDE` (directives, frontmatter, inline SVG with its fallback), plus one case for every directive name, key, value and `vantage:` frontmatter key in the current vocabulary. An uncovered name, key or value fails the test.
- **Target package:** the previous release's published `vantage-md` — the newest `v[0-9]*` git tag published on npm (falling back to `CHANGELOG.md` headings in a tagless clone, never npm's `latest`), or an explicit `X.Y.Z` argument. Fetched at test time into a scratch directory; never listed in any manifest or lockfile.
- **The six misreading kinds checked:**
  1. `affordance` — the older viewer offers a control the current notation withholds (for example, `oq` on a 🔒 or ✅ question in 0.7.1, or a new non-open marker without 🔒/✅ in 0.8.x). Offering *fewer* controls (such as 0.7.1 dropping `question`) is allowed.
  2. `spill` — a directive the older release drops alters the visible page (for example, `-->` inside a value spilling comment text).
  3. `text` — the older page shows text the current page does not, other than a withheld `fallback` block or a listed capability's text.
  4. `meaning` — the older renderer stamps a `data-vantage-*` attribute or `id` that the current renderer does not put on the same block.
  5. `capability` — a listed capability (inline `<svg>`, introduced in 0.8.0) is missing its release label or a `fallback` block that the older release displays. Skipped once the previous release supports the capability itself.
  6. `frontmatter` — the older release parses frontmatter to different values, fails to parse it, or shows a different status chip.
- **Where it runs:** as its own recipe (`just compat-previous`), as a dedicated CI job in [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) on every push to `main` and every pull request, and in `just release` with `CI=true` before tagging. It stays outside `check-ci` and `check-fast` so `just done` works offline.
- **Offline behavior:** local runs skip with a message naming the package and version that could not be fetched; with `CI=true`, the same fetch failure fails the job.
- **Scope boundary:** covers only what the `vantage-md` npm package contains (plus the written model of review-mode Take buttons). Server config handling is covered by [`version-skew-config.json`](../../internal/repoconfig/testdata/version-skew-config.json).

---

## 4. The `target` key

### 4.1 The key

```toml
# At the top of .vantage.toml, above the first [table].
# The Vantage release this repository's documents are written for.
target = "0.8"
```

- **Meaning.** The oldest Vantage release a repository's readers use. Checkers older than `target` refuse to run against the repository. No viewer reads `target`, and it is not a tool pin.
- **Form (permanent).** A string `"X.Y"` or `"X.Y.Z"` (no leading `v`, no pre-release suffix, no range, no `"latest"`, no TOML number), where `"0.8"` means `0.8.0`. Anything else exits 2 and lists the accepted forms.
- **Placement.** Top-level scalar above the first `[table]`, next to `theme`. Misplacing it inside `[check]`, `[check.rules]`, a rule's table, `[planning]`, `[starred]`, or (when release-shaped) `[planning.stages]` exits 2 and tells the author to move it above the first `[table]`.
- **Writers and readers.** Written only by humans; no Vantage tool writes or modifies `target`. Checkers from 0.8.0 read it; the server accepts and ignores it; checkers before 0.8.0 ignore it.
- **Amendment to D3.** [`inline-markup.md`](inline-markup.md)'s *"no version negotiation, no minimum-version key"* is scoped to renderers: only checkers read `target`, and no viewer renders differently because of it.

### 4.2 Which release a checker is, and when it refuses

- **Release vs. development build.** Only the release workflow ([`.github/workflows/publish.yml`](../../.github/workflows/publish.yml)) stamps a real version into `packages/vantage-check/package.json` before `scripts/build.ts` inlines `__VANTAGE_CHECK_VERSION__`. Between releases the manifest holds `MANIFEST_PLACEHOLDER` (`"0.1.0"`), which `stampFor` turns into `""` (`RELEASE === undefined`). Every local build (`just cli`, `npm run build`, running from source) is therefore a **development build** and says so wherever a version is printed.
- **When a release checker refuses.** A release checker compares `target` against `releaseVersion(RELEASE)` by `(major, minor, patch)` (a pre-release checker counts as the release it leads to). If any target is newer:
  - it exits 2 (`EXIT_USAGE`), prints one refusal message on stderr, reads no documents, and prints nothing else;
  - target reading (`readDeclaredTarget`) runs before full config validation so a newer config key or value does not mask the refusal.
- **Refusal message** (`targetRefusal` in [`target.ts`](../../packages/vantage-check/src/core/target.ts)) names each file whose target is too new, the declared target, this checker's version, the minimum version needed, one example upgrade command (`uvx vantage-check@latest`), and an explicit instruction to leave `target` as it is.
- **Command coverage:**
  - `check` reads `target` from the run's config file and from each project root's own `.vantage.toml` (unless `--config` or `--no-config` was given).
  - `index` reads the project root's own `.vantage.toml`.
  - `style-guide` reads `target` alone from the working directory's project root (ignoring unreadable/unparseable files, but exiting 2 on a malformed `target`).
  - `version` and `help` never refuse; `--no-config` reads no file.
- **Development builds never refuse.** They proceed and print a note calling themselves a development build.

### 4.3 A target the checker meets

When `target` is at or below a release checker's version (or on any development build), the checker prints one note per declaring file on stderr (`noteTargets`) stating that it checks against its own release's notation whatever the target says. Text and JSON report schemas are unchanged.

Three narrow target-aware behaviors exist:

1. **Open questions under a target before `0.8`** (`readsOnlyOq`, [OQ-VS7](#why-its-this-way), since 0.8.1). Because viewers before 0.8 drop `question` and offer **Take this leaning** only on `oq`, `check` suppresses `vantage/oq-deprecated` and makes `vantage/oq-missing` ask for `oq` (with a note to rename to `question` once marked 🔒 or ✅) for every document held to that target. `vantage/question-name` is unchanged because `oq` on a 🔒 or ✅ question is wrong for every reader.
   - **Document scoping (`heldConfigPath`):** under `--config`, every document is held to that file; under `--no-config`, none; otherwise each document is held only to its own [project root](planning-index.md#131-the-project-root)'s `.vantage.toml` (never to a file found further up by `[check]`'s upward walk, and a document with no project root is held to none).
   - **Parallel invariance:** `check` applies the exception to the joined report, so output is identical at any `--jobs`.
   - **Stderr note:** appends `OQ_EXCEPTION` only for files that actually hold at least one document in the run.
2. **Filtered planning links under a target before `0.9`** (`predatesFilter`, `FILTER_RELEASE = [0, 9, 0]`). Viewers before 0.9 ignore `filter=` query parameters, so `vantage-check index --filter` prints a caution beneath the link ([`planning-index.md` §13.5](planning-index.md#135-handing-the-human-a-filtered-page)).
3. **Planning links under a target before `0.8`** (`predatesPlanningPage`, `PLANNING_PAGE_RELEASE = [0, 8, 0]`). Viewers before 0.8 have no planning page at all, so `index --filter` broadens its caution accordingly ([`planning-index.md` §13.5](planning-index.md#135-handing-the-human-a-filtered-page)).

---

## 5. The viewer's version in the review payload

Settled by [OQ-VS1](#why-its-this-way).

A release viewer's review payload (and planning-page agent request) prefixes the checker command with `VANTAGE_VIEWER=X.Y.Z`:

```text
From the root of this repository run `VANTAGE_VIEWER=0.8.0 uvx vantage-check docs/design/api.md` — no install, no server — and fix what it reports.
```

- **Build-time stamping.** `frontend/vite.config.ts` defines `__VANTAGE_RELEASE__` from `VANTAGE_RELEASE`, set only by [`.github/workflows/publish.yml`](../../.github/workflows/publish.yml) (archives, wheels, Homebrew) and `just release` (the tag's embedded `web/dist` for `go install`). [`viewerRelease.ts`](../../frontend/src/lib/viewerRelease.ts) accepts only a plain `X.Y.Z` (after stripping an optional leading `v`); every other build (`just build`, `just deploy`, `just dev`, Go pseudo-versions, pre-releases) resolves `VIEWER_RELEASE` to `undefined` and emits the bare `uvx vantage-check` command.
- **Why build-time, not an API call.** The version matches the exact bundle running in the browser tab, even across a server upgrade, with no extra request and no race.
- **Why an environment variable, not a flag or pin.** Older checkers silently ignore environment variables they do not read (unlike an unknown flag, which exits 2), and not pinning `vantage-check@X.Y.Z` avoids freezing old checker bugs (P4). The checker does not read `VANTAGE_VIEWER` yet (`rg -n 'VANTAGE_VIEWER' packages/vantage-check/src` returns 0 matches); it ships now because viewer payloads are frozen into released binaries (P2).
- **The exit-2 sentence.** Both the review payload (`useReviewStore.ts`) and the planning page's Copy agent request (`guide.ts`) tell agents: *"If the command cannot run, or exits 2 (a configuration error or a refusal), deliver anyway and leave `.vantage.toml` as it is — this is a quality gate, not a delivery dependency."* `vantage-check index --request` and development builds name no viewer release, keeping CLI and dev-page requests byte-identical.
- **Amendment to [OQ-B6](../design/agent-bootstrap.md#decision-ledger).** A build-time constant probes no agent state, so P6 of [`agent-bootstrap.md`](../design/agent-bootstrap.md) is *"a pure function of the document and the build"*.

---

## 6. What agents are told

### 6.1 The style guide names its release

`vantage-check style-guide` prepends one header line (`styleGuideHeader` in [`styleGuide.ts`](../../packages/vantage-check/src/commands/styleGuide.ts)) before `STYLE_GUIDE`:

- Release build: `Vantage X.Y.Z's conventions: for readers on X.Y.Z or later.`
- Development build: `A Vantage development build's conventions (<commit>): they can be newer than every release, so a reader on a released viewer may not have all of them.`

The header belongs to the CLI, not `STYLE_GUIDE` itself, so the in-app modal and npm export are unchanged. Copies pasted into agent instructions keep the header so the frozen release stays visible.

### 6.2 What a checker says about a name it does not know

- **Document findings** (`vantage/unknown-name`, `vantage/unknown-key`, `vantage/unknown-value`, and string values in `vantage/frontmatter-value`'s `detail`) explain what a viewer at this checker's version does with the markup, then give two branches: if it is a typo, fix it; if it comes from a newer Vantage, keep it and run a newer `vantage-check`. They never suggest upgrading as the default fix, and severity stays `error` (`vantage/frontmatter-key` remains `warning`).
- **Unknown config keys or rule ids** name the checker's version, give the same two branches (with `uvx vantage-check@latest` as an example for the newer-release branch), and emit a stderr warning rather than exiting 2 ([§3.3](#33-config-an-older-checker-and-server-can-read)).
- **A newer `target`** exits 2 with [§4.2](#42-which-release-a-checker-is-and-when-it-refuses)'s refusal.

### 6.3 Rules for standing agent instructions

Skills, `AGENTS.md` files, and other standing instructions follow seven rules:

1. Run the review payload's command verbatim when present; otherwise run bare `uvx vantage-check`.
2. Never change `target`; if the checker refuses, run the version it names.
3. Take any static copy of the style guide only from a published release's `style-guide` output, keeping its header line.
4. State which release a restated convention belongs to (for example, `question` for every question is 0.8.0+).
5. Never claim the guide is *"correct for the Vantage in front of you"* — it is correct for the checker's release.
6. If a repository pins `vantage-check` in CI, name the same pin for agents in `AGENTS.md`.
7. Treat `question` or `fallback` reported as `vantage/unknown-name` as a checker older than 0.8.0, not invalid markup.

---

## Current values

Verified at `9c27dbfe`.

| Value | Setting | Defined in |
| :--- | :--- | :--- |
| Manifest placeholder treated as a development build | `"0.1.0"` | `MANIFEST_PLACEHOLDER` in `packages/vantage-check/src/version.ts` |
| Development build display label | `"development build"` | `DEVELOPMENT_BUILD` in `packages/vantage-check/src/version.ts` |
| Release form accepted for `VANTAGE_RELEASE` and `buildinfo.Release()` | `^(0\|[1-9]\d*)\.(0\|[1-9]\d*)\.(0\|[1-9]\d*)$` (optional leading `v`) | `RELEASE_FORM` in `frontend/src/lib/viewerRelease.ts`; `releaseForm` in `internal/buildinfo/buildinfo.go` |
| Environment variable in release review payloads | `VANTAGE_VIEWER` | `checkCommand` in `frontend/src/stores/useReviewStore.ts`; `packages/vantage-md/src/planning/guide.ts` |
| Build-time env var baking viewer release into bundle | `VANTAGE_RELEASE` → `__VANTAGE_RELEASE__` | `frontend/vite.config.ts`, `Justfile`, `.github/workflows/publish.yml` |
| Release that added `question` (threshold for `readsOnlyOq`) | `0.8.0` | `QUESTION_RELEASE` in `packages/vantage-check/src/core/target.ts` |
| Release that added the planning page (threshold for `predatesPlanningPage`) | `0.8.0` | `PLANNING_PAGE_RELEASE` in `packages/vantage-check/src/core/target.ts` |
| Release that added `index --filter` (threshold for `predatesFilter`) | `0.9.0` | `FILTER_RELEASE` in `packages/vantage-check/src/core/target.ts` |
| Capabilities checked by `compat-previous` | inline `<svg>` (0.8.0) | `frontend/src/compat/notation.ts` |
| Exit code for `target` refusal and malformed `target` | `2` (`EXIT_USAGE`) | `refuseTargets` in `packages/vantage-check/src/core/target.ts` |

---

## Why it's this way

Rulings preserved from the design this document replaced (2026-09-30 through 2026-10-02), keeping every id cited by sibling documents and source comments.

| ID | Ruling | Date |
| :--- | :--- | :--- |
| OQ-VS1 | A release viewer's payload puts `VANTAGE_VIEWER=<its release>` in front of the checker command, baked into the bundle at build time; a development build sends the bare command ([§5](#5-the-viewers-version-in-the-review-payload)) | 2026-10-01 |
| OQ-VS2 | With no `target` and no `VANTAGE_VIEWER`, the checker writes for its own release and names it in every output; payload, environment and `target` each give a one-line override ([§4.3](#43-a-target-the-checker-meets), [§6.1](#61-the-style-guide-names-its-release)) | 2026-10-01 |
| OQ-VS3 | Closed: a release never changes what existing notation means; a change that truly cannot get a new name is a declared breaking change, which `target` exists for. No rules for reversed meanings ([§1](#1-principles), [§4](#4-the-target-key)) | 2026-10-01 |
| OQ-VS4 | First ruled as `oq` for open questions and `question` for 🔒 and ✅ questions; superseded by [OQ-VS6](#why-its-this-way) so a state change never requires renaming the directive ([§3.1](#31-questions-one-question-directive-and-oq-deprecated)) | 2026-09-30; superseded 2026-10-01 |
| OQ-VS5 | The server warns about and ignores an unknown key in `[starred]` and `[planning]`, once per version of the file, matching the checker's handling of `[planning]`; invalid values for known keys and misplaced top-level keys still reject the whole file ([§3.3](#33-config-an-older-checker-and-server-can-read)) | 2026-10-01 |
| OQ-VS6 | One `question` directive declares a question in any state, with `oq`'s keys and grammar and the marker alone giving the state; `oq` is deprecated (error on 🔒/✅, warning elsewhere) and read forever under P0 ([§3.1](#31-questions-one-question-directive-and-oq-deprecated)) | 2026-10-01 |
| OQ-VS7 | Under a `target` before `0.8`, `check` suppresses `vantage/oq-deprecated` and `vantage/oq-missing` asks for `oq` in documents held to that target (their project root's own `.vantage.toml`, or `--config`); `vantage/question-name` is unchanged ([§4.3](#43-a-target-the-checker-meets)) | 2026-10-02 |
| — | P0 binds: a release never gives existing notation a new meaning ([§1](#1-principles)) | 2026-09-30 |
| — | `<!-- vantage: fallback -->` removes its block from 0.8.0 on, and the guide pairs every inline SVG with one ([§3.2](#32-a-fallback-block-for-a-capability)) | 2026-09-30 |
| — | The checker warns about and ignores an unknown rule id or unknown key in a table it owns; parse errors in known keys stay exit 2 ([§3.3](#33-config-an-older-checker-and-server-can-read)) | 2026-09-30 |
| — | `target` is reserved from 0.8.0: validated, refused when newer than a release checker (never by a development build), otherwise noted; the server accepts and ignores it ([§4](#4-the-target-key)) | 2026-09-30 |
| — | A compatibility test renders the guide's notation through the previous release's published `vantage-md`, fetched at test time, as its own CI job and release gate ([§3.4](#34-the-compatibility-test)) | 2026-09-30 |

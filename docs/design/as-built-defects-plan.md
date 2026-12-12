---
title: "As-built defects — remaining build plan"
date: 2026-12-12
status: accepted
stage: DECIDED
planning-actions: none
next: "Build tasks d1 to d13 one at a time; every task edits as-built-defects.md, so land them serially"
tags: [defects, plan, vantage-check, server, viewer, releases]
depends-on: [as-built-defects.md]
---

# As-built defects — remaining build plan

**Design:** [as-built-defects.md](./as-built-defects.md), decided and with no open question. Its 13 defects and 3 unmade runs were re-checked against the tree on 2026-12-12 and are all still open.

Precedence: the design wins on behavior, the tree wins on fact, and this file is advice and the first thing to be wrong. Stop and report, committing nothing, when a symbol a task names is gone or a task needs a file outside its fence.

## What this plan covers

Every numbered defect in the design (1 to 13) and the three runs under "Runs nobody has made". The design says what is wrong and what proves each fixed; this plan only orders the work and names where it lands.

## Rules for every task

- **Failing test first.** Write the test that reproduces the defect, watch it fail, then fix.
- **One commit per task**, carrying the fix, its test, the rewritten reference section, the deleted _Known gaps_ entry, the deleted entry in [`as-built-defects.md`](./as-built-defects.md), and the reference's new verification stamp.
- **Serial landings.** Every task edits [`as-built-defects.md`](./as-built-defects.md), so those edits are serialized at landing; the **After** lines name only dependencies. d2 follows d1 because both edit [`agent-cli.md` §11](../reference/agent-cli.md#11-known-gaps), d8 follows d7 (same reference), d9 follows d8 (same workflow and reference).
- Notation stays forward-compatible: a fix never gives existing notation a new meaning ([P0](./checker-version-skew.md)).
- A fix that would change a rule the reference states is not a fix: stop and report it as a design question.

## Tasks

### Task d1: One KaTeX copy (defect 1)

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `npm ls --depth=0 --workspaces && cd packages/vantage-check && npx vitest run test/deps.test.ts`
- **Criteria:**
  - **c1:** The checker and `rehype-katex` resolve one `katex` file, through a root `overrides` entry in `package.json` and the lockfile, committed together.
  - **c2:** `packages/vantage-check/test/deps.test.ts` also resolves `katex` from `rehype-katex`'s own location and asserts the same file.
  - **c3:** A test shows `$$a \mapsfrom b$$` gets the same answer from the check and from the render.
  - **c4:** [`agent-cli.md` §11](../reference/agent-cli.md#11-known-gaps) and the "katex is not shared" passage in `AGENTS.md` are rewritten.

### Task d2: Checker anchors match the page's (defects 2 and 3)

- **After:** d1
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd packages/vantage-check && npx vitest run test/slugs.test.ts test/directives.test.ts test/links.test.ts`
- **Criteria:**
  - **c1:** A question written as a heading takes no slug and does not advance the repeat count: `## Foo` as a question, then a second `## Foo`, gives `#foo` for the second.
  - **c2:** The question id is resolved per directive run, last value wins, and counts only when the run lands on a block that can carry it, has no `id` of its own and is not `$$` math.
  - **c3:** One test per case: list rather than list item, raw HTML with its own `id`, display math, and two ids in one run.
  - **c4:** [`linked-references.md`](../reference/linked-references.md#known-gaps) and [`agent-cli.md` §11](../reference/agent-cli.md#11-known-gaps) are rewritten.

### Task d3: `ref/*` link handling (defects 4 to 7)

- **After:** d2
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd packages/vantage-check && npx vitest run test/references.test.ts test/parallel.test.ts`
- **Criteria:**
  - **c1:** A link with a malformed escape such as `bad%zz.md` gets the `link/missing-target` answer, and the run checks every other file with exit code unchanged by it.
  - **c2:** `ref/unlinked-file` strips the query as well as the fragment, as `link/*` does: ``[`f.md`](f.md?plain=1)`` passes.
  - **c3:** `[OQ-N][q]`, `[§N][s]` and ``[`f.md`][f]`` each pass when written reference-style.
  - **c4:** A § link whose fragment resolves nowhere is reported once, by `link/dead-section-anchor`.
  - **c5:** [`linked-references.md`](../reference/linked-references.md#known-gaps) is rewritten.

Cut into four tasks, one per defect, if one commit is too large.

### Task d4: Static-export tally (defect 8)

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run --testTimeout=30000 src/components/TableOfContents.test.tsx`
- **Criteria:**
  - **c1:** In static mode the tally counts no one-click answer; a test renders the tally in static mode.
  - **c2:** [`contents-open-questions.md` §8](../reference/contents-open-questions.md#8-known-gaps) is rewritten.

### Task d5: Config read proves its handle (defect 9)

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `go test -timeout 60s ./internal/repoconfig/...`
- **Criteria:**
  - **c1:** The guarded read checks that `f.Stat()` and the earlier `Lstat` info are the same file (`os.SameFile`) and refuses otherwise.
  - **c2:** A test swaps in a symlink between the two calls and shows it is not read.
  - **c3:** [`repo-config.md` §8](../reference/repo-config.md#8-known-gaps) and the [`OQ-RC6`](../reference/repo-config.md#why-its-this-way) row are rewritten.

### Task d6: Clone naming in `serve` (defect 10)

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `go test -timeout 60s -run 'LooseProject' ./internal/server/...`
- **Criteria:**
  - **c1:** A clone made after startup whose name is the loose project's gets the daemon's name, and the loose project is not renamed while served.
  - **c2:** The loose-project rescan tests cover it.
  - **c3:** [`serve-clones-directory.md` §10](../reference/serve-clones-directory.md#10-known-gaps) is rewritten.

### Task d7: Root command name (defect 11)

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `go test -timeout 60s ./cmd/vantage/...`
- **Criteria:**
  - **c1:** The root `Use` is `vantage`; tests show the usage, help and completion output name `vantage`.
  - **c2:** The `--version` line `vantage-md, version <version>` is unchanged, since a test and the Homebrew formula's test pin it.
  - **c3:** [`pypi-distribution.md` §9](../reference/pypi-distribution.md#9-known-gaps) and the root-command-name value are rewritten.

### Task d8: Refusal messages (defect 13)

- **After:** d7
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `sh scripts/test-publish-refusals.sh`
- **Criteria:**
  - **c1:** Both refusals in `.github/workflows/publish.yml` say to delete the tag and cut the next patch version with `just release`, and none says to re-cut the same version.
  - **c2:** `scripts/test-publish-refusals.sh` fails if the old wording returns.
  - **c3:** [`pypi-distribution.md` §9](../reference/pypi-distribution.md#9-known-gaps) is rewritten.

### Task d9: macOS wheel tags (defect 12)

- **After:** d8
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `python3 -m unittest scripts/test_build_wheel.py`
- **Criteria:**
  - **c1:** The macOS wheel tags are raised to the minimums the binaries declare.
  - **c2:** `build-wheel.py` reads the Mach-O `LC_BUILD_VERSION` minimum and refuses a tag lower than it; `scripts/test_build_wheel.py` covers refusal and acceptance over a small fixture binary.
  - **c3:** [`pypi-distribution.md` §6.3](../reference/pypi-distribution.md#63-platforms), [§9](../reference/pypi-distribution.md#9-known-gaps) and the values table are rewritten.

### Task d10: Run the wheels CI never runs

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `(cd packages/vantage-check && node -e "import('yaml').then(async ({parse}) => { const fs = await import('node:fs'); let matched = false; for (const f of fs.readdirSync('../../.github/workflows').filter(x => x.endsWith('.yml'))) { const doc = parse(fs.readFileSync('../../.github/workflows/' + f, 'utf8')); if (!doc || !doc.jobs) throw new Error(f); const on = doc.on; const hasDispatch = on === 'workflow_dispatch' || (Array.isArray(on) && on.includes('workflow_dispatch')) || (on && typeof on === 'object' && 'workflow_dispatch' in on); const jobs = JSON.stringify(doc.jobs); if (hasDispatch && /alpine/i.test(jobs) && /musllinux/.test(jobs) && /--version/.test(jobs)) matched = true; } if (!matched) throw new Error('missing wheel-verification workflow_dispatch job'); })")`
- **Criteria:**
  - **c1:** An opt-in `workflow_dispatch` job on GitHub-hosted runners installs the Linux arm64 and macOS wheels of both programs, and the server's `musllinux` wheel in an Alpine container, then runs `--version` and one real command.

The jail has no macOS or arm64 machine, so the run cannot be made here; the task delivers the job and stops. After the owner dispatches it and it passes, the owner records `MEASURED:` with the date and commit on [`pypi-distribution.md`](../reference/pypi-distribution.md)'s Status line (or files a new defect in [`as-built-defects.md`](./as-built-defects.md) if it fails).

### Task d11: Run the background service for real

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `(cd packages/vantage-check && node -e "import('yaml').then(async ({parse}) => { const fs = await import('node:fs'); let matched = false; for (const f of fs.readdirSync('../../.github/workflows').filter(x => x.endsWith('.yml'))) { const doc = parse(fs.readFileSync('../../.github/workflows/' + f, 'utf8')); if (!doc || !doc.jobs) throw new Error(f); const on = doc.on; const hasDispatch = on === 'workflow_dispatch' || (Array.isArray(on) && on.includes('workflow_dispatch')) || (on && typeof on === 'object' && 'workflow_dispatch' in on); const jobs = JSON.stringify(doc.jobs); if (hasDispatch && /install-service/.test(jobs) && /systemctl/.test(jobs) && /launchctl/.test(jobs)) matched = true; } if (!matched) throw new Error('missing install-service workflow_dispatch job'); })")`
- **Criteria:**
  - **c1:** An opt-in `workflow_dispatch` job runs `install-service --source-dir` against a real systemd user manager (linger enabled, ubuntu runner) and a real launchd (macOS runner).

The jail has no real systemd or launchd, so only the job is built here. After the owner dispatches it, the result is recorded in [`serve-clones-directory.md` §6.2](../reference/serve-clones-directory.md#62-installing-and-starting-the-service) and its Status line.

### Task d12: Run the kernel's own limits

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `(cd packages/vantage-check && node -e "import('yaml').then(async ({parse}) => { const fs = await import('node:fs'); let matched = false; for (const f of fs.readdirSync('../../.github/workflows').filter(x => x.endsWith('.yml'))) { const doc = parse(fs.readFileSync('../../.github/workflows/' + f, 'utf8')); if (!doc || !doc.jobs) throw new Error(f); const on = doc.on; const hasDispatch = on === 'workflow_dispatch' || (Array.isArray(on) && on.includes('workflow_dispatch')) || (on && typeof on === 'object' && 'workflow_dispatch' in on); const jobs = JSON.stringify(doc.jobs); if (hasDispatch && /sysctl/.test(jobs) && /ulimit -n/.test(jobs)) matched = true; } if (!matched) throw new Error('missing kernel-limits workflow_dispatch job'); })")`
- **Criteria:**
  - **c1:** An opt-in `workflow_dispatch` job lowers the inotify limit with `sysctl` and the descriptor limit with `ulimit -n`, and exercises each of the banner's degradations.
  - **c2:** The job also runs the comparison in [`serve-clones-directory.md` §9.1](../reference/serve-clones-directory.md#91-what-one-project-still-does): how often one project over a directory of clones reaches the watch limit, against the same clones served as separate projects.

The jail has no `sysctl`, so only the job is built here. After the owner dispatches it, the results are recorded in [`serve-clones-directory.md` §9.1](../reference/serve-clones-directory.md#91-what-one-project-still-does) and the reference's Status line.

### Task d13: Retire the design

- **After:** d1, d2, d3, d4, d5, d6, d7, d8, d9, d10, d11, d12
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `just done`
- **Criteria:**
  - **c1:** [`as-built-defects.md`](./as-built-defects.md) and this plan are stamped `done`.
  - **c2:** Every inbound "Known gaps → as-built-defects" link in the seven references is removed.

If a run in d10 to d12 failed and is still a defect, this task waits: the design retires only when its last entry has gone.

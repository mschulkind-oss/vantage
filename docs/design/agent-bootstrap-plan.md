---
title: "Bootstrapping an agent: the one channel we get — implementation plan"
date: 2026-12-15
status: accepted
stage: GRADUATED
planning-actions: none
tags: [agents, cli, onboarding, review, plan]
depends-on: [agent-bootstrap.md]
---

# Bootstrapping an agent: the one channel we get — implementation plan

**Design:** [agent-bootstrap.md](./agent-bootstrap.md), decided with
[OQ-B1](./agent-bootstrap.md#decision-ledger),
[OQ-B2](./agent-bootstrap.md#decision-ledger),
[OQ-B3](./agent-bootstrap.md#decision-ledger), and
[OQ-B5](./agent-bootstrap.md#decision-ledger) all settled for **A** (`vantage-check init`
with `--format agents-md|skill`, stdout default, human-invoked `--write`, and a
single read-only proactive sentence in `respondingInstructions`).

Precedence: the design wins on behavior, the tree wins on fact, and this plan
only orders the work and names where it lands. Stop and report, committing
nothing, when a named symbol is gone or a task needs a change that contradicts
the design.

## What this plan covers

The remaining implementation in
[agent-bootstrap.md §4](./agent-bootstrap.md#4-what-proactive-persists)–[§8](./agent-bootstrap.md#8-what-i-would-build-in-order):

1. Adding the `vantage-check init` subcommand (`--format agents-md|skill`,
   defaulting to `agents-md` on stdout) backed by a pure template builder that
   emits a thin pointer (**P5**, never embedding `STYLE_GUIDE`).
2. Appending a single read-only proactive sentence naming `vantage-check init`
   to `respondingInstructions` in
   [`useReviewStore.ts`](../../frontend/src/stores/useReviewStore.ts) (**P4**,
   **P6**, [OQ-B2](./agent-bootstrap.md#decision-ledger) A,
   [OQ-B5](./agent-bootstrap.md#decision-ledger) A).
3. Adding human-invoked `--write` mode to `vantage-check init` with duplicate
   refusal, append-or-create semantics, and atomic temp-file rename
   ([§4.1](./agent-bootstrap.md#41-generator-contract-and-edge-cases)).
4. Updating user guides, references, and the roadmap, and retiring the design
   once built.

Already built and unchanged by this plan: the dogfood pointer in
[`AGENTS.md`](../../AGENTS.md), the `vantage-check` PyPI distribution
([§5.1](./agent-bootstrap.md#51-where-the-packaging-stands)), and `VANTAGE_VIEWER`
release-build injection in `checkCommand`
([`useReviewStore.ts`](../../frontend/src/stores/useReviewStore.ts)).

## Rules for every task

- **Failing test first.** Write or extend the targeted test for each behavior
  before implementing it.
- **Pointers, never copies (P5).** Generated `AGENTS.md` stanzas and `SKILL.md`
  files fetch the conventions via bare `uvx vantage-check style-guide` and check
  via `uvx vantage-check <file>`; they never inline `STYLE_GUIDE` from
  [`styleGuide.ts`](../../packages/vantage-md/src/styleGuide.ts).
- **Idempotent, unconditional payload (P6).** The review payload stays a pure
  function of the document and the build: no schema version, no handshake token,
  and no probing of document or agent state.
- **No implicit repository writes.** Default `vantage-check init` touches
  neither disk nor network; only an explicit human-invoked `--write` writes to
  the filesystem, and the review payload never instructs an agent to edit
  repository configuration.
- **One binary, one subcommand.** No new PyPI distribution, no second wheel
  entrypoint, and no Go-side implementation.

## Tasks

### Task ab1: Pure template builder and stdout `vantage-check init` subcommand

- **After:** none
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd packages/vantage-check && npx vitest run test/cli.test.ts test/init.test.ts`
- **Criteria:**
  - **c1:** A new `packages/vantage-check/src/commands/init.ts` separates a pure
    template builder (`"agents-md" | "skill"` → snippet text) from the CLI
    command handler. Both templates emit a thin pointer (**P5**, never embedding
    `STYLE_GUIDE`): before writing, run bare `uvx vantage-check style-guide`;
    before delivering, run `uvx vantage-check <file>`, with the fallback that if
    the command is unavailable or exits `2`, carry on and leave `.vantage.toml`
    untouched (**R4**). The `skill` template emits a `SKILL.md` with YAML
    frontmatter (`name` and `description` naming *Markdown documents viewed in
    Vantage*) followed by the pointer body, and the generated `SKILL.md` itself
    passes `vantage-check` with zero findings.
  - **c2:** [`cli.ts`](../../packages/vantage-check/src/cli.ts) adds `"init"` to
    `COMMANDS` and `Invocation`, parses `vantage-check init [--format agents-md|skill]`
    (supporting both `--format <value>` and `--format=<value>`, defaulting to
    `"agents-md"` when omitted, and treating `-h`/`--help` as `{ kind: "help" }`),
    and rejects unknown `--format` values, unknown flags, or any unexpected
    positional argument with `{ kind: "usage-error" }` (`EXIT_USAGE` = `2`,
    usage on stderr, empty stdout).
    [`help.ts`](../../packages/vantage-check/src/help.ts) documents
    `vantage-check init` and its `--format` option in `USAGE`.
  - **c3:** Running `vantage-check init` in default mode writes the generated
    snippet to `io.out` and returns `EXIT_OK` (`0`), reading nothing from disk,
    writing nothing to disk, and requiring no network or running server.
  - **c4:** [`cli.test.ts`](../../packages/vantage-check/test/cli.test.ts) and a
    new `packages/vantage-check/test/init.test.ts` cover bare `init` defaulting
    to `agents-md`, explicit `--format agents-md` and `--format=skill`,
    `-h`/`--help`, invalid `--format` / unknown option / unexpected positional
    argument exiting `2` with empty stdout, asserting neither template embeds
    `STYLE_GUIDE`, and running `vantage-check` over the generated `SKILL.md` to
    verify it passes cleanly.

### Task ab2: One-sentence read-only proactive pointer in review payloads

- **After:** ab1
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd frontend && npx vitest run --testTimeout=30000 src/stores/useReviewStore.test.ts src/stores/viewerReleasePayload.test.ts`
- **Criteria:**
  - **c1:** `respondingInstructions` in
    [`useReviewStore.ts`](../../frontend/src/stores/useReviewStore.ts) appends
    one read-only sentence naming `uvx vantage-check init` immediately after the
    existing fixative `**Before delivering, check the …**` paragraph, leaving
    the fixative paragraph's position and wording unchanged (**R6**). The
    sentence does not ask the agent to edit `AGENTS.md`, `SKILL.md`, or any
    repository configuration ([OQ-B2](./agent-bootstrap.md#decision-ledger) A,
    **R3**), and is emitted unconditionally for single-document Copy,
    single-comment Copy, and multi-document `answersPayload` (**P6**, no state
    probing).
  - **c2:** [`useReviewStore.test.ts`](../../frontend/src/stores/useReviewStore.test.ts)
    and [`viewerReleasePayload.test.ts`](../../frontend/src/stores/viewerReleasePayload.test.ts)
    verify the proactive sentence appears unconditionally in single-document
    Copy, single-comment Copy, and multi-document `answersPayload`, keeps
    single-document `answersPayload` byte-identical to `copyAllToClipboard`,
    keeps `VANTAGE_VIEWER=<release>` scoped to the fixative check command (once
    per payload), and does not instruct the agent to write repository config.

### Task ab3: Human-invoked `--write` mode for `vantage-check init`

- **After:** ab1
- **Seat:** build
- **Waits on questions:** none
- **Verify:** `cd packages/vantage-check && npx vitest run test/cli.test.ts test/init.test.ts`
- **Criteria:**
  - **c1:** [`cli.ts`](../../packages/vantage-check/src/cli.ts) accepts
    `--write` on `vantage-check init` (alongside `--format agents-md|skill`),
    leaving stdout as the default when `--write` is omitted, and
    [`help.ts`](../../packages/vantage-check/src/help.ts) documents `--write`
    in `USAGE`.
  - **c2:** `init.ts` (`packages/vantage-check/src/commands/init.ts`) resolves
    the target file relative to `io.cwd` (`AGENTS.md` for `agents-md`, and
    `.agents/skills/vantage-markdown/SKILL.md` for `skill`, creating parent
    directories only when writing `.agents/skills/vantage-markdown/SKILL.md`):
    if the target file already contains the Vantage pointer stanza, refuse with
    `EXIT_USAGE` (`2`) on stderr without modifying the file; if the target file
    exists without the stanza, append the stanza after a blank line; if missing,
    create it.
  - **c3:** Every `--write` writes to a temporary file in the target's directory
    and moves it into place via atomic rename, cleaning up the temporary file
    and exiting non-zero on I/O or permission errors so no half-written target
    file is left behind.
  - **c4:** [`cli.test.ts`](../../packages/vantage-check/test/cli.test.ts) and
    `packages/vantage-check/test/init.test.ts` cover creating a missing
    `AGENTS.md`, appending after a blank line to an existing `AGENTS.md`,
    refusing with exit `2` when the Vantage pointer stanza is already present
    (leaving the file untouched), creating parent directories and writing
    `.agents/skills/vantage-markdown/SKILL.md` (and confirming the written file
    passes `vantage-check`), and failing cleanly without leaving a partial file
    when the target directory is unwritable.

### Task ab4: User guide, reference updates, and design retirement

- **After:** ab1, ab2, ab3
- **Seat:** docs
- **Waits on questions:** none
- **Verify:** `just cli && ./packages/vantage-check/dist/vantage-check userguide/guides/vantage-check.md docs/reference/agent-cli.md packages/vantage-check/README.md roadmap.md docs/design/agent-bootstrap.md docs/design/agent-bootstrap-plan.md`
- **Criteria:**
  - **c1:** [`vantage-check.md`](../../userguide/guides/vantage-check.md) adds
    `vantage-check init` to the opening command list, adds a
    `vantage-check init` section documenting `--format agents-md|skill`, stdout
    default, human-invoked `--write`, version pinning (`uvx vantage-check@<version>`),
    and the thin-pointer rule (**P5**), and updates
    [How agents find out about it](../../userguide/guides/vantage-check.md#how-agents-find-out-about-it)
    to describe the one-sentence read-only pointer in the review payload while
    preserving the guarantee that nothing writes repository config on the user's
    behalf.
  - **c2:** [`agent-cli.md`](../reference/agent-cli.md) documents `init` in
    [§3 Commands](../reference/agent-cli.md#3-commands) and
    [§9 Failure modes](../reference/agent-cli.md#9-failure-modes), updates
    [§7 How an agent finds the checker](../reference/agent-cli.md#7-how-an-agent-finds-the-checker)
    for the review payload's proactive sentence and `vantage-check init`, and
    updates [§10 Non-goals](../reference/agent-cli.md#10-non-goals) to reflect
    that explicit human-invoked `init --write` is opt-in while automatic writes
    remain forbidden.
  - **c3:** [`packages/vantage-check/README.md`](../../packages/vantage-check/README.md)
    adds `vantage-check init` to its top command snippet, and
    [`roadmap.md`](../../roadmap.md) updates the
    [`agent-bootstrap.md`](./agent-bootstrap.md) entry under
    `## Agent Onboarding` so it no longer says it needs a fresh design pass.
  - **c4:** [`agent-bootstrap.md`](./agent-bootstrap.md) marks the Decision
    Ledger rows for the subcommand decision, the `--write` target-path decision,
    [OQ-B1](./agent-bootstrap.md#decision-ledger),
    [OQ-B2](./agent-bootstrap.md#decision-ledger),
    [OQ-B3](./agent-bootstrap.md#decision-ledger), and
    [OQ-B5](./agent-bootstrap.md#decision-ledger) as built (`✅`), updates its
    **Status** line for retirement and removes `next:`, and both
    [`agent-bootstrap.md`](./agent-bootstrap.md) and this plan are stamped
    `stage: GRADUATED`.

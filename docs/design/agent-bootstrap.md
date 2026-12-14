---
title: "Bootstrapping an agent: the one channel we get"
status: in-review
stage: DESIGN
date: 2026-12-14
next: "Rule OQ-B1, OQ-B2, OQ-B3, and OQ-B5 — the generator surface and payload line wait on them"
tags: [agents, cli, onboarding, review, packaging]
summary: "Vantage cannot initiate contact with an agent. The review payload is not a late channel — it is the first channel, and today it spends its one shot on a fix for the document already written. It should also install the conventions where the next document will see them."
design-audit:
  content-sha256: "0c364c13bee5d8878abd60353272b2c633a2c84ae1267baa8c39b1cabd9b6419"
  open-oqs:
    - OQ-B1
    - OQ-B2
    - OQ-B3
    - OQ-B5
---

# The first thing we ever say to an agent, and how to make it stick

**Status:** 2026-12-14. Nothing built beyond the dogfood pointer in
[`AGENTS.md`](../../AGENTS.md) and the shipped `vantage-check` PyPI distribution
([§5.1](#51-where-the-packaging-stands)). Claims against the tree verified at
`984d89c6`. Extends [`agent-cli.md`](../reference/agent-cli.md), whose
[**P1**–**P3**](../reference/agent-cli.md#11-principles) hold unchanged here.

> **In short.** The review payload is not a late reminder — it is first contact
> between Vantage and an agent, so it should carry both a fixative check for the
> document in hand and a proactive instruction that persists the conventions for
> every document after it, backed by a subcommand of the `vantage-check` binary
> we already ship.

**Why it matters.** Today first contact fixes document #1 and evaporates with
the context window; document #2 starts cold unless a human manually configures
the agent.

**The shape.** One new subcommand on `vantage-check` emitting a thin pointer
(never a copy of the guide), paired with one proactive instruction appended to
the review payload builder (`respondingInstructions` in
[`useReviewStore.ts`](../../frontend/src/stores/useReviewStore.ts)).

**Start at [§2](#2-the-payload-is-first-contact-not-a-late-reminder)** — the
reframing everything else follows from.

**Needs your ruling:** [OQ-B1](#OQ-B1), [OQ-B2](#OQ-B2), [OQ-B3](#OQ-B3), [OQ-B5](#OQ-B5).

**Reads with:** [`agent-cli.md`](../reference/agent-cli.md) (the CLI this
extends and its **P1**–**P3**),
[`pypi-distribution.md`](../reference/pypi-distribution.md) (how `vantage-check`
ships on PyPI and how its wheel is built),
[`checker-version-skew.md`](../reference/checker-version-skew.md) (how `VANTAGE_VIEWER` rides
in the payload), [`review-state-architecture.md`](review-state-architecture.md)
(why the payload exists), and the user-facing
[`userguide/guides/vantage-check.md`](../../userguide/guides/vantage-check.md)
and
[`userguide/reference/style-guide.md`](../../userguide/reference/style-guide.md).

---

## 1. Verdict up front

Keep the review payload as the only channel. Make it carry two instructions
instead of one, and build the second one as a subcommand of the binary we
already ship.

Three principles join [`agent-cli.md`](../reference/agent-cli.md#11-principles)'s
**P1**–**P3**, numbered to continue that doc's sequence so either can cite
either:

- **P4. The payload is a bootstrap, not a reminder.** Vantage cannot call the
  agent (**P1**), so it never speaks first — a human does, by pasting. That
  first paste is the entire budget for everything we might ever want an agent to
  know. Size it as *"what we say if we only get to say it once,"* not as *"a
  note attached to this review."*
- **P5. Persist pointers, never copies.** Anything we help an agent write into
  its own configuration must **fetch** the style guide, not embed it. The
  checker's design recorded an out-of-tree copy of the guide that exists
  precisely because there was no way to fetch it
  ([`agent-cli.md` §3.2](../reference/agent-cli.md#32-style-guide) keeps the
  rule it led to); a generator that emitted the guide's text would be a copy
  *factory*, with our name on the drift.
- **P6. The payload is idempotent, not a handshake.** It says the same thing
  every turn, and never asks the document — or the agent — whether we have
  spoken before. The state that would answer lives in a context window Vantage
  cannot see and that dies without notice, so every stamp we could read answers
  a weaker question than the one we asked
  ([§3.1](#31-why-the-payload-never-asks-whether-the-agent-already-knows)).

## 2. The payload is first contact, not a late reminder

Here is the sequence that actually happens when someone adopts Vantage:

```mermaid
sequenceDiagram
    autonumber
    actor H as "Human"
    participant V as "Vantage (browser)"
    participant A as "Agent"
    participant FS as "Filesystem"

    A->>FS: "writes doc #1 (no conventions, no check)"
    H->>V: "installs Vantage, opens doc #1"
    H->>V: "reviews it, leaves comments"
    V-->>H: "payload on the clipboard"
    Note over H,A: "FIRST CONTACT — the only channel Vantage has"
    H->>A: "pastes the payload"
    A->>FS: "fixes doc #1"
    A->>FS: "writes doc #2 …"
```

Step 5 is the first moment any Vantage-authored text reaches the agent. Before
it there is no channel at all — not a late one, not a weak one, *none*. So the
honest reading of
[`agent-cli.md` §7](../reference/agent-cli.md#7-how-an-agent-finds-the-checker)'s
limitation is not "the pointer arrives too late." It is:

- **Document #1 is unreachable by anything.** No mechanism we could build
  reaches an agent that has never been handed a byte from Vantage. That is a
  permanent property of **P1**, not a gap to close (see [§6](#6-non-goals)).
- **Every document after #1 is reachable** — *if* first contact is spent well.

Today first contact is spent entirely on document #1. The payload's one pointer
(`respondingInstructions` and `checkCommand` in
[`useReviewStore.ts`](../../frontend/src/stores/useReviewStore.ts), shared by
document Copy and planning Copy answers) says: run
`uvx vantage-check <this file>` (prefixed with `VANTAGE_VIEWER=<release>` on
release builds) and fix what it reports. That is a good instruction about the
document already written, and it says nothing about the next one. The knowledge
arrives, gets used once, and evaporates with the context window.

> [!NOTE]
> This is not an argument for a *second* channel. It is an argument that the
> channel we have is more valuable than we treated it as — **P4**. The
> conclusion is a better payload, not more places to write.

## 3. Fixative and proactive

Two instructions, two scopes. The distinction is worth naming because it decides
what each one is allowed to cost.

| | **Fixative** | **Proactive** |
| :--- | :--- | :--- |
| Acts on | The document in hand | Every document the agent writes next |
| Exists today | Yes — `respondingInstructions` in [`useReviewStore.ts`](../../frontend/src/stores/useReviewStore.ts) | No |
| Command | `uvx vantage-check <file>` | A generator subcommand ([§5](#5-packaging-one-binary-one-distribution-more-subcommands)) |
| Lifetime | This turn | Until the agent's configuration changes |
| Needs | Nothing but the binary | Somewhere the agent will read later |
| Fails when | `uvx` is missing or exits `2` — degrade to delivering anyway | No writable config, or the agent has no persistence |
| Payload cost | Already paid (one paragraph) | Must justify itself within the prompt budget ([§7](#7-risks)) |

The asymmetry that matters: the fixative instruction needs no state anywhere,
which is why it was safe to ship as an unconditional line. The proactive one
necessarily *persists something*, and persistence is where
[`agent-cli.md` §10](../reference/agent-cli.md#10-non-goals)'s hard line lives —
Vantage writes nothing to anyone's `AGENTS.md`, `CLAUDE.md`, or `.gitignore` on
their behalf.

That line is narrower than it first reads, and the userguide already phrases it
precisely: *"Nothing writes to your `AGENTS.md`, `CLAUDE.md` or `.gitignore`
**on your behalf**"*
([`userguide/guides/vantage-check.md`](../../userguide/guides/vantage-check.md#vantage-check-style-guide)).
A generator someone explicitly invokes is not acting on their behalf — it is
them acting. What stays forbidden is the implicit write and the setup
precondition.

The unsettled part is who "someone" is when the invoker is an agent following
our payload. That is [OQ-B2](#OQ-B2), and it is the real decision in this
document.

### 3.1 Why the payload never asks whether the agent already knows

Now that a document can carry Vantage-only markup
([`inline-markup.md`](../reference/inline-markup.md)), there is an obvious
economy available: send the proactive half only when it is *new*. Have a
bootstrapped agent stamp something — a `vantage:` schema version, a token — and
have the payload builder omit the block when it sees the stamp. That is a trap
for a reason that has nothing to do with the token's size.

**The state we would be probing for is unobservable in principle.** The question
is whether the context window about to read this paste already holds the
conventions. That state lives in a process on the far side of **P1**, and
[§2](#2-the-payload-is-first-contact-not-a-late-reminder) already says what
becomes of it: the knowledge evaporates with the context window — silently, and
without touching the filesystem. So every signal we could actually read answers
a different, weaker question:

| Signal | The question it really answers | Footprint |
| :--- | :--- | :--- |
| A schema version or token in the document | "Did an informed writer touch this file, once?" | New markup in the artifact, forever |
| The repo's own `AGENTS.md` already names the checker | "Is this repository set up?" — the closest true proxy, and it needs no markup at all | None |
| A prior agent delivery in review state (`CommentReaction.Actor` in [`models.go`](../../internal/model/models.go)) | "Has an agent ever read *a* payload here?" | None — already recorded on disk |

None of them answers *now*, and they share their failure in the expensive
direction. A **false negative** — stamp present, reader cold — suppresses the
bootstrap for a fresh session, a different agent, or a human pasting into a
different tool, which is exactly the population bootstrapping exists for. It
fails silently, and it fails permanently, because nothing ever un-stamps a
document.

The cost side is worse than the saving is good, and this project has already
paid it once. A version or token in the document makes the document a **message
channel with memory** — something a reader consumes, dedupes, and remembers
having seen. That is precisely the protocol
[`inline-markup.md`](../reference/inline-markup.md) retired: a directive is
*"declarative and idempotent … nothing consumes it,"* unlike the retired
`<!-- changelog -->` protocol, which *"had to dedupe and remember what it had
already seen."* Its **D3** then forbids the narrower form by name — *"no version
negotiation, no minimum-version key"* — and by **D1** a frontmatter stamp is the
one thing in that family GitHub does not hide: it prints `vantage` as a table
row.

Which makes the two footprints the reverse of how they feel. A repeated
instruction costs prompt tokens no human ever reads (**R2** — real, and bounded
by [OQ-B5](#OQ-B5)). A stamp costs bytes in the artifact that every human reads
— in the diff, in `git blame`, on GitHub — in order to save those tokens.

**Designer decision (2026-09-01, [OQ-B6](#decision-ledger); owner may overturn):
no version, no token, no conditionality — P6.** What idempotence buys is not
elegance but debuggability: an unconditional payload is a pure function of the
document and the build, so the builder is readable and every agent briefed by
one viewer demonstrably saw the same text. The build's part is the viewer's own
release, which a release viewer puts in front of the checker command as
`VANTAGE_VIEWER=<its release>`
([`checker-version-skew.md` §5](../reference/checker-version-skew.md#5-the-viewers-version-in-the-review-payload)):
a constant of the build, which probes no state of the document or the agent. A
conditional payload has variants, and *"why didn't it get the line?"* becomes
unanswerable after the fact, because the state that decided it is already gone.

> [!NOTE]
> **There is one legitimate version here, and this is not it.** If the generator
> ([§5](#5-packaging-one-binary-one-distribution-more-subcommands)) ever emits
> an artifact a later run must recognize — a stale `AGENTS.md` stanza to replace
> — that version belongs *in the generated artifact*, inside the user's own
> configuration, and is read by the generator. Never in the reviewed document,
> and never read by the payload. **P5** makes even that close to moot: a
> two-line pointer has nothing to go stale.

## 4. What "proactive" persists

Two artifact shapes, one invariant.

| Shape | Reach | Trigger surface |
| :--- | :--- | :--- |
| An `AGENTS.md` stanza | The portable convention; read by most agents, and plain text besides | Always in context |
| A `SKILL.md` (frontmatter `name` + `description`, body below) | Agents that do progressive disclosure — the description sits in context cheaply, the body loads on demand | The `description` string, so it must name *Markdown documents viewed in Vantage* or it never fires |

These are complements, not competitors: the first is the lowest common
denominator and the second is richer where supported. Which formats ship is
[OQ-B3](#OQ-B3).

**The invariant is P5: the body is a pointer, roughly two lines.** Before
writing, run `uvx vantage-check style-guide`; before delivering, run
`uvx vantage-check <file>`. Not the guide's ~230 lines (233 lines from
`STYLE_GUIDE` in [`styleGuide.ts`](../../packages/vantage-md/src/styleGuide.ts),
measured 2026-12-14 with `uvx vantage-check style-guide | wc -l`, now covering
planning keys, roadmaps, `question` directives, `vantage-check index`, and
recording rulings before downstream work).

Thin wins on the property that actually matters here. An embedded copy is
correct on the day it is generated and silently wrong after the next edit to
[`styleGuide.ts`](../../packages/vantage-md/src/styleGuide.ts), with nothing to
notice the drift — which is exactly the failure the checker's design documented
in the wild ([`agent-cli.md` §3.2](../reference/agent-cli.md#32-style-guide)). A
pointer is correct forever and needs no regeneration, and it automatically picks
up planning workflows and new rules without growing past two lines. It costs one
command invocation at writing time, and it inherits the fixative line's existing
fallback: if the command is not available or exits `2`, carry on and leave
`.vantage.toml` untouched.

> [!WARNING]
> **Do not "improve" the generated artifact by inlining the style guide to save
> the agent a command.** That trade buys one tool call and sells the single
> source of truth that
> [`userguide/reference/style-guide.md`](../../userguide/reference/style-guide.md)
> exists to promise.

### 4.1 Generator contract and edge cases

The generator separates a **pure template builder** (format name → snippet text)
from the **effectful CLI shell** (writing to stdout, or writing to disk only
when `--write` is ruled in by [OQ-B2](#OQ-B2)).

- **Default mode (stdout only).** Prints the generated snippet to stdout and
  exits `0`. Reads nothing from disk, writes nothing to disk, and needs no
  network or running server.
- **Format default and degenerate inputs.** When multiple formats ship
  ([OQ-B3](#OQ-B3)), omitting `--format` defaults to `agents-md` so a bare
  invocation always emits the portable stanza. An unknown `--format` value, an
  unknown flag, or any unexpected positional argument exits `2` (`EXIT_USAGE`)
  with a usage error on stderr and nothing on stdout — matching `style-guide` in
  `parseArgs` ([`cli.ts`](../../packages/vantage-check/src/cli.ts)). `-h` /
  `--help` prints usage and exits `0`.
- **Version pinning.** The generated pointer names bare `uvx vantage-check`
  (latest release). Repositories whose readers pin an older viewer release edit
  the pointer to `uvx vantage-check@<version>` themselves, matching
  [`userguide/guides/vantage-check.md`](../../userguide/guides/vantage-check.md#which-release-it-writes-for).
- **Write mode (only if [OQ-B2](#OQ-B2) rules for `--write`).** Only an explicit
  `--write` invocation may touch the filesystem (one-writer rule). If the target
  file already contains the Vantage pointer stanza, refuse with exit `2` rather
  than duplicating it. If the target file exists without the stanza, append it
  after a blank line; if missing, create it (creating parent directories only
  when writing `SKILL.md`). Write via a temporary file and atomic rename so an
  I/O or permission error exits non-zero and leaves no half-written file.
- **Forbidden behavior.** Never embed the style guide body (**P5**); never write
  to disk without an explicit write flag; never probe document or agent state to
  conditionally omit the proactive line (**P6**).
- **What done looks like.** Running the subcommand prints the requested pointer
  snippet and exits `0`; any generated `SKILL.md` itself passes `vantage-check`;
  invalid flags or extra arguments exit `2` with empty stdout; the review
  payload built by `respondingInstructions` in
  [`useReviewStore.ts`](../../frontend/src/stores/useReviewStore.ts) includes
  the proactive instruction unconditionally for both single-document Copy and
  multi-document Copy answers.

## 5. Packaging: one binary, one distribution, more subcommands

The question raised was whether this needs another PyPI package, or whether it
should be another entrypoint on `vantage-check`. Neither. It is a subcommand.

### 5.1 Where the packaging stands

Verified against the tree 2026-12-14;
[`pypi-distribution.md`](../reference/pypi-distribution.md) owns the release and
wheel architecture in full.

- **`vantage-check` is published on PyPI** as its own distribution since
  `v0.5.4` (2026-09-01), with trusted publishing bound to
  [`publish.yml`](../../.github/workflows/publish.yml)
  ([`pypi-distribution.md` §7](../reference/pypi-distribution.md#7-two-pypi-projects-at-one-version)).
- **`vantage-md` carries the Go server wheel** (its retired Python `0.4.1` and
  `0.4.2` releases are yanked), and every `v<semver>` tag publishes both PyPI
  projects at one version.
- **`uvx vantage-check` resolves today.** The distribution prerequisite this
  design originally waited on is shipped; adding the generator needs no new PyPI
  project, no new trusted-publisher registration, and no release-matrix changes.

### 5.2 How `uvx` actually selects what to run

There is no `--entry` flag; the mechanics are:

| Form | What it does |
| :--- | :--- |
| `uvx vantage-check` | Installs distribution `vantage-check`, runs the executable of the same name |
| `uvx vantage-check style-guide` | Same executable, with `style-guide` as **argv** — a subcommand |
| `uvx --from <dist> <exe>` | Installs one distribution, runs a **differently named executable** from it |
| `uvx <dist>@<version>` | Pins the version |

Row 2 is the one already in production: `style-guide` and `index` are not
separate entrypoints, they are branches in `parseArgs`
([`cli.ts`](../../packages/vantage-check/src/cli.ts)). Row 3 is the "another
entrypoint" option, and it carries unnecessary cost here.

### 5.3 Why a second entrypoint is expensive and a subcommand is free

[`build-wheel.py`](../../scripts/build-wheel.py) is deliberately zero-dependency
— no `setuptools`, no `hatchling`, no build backend — and installs the compiled
binary directly into `<pkg>-<ver>.data/scripts/`. Its `--alias` handling in
`main()` ([`build-wheel.py`](../../scripts/build-wheel.py)) generates a tiny
Python console-script launcher (`_alias.py`) solely to `os.execv` the single
binary under its own name (`[target, *sys.argv[1:]]`), which is how
`uvx vantage-md` aliases `vantage`. It does not dispatch a distinct command.

Giving the generator its own entrypoint therefore means either duplicating the
~92 MB binary per wheel across four platform wheels, or adding command-dispatch
logic to `_alias.py` — all to force callers onto the uglier
`uvx --from vantage-check <exe>` invocation, and against
[`pypi-distribution.md` P3](../reference/pypi-distribution.md#11-principles)
("One wheel, one executable").

| Option | Cost |
| :--- | :--- |
| **Second distribution** (`vantage-init` on PyPI) | A second PyPI registration and trusted-publisher config, a second release matrix, four more ~92 MB wheels, and a version-skew surface between two binaries that must agree about one style guide |
| **Second entrypoint**, same wheel | Clumsier `uvx --from` invocation plus either ~92 MB duplicated per wheel or custom dispatch logic in `_alias.py` |
| **Subcommand** | One branch in `parseArgs` ([`cli.ts`](../../packages/vantage-check/src/cli.ts)) and one file under `packages/vantage-check/src/commands/`. Ships automatically with every `vantage-check` release |

Folding this into the Go `vantage` binary is rejected for the reasons already
recorded as **R3** in
[`agent-cli.md`](../reference/agent-cli.md#why-its-this-way) — a second
implementation that drifts from the renderer invisibly.

**Designer decision (2026-08-31; owner may overturn): build the generator as a
subcommand of `vantage-check` ([Decision Ledger](#decision-ledger)).**

## 6. Non-goals

- **Not a second channel.** No auto-detection of `.claude/` or `AGENTS.md`, no
  write on `vantage serve` startup, no watcher that notices an agent. The
  payload stays the only channel — **P3**, unchanged.
- **Not solving document #1.** An agent that has never received a byte from
  Vantage is unreachable. Accepted permanently, not deferred.
- **Not a copy of the style guide anywhere.** **P5**.
- **Not a second binary, distribution, or entrypoint.**
  [§5](#5-packaging-one-binary-one-distribution-more-subcommands).
- **Not an unrequested write to anyone's repository.** What "requested" means
  when an agent is the invoker is [OQ-B2](#OQ-B2); that it must be requested is
  not open.
- **Not a handshake, a schema version, or any other conditionality.** The
  payload is the same text on every turn — **P6**,
  [§3.1](#31-why-the-payload-never-asks-whether-the-agent-already-knows).
- **Not a longer payload than it has to be.** Every line is prompt tokens on
  every review turn, forever.
- **Not a change to the inbox protocol.** The `reply` wrapper stays iceboxed
  where [`agent-cli.md`'s OQ-4](../reference/agent-cli.md#why-its-this-way) left
  it.

## 7. Risks

| Risk | Mitigation |
| :--- | :--- |
| **R2. Payload bloat** — tokens on every turn, and a long block gets skimmed rather than read | Bound the proactive instruction tightly ([OQ-B5](#OQ-B5)). Not by sending it conditionally: that trade is priced and rejected in [§3.1](#31-why-the-payload-never-asks-whether-the-agent-already-knows) |
| **R3. An agent writes to a repo nobody asked it to write to** — following our instructions, which makes it our doing | [OQ-B2](#OQ-B2). Default to printing to stdout, not writing |
| **R4. A persisted pointer outlives the tool's reach** — a skill that says "run `uvx …`" in a sandbox without `uvx` is a dead end on every future document, not just once | The generated text carries the same fallback the fixative line does: if it is not available or exits `2`, carry on |
| **R6. Two-mode confusion** — an agent runs the generator instead of the check, or treats the check as setup | Distinct verbs, concise framing, and the fixative paragraph keeps its current position and wording |

**What this deletes.** The premise that a document's quality depends on a review
round having already happened to it. And the last remaining reason for an
out-of-tree copy of the style guide: not just *"there is no way to fetch it"*
(which `style-guide` already answered) but *"there is no way to make fetching it
happen automatically next time."*

## 8. What I would build, in order

Two prerequisites are already in place: this repo's own
[`AGENTS.md`](../../AGENTS.md) points agents at `vantage-check style-guide` and
`vantage-check <file>` (`681f1fa8`, dogfooding **P5**), and `uvx vantage-check`
resolves on PyPI since `v0.5.4` ([§5.1](#51-where-the-packaging-stands)). The
remaining work, once the open questions below are ruled:

1. **The generator subcommand**, printing to stdout only, with format selection
   per [OQ-B1](#OQ-B1) and [OQ-B3](#OQ-B3).
2. **The payload's proactive instruction** in `respondingInstructions`
   ([`useReviewStore.ts`](../../frontend/src/stores/useReviewStore.ts)), sized
   per [OQ-B5](#OQ-B5) and obeying the read/write boundary from
   [OQ-B2](#OQ-B2).
3. **`--write` mode**, only if [OQ-B2](#OQ-B2) rules for it.

## 9. Alternatives considered

- **Leave the payload fixative-only.** Rejected. It spends first contact on one
  document and lets the knowledge evaporate with the context window, which is
  the [§2](#2-the-payload-is-first-contact-not-a-late-reminder) diagnosis.
- **A second PyPI distribution for the proactive half.** Rejected — two
  registrations, two release matrices, four more ~92 MB wheels, and a skew
  surface between binaries that share one style guide
  ([§5.3](#53-why-a-second-entrypoint-is-expensive-and-a-subcommand-is-free)).
- **A second entrypoint on one distribution.** Rejected. Forces `uvx --from` and
  either duplicates the ~92 MB binary or adds command dispatch to `_alias.py`
  ([§5.3](#53-why-a-second-entrypoint-is-expensive-and-a-subcommand-is-free)).
- **Hang it off the Go `vantage` binary.** Rejected on
  [`agent-cli.md`](../reference/agent-cli.md#why-its-this-way) **R3**.
- **Embed the style guide in the generated artifact.** Rejected on **P5**. This
  is the copy that already drifted once.
- **A schema version or handshake token the agent stamps into the document**, so
  the proactive half is sent only when it is new. Rejected in
  [§3.1](#31-why-the-payload-never-asks-whether-the-agent-already-knows): it
  probes a state Vantage cannot observe, and it rebuilds the
  document-as-message-channel protocol the directive contract retired.
- **Have Vantage detect and write agent config directly** — scan for `.claude/`
  or `AGENTS.md` on server start. Rejected:
  [`agent-cli.md` §10](../reference/agent-cli.md#10-non-goals), and it needs
  Vantage running to help an agent, against the spirit of **P1**.
- **An MCP server.** Rejected in
  [`agent-cli.md` §10](../reference/agent-cli.md#10-non-goals) and nothing here
  changes it.

## Decision Ledger

| ID | Ruling / Decision | Date | Settled in | Built |
| :--- | :--- | :--- | :--- | :--- |
| — | Designer decision (owner may overturn): build the generator as a subcommand of `vantage-check`, not a second PyPI distribution or a second entrypoint | 2026-08-31 | [§5.3](#53-why-a-second-entrypoint-is-expensive-and-a-subcommand-is-free) | — |
| OQ-B4 | Settled by release `v0.5.4` (recorded by designer; owner may overturn): register and publish the CLI on PyPI under `vantage-check` (see [`pypi-distribution.md` §7](../reference/pypi-distribution.md#7-two-pypi-projects-at-one-version)) | 2026-09-01 | [§5.1](#51-where-the-packaging-stands) | ✅ |
| OQ-B6 | Designer decision (owner may overturn): no schema version, token, or conditionality in the payload — the state it would probe is unobservable, and [`inline-markup.md`](../reference/inline-markup.md) **D3** forbids version negotiation | 2026-09-01 | [§3.1](#31-why-the-payload-never-asks-whether-the-agent-already-knows), **P6** | ✅ |
| — | Designer decision from [OQ-VS1](../reference/checker-version-skew.md#why-its-this-way) B (owner may overturn): [OQ-B6](#decision-ledger) amended so the payload is a pure function of the document *and the build*, with a release viewer's own release riding in front of the checker command as `VANTAGE_VIEWER` ([`checker-version-skew.md` §5](../reference/checker-version-skew.md#5-the-viewers-version-in-the-review-payload)) | 2026-10-01 | [§3.1](#31-why-the-payload-never-asks-whether-the-agent-already-knows), **P6** | ✅ |
| OQ-B7 | Designer decision from [OQ-P2](../reference/pypi-distribution.md#why-its-this-way) (owner may overturn): separate PyPI distributions for server (`vantage-md`) and CLI (`vantage-check`), moved to and settled in [`pypi-distribution.md` §7](../reference/pypi-distribution.md#7-two-pypi-projects-at-one-version) | 2026-09-01 | [§5.1](#51-where-the-packaging-stands) | ✅ |

## Open Questions

Settled questions move to the [Decision Ledger](#decision-ledger) above.

1. 💬 **OQ-B1: What command should print the agent setup snippet?**

   A developer finishes their first Vantage review and wants a snippet for their
   agent's config so future docs follow Vantage's rules automatically. Today
   `vantage-check` has `check`, `style-guide`, and `index`, with no setup
   command. The name we pick will be frozen into every review payload.

   - **A — `vantage-check init` (with `--format agents-md|skill`).** Reads as
     setup rather than another check, and keeps `style-guide` meaning one thing.
   - **B — `vantage-check style-guide --format agents-md|skill`.** Adds no
     top-level command, but overloads a command that currently prints the full
     guide.
   - **C — `vantage-check install-guide`.** Explicit about its purpose, but
     longer to type and read in the payload.

   <!-- vantage: question id=OQ-B1 leaning="A (`vantage-check init`) — reads as setup rather than another check, and keeps `style-guide` meaning one thing." -->

   _Leaning:_ A (`vantage-check init`) — reads as setup rather than another
   check, and keeps `style-guide` meaning one thing.

   **Answer:**

   > _(empty — fill in when decided)_

2. 💬 **OQ-B2: Should the review payload ask the agent to write agent config, or stay read-only?**

   A reviewer copies comments from Vantage and pastes them into their coding
   agent to fix one Markdown file. Today the pasted text only asks the agent to
   check that file before delivering. Adding a setup instruction
   ([§3](#3-fixative-and-proactive)) forces a choice on whether a pasted review
   comment authorizes editing repository config.

   - **A — Read-only in the payload; `--write` is human-invoked only.** The
     payload mentions the setup command without asking the agent to edit
     `AGENTS.md`. Prevents surprise repo edits, but requires the human to opt
     in.
   - **B — Ask the agent to persist the pointer.** The payload instructs the
     agent to append the snippet on first contact. Makes setup automatic, but
     modifies repository files from a pasted review comment.

   <!-- vantage: question id=OQ-B2 leaning="A (Read-only in the payload; `--write` is human-invoked only) — a pasted review comment is thin consent for editing repository config, and surprise writes get tools uninstalled." -->

   _Leaning:_ A (Read-only in the payload; `--write` is human-invoked only) — a
   pasted review comment is thin consent for editing repository config, and
   surprise writes get tools uninstalled.

   **Answer:**

   > _(empty — fill in when decided)_

3. 💬 **OQ-B3: Which formats should the generator emit?**

   Two teams adopt Vantage: one keeps project rules in a plain `AGENTS.md`
   loaded every session, and the other uses a `SKILL.md` whose short description
   triggers on demand when writing Markdown. Today neither has a generated
   snippet. Supporting more formats widens reach but adds templates to maintain.

   - **A — Both `AGENTS.md` stanza and `SKILL.md`, and stop there.** Covers the
     portable always-in-context file and progressive disclosure with two tiny
     templates.
   - **B — `AGENTS.md` stanza only.** Minimal surface, but leaves skill-based
     agents with no progressive-disclosure template.
   - **C — `SKILL.md` only.** Fits skill-capable agents, but misses plain
     `AGENTS.md` workflows.

   <!-- vantage: question id=OQ-B3 leaning="A (Both `AGENTS.md` stanza and `SKILL.md`, and stop there) — covers the portable case and progressive disclosure without taking on tool-specific formats." -->

   _Leaning:_ A (Both `AGENTS.md` stanza and `SKILL.md`, and stop there) —
   covers the portable case and progressive disclosure without taking on
   tool-specific formats.

   **Answer:**

   > _(empty — fill in when decided)_

4. 💬 🤷 **OQ-B5: How much space in the review payload should the setup instruction take?**

   Every time a reviewer clicks Copy in Vantage, the clipboard carries the
   delivery instructions and the pre-delivery check paragraph. Adding a setup
   instruction means every future review turn carries those extra tokens, even
   in repositories already configured.

   - **A — One sentence.** Appends a single sentence naming the setup command
     after the check paragraph. Keeps token cost minimal, at the risk of being
     skimmed.
   - **B — A short block with per-format commands.** Spells out the exact
     command for each format in a short fenced block. Easier to act on
     immediately, but adds several lines to every review payload forever.

   <!-- vantage: question id=OQ-B5 leaning="A (One sentence) — the check paragraph is already the longest non-protocol block in the payload, and extra lines compound on every turn." -->

   _Leaning:_ A (One sentence) — the check paragraph is already the longest
   non-protocol block in the payload, and extra lines compound on every turn.

   **Answer:**

   > _(empty — fill in when decided)_

---
title: "An agent reply is not a recorded decision"
status: in-review
stage: DESIGN
next: "Rule OQ-AP1 — choose the product safeguard beyond document-first instructions"
design-audit:
  content-sha256: "2f2ba1ccc26dbcb703c2c00f9e5ccc424754d4ffa3598cc262ff59df71bd44e8"
  open-oqs:
    - OQ-AP1
---

# An agent reply is not a recorded decision

**Status:** 2026-12-12. Shared authoring instructions (`618f86ed`) and the
scanner-proved ownership and ledger-evidence layer
([`planning-ownership.md`](../reference/planning-ownership.md)) are built; the
reply-outcome safeguard below remains a proposal awaiting [OQ-AP1](#OQ-AP1).

> **In short.** Record a user's ruling before working through its consequences.
> Vantage should distinguish an agent asking for another ruling from an agent
> that has replied without updating the authoritative document.

**Why it matters.** A long agent workflow leaves answered questions visibly open,
then an acknowledgment can make those questions appear to need the user again.

**Cost.** Authoring instructions and scanner-proved ledger evidence are already
built; the remaining safeguard adds one optional reply outcome to the inbox and
review store, plus planning-page states that combine that outcome with the live
scan.

**Start at:** [The proposed safeguard](#3-the-proposed-safeguard).

**Needs your ruling:** [OQ-AP1](#OQ-AP1).

**Reads with:** [Planning ownership, sessions and updates](../reference/planning-ownership.md)
(built question binding, `ledgerIds`, `reply_coverage`, and coherent readings),
[Planning documents](../../userguide/guides/planning.md) (the user experience),
and [the review inbox](../../userguide/guides/review-inbox.md) (the delivery
protocol).

---

## 1. The failure and the boundary

A user answers design questions. The coordinator launches a design writer,
implementation repairs, and independent reviews. It promises to update the
served documents and deliver comment responses once that wave finishes.

The work may be progressing, but the planning interface cannot see the decision:
its authoritative state lives in saved Markdown, not the writer's brief, a todo
list, or the coordinator's chat. Updating another worktree is also invisible to
the checkout being served.

There are two different facts:

- **Decision recorded:** the design says what the user decided, and its question
  is no longer open. This is document authoring, not proof of implementation.
- **Consequences completed:** the decision's downstream design, code, tests,
  and review are finished. This can happen much later.

These phrases describe ordinary workflow facts, not new stage words. Existing
`status`, `stage`, `next`, and `depends-on` remain the document's planning fields.
Vantage must not write a ruling into Markdown on the user's behalf: a comment
may be a clarification request or a partial answer, and the agent must interpret
it in context.

## 2. What exists today

A pending comment bound to a question makes the planning page show *Answered —
waiting on the agent* (or *Leaning taken*), derived from review state while the
standalone checker reads only documents. Once the agent replies, the
pending-comment exception ends: if the question remains open in Markdown, it
needs the user again. See
[how a comment becomes an answer](../../userguide/guides/planning.md#a-comment-on-a-question-is-your-answer),
[the planning answer predicates](../../frontend/src/lib/planningAnswers.ts), and
[the ownership map](../../frontend/src/lib/questionOwnership.ts).

Three pieces of the surrounding foundation are already built
([`planning-ownership.md`](../reference/planning-ownership.md)):

- **Shared authoring instructions** (`618f86ed`,
  [the canonical guide](../../packages/vantage-md/src/styleGuide.ts)) reach
  document Copy, single-comment Copy, planning Copy answers, the in-app guide,
  and `vantage-check style-guide`. They instruct agents to save a coherent
  ruling in the served checkout before downstream work, covering compaction,
  repaired links, preserved dependency IDs, partial answers, honest metadata,
  and one-writer conflicts. Instructions alone cannot enforce an external
  agent's ordering or prove the prose is correct.
- **Scanner-proved ownership and ledger evidence**
  ([`evidence.ts`](../../packages/vantage-md/src/planning/evidence.ts),
  [`planning-ownership.md`](../reference/planning-ownership.md)
  [§3](../reference/planning-ownership.md#3-the-scanner-bridge)–[§5](../reference/planning-ownership.md#5-lifecycle-labels)):
  root comments carry scanner-proved `question_id`, the shared planning scan
  extracts `ledgerIds` from tables under a `Decision Ledger` heading, and the
  page derives *Compacted*, *Id appears more than once*, *Id outside a
  directive*, and *Question removed from document* over coherent readings
  (`LastCoherent`).
- **Reply wording coverage** ([`inbox.go`](../../internal/review/inbox.go),
  [`commands.go`](../../internal/review/commands.go),
  [`review-state-architecture.md`](review-state-architecture.md#62-agent-responses-become-deliveries)):
  the inbox records agent responses, rounds, before/after text, and echoed
  `root_text_version`, from which the server derives `reply_coverage`
  (`current`, `other`, `unknown`). Coverage says *which wording* of the comment
  the reply addressed; it does not say whether the agent recorded the ruling,
  deferred it, or asked for clarification.

Because replies carry no outcome, an agent acknowledgment against an unchanged
open question still ends the pending state and puts that question back in
*Needs you*.

## 3. The proposed safeguard

**Recommendation (designer proposal, subject to [OQ-AP1](#OQ-AP1)): explicit
reply outcomes plus document evidence.** An ordinary reply is too ambiguous to
determine whether the human owes another answer.

For responses to planning questions, extend the inbox delivery and stored agent
reaction with one optional **outcome** field. The exact field name is the
implementer's choice; the meanings are not. Question identity continues to come
exclusively from the comment's scanner-proved `question_id`
([`planning-ownership.md` §1](../reference/planning-ownership.md#1-the-one-rule))
rather than a delivery-supplied ID that could drift from or bypass scanner
proof; a reply to an unbound comment is never credited to a question.

| Outcome | Meaning | What the planning page does |
| :--- | :--- | :--- |
| Recorded | The agent says it incorporated the ruling into the saved document | Check the current document evidence before treating the ruling as recorded |
| Clarification | The agent needs another human decision; the summary asks the narrower question | An open question needs the human again |
| Deferred | The agent has not incorporated the ruling; the summary states the obstacle | Keep the original answer as work owed by the agent, not a new human question |
| Absent | A legacy delivery or a response to ordinary prose | Preserve today's behavior; do not infer an outcome from summary text |

Partial rulings that leave a human decision use Clarification after recording
the settled part. An unanswered engineering investigation is not a new human
question: use Deferred and name the useful next agent action or real obstacle.

The review store owns reply outcomes and scanner-proved comment bindings. The
document owns whether the question is open, answered, or compacted. The planning
page combines those sources over a coherent reading; a reply must never
overwrite document state or fabricate a stage.

### 3.1 Document evidence

A Recorded claim on a bound comment is structurally supported only when the
current, coherent document scan contains either:

- the comment's `question_id` with an answered marker (`✅`); or
- that exact ID in `ledgerIds` (the first column of a table under a
  `Decision Ledger` heading, already extracted by the shared planning scan in
  [`evidence.ts`](../../packages/vantage-md/src/planning/evidence.ts)), with no
  still-open (`💬`) or blocked (`🔒`) directive of that ID.

An ID occurring in unrelated prose, deleting the question without a ledger,
renaming it, setting the document's stage to `done`, or changing another section
is not evidence. Duplicate IDs (`ambiguous`), IDs outside a directive,
unreadable or unscanned documents (`unknown`), and unpaired readings never
produce a successful verification.

An answered marker is an intermediate state, not completed compaction. On the
planning page a ✅ question leaves *Needs you* and is listed as agent-owned
compaction under *Maintenance* instead, as
[`planning-index.md` §6.2](../reference/planning-index.md#62-sections-top-to-bottom)
says ([OQ-TD4](../reference/planning-index.md#why-its-this-way)); it is never another ruling owed by the user.
This proposal does not change the standalone index's inclusion of answered
questions or dependencies that already recognize retained decision IDs.

Reuse the existing shared scan evidence (`ledgerIds`, `directiveIds`, and
`ownershipMap`). The viewer must not introduce a second Markdown parser, shell
out per card, or give the standalone checker access to machine-local reviews.

Structural evidence is not semantic validation: the ruling could still be
misstated in the body. The page must say *Recorded in document*, not *Decision
verified correct* or *Implemented*.

### 3.2 When a reply and the document disagree

A Recorded claim on a bound comment whose question is still open or blocked
shows *Agent replied — document still open*. A Deferred reply shows *Waiting on
the agent* and its stated obstacle. An unknown scan shows *Document update not
checked*. None of these states counts as a new ruling owed by the user.

Reply outcomes compose with existing `reply_coverage`
([`planning-ownership.md` §6](../reference/planning-ownership.md#6-editing-sessions)):
`reply_coverage` reports whether the reply addressed the current comment wording,
while the outcome reports what the agent claimed to do with it. A Recorded
outcome whose coverage is `other` (the user edited the answer after the reply)
never settles the newer wording.

Keep these entries discoverable in their current question section. They remain
eligible for Copy answers, which includes the original answer and the latest
reply, explicitly asking the agent to finish recording it. Do not automatically
resend requests, start an agent, or infer a timeout. The user controls copying.

Once current document evidence supports compaction, the question leaves the
planning list through the normal document-derived update. Its review thread
remains available in the document's review history.

### 3.3 Ordering, follow-ups, and failure

Evaluate evidence when either the document's planning scan or its reviews change,
using the page's coherent reading (`LastCoherent`,
[`planning-ownership.md` §5](../reference/planning-ownership.md#5-lifecycle-labels)).
Review and document push messages can arrive in either order: disagreement is a
derived condition, not a permanent failure stamped into the response. A later
coherent scan clears it without redelivering the reply.

A newer reviewer edit or follow-up supersedes the earlier outcome, using the
existing round-aware review rules and `root_text_version` coverage. An old
Recorded response never settles a newer user request. Dismissal and deletion
(`deleted_ids`) remain explicit human actions; reopening returns the question to
the normal unanswered state unless another current answer exists.

Store outcomes atomically with reactions. Preserve nonce deduplication. Content
deduplication (`hasAgentAnswer` in [`commands.go`](../../internal/review/commands.go))
must include outcome, so correcting Deferred to Recorded is not discarded merely
because the summary text and round are unchanged. A retry of an identical
delivery remains a no-op. Unknown outcome values are logged and treated as
absent.

A batch is processed per response, not all-or-nothing: one unsupported Recorded
claim must not discard successful updates for another document. With no replies
or no planning questions, existing review behavior is unchanged.

### 3.4 Compatibility and scope

Old deliveries and stored reviews have no outcome; no migration assigns them
one. A newer viewer preserves their current interpretation. New clipboard
instructions include outcomes only when the serving version supports them;
old viewers continue their existing behavior. Verified against
[`inbox.go`](../../internal/review/inbox.go): `consumeInboxFile` decodes each
line with Go's `json.Unmarshal` without `DisallowUnknownFields`, so older
readers silently ignore unknown JSON fields (the same compatibility path already
used when `root_text_version` was added to `inboxLine`).

No new Markdown directive, frontmatter field, or stage word is needed. No server
rewrites a design document, no timer declares a decision settled, and no global
lock allows an agent to overwrite another writer. The product can expose a stale
record; it cannot stop an external agent from launching downstream work.

## 4. Alternatives and cost

| Approach | Added cost | What it cannot fix | Verdict |
| :--- | :--- | :--- | :--- |
| Shared instructions only | Already built (`618f86ed`); no stored-state change | An agent can still postpone or ignore it | Built |
| Advisory notice after any reply to an open question | Derived UI check; no new delivery field | Cannot distinguish a valid clarification from a postponed edit | Smaller fallback, but ambiguous |
| Explicit outcomes plus document evidence | One optional `outcome` on inbox deliveries and stored reactions; outcome-aware content dedup; planning UI states and tests (`question_id` binding and `ledgerIds` scan evidence are already built) | Cannot prove the body faithfully records the ruling or force agent scheduling | Recommended follow-up |
| Automatically copy comments into Markdown | A new competing document writer and interpretation rules | Cannot safely distinguish questions, partial rulings, and decisions | Reject |
| Hold all work until a full rewrite passes review | No new schema, but latency remains the whole work wave | Recreates the reported experience | Reject |

The recommended design adds no polling and no network dependency to the checker.
Evidence is computed with each changed document scan, not separately for every
card. Bound its work by the planning scanner's existing file and candidate limits;
unknown evidence under those limits must stay visible as unknown.

## 5. Observable acceptance criteria

- A clear ruling becomes saved document state before downstream work starts;
  the smaller instruction change is testable as a payload contract, not as a
  guarantee about arbitrary agent behavior.
- A Recorded reply against unchanged open Markdown stays agent-owned and can be
  copied back without asking the user to decide again.
- A Clarification reply restores the remaining question to the human's queue.
- A Deferred reply displays its obstacle without hiding the question or claiming
  that the decision has been implemented.
- A recorded question compacts and leaves the list after a document update,
  irrespective of whether the review push or document push arrived first.
- A newer user follow-up remains pending despite an older Recorded delivery.
- A removed ID, duplicate ID, hidden document, unreadable document, or skipped
  scan never provides successful evidence.
- Legacy responses, non-question comments, dismissal, nonce retries, and
  independent responses within a batch preserve their stated behavior.

## Open Questions

1. 💬 **OQ-AP1: Should Vantage distinguish reply outcomes, or only warn about stale documents?**

   [The proposed safeguard](#3-the-proposed-safeguard) prevents a postponed
   document update from becoming another decision owed by the user. Scanner-proved
   `question_id` binding and `ledgerIds` evidence are already built
   ([`planning-ownership.md`](../reference/planning-ownership.md)), so the choice
   is specifically whether to add an optional reply outcome to the inbox and
   review contract.

   - **A — Advisory notice only.** Smaller change with no new delivery field,
     but a notice cannot tell a valid clarification from an agent postponing an
     update.
   - **B — Explicit outcomes plus document evidence.** Distinguishes those
     cases and keeps unfinished recording agent-owned, at the cost of adding an
     optional `outcome` field to inbox deliveries and stored reactions.

   <!-- vantage: question id=OQ-AP1 leaning="B — explicit outcomes plus document evidence; a reply alone cannot distinguish clarification from postponed recording." -->

   _Leaning:_ B — explicit outcomes plus document evidence; a reply alone cannot
   distinguish clarification from postponed recording.

   **Answer:**

   > _(empty — fill in when decided)_

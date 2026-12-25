# Planning Documents

A repository's plans are spread across many files: design documents with open
questions, implementation plans, and a roadmap that says what comes next. The
usual way to keep them in step is to copy each fact by hand into every file
that mentions it: a document's status, its stage, how many of its questions are
still open. The copies go stale, and nothing notices.

Vantage reads those files as a set instead. Each fact is written once, in the
document it belongs to, and everywhere else a plain Markdown link is enough:
Vantage shows the fact's current value in a **badge** beside the link, lists
under each document what links to it, and gathers every question still waiting
on someone onto the **Questions** page. The **Overview** page gives a read-only
overview of every currently indexed planning document. Vantage never writes
into a document.

The terms this page defines (*planning document*, *stage role*, *routed* and
the rest) are Vantage's own, defined in the
[planning index reference](../../docs/reference/planning-index.md#2-terms).

---

## What Vantage reads

The **planning index** is Vantage's model of a repository's planning
documents. It is rebuilt from the files on every page load, in the background
and off the page's own thread, so scrolling and typing never wait for it. The
index itself is never stored, but to keep the rebuild cheap this browser keeps
what it found in each file, and fetches and scans a file again only once its
content has changed ([What this browser keeps](#what-this-browser-keeps)).

A document's first paint waits at most 150 ms after its content arrives, for
what is already on its way: its git facts for the header
([Git Integration](../features.md#last-commit-info)), and the planning index
when this browser already holds nearly all of it. Past that, the document
paints without them, and badges that arrive later appear only where they
cannot move what you are reading ([below](#badges-on-links)).

**Candidates.** Every `.md` file in the repository is a candidate unless one of
these rules it out:

- it sits in a hidden directory, or in a directory Vantage hides by default,
  such as `node_modules`, `dist` or a linked worktree
  ([Excluded Directories](../reference/configuration.md#excluded-directories));
- `.vantageignore` or your own ignore file matches it
  ([Ignore Files](../reference/configuration.md#ignore-files-and-live-reload));
- it is a symbolic link;
- the `[planning]` table in `.vantage.toml` excludes it
  ([Planning Documents](../reference/configuration.md#planning-documents)). By
  default that table excludes nothing.

**Planning documents.** A candidate is a **planning document** when its
frontmatter has a `status` or a `stage` key, or when it contains at least one
question directive: a `question` (the markup that declares a question, in any
state, and makes an open one answerable in one click; see
[Style Guide for Agents](../reference/style-guide.md)), or an `oq`, the
deprecated name it replaces. Every roadmap
([below](#the-roadmap)) is one too. Every other candidate is read, found to
be neither, and dropped. Only planning documents contribute to the index: their
header, their questions and their links.

**Opting a record out of Ready and compaction.** Vantage does not infer
whether a document is a design, task list, inventory or historical ruling from
its title or prose. A `ready` stage with no open questions makes an indexed
document eligible for Ready to build, whatever kind of document the author
intended. There is no document-kind classifier and no `planning: false` switch.

Add `planning-actions: none` to the frontmatter of a live record that should
not be offered as ready to build, as ready to graduate, or as a question to fold
into the ledger. It takes effect in three places only:

- the document is left out of **Ready to build**, **Ready to graduate** and
  **To fold into the ledger**, and the `compact` request skips its answered
  questions;
- its questions, their badges, its stage, the **Stage conflict** list and its
  dependencies, the routing of its questions and **Not on a roadmap** are
  unchanged, so an open question still shows and still waits for a roadmap;
- no filter brings it back into those three lists.

`planning-actions: all` is the default, and it is the same as leaving the key
out. Any other value, such as `maybe` or `true`, is read as `all`, and
`vantage-check` reports it as a warning (`planning/actions-value`). On a roadmap
the key does nothing, and `vantage-check` says so. On a stage with the `done`
role it has no effect, since nothing is offered from there anyway. A document
with only this key and no `stage`, `status` or question is still not a planning
document. The Work card's details say when the key is set.

Use the existing path-based opt-out in the repository's `.vantage.toml` when
those documents should not participate in planning at all. For example, merge
these patterns into the existing `[planning]` table rather than adding a second
one or discarding its other exclusions:

```toml
[planning]
exclude = ["docs/records/**", "docs/inventories/**", "docs/rulings/**"]
```

Choose the paths deliberately; do not exclude active tasks merely because they
are called tasks. Excluded documents lose planning badges and maintenance
entries, and dependencies outside the index do not make anything wait. For a
temporary view that keeps the underlying index intact, use the page's filter
or `vantage-check index --filter`
instead. Assign a `done` stage role only when that stage truthfully means
historical or reference material, not as a way to hide active work.

**Questions.** A question is a `question` or an `oq` directive, identified by
its document and its `id`. Its state comes from the emoji before its bold
title, checked against what the question's `blocked-on` names:

| Marker | State |
| :--- | :--- |
| 💬 | open |
| 💬 🤷 | open, and a matter of preference |
| 🔒 | blocked, while its `blocked-on` names something that still waits |
| ✅ | answered, and waiting to be compacted |
| none | open |

The marker is what the document claims; `blocked-on`, written on the `question`
directive as a comma-separated list (`blocked-on="docs/a.md, the 1.0 release"`),
is what decides. An entry that is a path, optionally with `#OQ-…`, resolves like
a document's `depends-on`: it waits while its question or document is still open.
Any other entry is an **external blocker name** — an outside event the index
shows and can never clear. A 🔒 with nothing live to wait on is not blocked at
all: it is an **unactioned** open question, one nobody has answered yet, and
`vantage-check` reports it (`planning/blocked-on-disagrees`), as it does a 💬
whose referent still waits.

A question written without a directive does not exist to the index, so a
question keeps its `question` directive in every state, and changing its state
changes its marker and nothing else. An open question with no leaning yet takes
the directive with no `leaning`. `oq` is the name `question` replaces: every
Vantage still reads it, and a viewer before 0.8 offers the button on every `oq`
it meets, so `vantage-check` reports an `oq` on a 🔒 or ✅ question as
`vantage/question-name` and any other as `vantage/oq-deprecated`. Outside a
list, write the directive above the question's title: below it, the directive
lands on the block after the title, which carries no marker, so the question
reads as open, and `vantage/question-name` says so.

A question stops counting when its directive is removed, and that is normally
when it is **compacted**: once a question is ruled, the design-document
convention Vantage's own documents follow deletes the question and keeps one
row for it, id included, in the document's **Decision Ledger**, a table of
its rulings. Under a heading named **Decision Ledger** or **Decision Log**, valid exact IDs in
that table's first column keep their `#OQ-…` row anchors without declaring new
questions or offering answer controls. Existing question links can survive
compaction; older viewers without row-anchor support still need ledger-heading
links. See [Ledger row anchors](../../docs/reference/linked-references.md#ledger-row-anchors)
for scope and collision handling.

A directive with no `id`, a malformed one, or an id used earlier in the same
document still makes a question, counted like any other; it simply has no id
that a `#OQ-…` link could name. A directive inside a raw HTML block is not a
question to the index, although the page's
[table of contents](../features.md#table-of-contents) lists it.

---

## The header: `stage`, `next` and `depends-on`

Three top-level frontmatter keys sit beside `status`. They are facts about the
document, so each is written once, here, and read from here by everything else.
A fourth, `planning-actions`, is optional and only removes a live record from
three action lists; [what it does and does not change](#what-vantage-reads)
explains it.

```yaml
---
title: "Bootstrapping an agent"
status: in-review
stage: DESIGN
next: "Rule OQ-B2 — the payload's install step waits on it"
depends-on:
  - pypi-distribution.md
---
```

| Key | Holds | Rules |
| :--- | :--- | :--- |
| `stage` | one word from the repository's own vocabulary | Shown as written, trimmed. Matched against `[planning.stages]` exactly, case included, so `Decided` is not `DECIDED`. When stages are declared, a word outside them is drawn in the warning tone, and `vantage-check` reports it. |
| `next` | the next step, as one line of plain text | A bare `OQ-…` id in it becomes a link to this document's question of that id ([below](#the-next-link)). |
| `depends-on` | what the document waits on: relative paths, each optionally ending in `#OQ-…` | Resolved like links. One path on its own counts as a one-entry list. A target that does not exist, lies outside the repository, or does not contain the id is reported by `vantage-check`. |
| `planning-actions` | `all` (the default) or `none` | `none` leaves the document out of Ready to build, Ready to graduate and the compaction offer only. Any other value is read as `all`, and `vantage-check` reports it as `planning/actions-value`. |

A value of the wrong shape, such as a `stage` that is a number or a list, or a
`next` that runs over several lines, is ignored. A header that does not parse
at all makes the whole file unreadable to the index, question directives
included.

**`stage:` is the only place Vantage reads a stage.** A repository that also
writes the word in a prose `**Status:**` line has a second copy that no tool
can read or check; keep the date and the reason there, and the word here.

**There is no `priority` key.** A priority only means something relative to
the others, so it belongs in an ordered list, a roadmap, rather than in
each document.

### Stage roles

A **stage role** says what a stage word means to Vantage. There are four, and a
repository maps its own words onto them in `[planning.stages]`
([Configuration](../reference/configuration.md#planning-documents)):

| Role | Means |
| :--- | :--- |
| `open` | still being decided |
| `ready` | decided, not built |
| `built` | built |
| `done` | not a live proposal: graduated, superseded, or reference material |

A document whose stage has the `done` role still gets its badge, its
[Referenced by](#referenced-by) line and its [file-tree badge](#in-the-file-tree),
but it appears in no section of the [planning page](#the-planning-page) or of
`vantage-check index`, its questions included, and a `depends-on` naming it
never makes anything wait. A document with no stage, or
in a repository that declares none, has no role, and every surface that needs
only questions and links still works for it.

---

## Badges on links

A link gets a badge when all of these hold:

1. it is a rendered Markdown link, not text inside code;
2. it points to a planning document in the same repository;
3. it points to *another* document, since a document's own table of contents
   already lists its questions;
4. the badge has something to show: for a document, a `status`, a `stage`, or
   at least one open or blocked question.

What the badge says depends on what the link names:

| The link names | The badge shows |
| :--- | :--- |
| a document | its status chip, its `stage`, then `💬 N` open and `🔒 M` blocked questions, e.g. `in-review · DESIGN · 💬 5`. Zero counts are left out, and a question counts as its `blocked-on` referent decides it |
| a heading, `x.md#some-heading` | the same as a link to the document |
| a question, `x.md#OQ-X`, whose directive is there | its state as its referent decides it: `💬 open`, `🔒 blocked` or `✅ answered`, so a 🔒 nothing live waits on says `💬 open` |
| an id whose directive is there, but is not a question: one above a table, say, or inside raw HTML | `⚠ not a question`. It was never compacted, so it is not ruled. `vantage-check` reports one above a table (`vantage/orphan`) |
| a question whose directive is gone, but whose id is still in the text | `✅ ruled`: compacting a question keeps its id in the Decision Ledger, so Vantage never has to read the ledger |
| a question whose id is nowhere in the document | `⚠ not found`. `vantage-check` reports the dead anchor too (`link/dead-section-anchor`) |

A badge is decoration, never content:

- **It sits after the link**, not inside it, and clicking it does nothing, in
  review mode included.
- **It is invisible to everything that reads the page's text.** Review comment
  anchors ignore it, so a badge whose count changes never moves a comment. It
  is also left out of the table of contents and of copied text.
- **It keeps up.** When a file changes, the badges on every open page follow
  without a reload. Answer a question, let the agent compact it, and the link
  to it turns to `✅ ruled`.
- **It never moves what you are reading.** When the index is ready as a
  document first paints, every badge is in that paint. When the index comes
  later, a badge is drawn only in the part of the document below the screen
  that you have not scrolled to yet, and a link you have already seen gets its
  badge the next time you open the document.
- **It prints as plain text**, and a screen reader reads it after the link as
  words: *in review, design, 5 open questions*.

Some places get no badges at all:

- **GitHub**, or any other renderer. A roadmap there reads as its links and
  their reasons, and each document's frontmatter table is one click away.
- **A static export** from [`vantage build`](static-sites.md), which has no
  server to read the files from. Its documents render exactly as they did
  before badges existed, with no Referenced by line and no file-tree badges
  either.
- **A link into another repository** in [daemon mode](daemon-mode.md). Each
  repository has an index of its own.

### The `next` link

A bare `OQ-…` id in a document's `next` is drawn as a link to that question,
in the frontmatter card at the top of the page, once the index is ready. Only
an id that one of *this* document's questions carries is linked. An id found
only in the text, such as a compacted one kept in the Decision Ledger, stays
plain, because its question has no anchor left to land on.

---

## Hover cards on Open Question links

Point at a link to an open question and a card opens beside it after a short
pause, about 300 ms. Focus the link from the keyboard and it opens at once. The
card shows what the link names:

- a question: its state (Open, Blocked or Answered), its title, its *Leaning*
  and its text;
- a row of the Decision Ledger: the row's fields, under a Ruled label;
- a mention of the ID outside a ledger: the document's status and stage, with a
  line saying the ID is only mentioned there.

Move the pointer onto the card to scroll it or select its text. It closes about
150 ms after the pointer leaves both the link and the card. It also has an
*Open in new tab* link. Escape, a click outside it, a click on the link, a
window resize, a page change or a scroll of the page closes it. Scrolling
inside the card does not.

A card reads the planning index the page already holds, so hovering sends no
request. A link to an ID the index does not hold gets no card, and a
[static export](static-sites.md) has no index, so it has no cards.

## In the file tree

A planning document's row in the sidebar shows a small badge after its name:

- **A dot** in the color of the document's status chip. In the default colors
  that is gray for `draft`, amber for `in-review`, green for `accepted` and red
  for `deprecated`. A document with a stage and no status gets a gray dot.
- **A hollow amber ring** instead, when the document's `stage` is not one of
  the words the repository declares ([Stage roles](#stage-roles)).
- **`💬 N`** when it has open questions. Blocked questions are not counted
  here.

Hover the badge, or the file name, for the words: *in review, design, 4 open
questions*. A stage that is not declared is spelled there exactly as the
document writes it, so a `design` that is not the declared `DESIGN` shows
which it is. A screen reader hears these words after the file name.

**The file name always comes first.** A badge only uses the room a name leaves
over, so a name is exactly as wide as it would be with no badge, and a long
name is cut short exactly where it always was. When the whole badge does not
fit in what is left, it is not drawn at all rather than cut in half; widen the
sidebar to see it, or hover the file name for its words. The dot that marks a file
with uncommitted changes stays at the end of the row, as it always has, and is
the smaller of the two, since the planning dot's amber and green are colors
that dot uses too.

Every other row, directories included, looks as it always did.

---

## The roadmap

A **roadmap** is a planning document whose links set an order. A repository can
have none, one or several, and which files they are is decided one of two ways:

- **Found by name,** with no `roadmap` key under `[planning]`, which is the
  default: every candidate named `roadmap.md`, in any directory, is a roadmap,
  so `roadmap.md` at the root and `docs/plans/roadmap.md` both are, with nothing
  to configure. The name is compared ignoring case, so `ROADMAP.md` is one too,
  but only among candidates, and the default `include`, `**/*.md`, does not
  match `ROADMAP.MD`. To hide a `roadmap.md`, rule it out as any file is ruled
  out: a hidden directory, `.vantageignore`, or `include` and `exclude`.
- **Listed:** `roadmap = "plans/roadmap.md"`, or a list such as
  `roadmap = ["roadmap.md", "docs/plans/roadmap.md"]`, names exactly the
  roadmaps, and finding by name is off. A listed file need not be named
  `roadmap.md`, and it is read even if `include` or `exclude` would rule it out.
  `roadmap = []` names none
  ([Planning Documents](../reference/configuration.md#planning-documents)).

A roadmap whose stage has the `done` role routes nothing: that is how an
archived roadmap stays in the tree without keeping its questions off *Not on a
roadmap*. With several roadmaps, the one nearest the repository root, in the
fewest folders and then by path, is the **default**, and the planning page
offers the others ([below](#several-roadmaps)).

What a roadmap holds is an **order**: a list of links, each with a one-clause
reason for its place. Everything the linked documents own is in their badges,
so a roadmap entry never copies a status, a count or a stage, and prose kept
beneath an entry holds only what has no other home, such as the condition that
would unblock it.

Its links, in document order, **route** questions. A routed question is one
some roadmap reaches:

- a link to a question, `x.md#OQ-X`, routes that question;
- a bare link to a document, with no `#`, routes every question in it, at that
  position, so linking a whole document under a heading is enough;
- a link to a heading, `x.md#some-heading`, routes nothing, although its badge
  is the document's. That is how a compacted question is cited, through
  `#decision-ledger`, without routing the document's other questions;
- a question reached twice keeps its first position;
- links to other files, to a document whose stage has the `done` role, and
  from a roadmap to itself route nothing;
- a link to another roadmap is an ordinary link: it routes the questions
  written in that roadmap, not the ones that roadmap routes.

An open question no roadmap routes is **not on a roadmap**: it needs a ruling,
and every list that says what to do next has missed it. The planning page lists
those under *Not on a roadmap*, and so does `vantage-check index`. A document
linked from a roadmap can still hold such a question, when the link names
another question or a heading.

---

## Referenced by

Below a planning document's frontmatter card, or at the top of a document
that has none, one line says whether a roadmap has the document and how many
planning documents link to it:

| The line | Means |
| :--- | :--- |
| *Referenced by 3 documents · on the roadmap under Building* | The roadmap [routes](#the-roadmap) this document or one of its questions. *Building* is the roadmap heading its first such link sits under |
| *Referenced by 3 documents · on the roadmap* | The same, when the roadmap's link sits above every heading |
| *Referenced by 3 documents · 2 open questions not on the roadmap* | The roadmap routes neither of two of its open questions: they need a ruling, and the roadmap has missed them. That part is in the warning tone |
| *Referenced by 3 documents · on the roadmap under Building · 1 open question not on the roadmap* | The roadmap routes one question and has missed another |
| *2 open questions not on the roadmap* | Open questions no roadmap routes, in a document nothing links to. The line is then the only place the document shows them, and there is nothing to open |
| *Referenced by 3 documents* | Other documents link here, and the roadmap has nothing to add |
| *Referenced by 3 documents · on plans/roadmap.md under Building and 1 other roadmap* | With several roadmaps that route: the first, nearest the root, that routes this document or one of its questions, named by as much of its path as tells it from the other roadmaps that route, and how many more route it |
| *Referenced by 3 documents · 2 open questions not on any roadmap* | With several roadmaps that route: two of its open questions are routed by none of them |
| *Referenced by 3 documents · on the roadmap under Building · its questions on the Questions page* | The document holds a question, in any state, and its stage has no `done` role. The last part is a link to Questions [filtered](#filtering-the-page) to this document |
| *its questions on the Questions page* | The same, for a document nothing links to and nothing it holds is off the roadmap: the line is only the link |

The line reads the same in every browser: it never depends on the roadmap the
planning page shows. The count is of documents, not links, and a roadmap is one
of them when it links here. A document's links to itself do not count. When
nothing links to a document and it holds no question, or its stage has the
`done` role, there is no line. When no roadmap routes, the line names no
roadmap and no question off one, and for a document whose stage has the `done`
role it gives the count alone. With one roadmap that routes, it is *the
roadmap*, however many others are retired by a `done` stage or cannot be read.

**Its questions on the Questions page** opens Questions with its
[Filter box](#filtering-the-page) holding this document's path from the root,
as `path:/docs/design/search.md`, or `path:/notes.md` for a file at the root.
That filter keeps everything the page lists for the document: its open questions,
its 🔒 and ✅ ones, and its own rows, such as *Ready to build*. It is a link of
its own after the part you click to see who links here, so Ctrl-click or a
middle click opens it in a new tab, and it prints as text. Where the line is
cut off at its end, the words before the link give way, never the link. On a
narrow screen, when the line had no room kept for it, the link takes a line of
its own. A static export has no planning page, so its documents have no link.

Click the line, or press Enter or Space on it, to see who links here: one row
per document, the roadmaps that route first, nearest the root first, then the
rest by path. A row is the document's file
name, with its full path on hover, then the headings its links sit under. Each
heading links to the first line under it that links here. Two documents with
the same file name each show as much of their folder as tells them apart, such
as *brainstorm/x.md* and *design/x.md*, and names that differ only in capitals,
such as `roadmap.md` and `ROADMAP.md`, count as the same name. With several
roadmaps that route, a roadmap's row names it exactly as the line does, so
`docs/roadmap.md` is never shortened to a `roadmap.md` that would read as the
root's. A row shows four headings, then *+M more* for the rest.

The list is closed whenever you open a document, and nothing remembers that
you opened it. It prints only when it is open, and then with
every heading; the line always prints.

When a document opens before the index is ready, the line's room is kept for
it in the first paint, so the line fills in later without pushing the document
down, and stays blank if it turns out to have nothing to say. The room is kept
when the document's own `status` or `stage` key, or a question directive in it,
already shows it is a planning document. A roadmap with neither shows its line
the next time it is opened.

---

## The planning page

The planning page gathers, for one repository, every question that is waiting
on someone and every document whose stage calls for a next step. Press **`g p`**
while viewing a document or a folder to open it, or click **Questions** in the
sidebar or shared header. The stable URL and filter remain the planning contract
described below. It is built from the index every time and stores nothing of its
own: no snooze, no assignment, no read state, no remembered filter. It is a
to-do list: what needs you first, as cards, and everything else folded into
counts until you open it. What changes while it is open is marked and counted,
and laid out when you press **Refresh** ([below](#late-changes-and-refresh)).
Its **Filter** box, at the top, narrows
it to one piece of work as you type ([below](#filtering-the-page)).

It sits in the app as a document does: the sidebar is beside it, with its file
tree, bookmarks and recent files (**`b`** puts it away and brings it back), and
the header carries the sidebar button, the
[contents column](#the-contents-column) and
[full width](../features.md#full-width) toggles, **Expand all**
([below](#a-questions-card)), the [updates](#late-changes-and-refresh) waiting
for **Refresh**, [Review answers](#review-answers),
[Copy answers](#copy-answers) and
[Copy answers + maintenance](#copy-answers--maintenance). The visible
**Overview** / **Questions** selector names the active page and links to the
other; its full heading remains accessible without repeating the selected
label. A repository breadcrumb appears in multi-repository mode, while the
single-repository `root` crumb is omitted to leave room for the controls. The
header stays in view however far you scroll. The contents and full-width toggles
are the document viewer's own: turned on for one, they are on for the other. The keys
that act on the page work here too (`t`, `r`, `Shift+P`, `?`, `j`, `k`), and
those that act on a document, such as `d` for its diff, do nothing, so the
shortcuts help (`?`) leaves them out. One key is the planning page's own: `/`
puts the focus in the Filter box. Going between a document and this page
leaves the sidebar exactly as it was, its tree scrolled where you left it. The
page scrolls with PageDown, Space and the arrow keys as soon as it opens. The
cards keep a reading width; **Use full width** widens them to the window.

Its address is `/.vantage/planning`, or `/.vantage/planning/<repo>` in
[daemon mode](daemon-mode.md). A document's own address is its path, `/<path>`
or `/<repo>/<path>`, so a page at `/planning` would hide every document under a
top-level `planning/` directory, and a whole repository named `planning`.
Vantage never serves a `.vantage` path as a document, so this address hides
nothing. In daemon mode, an agent's [filtered](#filtering-the-page) link names
no repository, and opens the one it was made in all the same
([Filtered links](#filtered-links)). Otherwise the address with no repository,
or with one Vantage does not serve, lists each repository's planning page, with
the rest of the address kept, so a filtered link is one click from the page it
was made for.

> [!NOTE]
> **The history and recent-files pages do hide something.** They are older, and
> `/history/…` and `/recent/…` are theirs, so a document in a top-level
> directory named `history` or `recent` cannot be opened in the viewer:
> `/recent/notes.md` is the recent-files page, and `/history/notes.md` is the
> commit history of a root-level `notes.md`. In daemon mode the same goes for a
> whole repository named `history` or `recent`.

**What appears when.** The page's header and its Filter box appear as soon as
you press `g p`; there is no line of section names under them. *Needs you*'s cards follow
together, in one step, once their text, their documents' comments and their
Mermaid diagrams are all in hand, so nothing on the page moves as they arrive. A spinner shows only if that takes longer than
150 ms. Opened while the index is still being read, the page says *Reading
planning documents…* where the sections will be, then
*Scanning planning documents: 412 of 1,000*, and the sections replace it when
the index is ready. A rescan of an index already shown keeps the page
as it is, with a thin bar along its top.

### Its sections

From top to bottom, leaving out any that are empty:

| Section | Holds | Who acts | Each entry shows |
| :--- | :--- | :--- | :--- |
| **Needs you** | Open questions the shown roadmap [routes](#the-roadmap), in its order, then the open questions no roadmap routes, each marked *Not on a roadmap* | you | the questions you have answered as one-line rows, then the question's [card](#a-questions-card) ([below](#needs-you)) |
| **Blocked**, folded | Questions a live `blocked-on` referent blocks | nobody: what it waits on comes first | one row: the question by its document, id and title, then *blocked on* each entry it waits on |
| **Maintenance**, folded | Everything an agent should already have done, one list per kind, and the files the index could not read | an agent, or you for *Too large* and *Unreadable* | one row per entry ([below](#the-folded-groups)) |

*Maintenance*'s kinds, in its order:

| Kind | Holds |
| :--- | :--- |
| **Not on a roadmap** | Open questions no roadmap routes, by path |
| **Ready to build** | Documents whose stage has the `ready` role and no open questions, whether or not a `depends-on` still waits, unless the document opts out with `planning-actions: none` |
| **Ready to graduate** | Documents whose stage has the `built` role and no questions left, whether or not a `depends-on` still waits, unless the document opts out with `planning-actions: none` |
| **Stage conflict** | Documents whose stage says `ready` or `built` while they still have open questions |
| **To fold into the ledger** | ✅ questions: ruled, and waiting for an agent to fold the ruling into the document and record it, unless the document opts out with `planning-actions: none` |
| **Duplicate or stray id** | Question ids no question holds: one two questions declare, or one written in a question's title that its directive does not carry. No answer filed under such an id counts until an agent fixes the document; each row links to where the id is |
| **Too large** | Candidates over the size limit ([below](#limits)): the path, its size and the limit |
| **Unreadable** | Candidates that could not be read, or whose frontmatter does not parse: the path and why |

Under each heading, one line says what the entries are and what to do with
them, such as *Built, with no questions left. An agent turns it into a
reference doc.* under *Ready to graduate*. The
[contents column](#the-contents-column)'s *Blocked* line shows the same line
when the pointer rests on it, and `vantage-check index` prints it under each
heading. A kind that is an agent's work has **Copy agent request**
([below](#agent-requests)).

Clicking a document's name opens it in this tab, and **Back** returns to the
planning page at the same scroll position. A card's **Open document** opens it
in a new tab instead ([below](#a-questions-card)).

Two cases change the sections:

- **When no roadmap routes,** because no candidate is named `roadmap.md`, or
  each roadmap is missing, too large, unreadable or retired by a `done` stage,
  *Needs you* lists every open question by document, *Not on a roadmap* is not
  shown, and a line says what the page looked for and how to point it at a roadmap,
  such as *No roadmap: no planning candidate is named roadmap.md, so Needs you
  lists every open question by document.*, followed by what to do: when every
  roadmap found or listed is retired by a `done` stage, that is to give it a
  stage without the `done` role. A listed roadmap is missing when it does not exist or is not in the file list Vantage
  shows: a hidden or excluded directory, a `.vantageignore` match, or a file not
  named `.md`.
- **When a listed roadmap cannot be read while another routes,** the sections
  are as usual, and a line names it: *Not read as a roadmap: plans/b.md, which
  roadmap under [planning] lists, is missing or not in Vantage's file list …*.
- **With no stages declared,** *Ready to build*, *Ready to graduate* and
  *Stage conflict* are not shown, and a line says how to declare them.

When no document has an open question, `done` documents aside, the page says
**Nothing needs you**. *Needs you*'s own last line says it too, once every
question it lists has your answer waiting on the agent
([below](#a-comment-on-a-question-is-your-answer)).

Past the candidate limit ([below](#limits)) there are no sections at all, only a
line saying how many candidates there are and to narrow `include`.

### Several roadmaps

When two or more roadmaps route, a **Roadmap** menu sits on *Needs you*'s
heading line, since *Needs you* is the list the roadmap orders, or at the head
of the [contents column](#the-contents-column) while that is shown. There is
only ever one. Where *Needs you* has nothing to show, the menu has a line of
its own at the top of the sections.
It lists each by its full path, nearest the repository root first, with how
many of its questions need you, such as `docs/plans/roadmap.md (4 need you)`:
a question you have already answered with a comment, waiting on the agent, is
not counted.
The path is never shortened: on a narrow screen the closed menu wraps it onto a
second line rather than cut off its end.
*Needs you* follows the one shown, in its order, and after the menu a line says
how many more questions need you only on the others, such as *3 more questions
need you on other roadmaps.*, again leaving out those you have answered. Those
questions are on a roadmap, so they are not under *Not on a roadmap*: choose
their roadmap to see them.

- **The address says which roadmap is shown,** as
  `?roadmap=docs/plans/roadmap.md` (the `/` may be escaped as `%2F`; both
  read alike), so a copied link shows the same roadmap to anyone.
- **Choosing one** replaces the history entry rather than adding one, and lays
  *Needs you* out again in its order. The menu
  changes at once, and the sections once the new cards are ready; a spinner
  beside the menu, in room kept for it, shows when that takes a moment.
- **This browser remembers your choice** for each repository, and the next
  visit opens on it. Only a choice made in the menu is remembered, never a link
  that names one, opened or [pasted](#filtering-the-page), and a choice made in
  another tab does not change a page already open.
- **Which roadmap is shown:** the address's, when it names one that routes;
  else the one this browser remembers, while it still routes; else the one
  nearest the root. A roadmap that stops routing, because it was deleted,
  renamed, excluded or given a `done` stage, gives way in the same order, and
  the address is corrected in place.
- **[Copy answers](#copy-answers)** covers the questions of every roadmap, so
  choosing another changes neither what it copies nor its count.
- **Under a [filter](#filtering-the-page),** the menu's counts and the line
  after it count only the questions the filter keeps, and choosing a roadmap
  keeps the filter.

With one roadmap that routes, or none, there is no menu, and the address
carries no `roadmap`.

### Needs you

*Needs you* is the list of what waits on you, in three parts:

1. **Answered rows.** A question you have answered with a comment that is still
   waiting on the agent ([below](#a-comment-on-a-question-is-your-answer)) is
   one line at the top: its id, its title, the chip its card would show
   (*Answered — waiting on the agent*, or *Leaning taken* with its **Undo**),
   and **Show**, which opens it into its card in place. The first five show;
   *… 3 more answered · Show* opens the rest in place.
2. **Cards.** The first questions that need you, as cards: 10 of them, or the
   page size you choose. The questions on the shown roadmap come first, in its
   order; then the open questions no roadmap routes, each card marked **Not on a
   roadmap**. When the shown roadmap uses `##` milestone headings, routed cards
   are grouped under their `##` heading in roadmap order, with the section's
   opening scope line (when present), a live progress line (*3 of 5 open
   questions remaining · 2 of 6 items need you*) that updates as you answer
   without moving cards, and a **Focus section** toggle that sets or clears
   `section:"<heading>"` in the Filter box. While a `section:` filter is active,
   the filter bar shows the focused section and remaining count with a **Show
   full roadmap** button to clear it.
3. **The last line,** *12 more need you · show 10 | 20 | 30 | 50*. Choosing a
   size shows that many cards at once, and this browser remembers it for the
   next visit. With nothing past the cards it offers the sizes alone, and once
   no card is left on the page it says *Nothing needs you*: an answer given
   elsewhere only marks a card, so the line does not say it while a card is
   still shown.

Its heading counts the questions that need you, whatever the page size shows,
and the answered rows it lists, as *Needs you 12 · 15 answered*. A ✅ question
is not here: it waits only for an agent to fold it into the ledger, and
*Maintenance* lists it. A question no roadmap routes is here, at the end of the
cards and counted with them, and also under *Not on a roadmap* in *Maintenance*,
where an agent proposes its place: the same question once to answer and once to
route.

**Answering moves only what you answered.** When a card's comment box closes
holding your answer, or you take its leaning, the card shrinks to an answered
row where it stands: its title moves toward the compact row while the rest
fades away. A soft green background arrives during roll-up and stays afterward,
even when a later layout lists the row again. The main app always uses this
transition; there is no animation setting.
The next question that needs you joins the end of the cards; nothing above it
moves, and nothing is reordered. With reduced motion, the finished row and green
appear immediately. **Undo** on a take
opens the row back into its card, and the card that joined stays. The next
layout, on **Refresh**, a filter, a roadmap or a page size, gathers the answered
rows at the top. A row you opened with Show or Undo and answer again shrinks
back to its row, and no second card joins for it. When an action of yours
takes away the control you pressed, the focus goes where you are: to the row's
**Show** after a card shrinks, to the card's heading after Show, and to the
first row *… N more answered* brought in.

To compare ways the text could change, open `/.vantage/planning-motion`.
The **Text handoff** menu starts on **Title glide (production)** and also offers
four read-only alternatives: fading during or after the roll-up, sliding while
fading, and shrinking while fading. Choosing one pauses playback and returns to
the original card;
press **Play from start** or step through its frames. A paused-time link keeps
the selected preview. The inspector uses sample cards, makes no review writes,
and does not change the production transition.

There are no pages. An address from before, carrying a page such as
`?needs-you=3`, shows the page as it is now, and the page drops that part of
the address in place.

### The folded groups

**Blocked** and **Maintenance** are each one heading line with its count,
closed until you open it; *Maintenance*'s line names each kind with its count,
as *Maintenance 13 · 3 not on a roadmap · 4 ready to build · 2 to graduate*, on
one line that never wraps. Which groups and kinds there are is the layout's: a
group or kind that appears while the page is open is counted in the updates
waiting for Refresh, and drawn by the next layout.
This browser remembers which you left open. Opened, a group lists one line per
entry, never a card: a question by its document, id and title, a document by
its name, each a link. A long list shows its first 100 entries, then **Show
all**. A question listed here is answered from its document.

### Late changes and Refresh

What changes while the page is open never moves what you are reading: an
agent's reply, an answer you gave in another tab or on a document, a document
edited, a new question. Each one only marks what it concerns, and counts:

| What changed | On the page | After Refresh |
| :--- | :--- | :--- |
| The agent replied on a question | A **New reply** mark, with a colored bar beside the question; pressing it opens the reply in place | A card again if the question needs you again |
| You answered a question elsewhere | *Response saved, waiting for agent* in its status band, with *Answered elsewhere* | An answered row |
| A question became ✅ | *Ruling recorded* in its status band; the card stays | Gone from *Needs you* and listed under *Maintenance* |
| A question was folded into the Decision Ledger | *Compacted* in its status band; the card stays | Gone from *Needs you* |
| A question left its document | *Question removed from document* in its status band; the card stays | Gone from *Needs you* |
| Its document changed and its comments are being read again | The status it last read, with *· checking* if the read takes longer than a second | The new status, as soon as the read lands |
| An id is declared twice, or written outside a directive | *Id appears more than once* or *Id outside a directive* in its status band | Unchanged until the document is fixed |
| The scan did not check its document | *Not checked — scan refused*, *too large to scan* or *scan failed* in its status band | Unchanged until the server or the document changes |
| A question's text changed | *Newer than shown*; the card keeps the text it showed | The new text |
| A new question needs you | Counted only | In roadmap order |
| The roadmap was reordered | Counted once | The new order |
| A blocked or maintenance entry came or went | The group's count changes; an opened group marks a gone entry *Done* | Listed, or gone |

The counts in the headings and on the header's buttons follow at once. The
header says how many changes are waiting, as **Update · 3**, with what they are
in its tooltip, such as *2 new replies, 1 done*; its room is kept, so it
appearing moves nothing. **Update** lays the page out again from what is in
hand, keeping the first entry on screen where it was, and in the same press
reads the listed documents' comments again, so it ends in what the server
holds. It waits while an answer box is open and **never closes, saves or undoes
an answer for you**: it is disabled and says _Close the open answer first — what
you typed is saved_. Close the box (which keeps the text) or press Esc and
choose ([below](#leaving-an-answer-box-close-keeps-esc-asks)), and Update works
again. Nothing else applies the changes on its own: choosing a filter, a roadmap
or a page size lays the page out too, and so does opening it again. After
Update the focus goes to the entry it kept in place, or to *Needs you*'s
heading, so pressing it never leaves the focus nowhere. What you do yourself is
never counted: a card you are answering, while its box saves as you type, is not
marked *Answered elsewhere*, and your own Undo is no update.

You never need to ask the server again yourself. When the connection comes
back, or a tab you left for half a minute or more is shown again, the page reads
the listed documents' comments again, updating their status bands and marks
without replacing card text, comment lists or open boxes. If the server cannot
be read for 30 seconds, the header says _Offline since 14:02 · retrying_, with
**Retry now**; cards and counts keep what they last showed, and the line clears
by itself once the server answers.

### The contents column

The header's contents toggle, the one that shows a document's
[table of contents](../features.md#table-of-contents), shows the page's outline
in the same column here, beside the cards, titled **On this page**:

- **The documents of *Needs you*'s cards,** in the cards' order, each by its
  file name with its folder below it, and after the name how many of its
  questions need you. Clicking one scrolls to its first card, and adds no
  history entry.
- **Then one line each** for the answered rows, *Blocked* and *Maintenance*,
  with their counts. Clicking one scrolls to it, opening its folded group
  first. *Maintenance*'s entries are not listed here: open the group to see
  them.
- **Where you are** is marked as you scroll: the document whose card is at the
  top of the page, or the line you have scrolled to.
- **Every entry is a link.** Tab reaches it and Enter follows it, and
  Ctrl-click or a middle click opens it in a new tab, at the same place.
- **With several roadmaps,** the **Roadmap** menu sits at the head of the
  column instead of on *Needs you*'s heading line, its path and count whole,
  wrapped to the column's width.

It lists its first 50 documents, then says how many more there are. The column
is not drawn on a narrow screen, where the menu stays on *Needs you*'s heading
line. There is no line of section names above the sections: with the groups
folded, the page's top is the Filter box, *Needs you*'s heading and its first
card.

### A question's card

A card shows the question as its document renders it, laid out to be read at
a glance. Above it, the card names the document, with that document's badge;
clicking the name opens the document in this tab.

- **The question's bold title is the card's headline,** after its status
  emoji, and the rest of its list item, or of its own block when it is not in
  a list, follows it.
- **Its leaning is a block of its own,** set off in color, and an answer
  already written in is shown whole.
- **The rest is cut to three lines** while the card is folded. When that
  hides anything, the last line shown fades out and **Show full question**
  sits right under it, where the question stops; unfolded, **Show less** at
  the end of the question folds it again. The card's top stays where it was
  on the screen either way, and from the keyboard the focus goes to what you
  revealed: the question, unfolded, or Show full question, folded. Tabbing to
  a link in the hidden lines unfolds the card. A question that fits its lines
  shows neither. A question opened with Show question from its preview card,
  below, arrives unfolded, and a printout shows every card unfolded.
- **An empty answer is not shown:** the convention's `**Answer:**` over
  `_(empty — fill in when decided)_` is left out until someone fills it in.
- **The badges on links inside the question are quiet,** with no colored box,
  no capitals and no color, the status emoji in gray, so they read as context
  rather than as the card's news.

Nothing is summarized or rewritten: every word on the card is the document's
own. A question with no bold title, such as a bare paragraph, shows as its
document renders it, with its directive's leaning beside it when it writes none
out.

**Expand all**, with the view toggles in the header, unfolds every card on the
page, and **Collapse all** folds them again; it is there however far you have
scrolled, and with the other toggles it folds into the header's **⋯** when the
header is narrow. Either one also decides how
cards open from then on: the cards a new layout brings in, and the next time
you open the page. Vantage remembers it in this browser, as it remembers
[full width](../features.md#full-width). Unfolding or folding one card yourself
wins for that card, through a new layout too, until you next press Expand all
or Collapse all.

What the card offers follows the question's state:

| State | Take this leaning | Answer… | Open document |
| :--- | :--- | :--- | :--- |
| 💬 open, or no marker | yes | yes | yes |
| ✅ answered | — | — | — |
| 🔒 blocked, with a live `blocked-on` | — | — | — |

A ✅ question, and a 🔒 one whose `blocked-on` still waits, has no card:
*Maintenance* and *Blocked* list it as a row, and it is answered from its
document. A 🔒 with nothing live to wait on is unactioned, so it keeps its card
like any open question.

- **Take this leaning** files the question's leaning as a review comment on
  it: the same comment review mode's own **Take this leaning** button files in
  the document, with the same text, anchored to the same place, and *Take the
  stated leaning.* when its directive states none. Once it is filed, the card
  says *Leaning taken*, with **Undo**, which deletes the comment, until someone
  replies.
- **Answer…** opens the comment box, and what you type is filed on the
  question the same way, as you type it: the box
  [saves as you type](../features.md#comment-boxes-save-as-you-type) and keeps
  your text however you close it. The card does not change while the box is
  open; it shows your answer once you close it.
- **Open document** opens the question's document in a new tab, as its icon
  says, and the planning page stays as it was in its own. It opens at the
  document's top, not at the question: a question you could not answer from
  its card usually needs the rest of the document, and its table of contents
  lists the question one click away. To open the document in this tab instead,
  click its name above the question; **Back** then returns to the planning
  page at the same scroll position. Either way,
  opening it leaves the document's review mode as it was.

A comment filed from a card is filed in the question's own document, exactly as
if you had filed it there: that document's Review panel lists it, its own Copy
includes it, and the agent answers it through the
[review inbox](review-inbox.md) as usual. Filing never reorders the page.

#### A comment on a question is your answer

Any comment on a question that is still waiting on the agent is your answer to
it: Take this leaning, Answer…, or a comment you typed on any part of the
question in its document — its title, an option, the leaning, the Answer. The
question is then an answered row of *Needs you* ([above](#needs-you)), which
says so: *Leaning taken* for the leaning you took, otherwise *Answered —
waiting on the agent*. Copy answers includes the comment. It no longer counts
as needing you: *Needs you*'s heading, the roadmap menu's counts and the line
counting the questions on other roadmaps leave it out. Nothing is
written into the document: `vantage-check index`, which reads documents and no
comments, counts it as before.

Once the agent replies, or you dismiss the comment, what happens next depends on
both the reply's `outcome` and the saved document:

- **`outcome: "recorded"` against an open or blocked question** shows *Agent
  replied — document still open* and keeps the question agent-owned (out of
  *Needs you*) until the document records the ruling (`✅` or compacted into the
  `Decision Ledger`).
- **`outcome: "deferred"`** shows *Waiting on the agent* along with the reply's
  stated obstacle and keeps the question agent-owned (out of *Needs you*).
- **`outcome: "clarification"`, an absent `outcome`, or a dismissed comment**
  returns an open question to *Needs you* (*Agent replied, question still
  open*): its row is marked **New reply**, and the next layout makes it a card
  that offers Answer… again. A take says what became of it, *Leaning taken —
  the agent replied* or *Leaning taken — dismissed*, and is not offered again,
  since that would send the agent the same leaning twice: answer with Answer…,
  or, while nobody has replied, Undo the take and take it afresh. Review mode
  in the document offers the same, in the row at the end of the question.
- **A newer edit or follow-up from you** supersedes any earlier outcome and
  waits on the agent again.

An answer counts from the moment the page opens, whichever roadmap's question
it answers. One whose document's comments take longer than a second to load is
marked *Answered elsewhere* and counted, and becomes a row at the next layout,
so nothing moves under you while you read.

When comments are filed on that question, and only on it, the card's row of
buttons ends with their count, such as *2 comments*, which shows or hides
them. Comments already in hand when the card appears are listed below its
buttons at once. The page waits up to a second for them; comments that load
later than that go only into the count until you open it, so the card never
grows under you. Each is marked *waiting on the agent* until the agent answers
it, the agent's latest reply appears beneath it once there is one, and a
dismissed comment says so. A comment filed while the page is open elsewhere
goes into the count, and the list shows it once you open it.

A Mermaid diagram in a card is drawn before the card appears. One that takes
longer than a second draws later into a frame of fixed height, 240 px, scaled
to fit.

**A very long question gets a preview card.** When the Markdown a card would
render is over 32,000 characters, the card shows only the document's name and
badge and the question's marker, title, state and leaning, with **Show
question** and **Open document**. Show question renders the whole card in
place, and it then offers Take this leaning and Answer… as any card does:
both need the rendered question to anchor the comment to.

#### Leaving an answer box: Close keeps, Esc asks

An answer box (**Answer…**, an edit of your answer, or a new comment in the
document) is a session: the server remembers the text it had when you opened it.

- **Close**, **Ctrl+Enter** (⌘+Enter on a Mac), a click outside it and leaving the
  page **keep** what you typed.
- **Esc** or the ✕ on a box you changed asks first, with _Keep editing_ selected.
  For an answer you opened to edit, **Restore** puts back the text it had when you
  opened it; the thread, its replies and its resolved state are untouched. For a
  new answer, **Discard** removes it, and the question says how many replies it
  gathered that go with it. On a box you did not change, Esc simply closes it. Typing
  the old words back after a save still counts as a change.
- **If the server cannot be reached** the box says _Restore failed — retrying_ and
  offers **Retry now** and **Copy text**; it retries until it succeeds. If the answer
  was changed somewhere else meanwhile, the box says _Changed outside this box_ and
  shows theirs, yours and the text you opened, with _Keep editing_, _Copy my text_,
  _Close without saving_ and _Replace with mine_ (which asks you to confirm the
  comparison). Nothing is overwritten without that.
- **Reply boxes** are not sessions: Esc keeps what you typed.
- **Delete** on an answer row removes the whole thread, replies included, after
  asking. It is separate from Esc, retries until the server confirms, and a late
  copy of the same answer from another tab cannot bring it back.

If an agent replies to wording you then restored away, the reply is marked _reply
to earlier wording_; one the agent did not tie to a version says _coverage
unknown_. Neither is treated as covering your current text.

#### Comment on selection

Select at least three characters inside a question on its card (with the mouse,
or with Shift and the arrow keys) and **Comment on selection** appears; press it
to open the answer box anchored to those words. A selection in the title does the
same where the page can place that title in the document. A selection in the
_Leaning_ line, or anywhere it cannot place, offers **Open document** instead and
files nothing.

#### Comments the page cannot place on a question

A comment belongs to a question by the question's `id`, not by where it sits. When
the page cannot prove that, the comment is not counted as an answer and not copied
by **Copy answers**. It is listed instead in the page's last section, **Comments
without a question (N)**, after _Maintenance_, by why:

| Group      | Why                                                                                                                   |
| :--------- | :-------------------------------------------------------------------------------------------------------------------- |
| Unassigned | It was never tied to a question                                                                                       |
| Ambiguous  | Its question's `id` is written on more than one question                                                              |
| Removed    | Its `id` is no longer in the document                                                                                 |
| Compacted  | Its `id` is now only a row of the document's decision ledger                                                          |
| Unknown    | The document was not read, or its `id` is only written in the text, outside a question |

The section appears only when a comment is there, once every listed document has
been read; notes on text outside every question are listed there as notes, with
nothing to attach. A
comment shows _(ownership unknown)_ when the server could not prove which question
holds the text it is anchored to. **Attach to question…** on a listed comment
shows what you wrote beside the question's current text and ties it only when you
confirm; **Copy requests** copies these comments, separately from your
answers. A card also shows what has happened to its question: _Open_, _Response
saved, waiting for agent_, _Agent replied — document still open_, _Waiting on
the agent_, _Agent replied, question still open_, _Ruling recorded_,
_Compacted_ or _Question removed from document_, or a fact about its document that
stops it being checked. While its comments are being read for the first time it
says _Checking_. _Agent replied_ is not a ruling: the document is what records one.

### Review answers

**Review answers**, beside Copy answers in the header (or under **Toolbar
actions** on a narrow screen), shows the comments waiting on the agent, grouped
by their source document. Each entry shows the comment, its selected text when
available, and the latest reviewer follow-up. Open its document link to inspect
the original question and review thread; you do not need to copy the payload or
send it to an agent to find the source.

It shows the same answers Copy answers includes: across every page and roadmap,
and only those the current filter keeps. When the filter leaves answers out,
the panel says how many; clear the filter to inspect those too. A large set is
paged with **Next answers** and **Previous answers**. The action waits until the
pending count is known and is disabled when there are no included answers.
Opening the panel sends nothing and marks nothing answered or dismissed.

Document links use the comment's recorded line when available. If the document
has changed since you commented, the text may have moved; inspect its Review
panel rather than assuming the recorded line still identifies the question.

### Review answers without the checker

Which question a comment belongs to is decided by `vantage-check`, not by the
server's own reading of the page. Release archives and Homebrew put it beside
`vantage`; a server installed alone (`go install`, or the PyPI `vantage-md`
package) finds it only if it is on `PATH` or named by `VANTAGE_CHECK`. Without
it the server logs one warning at startup, and:

- a comment is kept and still shown, but its owner reads _Unknown_ with the
  reason _checker not installed_; it is not moved to another question;
- the "before" text recorded for an agent's reply is no longer refreshed each
  round, for any Markdown file, planning or not, so before/after diffs may span
  more than one round;
- a new answer filed on a question is stored under _Unassigned_, because the
  server cannot prove the question's id.

If the checker is installed but refuses the scan because the repository has too
many candidate documents, the reason reads _scan refused_ instead.

### Copy answers

**Copy answers**, in the page's header, hands every answer given on the page
to the agent in one trip, rather than one trip per document. Beside it is the
number of comments waiting on the agent on the questions the page lists: not
dismissed, and not yet answered, or edited or replied to since the agent's last
answer — plus agent-owned threads whose latest current-round reply carried
`outcome: "recorded"` (while the question is still open or blocked in the
document) or `outcome: "deferred"`. For those agent-owned threads, the payload
includes your original answer and the agent's latest reply, asking the agent to
resolve the obstacle or finish recording the ruling. With none, the button is
disabled.

It counts and copies the comments on every question the page lists, whether or
not it has a card, folded groups included, and those of every
[roadmap](#several-roadmaps), so one on a question only another roadmap routes
is included too. The count reads `–` until every listed document's comments have
loaded, and the button waits until then; the count has room for four digits, so
its arrival moves nothing. A question whose card has not been drawn in this
visit gets the comments filed on its lines in the document, which is exact
unless the question has moved since a comment was filed.

It copies those comments grouped by document, each group exactly the block that
document's own Copy produces, then one set of instructions for answering all of
them. Each answer the agent delivers names the document it is about, so replies
come back through the [review inbox](review-inbox.md) as any other reply does.
With several documents the delivery file the instructions suggest is
`.vantage/inbox/planning.<random>.jsonl`, because the name is only a
suggestion: Vantage reads which document a line is about from the line itself.

Only comments on questions the page lists are copied. A document's other
comments, on its prose or on a question the page does not list, are left to
that document's own Copy.

**Under a [filter](#filtering-the-page),** Copy answers covers only the
questions the filter keeps, and its count only their comments, so the agent
working on one piece of work gets that work's answers and no one else's. Its
tooltip, and the name a screen reader hears, say how many waiting answers the
filter leaves out; clear the filter to copy those too. A comment is placed on
its question as it is without a filter, so a comment on a question the filter
hides, such as a ✅ question inside an open one under `is:open`, is never
credited to the question around it.

### Copy answers + maintenance

**Copy answers + maintenance**, beside Copy answers, copies what Copy answers
copies, byte for byte, and then the [agent requests](#agent-requests) for the
kinds of *Maintenance* you choose, so one paste hands the agent your rulings and
the upkeep the page found. Its count is the total it copies: your answers and
every chosen kind's entries. It replaces Copy all agent requests.

Its **▾**, at the button's right end, opens a panel that says what it copies:

```text
Your answers, the same as Copy answers, plus the
maintenance this page found for the agent.        All · None

      Your answers                  3
   ☑  Not on a roadmap              3
   ☑  Stage conflict                1
   ☑  To fold into the ledger       3
   ☑  Ready to graduate             2
   ☐  Ready to build                4
   ──────────────────────────────────
      Copied                       12
```

- **It opens on hover,** once the pointer has rested on the button for 200 ms,
  and stays while the pointer is on the button or the panel, closing 300 ms
  after it leaves both. On a touch screen, and from the keyboard, the **▾**
  opens it: a click, a tap, Enter, Space or ↓. Esc or a click elsewhere closes
  it. Tabbing to the button never opens it.
- **The counts follow the page** as every count does, a
  [filter](#filtering-the-page) included. A kind with nothing in it shows 0
  and keeps its checkbox.
- **Your answers has no checkbox:** the button's name promises them. **All**
  and **None** check or uncheck every kind.
- **This browser remembers the checkboxes.** **Ready to build** starts
  unchecked: its request starts the most expensive work there is, so it is
  sent only once you check it.
- **With no kind checked,** or nothing to copy at all, the button is greyed
  out, and the panel still opens from it, so you can check a kind again.

What it copies after your answers is what `vantage-check index --request`
prints for the same kinds and filter, so an agent can check it.

### Agent requests

Five of *Maintenance*'s kinds are an agent's work: *Not on a roadmap*, *Ready
to build*, *Ready to graduate*, *Stage conflict* and *To fold into the ledger*.
Each has **Copy agent request** beside its heading, which copies an instruction
for an agent covering every entry of that kind, the ones past the first 100
too. To hand an agent several kinds at once, check them in
[Copy answers + maintenance](#copy-answers--maintenance)'s panel. An empty kind
is not shown, so it has no button.

| Section | The request asks the agent to |
| :--- | :--- |
| Not on a roadmap | propose where each question belongs on a roadmap, with a one-clause reason, and leave the order for you to confirm. It decides no priority |
| Ready to build | build each document from its plan, then give it a stage with the `built` role. If one should not be built, it asks you before retiring it, with the stage with the `done` role you choose. It skips a document marked blocked, one whose `depends-on` still waits |
| Ready to graduate | rewrite each as a reference document of the system as built, verified against the code, saying what it covers and the commit it was verified at, with the stage your other reference documents carry; then delete the design document and any plan written for it, repoint every link and citation of them, in documents, code comments and tests, and keep every question id that other documents cite resolvable |
| Stage conflict | find whether the stage or the open questions are wrong, from the document and the code, and set a wrong stage back to one with the `open` role, or propose moving a follow-up question to a new document. It rules and answers nothing: where a question looks settled, it tells you what it found and asks you for the ruling |
| To fold into the ledger | fold each ✅ question's ruling into the part of its document it governs, record it in the document's Decision Ledger under the same id, remove the question's directive, and repair the links to it ([`vantage-check index`](vantage-check.md#vantage-check-index)'s `compact` request) |

Every request names the repository, by the absolute path of its root, and
each entry by its path, with its question's id and title or the document's
stage, and for a document whose `depends-on` still waits, what it waits on. It ends with
how to check the work: run `vantage-check` on the Markdown files changed, then
`vantage-check index`. Vantage writes the text when you press the button, from
the index on screen, so it names what the documents say now, in the stage
words `[planning.stages]` declares now. Nothing is stored, nothing is fetched,
and nothing needs to be selected first. Until the server has reported the
repository's root, the request names it `.`, or by its name in
[daemon mode](daemon-mode.md).

The button's label reads *Copied* for two seconds, in room kept for it, so
nothing moves. It does not print. `vantage-check index --request` prints the
same text, so an agent can ask for it itself
([`vantage-check index`](vantage-check.md#vantage-check-index)).

**Under a [filter](#filtering-the-page),** a request covers only the entries
the filter keeps, and the request says so in a line after `Repository:`:

```text
Filter: `path:docs/design/search.md is:open`. Only the entries it keeps are listed.
```

The agent can run `vantage-check index --request --filter` with that text and
get the same request. The line leaves out a `path:` term that matches no
path, with or without its `-`, since leaving it out keeps the same entries,
so the checker accepts its text as it is. What an entry is *blocked on* is
still read from the whole page, so a filter never hides that a document waits
on another. A filter the page does not understand is not applied, so its
request has no `Filter:` line.

### Filtering the page

The **Filter** box at the top of the planning page narrows it to one piece of
work, the way a search box does. Type a word, such as `generator`, or a filter
such as `path:docs/design/search.md is:open`, and the page follows as you
type, with no Enter to press: it lists only the entries the filter keeps, in
the order they had, and beside the box it says how many it keeps and hides, as
*18 match · 379 hidden* ([below](#what-the-filter-line-says)). The
box is there in every state of the page, from its first paint, before the
index is ready too.

A **filter** is one line of text, and the same text works in three places: the
box, the page's address, and `vantage-check index --filter`
([Handing the human a filtered planning page](vantage-check.md#handing-the-human-a-filtered-planning-page)).
So a link an agent hands you holds a filter you could have typed, and what you
type is what the agent's command takes.

#### Writing a filter

A filter is **terms** separated by spaces. A term is a word, a phrase in
double quotes, or a key, a `:` and a value, and a `-` in front of any of them
leaves out what it matches:

| Term | Keeps |
| :--- | :--- |
| A word, such as `generator`, or a phrase, such as `"command surface"` | Entries that hold it, in any case. A question is matched by its id, its title, its leaning and its document's path; a row under *Ready to build*, *Ready to graduate* or *Stage conflict* by its path, its `stage` and its `next`; a *Too large* or *Unreadable* entry by its path. A phrase is matched whole, spaces included |
| `path:<pattern>` | Entries whose path holds the pattern, in any case: for a question, its document's path; for a row under *Ready to build* or any other section that lists documents, the row's own path |
| `section:<value>` | Questions a roadmap routes under a `##` heading that holds the value, in any case: `section:"v0.9"` keeps what the *v0.9* milestone routes. Never a question no roadmap routes, never a row |
| `is:open` | Questions the referent leaves open: 💬, 💬 🤷 or no marker, and a 🔒 nothing live waits on. Never a blocked question, whatever its marker, and never a ✅ one, and never a document's row |
| `-` and a term, such as `-payload`, `-path:docs/archive`, `-section:later` or `-is:open` | Everything but what that term keeps. `-is:open` leaves out open questions and keeps every row, and `-section:later` keeps every question no roadmap routes and every row |

- **Every word must match, and `path:` terms keep any of their matches.** So
  `generator is:open` keeps the open questions that hold *generator*, and
  `path:docs/design/search.md path:docs/design/search-plan.md is:open` keeps
  the open questions of both documents. Words match in any order, and each in
  a field of its own, so a question can match one word by its title and
  another by its path.
- **A word matches any part of a field, and nothing more.** `gen` matches
  *generator*, and `pypi` matches *PyPI*, but a typo matches nothing, and
  neither does `cafe` match *café*. Outside `path:`, `*` and `?` are just
  characters.
- **Only those fields are searched:** never a question's body or its
  comments, the rest of a document's frontmatter, or a file that is not a
  planning document.
- **Only `path`, `section` and `is` are keys.** Any other term with a colon in it is a
  word: `Note:` and `http://x` are searched as text. When the part before the
  colon is a lowercase word, as in `stage:ready`, the counts' tooltip says
  *`stage:` is not a filter key*, so you know a key you meant was read as a
  word. The keys
  are lowercase: `Path:docs` is a word too.
- **`section:` terms keep any of their matches too.** `section:v0.9 section:v1.0` keeps what either milestone routes. A value with a space is quoted, as `section:"Rule these first"`.
- **`path:` searches the path and nothing else.** `path:design` keeps every
  entry whose path holds *design*, while the word `design` also keeps a
  question whose title holds it.
- **`is:open` is open in Markdown, not waiting on you.** It keeps a question
  you have already answered with a comment, since Vantage reads no comments to
  decide what is open; it stays an answered row of *Needs you*. The page
  subtracts answers pending in review, and `vantage-check index` cannot, so
  its count is *open in Markdown* and never *waiting on you*. The standalone
  command does not read machine-local review files or contact the running
  server; there is no server-aware index mode. An agent must not use its count
  as proof that the human has not answered. Use the browser's **Copy answers**
  for saved review responses and deliver real replies through the
  [review inbox](review-inbox.md#what-the-agent-writes). An ID recorded in a ledger
  is evidence of document state, not proof that a reply was consumed.
  An agent handing
  you a filter follows the contract in the [style guide](../reference/style-guide.md);
  a `OQ-` id in a table is no question until it is filed with a `question`
  directive, and `vantage-check` warns about one (`vantage/question-candidate`).
- **A filter never reorders anything.** *Needs you* keeps its roadmap's order,
  and a section the filter empties is not shown.

A `path:` pattern is found anywhere in a path, in any case, as in GitHub's
code search. A `*` stands for any characters within one folder or file name,
`**` for any characters across folders, or for any number of folders where it
is a folder's whole name, and a leading `/` ties the pattern to the start of
the path:

| Pattern | Keeps |
| :--- | :--- |
| `path:docs/des` | Every path that holds `docs/des`, such as everything under `docs/design` and `notes/docs/design`, so a path keeps matching as you type it |
| `path:search` | Every path with `search` in a folder's name or a file's |
| `path:/roadmap.md` | The root's `roadmap.md`, and any path that starts with that text, but not `docs/roadmap.md`, which `path:roadmap.md` keeps too |
| `path:/docs/design/search.md` | That file: how Vantage and the checker name one document |
| `path:*.md` | Every Markdown file |
| `path:/docs/design/search*.md` | The design and its `search-plan.md`: a `*` stays within one name |
| `path:/docs/**.md` | Every `.md` under the root's `docs`, at any depth: `**` crosses folders |
| `path:/docs/**/search.md` | `docs/search.md`, `docs/design/search.md` and any `search.md` deeper under the root's `docs`: `/**/` is any number of folders, none included |
| `path:**/search.md` | Every `search.md`, at the root or in a folder, and not `research.md` |
| `path:"docs/my notes.md"` | A path holding a space. Inside double quotes every character stands for itself, `*` included, and `"` and `\` are written `\"` and `\\` |

A leading `./` means the root, as `/` does. Every other character is itself:
`?`, `[`, `+` and `#` are no wildcards, and a `/` that does not lead is part of
the text, so `path:docs/` keeps a `docs` folder at any depth. A `**` beside
other characters is any characters, so `path:docs/**x.md` keeps `docs/ax.md`
as well as `docs/a/x.md`, while `path:docs/**/x.md` keeps `docs/x.md` and not
`docs/ax.md`. A pattern only has to occur somewhere in a path, so a `*` at its
end adds nothing: `path:/docs/design/search*` keeps what
`path:/docs/design/search` keeps, a `search/` folder included, and
`path:/docs/*.md` keeps what is under a `docs/a.md/` folder too. Only case is
folded: a name is matched in the Unicode form it is written in. A `-path:`
term leaves out exactly what the same `path:` term keeps.

**What Vantage does not understand.** Only text that is malformed: an
unclosed quote; a quote around part of a term, as in `a"b"`; an empty `""`; a
`\` inside quotes before anything but `"` or `\`; a `-` on its own; an empty
`path:` or `is:`; an `is:` value other than `open`, such as `is:closed`; a
control or invisible character inside a term, such as a zero-width space, though a tab or a line break between terms
is only a space; and more than 64 terms or 2,048 code points. Such a
filter is **not understood**, and none of it is applied, since applying only
the terms it reads could hide entries the filter asked for:

- **While you type one,** such as a phrase whose closing quote is still to
  come, the page keeps what it shows, and the box's hint says *Not applied:
  Enter says why*. On a narrow screen the hint is an amber icon beside the
  box, with those words as its tooltip.
- **Press Enter on it, or open a link that holds one,** and the page shows
  every entry, the box gets an amber ring, and a notice under the box names
  what it could not read, as in *Not filtered: this Vantage cannot read `is:closed`. It
  reads words, "quoted phrases", path:, section: and is:open terms, and a - before any of
  them to leave out what it matches, such as
  `generator path:docs/design/*.md is:open`. Every entry is shown.*

#### What the filter line says

Under a filter, the slot beside the box says how much of the page it keeps:

*18 match · 379 hidden*

An **item** is one question or one document row the page lists, counted once
even where two groups list it, so a document under both *Ready to graduate*
and *Blocked* is one item. Items in folded groups count, and so do the
questions that need you past the page size. *18 match* is the items the filter
keeps; *379 hidden* is those of the unfiltered page it does not, and pressing
**379 hidden** clears the filter ([below](#using-the-box)). The counts change
as the page's data does, in room kept for them, so they move nothing. On a
narrow screen only *379 hidden* shows. While the box holds a text that is not
applied, the slot says *Not applied: Enter says why* instead.

What the counts cannot say is in their tooltip, and a screen reader hears it
with them:

- **A `path:` term that matches no path:** *`path:docs/desing` matches no
  path the index lists.* The rest of the filter still applies, and that term
  keeps nothing, or with a `-` in front leaves nothing out.
- **A word before a `:` that is not a key:** *`stage:` is not a filter key, so
  `stage:ready` is searched as text. The keys are `path:`, `section:` and `is:`.*
- **Questions on other roadmaps:** *2 more questions it keeps are on other
  roadmaps: `docs/a/roadmap.md` (1), `docs/b/roadmap.md` (1). Choose one to
  see them; the filter stays.* A question only another roadmap routes is in
  no section, so it is counted here rather than shown.
- **Blocked questions left out:** *3 of its questions are blocked and will
  need you later.* It counts the blocked questions the rest of the filter keeps
  and `is:open` leaves out, so you know whether another round of rulings will
  come.

**A document waiting outside the filter** is named in the filter notice: *docs/design/x.md
waits on docs/design/y.md, which this filter leaves out.* Add a `path:` term for
that document to see what it holds.

No notice line under the box repeats the filter: the only notices left there
are *Not filtered*, for a filter Vantage does not understand, and, when nothing
the filter keeps needs a ruling, *Nothing this filter keeps needs you* in place
of *Nothing needs you*. `vantage-check index --filter` keeps its own notice,
which agents read, as *Filtered by `path:/docs/design/search.md is:open`: 5 of
15 entries, …*: the page's counts are its own words.

#### When nothing matches

A filter that keeps no entry in any section says so where the sections would
be: *Nothing matches `zqxj`.*, with the filter in its
[canonical text](#the-address), and the counts say *0 match*. One line under
it says why, the first of these that applies:

| Why | The line |
| :--- | :--- |
| The questions it keeps are on other roadmaps only | The headline is *Nothing on this roadmap matches `oq-b1`.*, since the filter does match something, and the line names each roadmap: *1 question it keeps is on another roadmap: `docs/plans/roadmap.md` (1). The filter stays when you choose that roadmap.* With [several roadmaps](#several-roadmaps), a question only another roadmap routes is in no section, so it is counted rather than shown |
| The page has no entry at all | *The page lists no entry without a filter either.* |
| Its `path:` terms keep documents that list nothing here | *It keeps 1 document, and it has no question or next step listed here.*, as for a document whose stage has the `done` role. A term that matches no path is named instead: *`path:docs/desing` matches no path the index lists.* Terms that keep no path together say *It keeps no document the index lists.* |
| `is:open` leaves out everything else it keeps | *Without `is:open` it would keep 1 entry, and it is not an open question.*, as when every question of a document has been ruled. When all it would keep is on other roadmaps, the line counts that instead: *it would keep 1 question on another roadmap* |
| A `-` word or phrase leaves out everything else it keeps | *Without `-m` it would keep 12 entries, and every one of them matches `m`.*, as when every path ends in `.md` |
| Anything else: a word or phrase keeps none of it | *Words and quoted phrases are matched only against a question's id, title and leaning, and a document's path, stage and next step.* |

The buttons under the line are the way on:

- **Choose `docs/plans/roadmap.md`**, one for each roadmap the line names,
  comes first when the questions it keeps are on other roadmaps. It does what
  choosing that roadmap in the Roadmap menu does, and the filter stays.
- **Clear the filter** does what the box's ✕ does: it clears the filter at
  once, as a step Back undoes, and puts the focus in the box.

The counts' tooltip leaves out what the line under *Nothing matches* says, so
nothing is said twice: the other roadmaps, and a term that matches no path
when that is the reason. *Nothing this filter keeps needs you* is not shown
either, since there is nothing it keeps to need you. A filter Vantage does not understand
never says *Nothing matches*: it shows every entry.

#### Using the box

- **`/`** puts the focus in the box and selects its text, so what you type or
  paste replaces it. It works wherever the page's shortcuts do: with **Enable
  shortcuts** on in Settings, and the focus outside a text field. If the
  shortcuts help is open, `/` closes it first. Tab and a click reach the box
  either way. On a document `/` does nothing, so Firefox's quick find keeps it.
- **Typing applies.** Each key that changes the filter changes the page, and
  the box shows what you type at once, whatever the page is doing. The page
  keeps the shown entries until the new ones are ready, then swaps them in
  together without moving anything, and the results that stay are always
  those of the last text you typed. A key that leaves the filter as it was, such as a second
  space, changes nothing. While an input method composes, as for Japanese or
  Chinese, nothing applies until the composition ends.
- **A text that keeps nothing waits until you stop typing.** While you type
  a word that is not there yet, or a `-` whose first letter leaves out
  everything, as `-m` does when every path ends in `.md`, the page keeps the
  last results. Once you stop for 300 ms the text applies: the counts say
  *0 match*, and [*Nothing matches*](#when-nothing-matches) stands in place of
  the sections. A gap that long between two keys counts as
  stopping, so a slow typist sees *Nothing matches*, and it stays until a key
  brings back a text that keeps something.
  Enter, ✕, a paste and leaving the box apply it at once.
- **Enter** applies the box's text and writes it into the address at once,
  and the box then shows it in its [canonical text](#the-address). Then it
  takes you to the results: the page scrolls back to the top and the focus
  leaves the box, so the arrow keys, Page Down and the page's shortcuts work
  on the results. On a text Vantage does not understand, Enter is how you see
  why: the page shows every entry, the notice names what it could not read,
  and the focus stays in the box for you to fix it.
- **✕** clears the filter and applies that at once, and the focus stays in the
  box. So does pressing **379 hidden** beside it. Either adds a step to the
  history, so **Back** brings the filter back.
- **Esc** puts back the last filter you typed that Vantage understands when
  the box holds a text that is not applied, and otherwise gives the focus
  back to the page. It never clears the filter.
- **Leaving the box** writes the filter into the address at once, if the
  address does not hold it yet. A text that is not applied stays in the box,
  with its hint.
- **Pasting a planning link** applies its filter at once, as Enter does. The
  link can be a whole URL or start at `/.vantage/planning`, on its own or
  inside the lines `vantage-check index --filter` prints around it. Backticks,
  quotes, brackets or the `*` of emphasis around it, and a period after it,
  are not read as part of it. Only its filter, and its roadmap when it names
  one, are read, never its scheme, host, port, repository or pages, so a link
  made for another address or another machine applies to the repository on
  screen. The roadmap it names is shown, not remembered. A link with no filter
  in it clears the filter. Pasted text that holds no planning link applies as
  typed text does, and goes into the address at once.
- **While a filtered page is on its way,** the shown page's contents column
  does nothing, and a spinner in the box's row shows when the
  wait takes more than 150 ms.

#### The address

The page's address carries the filter, as
`/.vantage/planning?filter=path:/docs/design/search.md+is:open`. That is how
the checker prints it too: `:` and `/` stay readable, a space is a `+`, and
every other character but `A`–`Z`, `a`–`z`, `0`–`9`, `-`, `.`, `_` and `~` is
percent-encoded, such as `*` as `%2A`. A `.` or `_` that would end the address
is encoded too, so a sentence's period after a pasted address cannot take it.

- **The address follows the box.** Once you stop typing for 300 ms, the
  address takes the last filter you typed that Vantage understands. Enter, ✕, a paste and leaving the
  box write it at once, so an address you copy right after typing holds the
  filter on screen.
- **Typing never adds a history entry.** Each write replaces the history entry
  rather than adding one, so **Back** goes where it went before you typed. A
  write keeps the roadmap and the rest of the address, and drops a `#` anchor.
  Clearing the filter, with ✕, *hidden* or *Nothing matches*' Clear the
  filter, is the one change that adds an entry, so Back undoes it. A filter
  typed after clearing replaces the cleared page's entry, and Back from it
  returns to the filter before.
- **Vantage writes an understood filter in one spelling,** its canonical text:
  a repeated term is dropped, quotes that are not needed are dropped, as in
  `"pypi"` and `path:"docs/x.md"`, and a leading `./` is written `/`, so
  `path:./docs/x.md` reads `path:/docs/x.md`. A word or a path keeps the case
  you typed it in. The address holds
  the canonical text, and the box shows it after Enter and when a link opens,
  but never while you type: what you typed stays as you typed it, so the
  caret never jumps.
- **A filter Vantage does not understand** stays in the address and the box
  exactly as written once you press Enter, or open a link that holds one, so
  you can fix it.
- **A roadmap choice and the contents column's links keep the filter,** written the same way. An address written by hand may spell it
  with `%3A` and `%2F` for `:` and `/`, and both read alike.
- **`g p` and the sidebar's planning entry open the page with no filter,**
  whatever document you were on, and **Back** returns to the filtered page,
  with the box holding its filter again.
- **Nothing remembers a filter.** It lives in the address and in the box, and
  a link that holds it is the way to share it.

#### Everything else under a filter

- The [contents column](#the-contents-column) follows the filtered sections.
- A *Blocked* question the filter keeps still names every entry it waits on,
  and the notice names each target a kept document waits on outside it.
- [Copy answers](#copy-answers) and the [agent requests](#agent-requests)
  cover only what the filter keeps, as their sections say, and with
  [several roadmaps](#several-roadmaps) the menu counts only the questions it
  keeps.
- In print, the box is left out. A line prints in its place, *Filter:
  `path:docs/design/*.md`, 18 match, 379 hidden*, so a printout always says it
  is filtered and by how much. So do *Nothing matches* and its line, without
  their buttons.
- A screen reader hears the counts when the address takes a filter, as *18
  match, 379 hidden.* and what the tooltip adds: at once on Enter, ✕ or a
  paste, and for typing once you have stopped for a second or left the box,
  followed by *Nothing matches* and its line when the filter keeps no entry.
  It hears that every entry is shown after you clear one, and the *Not
  filtered* notice for a filter Vantage does not understand. It hears nothing
  per key, however slowly you type, and nothing as the page opens. The box is
  described by the counts, by the *Not filtered* notice, by *Nothing matches*
  and its line while they show, and by its hint while that shows.

#### Filtered links

A filtered page is usually reached by a link:

- **From a document:** its [Referenced by](#referenced-by) line ends with *its
  questions on the Questions page*, which opens Questions filtered to that
  document.
- **From an agent:** `vantage-check index --filter` prints a `Planning page:`
  line
  ([Handing the human a filtered planning page](vantage-check.md#handing-the-human-a-filtered-planning-page)).
  It starts at `/.vantage/planning`, because the checker cannot know the
  address you open Vantage at. Press `/` on your planning page and paste the
  line, or put that address in front of the link, such as
  `http://localhost:8000`, and open it.
- **In [daemon mode](daemon-mode.md),** such a link has no repository in it,
  but it ends with `&space=`, the id the checker keeps in the checkout's
  `.vantage/space`
  ([What `--filter` writes](vantage-check.md#what---filter-writes)). Opened
  with an address in front, the page asks Vantage which repository holds that
  id, and opens that repository's planning page with the filter. Its address
  replaces the one you opened rather than adding a step for Back, and no list
  of repositories shows on the way, nor does anything already on screen move
  when the answer comes. The same happens when you click such a link in a
  document, a handoff note, say. Pasted into a repository's Filter box, the
  link applies its filter there, whichever repository made it.
- **A link made in a checkout Vantage does not serve,** such as a clone
  elsewhere on the machine, says so, and then lists each repository's planning
  page with the filter, one click away. If Vantage finds that clone a moment
  later, as daemon mode does a new clone in a source directory, the page opens
  its planning page by itself. In single-repository mode the page shows the
  checkout it serves, under a line saying the link was made in another one.
- **A link made in a linked worktree** opens the worktree's planning page when
  Vantage serves the worktree, and its main checkout's when Vantage serves
  only that.
- **A link whose checkout was copied whole,** `.vantage` included, names two
  repositories at once, so the page opens neither: it says how many hold the
  id and lists just those. Remove `.vantage/space` in the copy, and the next
  link made there names the copy alone.

A filtered link is for handing over, not for keeping. A later Vantage may keep
other entries for the same text, so an agent runs `vantage-check index
--filter` again rather than reuse an old link, and the counts beside the box
always say what the page in front of you shows.

A Vantage from before the filter, 0.8.1 or earlier, has no Filter box and opens
a filtered link as the whole planning page, without saying so. A page with no
counts beside its box is not filtered, and its Copy agent request has no
`Filter:` line. A static export has no planning page.

---

## Work overview

**Overview** in the sidebar opens `/.vantage/work`, or
`/.vantage/work/<encoded-repo>` in daemon mode. It reads the same planning index
as **Questions** and is read-only: stages are document claims, not verified
implementation progress. Use **Questions** for answering; both pages share a
fixed header and link to each other.

Overview offers two views via a **By roadmap** / **By stage** toggle, plus a
**Roadmap** picker when several roadmaps exist:

- **By roadmap** (the default whenever the chosen roadmap has at least one `##`
  section with linked documents): lists each `##` milestone in roadmap order
  with its opening scope line (when present), exact saved-stage counts, open
  question count, blocked item count, and an **Answer N questions →** link that
  opens **Questions** filtered to `section:"<heading>"`. Each numbered row links
  by display title to the document, shows its path, saved stage, blocker cues,
  open-question link, and inline details disclosure. A bullet whose linked
  documents are all done stays behind **Show done** until you press it; a
  bullet with any live link stays in view. The section stage counts add up only
  the rows in view, and a **N hidden** button in the section header shows the
  done rows that are folded away. Each milestone is a list with a hairline
  divider between rows, not a row of cards: the milestone heading is the
  strongest text on the page, each row's path sits on a muted line under its
  title, and the stage chip is in a right-hand column. A row's details trigger
  names what is inside it (for example *Next step · 2 linked docs*), and the
  panel is labelled **Saved next step (frontmatter)**, **Related documents**
  or **Maintenance**. A roadmap bullet whose detail runs past 420 characters
  shows it clamped with **Show more**; **Open in roadmap source** jumps to its
  line in the roadmap. **Expand sections** and **Collapse sections**
  in the toolbar open and close every section at once and leave the scope
  lines alone. Live documents not linked by the chosen roadmap sit collapsed
  below under **Not on roadmap** with exact stage counts and a **Switch to By
  stage** button.
- **By stage** (the default when no roadmap with linked sections is available):
  groups every indexed document by exact saved stage, with missing and unmapped
  stages visible and terminal/reference documents in a collapsed group. When
  active (non-`done`) documents exceed 40, **By stage** opens summary-first
  with active stage groups collapsed and exact counts visible; at 40 or fewer,
  active groups start expanded in compact responsive grids. Each tile links by
  its display title (trimmed frontmatter `title`, else first H1 as plain text,
  else filename) paired with the repository-relative path, and full saved facts
  and actions live in a keyboard-accessible disclosure that grows the tile in
  place rather than floating over neighbors. Hover a stage chip to read its
  role: for example, *DECIDED — ready (decided, ready to build)*, or *no
  configured role* when the stage has none in `.vantage.toml`.

Overview applies external index changes as they arrive: there is no Refresh
button and no waiting banner, and the counts line reads `N matching · M
documents`, or, on the roadmap with roadmap bullets matching, `N matching (D
documents, B roadmap bullets) · M documents`. Your filter, view, roadmap choice, and which stages and sections
you opened or closed stay as they are. Its local filter searches title, path, stage and next step in both **By
roadmap** and **By stage**, separately from Questions' query language. **Open
document to comment** and **Copy change request** hand proposed changes to an
agent; they do not edit source. Recent stage transitions label document
metadata or bounded Git evidence and disclose partial or unavailable history.
For the authority boundary, `deriveRoadmapBoard`, `SUMMARY_FIRST_THRESHOLD`,
date rules, provenance and limits, see
[the Work overview reference](../../docs/reference/work-overview.md).

---

## Reading it from the command line

`vantage-check index` prints the planning index of the repository the current
directory is in, so an agent sees what a person sees, with no server running.
It prints the [planning page's sections](#its-sections) as text, with the same
notices, and leaves out any that are empty: a question as its path, line,
marker and title rather than a card, and a document as its path. Each section's
heading is followed by the line the page shows under it, and `--request` prints
the [agent requests](#agent-requests) the page copies.

After the sections comes the roadmap *Needs you* follows, with each link's badge
written inline in brackets. With several roadmaps it lists them all, chooses the
one nearest the root as the page does, and takes `--roadmap <path>` to choose
another. `--filter` takes the text of the [Filter box](#filtering-the-page),
prints the filtered sections, and prints a link to the filtered page for an
agent to hand you. The options, the JSON form and the exit codes are in the
vantage-check guide's [`index` section](vantage-check.md#vantage-check-index),
and the `planning/*` rules that `check` runs over the same scan are in
[What it checks](vantage-check.md#what-it-checks).

---

## Limits

| Limit | Default | Past it |
| :--- | :--- | :--- |
| One file's size | 1 MiB | The file is skipped, and listed under *Too large* |
| Candidates in the repository | 5,000 | Nothing is scanned at all, and the planning page and `vantage-check index` say how many candidates there are and to narrow `include`. A partial index would quietly under-count, so the refusal is always visible |

Both are keys of `[planning]`
([Configuration](../reference/configuration.md#planning-documents)).

The planning page adds limits of its own, which are not settings and never
leave anything out: *Needs you* shows the [page size](#needs-you) you choose
as cards, an opened folded group its first 100 entries until you ask for all,
and a card over 32,000 characters is a [preview card](#a-questions-card) until
you ask for the whole question.

## How it stays current

- **Each page load** builds the index once, in the background, the first time
  a page needs it, and keeps it while you move from page to page. The server
  answers with one line for every candidate, but with a file's text only when
  this browser does not already hold what it found in that content
  ([below](#what-this-browser-keeps)). So the first visit fetches and scans
  every candidate, and a reload afterwards only the roadmaps and the files
  that changed.
- **A changed file** is fetched and scanned again on its own, as the live-reload
  push names it. A new file joins the index and a deleted one leaves it.
- **A change to `.vantage.toml`** rescans the whole repository, and files whose
  content has not changed are not fetched again.
- **A dropped connection** to the server means changes may have been missed,
  so when it comes back while a page is open, the whole repository is rescanned,
  and the old index stays shown until the new one is ready.
- **Retry,** on the planning page's error, rescans without what this browser
  keeps: every candidate is fetched and scanned again, and what was kept for it
  is replaced.

## What this browser keeps

To make a reload cheap, your browser keeps what Vantage read from each file, in
an [IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API)
database named `vantage-planning`. Each address Vantage is served from, host
and port, has a database of its own.

- **What it holds,** for each candidate: its path, its **content hash**, and
  whether it is a planning document. The content hash is the first 128 bits of
  the [SHA-256](https://csrc.nist.gov/pubs/fips/180-4/upd1/final) of the file's
  bytes, a fingerprint that changes whenever the content does. For a planning
  document it also holds what the index takes from it (its header, headings,
  links and questions) and the Markdown each of its question cards shows, which
  is the document's own text. A card over 32,000 characters is not kept, and
  nothing is kept for a roadmap, which is read afresh on every page load.
- **When it is used:** only when the server reports the same content hash for
  the file. An edit, a checkout or a branch switch changes the hash of every
  file it touches, and those files are fetched and scanned again.
- **When it is emptied:** all of it, whenever Vantage's code for reading these
  files changes, as it does in most releases, or your browser is upgraded, or a
  different Vantage server answers at that address: another repository started
  on the same port, or a tunnel to another machine. The next page load then
  fetches and scans everything once. Nothing kept from one server is ever sent
  to another, or shown with it. After each full read, what was kept for files
  that are no longer candidates is removed.
- **Where it lives:** in your browser profile, on the machine you browse from.
  With a [daemon](daemon-mode.md) on another machine, that puts text from its
  repositories on yours: text you can already open there.
- **To remove it,** clear the site data for Vantage's address in your
  browser's settings.

It also keeps **the roadmap you chose** on the planning page
([Several roadmaps](#several-roadmaps)), one per repository, in the browser's
`localStorage` for Vantage's address, under `vantage:planningRoadmap:`
followed by the repository's name, which is empty when Vantage serves one
repository. It holds the roadmap's path and nothing else, and only a choice
made in the menu writes it. Clearing the site data removes it too; without it,
the page opens on the roadmap nearest the root. Whether cards open unfolded
([Expand all](#a-questions-card)) is kept the same way, under
`vantage:planningCardsExpanded`; without it, they open folded. So are the page
size, under `vantage:planningPageSize`, which groups you left open, under
`vantage:planningBlockedOpen` and `vantage:planningMaintenanceOpen`, and the
kinds [Copy answers + maintenance](#copy-answers--maintenance) leaves out, under
`vantage:planningCopyLeftOut`; without it, only Ready to build is left out. A
[filter](#filtering-the-page) is not kept anywhere: it is in the page's address
and nowhere else.

A browser without IndexedDB, or whose IndexedDB is full, disabled or failing,
as in some private windows, keeps nothing. Vantage then fetches and scans
every candidate on every page load, and everything else works the same.

## When something goes wrong

- **The server cannot be reached,** or answers with anything but the index's
  own shape: no badges, no Referenced by lines and no file-tree badges, and
  every document renders exactly as it would without them. The planning page
  shows the error, with a **Retry** button.
- **A static export** from [`vantage build`](static-sites.md) is always in that
  case, because it has no server to read the files from, and its planning page
  says so.
- **The planning scan stopped:** the background thread that scans the files
  ended in the middle of a build. The planning page says so, and Retry starts
  a new one.
- **A filter Vantage does not understand:** the page applies none of it.
  While you type it, the page keeps what it shows; on Enter, or opened from a
  link, it shows every entry, under *Not filtered* and the term it could not
  read ([Filtering the page](#filtering-the-page)). `vantage-check index
  --filter` exits `2` instead, and so it does for a `path:` term that matches
  no path, which the page applies and names.
- **A filtered link opened in Vantage 0.8.1 or earlier:** the whole planning
  page, with no notice, since that release has no filter.
- **A link with `&space=` opened in Vantage 0.9.0:** in daemon mode, the list
  of each repository's planning page, with the filter, since that release does
  not read `space=`.
- **Vantage cannot say which repository holds a link's `&space=`,** as when
  the request fails: in daemon mode the page says so and lists each
  repository's planning page with the filter.
- **The comments cannot be loaded:** the planning page's sections appear
  without them, under the line *Comments could not be loaded.*, and Copy
  answers stays disabled.
- **One file cannot be read,** or its frontmatter does not parse: it is listed
  under *Unreadable* and contributes nothing, its questions included.
  Everything else is unaffected.
- **A `[planning]` table that is wrong,** such as a role outside the four: the
  server logs it and falls back to the defaults, and `vantage-check` refuses
  the file and exits `2`. An unknown key is not wrong in that way: both warn
  about it and ignore it, and read the rest of the table, since it may come
  from a newer release
  ([Configuration](../reference/configuration.md#planning-documents)).

## Related

- [Configuration](../reference/configuration.md#planning-documents): every
  `[planning]` key
- [vantage-check](vantage-check.md): `index`, its `--filter`, and the
  `planning/*` rules
- [Keyboard Shortcuts](../reference/keyboard-shortcuts.md): `g p`, `/`, and the
  rest
- [Style Guide for Agents](../reference/style-guide.md): the frontmatter keys,
  as agents are told to write them

import { renderHook, fireEvent, waitFor, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  COMMENT_HIGHLIGHT,
  useReviewHighlights,
  type InlineReviewActions,
} from "./useReviewHighlights";
import { blockVisibleText, hashBlockText } from "../lib/reviewAnchor";
import type { CommentAnchor, CommentReaction, ReviewComment } from "../types";
import { useReviewStore } from "../stores/useReviewStore";
import {
  CommentBox,
  liveBoxes,
  resetBoxesForTest,
  SAVE_PAUSE_MS,
} from "../lib/commentAutosave";

const agentAddressed: CommentReaction = {
  actor: "agent",
  kind: "addressed",
  summary: "I reworded it",
  before_text: "",
  after_text: "",
  timestamp: 10,
};

const reviewerNoted: CommentReaction = {
  actor: "reviewer",
  kind: "noted",
  summary: "Accepted",
  before_text: "",
  after_text: "",
  timestamp: 20,
};

const baseComment = (overrides: Partial<ReviewComment>): ReviewComment => ({
  id: "c1",
  comment: "please change this",
  fallback_text: "First paragraph",
  created_at: 0,
  ...overrides,
});

/** A document whose blocks carry the `data-source-line` attrs the hook anchors on. */
const DOC_HTML = `
  <p data-source-line="1">First paragraph about anchors.</p>
  <p data-source-line="5">Second paragraph about hashes.</p>
`;

let container: HTMLDivElement;

/**
 * The anchor a comment would have been created with against a live block —
 * hashed with the real helper so the hook's own lookup matches it.
 */
const anchorAt = (line: number): CommentAnchor => {
  const block = container.querySelector<HTMLElement>(
    `[data-source-line="${line}"]`,
  )!;
  return {
    source_line: line,
    block_text_hash: hashBlockText(blockVisibleText(block)),
    selection_offset: 0,
    selection_length: 0,
  };
};

/** An anchor pointing at a block that no longer exists — renders as Outdated. */
const orphanAnchor: CommentAnchor = {
  source_line: 999,
  block_text_hash: "deadbeef",
  selection_offset: 0,
  selection_length: 0,
};

let actions: InlineReviewActions;
/** What the inline boxes saved: `edit <id> <text>`, `reply <id> <text>`, … */
let saved: string[];
/** The requests a box sends, failing when `failing` is set. */
let failing: boolean;

const target = { base: "/api", path: "doc.md" };
const request = (line: string) => () =>
  failing
    ? Promise.reject(new Error("down"))
    : (saved.push(line), Promise.resolve());

const renderInline = (comments: ReviewComment[]) => {
  const ref = { current: container };
  return renderHook(
    ({ cs }: { cs: ReviewComment[] }) =>
      useReviewHighlights(ref, cs, "doc content", actions),
    { initialProps: { cs: comments } },
  );
};

/** The text of every range painted as a commented substring. */
const paintedText = () =>
  [...(CSS.highlights.get(COMMENT_HIGHLIGHT) ?? [])].map((r) =>
    (r as Range).toString(),
  );

const blockFor = (id: string) =>
  container.querySelector<HTMLElement>(`[data-review-inline-comment="${id}"]`);

beforeEach(() => {
  container = document.createElement("div");
  container.innerHTML = DOC_HTML;
  document.body.appendChild(container);

  actions = {
    onDelete: vi.fn(),
    onDismiss: vi.fn(),
    onReopen: vi.fn(),
    editBox: (c) =>
      new CommentBox(
        { kind: "edit", target, commentId: c.id, label: "Edited comment" },
        { update: (text) => request(`edit ${c.id} ${text}`)() },
        { text: c.comment, created: true },
      ),
    replyBox: (c) =>
      new CommentBox(
        {
          kind: "reply",
          target,
          commentId: c.id,
          replyId: "r1",
          label: "Reply",
        },
        {
          create: (text) =>
            request(`reply ${c.id} ${c.resolved ? "reopen " : ""}${text}`)(),
          update: (text) => request(`reply-edit ${c.id} ${text}`)(),
        },
      ),
    onCopy: vi.fn().mockResolvedValue(true),
  };
  saved = [];
  failing = false;
});

afterEach(() => {
  container.remove();
  resetBoxesForTest();
  vi.useRealTimers();
});

describe("useReviewHighlights — inline Copy", () => {
  it("renders Copy on a comment still owed to the agent and passes its id", () => {
    const comment = baseComment({ anchor: anchorAt(1), reactions: [] });
    renderInline([comment]);

    const copy = blockFor("c1")!.querySelector<HTMLElement>(
      ".review-inline-comment-copy",
    );
    expect(copy).not.toBeNull();

    fireEvent.click(copy!);
    expect(actions.onCopy).toHaveBeenCalledWith("c1");
  });

  it("reports a refused clipboard write on the button itself", async () => {
    actions.onCopy = vi.fn().mockResolvedValue(false);
    renderInline([baseComment({ anchor: anchorAt(1) })]);

    const copy = blockFor("c1")!.querySelector<HTMLElement>(
      ".review-inline-comment-copy",
    )!;
    fireEvent.click(copy);

    // A silent no-op would be indistinguishable from a dead button.
    await waitFor(() => expect(copy.textContent).toBe("Copy failed"));
  });

  it("does not render Copy once the agent has answered the current wording", () => {
    const comment = baseComment({
      anchor: anchorAt(1),
      reactions: [agentAddressed],
    });
    renderInline([comment]);

    const block = blockFor("c1");
    // The comment itself is rendered — only the Copy affordance is withheld.
    expect(block).not.toBeNull();
    expect(block!.querySelector(".review-inline-comment-copy")).toBeNull();
    expect(block!.querySelector(".review-inline-comment-reply")).not.toBeNull();
  });

  it("badges an answered comment whose anchor still resolves", () => {
    // The regression this pins: the status badge lived only inside the orphan
    // renderer, so an answered comment still anchored to its block showed no
    // status at all — two comments in the same state, one badged and one not,
    // for a reason ("is your anchor still findable") nobody is thinking about.
    renderInline([
      baseComment({ anchor: anchorAt(1), reactions: [agentAddressed] }),
    ]);

    const badge = blockFor("c1")!.querySelector(".review-status-badge");
    expect(badge).not.toBeNull();
    expect(badge!.textContent).toBe("Addressed");
  });

  it("badges a declined comment as Declined, not Addressed", () => {
    renderInline([
      baseComment({
        anchor: anchorAt(1),
        reactions: [{ ...agentAddressed, kind: "wont_fix" }],
      }),
    ]);

    const badge = blockFor("c1")!.querySelector(".review-status-badge");
    expect(badge!.textContent).toBe("Declined");
  });

  it("shows no badge while a comment is still waiting on the agent", () => {
    renderInline([baseComment({ anchor: anchorAt(1) })]);

    expect(blockFor("c1")!.querySelector(".review-status-badge")).toBeNull();
  });

  it("drops the badge back off when the reviewer replies again", () => {
    // Answered-then-replied is pending, not answered: badging it "Addressed"
    // would claim the agent had the last word when the reviewer just spoke.
    renderInline([
      baseComment({
        anchor: anchorAt(1),
        reactions: [
          agentAddressed,
          {
            actor: "reviewer",
            kind: "needs_clarification",
            summary: "still wrong",
            before_text: "",
            after_text: "",
            timestamp: 30,
          },
        ],
      }),
    ]);

    expect(blockFor("c1")!.querySelector(".review-status-badge")).toBeNull();
  });
});

describe("useReviewHighlights — outdated comments", () => {
  it("shows a comment whose block was replaced as outdated, tinting the new text of that line nowhere", () => {
    // Line 5 now holds other text than the hash the comment was filed on.
    renderInline([
      baseComment({
        anchor: {
          source_line: 5,
          block_text_hash: "deadbeef",
          selection_offset: 0,
          selection_length: 0,
        },
      }),
    ]);

    expect(
      blockFor("c1")!.classList.contains("review-inline-comment--outdated"),
    ).toBe(true);
    expect(container.querySelector(".review-highlight-block")).toBeNull();
    expect(
      container.querySelector(".review-highlight-block-divergent"),
    ).toBeNull();
    expect(useReviewStore.getState().commentsDrifted).toBe(true);
  });

  it("shows a comment as outdated, with its original quote, when its text now repeats", () => {
    // The hash agrees at the old line and at another: an identical block may
    // have taken the commented one's place, so nothing is tinted and the card
    // keeps the quote the comment was written on.
    container.innerHTML = `
      <p data-source-line="1">Choose option A</p>
      <p data-source-line="35">Choose option A</p>
    `;
    const hash = hashBlockText(blockVisibleText(container.querySelector("p")!));
    renderInline([
      baseComment({
        fallback_text: undefined,
        captured_block: "choose option a",
        anchor: {
          source_line: 1,
          block_text_hash: hash,
          selection_offset: 0,
          selection_length: 0,
        },
      }),
    ]);

    const card = blockFor("c1")!;
    expect(card.classList.contains("review-inline-comment--outdated")).toBe(
      true,
    );
    expect(container.querySelector(".review-highlight-block")).toBeNull();
    expect(card.querySelector(".review-outdated-quote")!.textContent).toBe(
      "choose option a",
    );
    expect(card.textContent).toContain("please change this");
  });

  it("offers Edit and Delete on a comment whose block is gone", () => {
    const comment = baseComment({ anchor: orphanAnchor });
    renderInline([comment]);

    const block = blockFor("c1")!;
    expect(block.classList.contains("review-inline-comment--outdated")).toBe(
      true,
    );
    // Without these the orphan can only be cleaned up from the sidebar.
    expect(block.querySelector(".review-inline-comment-edit")).not.toBeNull();
    expect(block.querySelector(".review-inline-comment-delete")).not.toBeNull();
  });

  it("says where a detached comment used to live", () => {
    // Placement is the nearest surviving block above, which is a neighborhood
    // and not a position — so it is stated rather than left to be inferred
    // from whatever block the comment happens to follow.
    renderInline([baseComment({ anchor: orphanAnchor })]);

    const locator = blockFor("c1")!.querySelector(".review-detached-locator");
    expect(locator).not.toBeNull();
    expect(locator!.textContent).toContain("999");
    expect(locator!.textContent).toContain("no longer found");
  });

  it("quotes the selected text without striking it through", () => {
    // fallback_text is the record of what the reviewer chose to comment on.
    // Struck through it read as retracted, when the text is usually still in
    // the document — just past where the anchor could follow it.
    renderInline([baseComment({ anchor: orphanAnchor })]);

    const quote = blockFor("c1")!.querySelector(".review-outdated-quote")!;
    expect(quote.textContent).toBe("First paragraph");
    expect(quote.className).not.toContain("line-through");
  });

  it("shows no turn-state badge on a detached comment awaiting the agent", () => {
    // "Outdated" used to occupy the badge slot, which is what taught an
    // anchor fact to read as a conversation state.
    renderInline([baseComment({ anchor: orphanAnchor })]);

    const block = blockFor("c1")!;
    expect(block.querySelector(".review-status-badge")).toBeNull();
    expect(block.textContent).not.toContain("Outdated");
  });

  it("badges a detached comment the agent answered as Addressed", () => {
    renderInline([
      baseComment({ anchor: orphanAnchor, reactions: [agentAddressed] }),
    ]);

    const badge = blockFor("c1")!.querySelector(".review-status-badge");
    expect(badge!.textContent).toBe("Addressed");
  });

  it("deletes an outdated comment from the document, on the second click", () => {
    renderInline([baseComment({ anchor: orphanAnchor })]);

    const btn = blockFor("c1")!.querySelector<HTMLElement>(
      ".review-inline-comment-delete",
    )!;
    // First click only arms it — delete discards the whole thread, no undo.
    fireEvent.click(btn);
    expect(actions.onDelete).not.toHaveBeenCalled();
    expect(btn.textContent).toBe("Delete?");

    // The confirm ignores a second click inside one gesture (a physical
    // double-click), so move the clock past that window.
    const base = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => base + 1000);
    fireEvent.click(btn);
    expect(actions.onDelete).toHaveBeenCalledWith("c1");
  });

  it("edits an outdated comment from the document", () => {
    renderInline([baseComment({ anchor: orphanAnchor })]);
    const block = blockFor("c1")!;

    fireEvent.click(
      block.querySelector<HTMLElement>(".review-inline-comment-edit")!,
    );
    const area = block.querySelector<HTMLTextAreaElement>(
      ".review-inline-edit-area",
    )!;
    fireEvent.input(area, { target: { value: "reworded request" } });
    fireEvent.click(block.querySelector<HTMLElement>(".comment-box-close")!);

    expect(saved).toEqual(["edit c1 reworded request"]);
  });
});

describe("useReviewHighlights — comment bodies are sanitized", () => {
  // Comment text reaches the document through `innerHTML`. A comment is written
  // by whoever can write the review file — and, once the `oq` button ships, by
  // whatever a served document says — so it is untrusted input at this sink.
  const PAYLOAD = [
    "<img src=x onerror=alert(1)>",
    '<a href="javascript:alert(1)">click</a>',
    "<script>alert(1)</script>",
    '<iframe src="https://e.test"></iframe>',
    "<svg onload=alert(1)></svg>",
    "[link](javascript:alert(1))",
  ].join("\n\n");

  /** Everything that must not survive into the live DOM, from any renderer. */
  const expectInert = (el: HTMLElement) => {
    expect(el.innerHTML).not.toMatch(/\son[a-z]+\s*=/i);
    expect(el.innerHTML.toLowerCase()).not.toContain("javascript:");
    expect(el.querySelector("script")).toBeNull();
    expect(el.querySelector("iframe")).toBeNull();
    expect(el.querySelector("svg")).toBeNull();
    expect(el.querySelector("img")).toBeNull();
  };

  it("renders an anchored comment body inert", () => {
    renderInline([baseComment({ comment: PAYLOAD, anchor: anchorAt(1) })]);
    expectInert(blockFor("c1")!);
  });

  it("renders an outdated comment body inert", () => {
    renderInline([baseComment({ comment: PAYLOAD, anchor: orphanAnchor })]);
    expectInert(blockFor("c1")!);
  });

  it("renders a resolved comment body inert", () => {
    renderInline([
      baseComment({ comment: PAYLOAD, anchor: anchorAt(1), resolved: true }),
    ]);
    expectInert(blockFor("c1")!);
  });

  it("renders a thread reply summary inert", () => {
    renderInline([
      baseComment({
        anchor: anchorAt(1),
        reactions: [{ ...agentAddressed, summary: PAYLOAD }],
      }),
    ]);
    const thread = blockFor("c1")!.querySelector<HTMLElement>(".review-thread");
    expect(thread).not.toBeNull();
    expectInert(thread!);
  });

  it("still renders the markdown a reviewer actually writes", () => {
    renderInline([
      baseComment({
        comment: "**fix** the `parse()` call, see [docs](docs/design/x.md)",
        anchor: anchorAt(1),
      }),
    ]);
    const text = blockFor("c1")!.querySelector<HTMLElement>(
      ".review-inline-comment-text",
    )!;
    expect(text.querySelector("strong")!.textContent).toBe("fix");
    expect(text.querySelector("code")!.textContent).toBe("parse()");
    expect(text.querySelector("a")!.getAttribute("href")).toBe(
      "docs/design/x.md",
    );
  });
});

describe("useReviewHighlights — commentsDrifted", () => {
  // The one signal the header shows about a document changing under a review.
  // Every case here is a content comparison with a definite answer both ways —
  // which is the whole point of deriving it from anchor hashes rather than from a
  // files_changed push, whose arrival cannot distinguish an agent answering from
  // the reviewer's own editor saving.
  const drifted = () => useReviewStore.getState().commentsDrifted;

  beforeEach(() => {
    useReviewStore.setState({ commentsDrifted: false });
  });

  it("is false when every comment's block still holds its original text", () => {
    renderInline([baseComment({ anchor: anchorAt(1) })]);
    expect(drifted()).toBe(false);
  });

  it("is true when the commented block was rewritten in place", () => {
    const comment = baseComment({ anchor: anchorAt(1) });
    container.querySelector('[data-source-line="1"]')!.textContent =
      "First paragraph, rewritten by an agent.";
    renderInline([comment]);
    expect(drifted()).toBe(true);
  });

  it("is true when the commented block is gone entirely", () => {
    renderInline([baseComment({ anchor: orphanAnchor })]);
    expect(drifted()).toBe(true);
  });

  it("is false when the block only moved — the text is intact", () => {
    // The neighbor walk re-anchors identical text a few lines away. The comment
    // is still about what it was about, so this must not read as drift.
    const comment = baseComment({ anchor: anchorAt(5) });
    const block = container.querySelector('[data-source-line="5"]')!;
    block.setAttribute("data-source-line", "7");
    renderInline([comment]);
    expect(drifted()).toBe(false);
  });

  it("ignores drift under a comment the agent already answered", () => {
    // Nothing is waiting on the agent, so stale context is not the reviewer's
    // problem — flagging it would make the signal fire on documents that have
    // simply moved on since a finished thread.
    const comment = baseComment({
      anchor: anchorAt(1),
      reactions: [agentAddressed],
    });
    container.querySelector('[data-source-line="1"]')!.textContent =
      "rewritten";
    renderInline([comment]);
    expect(drifted()).toBe(false);
  });

  it("ignores drift under a resolved comment", () => {
    const comment = baseComment({ anchor: orphanAnchor, resolved: true });
    renderInline([comment]);
    expect(drifted()).toBe(false);
  });

  it("does not claim drift for a legacy comment that has no anchor", () => {
    // With no recorded hash there is nothing to compare: the document may be
    // untouched. Saying "changed" here would be a guess.
    renderInline([baseComment({ anchor: undefined })]);
    expect(drifted()).toBe(false);
  });

  it("clears once the document is edited back to the commented text", () => {
    const comment = baseComment({ anchor: anchorAt(1) });
    const block = container.querySelector('[data-source-line="1"]')!;
    const original = block.textContent!;
    block.textContent = "First paragraph, rewritten by an agent.";

    const { rerender } = renderInline([comment]);
    expect(drifted()).toBe(true);

    // Falsifiable in both directions: restoring the text retracts the claim.
    block.textContent = original;
    rerender({ cs: [comment] });
    expect(drifted()).toBe(false);
  });

  it("is false when there are no comments at all", () => {
    useReviewStore.setState({ commentsDrifted: true });
    renderInline([]);
    expect(drifted()).toBe(false);
  });
});

describe("useReviewHighlights — resolved comments", () => {
  // anchorAt reads the container, so the comment is built per-test.
  const seedResolved = () =>
    renderInline([
      baseComment({
        id: "r1",
        comment: "archive me please",
        anchor: anchorAt(1),
        resolved: true,
        reactions: [agentAddressed, reviewerNoted],
      }),
    ]);

  it("renders each resolved comment's text, not just a count", () => {
    seedResolved();

    const bar = container.querySelector(".review-resolved-indicator")!;
    expect(bar.textContent).toContain("1 dismissed comment");

    const block = blockFor("r1");
    expect(block).not.toBeNull();
    expect(block!.closest(".review-resolved-list")).not.toBeNull();
    expect(block!.textContent).toContain("archive me please");
  });

  it("reopens a resolved comment from the document", () => {
    seedResolved();

    const reopen = blockFor("r1")!.querySelector<HTMLElement>(
      ".review-inline-comment-reopen",
    );
    expect(reopen).not.toBeNull();

    fireEvent.click(reopen!);
    expect(actions.onReopen).toHaveBeenCalledWith("r1");
  });

  it("expands and collapses the resolved section when the bar is clicked", () => {
    seedResolved();

    const bar = container.querySelector<HTMLElement>(
      ".review-resolved-indicator",
    )!;
    const list = container.querySelector<HTMLElement>(".review-resolved-list")!;
    const before = list.style.display;

    fireEvent.click(bar);
    const after = list.style.display;
    expect(after).not.toBe(before);

    // Restore the module-level open state so test order stays irrelevant.
    fireEvent.click(bar);
    expect(list.style.display).toBe(before);
  });

  it("omits a legacy 'noted' turn and keeps the remaining summaries paired", () => {
    // The fixture's thread is [agent addressed, reviewer noted]. Only the agent
    // turn renders — and it must still carry its OWN summary. The entries are
    // keyed by data-thread-idx precisely so skipping a turn cannot slide every
    // later summary up under the wrong speaker's badge.
    seedResolved();

    const block = blockFor("r1")!;
    const badges = block.querySelectorAll(".review-thread-badge");
    expect(badges).toHaveLength(1);
    expect(badges[0].textContent).toBe("Agent");
    expect(block.textContent).not.toContain("You accepted");

    const entry = block.querySelector(".review-thread-entry")!;
    expect(entry.getAttribute("data-thread-idx")).toBe("0");
    expect(entry.querySelector(".review-thread-text")!.textContent).toBe(
      agentAddressed.summary,
    );
  });
});

describe("useReviewHighlights — boxes that save as you type", () => {
  const openBox = (kind: "edit" | "reply", id = "c1") => {
    fireEvent.click(
      blockFor(id)!.querySelector<HTMLElement>(
        kind === "edit"
          ? ".review-inline-comment-edit"
          : ".review-inline-comment-reply",
      )!,
    );
    return blockFor(id)!.querySelector<HTMLTextAreaElement>(
      kind === "edit"
        ? ".review-inline-edit-area"
        : ".review-inline-reply-area",
    )!;
  };
  const type = (area: HTMLTextAreaElement, value: string) =>
    fireEvent.input(area, { target: { value } });

  it("has Close, the hint, and no Save or Cancel", () => {
    renderInline([baseComment({ anchor: anchorAt(1) })]);
    openBox("edit");
    const block = blockFor("c1")!;
    expect(block.querySelector(".comment-box-close")?.textContent).toBe(
      "Close",
    );
    expect(block.querySelector(".comment-box-hint")?.textContent).toMatch(
      /^(Ctrl|⌘)\+Enter or Esc closes$/,
    );
    const words = [...block.querySelectorAll("button")].map(
      (b) => b.textContent,
    );
    expect(words).not.toContain("Save");
    expect(words).not.toContain("Cancel");
  });

  it("saves an edit a second after typing pauses, and says so", async () => {
    vi.useFakeTimers();
    renderInline([baseComment({ anchor: anchorAt(1) })]);
    const area = openBox("edit");
    type(area, "reworded");
    expect(saved).toEqual([]);
    await vi.advanceTimersByTimeAsync(SAVE_PAUSE_MS);
    expect(saved).toEqual(["edit c1 reworded"]);
    const status = blockFor("c1")!.querySelector(".comment-box-status")!;
    expect(status.textContent).toBe("Saved just now");
    expect(status.className).toBe("comment-box-status");
    type(area, "reworded again");
    await vi.advanceTimersByTimeAsync(SAVE_PAUSE_MS);
    expect(status.textContent).toBe("Saved just now");
    expect(status.className).toBe("comment-box-status");
  });

  it("saves on Esc and closes, keeping the text", async () => {
    const { rerender } = renderInline([baseComment({ anchor: anchorAt(1) })]);
    const area = openBox("edit");
    type(area, "kept on Esc");
    fireEvent.keyDown(area, { key: "Escape" });
    await waitFor(() => expect(saved).toEqual(["edit c1 kept on Esc"]));
    expect(
      blockFor("c1")!.querySelector(".review-inline-edit-area"),
    ).toBeNull();
    rerender({
      cs: [baseComment({ anchor: anchorAt(1), comment: "kept on Esc" })],
    });
    expect(
      blockFor("c1")!.querySelector(".review-inline-comment-text")?.textContent,
    ).toContain("kept on Esc");
  });

  it("closes on Ctrl+Enter, saving what it holds", async () => {
    renderInline([baseComment({ anchor: anchorAt(1) })]);
    const area = openBox("edit");
    type(area, "sent with the keys");
    fireEvent.keyDown(area, { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(saved).toEqual(["edit c1 sent with the keys"]));
  });

  it("never saves empty text from an edit box, and says so", async () => {
    vi.useFakeTimers();
    renderInline([baseComment({ anchor: anchorAt(1) })]);
    const area = openBox("edit");
    type(area, "   ");
    await vi.advanceTimersByTimeAsync(SAVE_PAUSE_MS * 10);
    expect(saved).toEqual([]);
    expect(
      blockFor("c1")!.querySelector(".comment-box-status")?.textContent,
    ).toBe("Empty text is not saved");
    fireEvent.keyDown(area, { key: "Escape" });
    await vi.advanceTimersByTimeAsync(SAVE_PAUSE_MS);
    expect(saved).toEqual([]);
  });

  it("creates a reply once, then edits it in place", async () => {
    vi.useFakeTimers();
    const answered = baseComment({
      anchor: anchorAt(1),
      reactions: [agentAddressed],
    });
    renderInline([answered]);
    const area = openBox("reply");
    type(area, "still");
    await vi.advanceTimersByTimeAsync(SAVE_PAUSE_MS);
    type(area, "still unclear");
    await vi.advanceTimersByTimeAsync(SAVE_PAUSE_MS);
    expect(saved).toEqual(["reply c1 still", "reply-edit c1 still unclear"]);
  });

  it("reopens a dismissed comment with its first save, and keeps the box where it is", async () => {
    vi.useFakeTimers();
    const dismissed = baseComment({ anchor: anchorAt(1), resolved: true });
    const { rerender } = renderInline([dismissed]);
    // The dismissed comments are folded behind their bar.
    fireEvent.click(container.querySelector(".review-resolved-indicator")!);
    const area = openBox("reply");
    type(area, "not fixed");
    await vi.advanceTimersByTimeAsync(SAVE_PAUSE_MS);
    expect(saved).toEqual(["reply c1 reopen not fixed"]);

    // The save's push: the comment is open again, and the box stays put.
    rerender({ cs: [{ ...dismissed, resolved: false }] });
    const list = container.querySelector(".review-resolved-list")!;
    expect(list.querySelector(".review-inline-reply-area")).toBe(area);
    expect(document.activeElement).toBe(area);
  });

  it("keeps focus, caret, selection and scroll through every rebuild", () => {
    const comment = baseComment({ anchor: anchorAt(1) });
    const { rerender } = renderInline([comment]);
    const area = openBox("edit");
    type(area, "a sentence still being written");
    area.focus();
    area.setSelectionRange(2, 10, "backward");
    area.scrollTop = 7;

    // A save's echo, and the push it causes in every tab: a fresh array, and
    // the whole layer torn down and built again.
    rerender({ cs: [{ ...comment, comment: "a sentence still" }] });
    rerender({
      cs: [
        { ...comment, comment: "a sentence still" },
        baseComment({ id: "c2", anchor: anchorAt(5) }),
      ],
    });

    const after = blockFor("c1")!.querySelector<HTMLTextAreaElement>(
      ".review-inline-edit-area",
    );
    expect(after).toBe(area);
    expect(after!.value).toBe("a sentence still being written");
    expect(document.activeElement).toBe(area);
    expect([area.selectionStart, area.selectionEnd]).toEqual([2, 10]);
    expect(area.selectionDirection).toBe("backward");
    expect(area.scrollTop).toBe(7);
    // The comment's own text stays hidden behind the box.
    expect(
      blockFor("c1")!.querySelector<HTMLElement>(".review-inline-comment-text")!
        .style.display,
    ).toBe("none");
  });

  it("hides the reply it is still editing, once that reply is saved", () => {
    const answered = baseComment({
      anchor: anchorAt(1),
      reactions: [agentAddressed],
    });
    const { rerender } = renderInline([answered]);
    openBox("reply");
    rerender({
      cs: [
        {
          ...answered,
          reactions: [
            agentAddressed,
            { ...reviewerNoted, kind: "needs_clarification", id: "r1" },
          ],
        },
      ],
    });
    const entry = blockFor("c1")!.querySelector<HTMLElement>(
      '[data-review-reply-id="r1"]',
    )!;
    expect(entry.style.display).toBe("none");
  });

  it("says Not saved, retrying, and saves once the server is back", async () => {
    vi.useFakeTimers();
    renderInline([baseComment({ anchor: anchorAt(1) })]);
    const area = openBox("edit");
    failing = true;
    type(area, "while down");
    await vi.advanceTimersByTimeAsync(SAVE_PAUSE_MS);
    const status = blockFor("c1")!.querySelector(".comment-box-status")!;
    expect(status.textContent).toBe("Not saved, retrying");
    expect(status.classList).toContain("comment-box-status--retrying");
    expect(area.value).toBe("while down");
    failing = false;
    await vi.advanceTimersByTimeAsync(2000);
    expect(saved).toEqual(["edit c1 while down"]);
    expect(status.textContent).toBe("Saved just now");
  });

  it("closes a box whose comment is gone, and the box still saves its text", async () => {
    const comment = baseComment({ anchor: anchorAt(1) });
    const { rerender } = renderInline([comment]);
    type(openBox("edit"), "typed before it went");
    rerender({ cs: [] });
    await waitFor(() =>
      expect(saved).toEqual(["edit c1 typed before it went"]),
    );
  });

  it("closes every box when the document goes, saving what each holds", async () => {
    const { unmount } = renderInline([baseComment({ anchor: anchorAt(1) })]);
    type(openBox("edit"), "left mid-thought");
    unmount();
    await waitFor(() => expect(saved).toEqual(["edit c1 left mid-thought"]));
    expect(liveBoxes()).toEqual([]);
  });
});

describe("useReviewHighlights — a comment an open new-comment box owns", () => {
  it("hides the card and its highlight while the box is open, and draws them on close", async () => {
    const comment = baseComment({ anchor: anchorAt(1) });
    const { rerender } = renderInline([comment]);
    expect(blockFor("c1")).not.toBeNull();
    expect(container.querySelector(".review-highlight-block")).not.toBeNull();

    const box = new CommentBox(
      { kind: "comment", target, commentId: "c1", label: "New comment" },
      { update: (text) => request(`update c1 ${text}`)() },
      { text: comment.comment, created: true },
    );
    act(() => box.open());
    await waitFor(() => expect(blockFor("c1")).toBeNull());
    expect(container.querySelector(".review-highlight-block")).toBeNull();

    // A save landing while the box is open must not draw it either.
    rerender({ cs: [{ ...comment, comment: "half typed" }] });
    expect(blockFor("c1")).toBeNull();

    act(() => box.close());
    await waitFor(() => expect(blockFor("c1")).not.toBeNull());
    expect(container.querySelector(".review-highlight-block")).not.toBeNull();
  });
});

describe("useReviewHighlights — only one delete is ever armed", () => {
  const ARMED = "review-inline-comment-delete--armed";

  const deleteBtnFor = (id: string) =>
    container.querySelector<HTMLElement>(
      `[data-review-inline-comment="${id}"] .review-inline-comment-delete`,
    )!;

  it("resets a previously armed button when another one is armed", () => {
    const a = baseComment({ id: "a1", anchor: anchorAt(1) });
    const b = baseComment({ id: "b1", anchor: anchorAt(5) });
    renderInline([a, b]);

    fireEvent.click(deleteBtnFor("a1"));
    expect(deleteBtnFor("a1").classList.contains(ARMED)).toBe(true);

    fireEvent.click(deleteBtnFor("b1"));

    // Two buttons reading "Delete?" at once would imply both are armed; only
    // one is, so clicking the stale-looking one merely re-arms it.
    expect(deleteBtnFor("b1").classList.contains(ARMED)).toBe(true);
    expect(deleteBtnFor("a1").classList.contains(ARMED)).toBe(false);
    expect(deleteBtnFor("a1").textContent).toBe("×");
    expect(actions.onDelete).not.toHaveBeenCalled();
  });
});

describe("useReviewHighlights — armed delete across a rebuild", () => {
  /** Comfortably past the hook's minimum gap between arming and accepting. */
  const PAST_CONFIRM_FLOOR = 1000;
  const ARMED_CLASS = "review-inline-comment-delete--armed";

  // The clock is driven by hand: the arm is timestamped, and both the
  // double-click floor and the arm's expiry are measured against Date.now().
  let now = 0;

  const deleteBtn = (id: string) =>
    blockFor(id)!.querySelector<HTMLElement>(".review-inline-comment-delete")!;

  beforeEach(() => {
    now = 1_700_000_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
  });

  afterEach(() => {
    // The arm is module-level state, so it outlives the test that set it — and
    // the click handler trusts it without re-checking expiry. Left behind, it
    // would make the *first* delete click of a later test destructive. Clear it
    // the only way the module offers: click until the button reports itself
    // disarmed. One click makes this button the armed one if it wasn't; the
    // next, past the floor, confirms and clears it.
    container
      .querySelectorAll<HTMLElement>(".review-inline-comment-delete--armed")
      .forEach((btn) => {
        for (let i = 0; i < 2 && btn.classList.contains(ARMED_CLASS); i++) {
          now += PAST_CONFIRM_FLOOR;
          fireEvent.click(btn);
        }
        expect(btn.classList.contains(ARMED_CLASS)).toBe(false);
      });
    vi.restoreAllMocks();
  });

  it("stays armed when a store write rebuilds the inline layer", () => {
    const target = baseComment({ id: "d1", anchor: anchorAt(1) });
    const { rerender } = renderInline([target]);

    fireEvent.click(deleteBtn("d1"));
    expect(deleteBtn("d1").textContent).toBe("Delete?");

    // Any store write — an agent reaction landing, a reply saving — hands the
    // hook a fresh array and tears the whole inline layer down. That happens
    // constantly, and it used to land between the reviewer's two clicks.
    rerender({ cs: [target, baseComment({ id: "d2", anchor: anchorAt(5) })] });

    expect(deleteBtn("d1").textContent).toBe("Delete?");
    expect(actions.onDelete).not.toHaveBeenCalled();
  });

  it("deletes on the next click after the rebuild, without re-arming first", () => {
    const target = baseComment({ id: "d1", anchor: anchorAt(1) });
    const { rerender } = renderInline([target]);

    fireEvent.click(deleteBtn("d1"));
    rerender({ cs: [{ ...target }] });

    now += PAST_CONFIRM_FLOOR;
    fireEvent.click(deleteBtn("d1"));

    expect(actions.onDelete).toHaveBeenCalledWith("d1");
  });

  it("still refuses a physical double-click that straddles the rebuild", () => {
    const target = baseComment({ id: "d1", anchor: anchorAt(1) });
    const { rerender } = renderInline([target]);

    fireEvent.click(deleteBtn("d1"));
    rerender({ cs: [{ ...target }] });

    // Both clicks of one gesture arrive within the floor; the second must not
    // delete just because the rebuild happened in between.
    fireEvent.click(deleteBtn("d1"));

    expect(actions.onDelete).not.toHaveBeenCalled();
    expect(deleteBtn("d1").textContent).toBe("Delete?");
  });

  it("arms only the comment that was clicked", () => {
    const armedOne = baseComment({ id: "d1", anchor: anchorAt(1) });
    const other = baseComment({
      id: "d2",
      comment: "a different request",
      anchor: anchorAt(5),
    });
    const { rerender } = renderInline([armedOne, other]);

    fireEvent.click(deleteBtn("d1"));
    rerender({ cs: [{ ...armedOne }, { ...other }] });

    expect(deleteBtn("d2").textContent).toBe("×");
    expect(deleteBtn("d2").classList.contains(ARMED_CLASS)).toBe(false);

    // And the neighbor's first click only arms it, even well past the floor.
    now += PAST_CONFIRM_FLOOR;
    fireEvent.click(deleteBtn("d2"));
    expect(actions.onDelete).not.toHaveBeenCalled();
  });
});

describe("useReviewHighlights — a comment card inside a toned section", () => {
  // The card is inserted as a *sibling* between two stamped blocks, and the
  // section's vertical rule is drawn per member with a fixed 2.5rem upward
  // bleed. A card is far taller than that, so a card that does not carry the
  // tone breaks the rule for its own height and the section reads as two.
  // Geometry is unobservable here (jsdom cannot compute a `::before`); what is
  // asserted is the stamping the CSS keys off.
  const TONED_DOC = `
    <h2 data-source-line="1" data-vantage-tone="warning" data-vantage-run="start">Migration path</h2>
    <p data-source-line="3" data-vantage-tone="warning" data-vantage-run="middle">Body of the section.</p>
    <p data-source-line="5" data-vantage-tone="warning" data-vantage-run="end">The last block.</p>
    <p data-source-line="7">An untoned paragraph.</p>
  `;

  beforeEach(() => {
    container.innerHTML = TONED_DOC;
  });

  it("carries the host block's tone onto the card, as a run member", () => {
    renderInline([baseComment({ anchor: anchorAt(3) })]);

    const card = blockFor("c1")!;
    expect(card.getAttribute("data-vantage-tone")).toBe("warning");
    // Always `middle`: a card inserted into a run is never its first or last
    // member, and `middle` is what makes the rule bleed up to meet the block
    // above it.
    expect(card.getAttribute("data-vantage-run")).toBe("middle");
  });

  it("leaves a card after the last member unstamped", () => {
    // Stamping here would hang the section's rule *below* the section — a
    // visible defect, where the gap it would close is only a discontinuity.
    renderInline([baseComment({ anchor: anchorAt(5) })]);

    const card = blockFor("c1")!;
    expect(card.hasAttribute("data-vantage-tone")).toBe(false);
    expect(card.hasAttribute("data-vantage-run")).toBe(false);
  });

  it("leaves a card on an untoned block alone", () => {
    renderInline([baseComment({ anchor: anchorAt(7) })]);

    expect(blockFor("c1")!.hasAttribute("data-vantage-tone")).toBe(false);
  });

  it("carries the tone onto a detached card too, where it has a block", () => {
    // An outdated comment is placed after the nearest surviving block above,
    // which puts it inside the run just the same.
    renderInline([
      baseComment({
        anchor: {
          source_line: 4,
          block_text_hash: "deadbeef",
          selection_offset: 0,
          selection_length: 0,
        },
      }),
    ]);

    const card = blockFor("c1")!;
    expect(card.classList.contains("review-inline-comment--outdated")).toBe(
      true,
    );
    expect(card.getAttribute("data-vantage-tone")).toBe("warning");
    expect(card.getAttribute("data-vantage-run")).toBe("middle");
  });
});

describe("useReviewHighlights — comments on table cells", () => {
  /**
   * Two rows whose cells share their row's line. Their cells differ ("120ms"
   * and "95ms" in one column), so each cell's hash picks exactly one candidate
   * rather than merely finding one; a repeated hash is rejected, not guessed.
   */
  const TABLE_DOC = `
    <p data-source-line="1">Before the table.</p>
    <table data-source-line="3">
      <thead><tr data-source-line="3">
        <th data-source-line="3">Engine</th><th data-source-line="3">Latency</th>
      </tr></thead>
      <tbody>
        <tr data-source-line="5">
          <td data-source-line="5">whisper.cpp</td><td data-source-line="5">120ms</td>
        </tr>
        <tr data-source-line="6">
          <td data-source-line="6">faster-whisper</td><td data-source-line="6">95ms</td>
        </tr>
      </tbody>
    </table>
    <p data-source-line="8">After the table.</p>
  `;

  /** The anchor a click on the cell holding `text` would have produced. */
  const cellAnchor = (text: string): CommentAnchor => {
    const cell = Array.from(
      container.querySelectorAll<HTMLElement>("td, th"),
    ).find((c) => c.textContent === text)!;
    return {
      source_line: Number.parseInt(cell.getAttribute("data-source-line")!, 10),
      block_text_hash: hashBlockText(blockVisibleText(cell)),
      selection_offset: 0,
      selection_length: 0,
    };
  };

  const cellFor = (text: string) =>
    Array.from(container.querySelectorAll<HTMLElement>("td, th")).find(
      (c) => c.textContent === text,
    )!;

  beforeEach(() => {
    container.innerHTML = TABLE_DOC;
  });

  it("highlights the cell the comment was written on, and no other", () => {
    renderInline([baseComment({ anchor: cellAnchor("whisper.cpp") })]);

    expect(
      cellFor("whisper.cpp").classList.contains("review-highlight-block"),
    ).toBe(true);
    expect(
      cellFor("faster-whisper").classList.contains("review-highlight-block"),
    ).toBe(false);
    expect(
      container
        .querySelector("table")!
        .classList.contains("review-highlight-block"),
    ).toBe(false);
  });

  it("picks the right cell when a whole row shares one source line", () => {
    // Both cells of row 5 are indexed under line 5. Document order alone would
    // hand back the last of them for either comment.
    renderInline([baseComment({ anchor: cellAnchor("120ms") })]);

    expect(cellFor("120ms").classList.contains("review-highlight-block")).toBe(
      true,
    );
    expect(
      cellFor("whisper.cpp").classList.contains("review-highlight-block"),
    ).toBe(false);
  });

  it("places the card after the table, not between two cells", () => {
    // A `<div>` inserted as a sibling of a `<td>` is hoisted out of the table by
    // HTML parsing rules — the card lands above the table, detached from the row
    // it answers, and the table's layout shifts under it.
    renderInline([baseComment({ anchor: cellAnchor("whisper.cpp") })]);

    const card = blockFor("c1")!;
    expect(card.parentElement).toBe(container);
    expect(card.previousElementSibling!.tagName).toBe("TABLE");
    expect(card.closest("table")).toBeNull();
  });

  it("does not claim drift for a comment on an untouched cell", () => {
    renderInline([baseComment({ anchor: cellAnchor("120ms") })]);

    expect(useReviewStore.getState().commentsDrifted).toBe(false);
  });

  it("drifts the one comment whose cell was rewritten, and only that one", () => {
    // The gain over anchoring a table comment to the whole table: an edit to one
    // cell used to change the table's hash, and so every comment on the table.
    // Which cell of the row carries the faint tint is deliberately not asserted
    // — with the commented text gone there is nothing left to tell one cell of a
    // row from another, and `blockAtLine` says so.
    const comments = [
      baseComment({ id: "c1", anchor: cellAnchor("whisper.cpp") }),
      baseComment({ id: "c2", anchor: cellAnchor("faster-whisper") }),
    ];
    const { rerender } = renderInline(comments);
    cellFor("whisper.cpp").textContent = "whisper.cpp (metal)";
    rerender({ cs: [...comments] });

    expect(useReviewStore.getState().commentsDrifted).toBe(true);
    expect(
      cellFor("faster-whisper").classList.contains("review-highlight-block"),
    ).toBe(true);
    expect(
      cellFor("faster-whisper").classList.contains(
        "review-highlight-block-divergent",
      ),
    ).toBe(false);
    // Both cards are still outside the table.
    expect(blockFor("c1")!.closest("table")).toBeNull();
    expect(blockFor("c2")!.closest("table")).toBeNull();
  });

  it("still anchors a comment on the table as a whole", () => {
    // What a click between cells, or on an empty one, produces.
    const table = container.querySelector<HTMLElement>("table")!;
    renderInline([
      baseComment({
        anchor: {
          source_line: 3,
          block_text_hash: hashBlockText(blockVisibleText(table)),
          selection_offset: 0,
          selection_length: 0,
        },
      }),
    ]);

    expect(table.classList.contains("review-highlight-block")).toBe(true);
    expect(blockFor("c1")!.previousElementSibling).toBe(table);
  });
});

describe("useReviewHighlights — a selection spanning a link", () => {
  // A range can hold a whole link. When the highlight was a <mark> the pass
  // removed before each rebuild, flattening it to its text took the link off
  // the page; the painted range must still cover the link after a rebuild.
  const LINKED = `<p data-source-line="1">See <a href="x.md">the design</a> for the reasons.</p>`;

  const spanningAnchor = (): CommentAnchor => ({
    source_line: 1,
    block_text_hash: hashBlockText(
      blockVisibleText(container.querySelector<HTMLElement>("p")!),
    ),
    selection_offset: 0,
    selection_length: "see the design for".length,
  });

  it("keeps the link through a rebuild", () => {
    container.innerHTML = LINKED;
    const anchor = spanningAnchor();
    const { rerender } = renderInline([baseComment({ anchor })]);
    expect(paintedText()).toEqual(["See the design for"]);

    // A store write re-runs the pass, which clears what it painted first.
    rerender({ cs: [baseComment({ anchor, comment: "edited" })] });

    const block = container.querySelector<HTMLElement>("p")!;
    expect(block.querySelector('a[href="x.md"]')?.textContent).toBe(
      "the design",
    );
    expect(hashBlockText(blockVisibleText(block))).toBe(anchor.block_text_hash);
    expect(paintedText()).toEqual(["See the design for"]);
  });
});

// Seam 2: a comment bound to a named question (question_id) must only be
// painted on a block inside that question's DOM unit. If the hash matches a
// block in a different question's unit (because A moved away and B now holds
// A's old text at A's old line), the comment must be outdated — not painted
// on B.
describe("useReviewHighlights — bound comment question_id scope", () => {
  /**
   * A document after A moved to line 35 and changed its text; B (OQ-B) now
   * sits at line 10 holding the same text A had when the comment was filed.
   */
  const AFTER_DOC = `
    <p data-source-line="10" data-vantage-question="true" id="OQ-B">Choose option A</p>
    <p data-source-line="20">Some body text.</p>
    <p data-source-line="35" data-vantage-question="true" id="OQ-A">Choose option C</p>
  `;

  /** Anchor as it was created before A moved: hash of "Choose option A" at line 10. */
  const anchorOldA = (): CommentAnchor => {
    const p = document.createElement("p");
    p.textContent = "Choose option A";
    return {
      source_line: 10,
      block_text_hash: hashBlockText(blockVisibleText(p)),
      selection_offset: 0,
      selection_length: 0,
    };
  };

  beforeEach(() => {
    container.innerHTML = AFTER_DOC;
  });

  it("does not paint B when a bound comment's hash matches B's current text", () => {
    // Without the seam-2 fix, resolveCommentBlock would return B's block
    // (its hash matches the anchor) and the comment would highlight B.
    const comment = baseComment({ anchor: anchorOldA(), question_id: "OQ-A" });
    renderInline([comment]);

    const bBlock = container.querySelector<HTMLElement>(
      'p[data-source-line="10"]',
    )!;
    expect(bBlock.classList.contains("review-highlight-block")).toBe(false);
    expect(
      blockFor("c1")!.classList.contains("review-inline-comment--outdated"),
    ).toBe(true);
  });

  it("resolves repeated text only inside the uniquely named question, never the old line in another unit", () => {
    container.innerHTML = `
      <p data-source-line="10" data-vantage-question="true" id="OQ-B">Choose option A</p>
      <p data-source-line="20" data-vantage-question="true" id="OQ-A">Choose option A</p>
    `;
    // A moved; B took its old line with the identical words.
    renderInline([baseComment({ anchor: anchorOldA(), question_id: "OQ-A" })]);
    expect(container.querySelector('p[data-source-line="10"]')).not.toHaveClass(
      "review-highlight-block",
    );
    expect(container.querySelector('p[data-source-line="20"]')).toHaveClass(
      "review-highlight-block",
    );
    expect(blockFor("c1")).not.toHaveClass("review-inline-comment--outdated");
  });

  it("still refuses repeated matching blocks inside the same named question", () => {
    container.innerHTML = `
      <p data-source-line="10" data-vantage-question="true" id="OQ-A">Choose option A</p>
      <p data-source-line="20">Choose option A</p>
    `;
    renderInline([baseComment({ anchor: anchorOldA(), question_id: "OQ-A" })]);
    expect(container.querySelectorAll(".review-highlight-block")).toHaveLength(
      0,
    );
    expect(blockFor("c1")).toHaveClass("review-inline-comment--outdated");
  });

  it("paints the comment normally when the resolved block IS inside its question's unit", () => {
    // A comment filed on OQ-B (line 10) should still paint on B's block.
    const comment = baseComment({ anchor: anchorOldA(), question_id: "OQ-B" });
    renderInline([comment]);

    const bBlock = container.querySelector<HTMLElement>(
      'p[data-source-line="10"]',
    )!;
    expect(bBlock.classList.contains("review-highlight-block")).toBe(true);
    expect(
      blockFor("c1")!.classList.contains("review-inline-comment--outdated"),
    ).toBe(false);
  });

  it("is outdated when the question_id is not present in the DOM", () => {
    const comment = baseComment({
      anchor: anchorOldA(),
      question_id: "OQ-MISSING",
    });
    renderInline([comment]);

    const bBlock = container.querySelector<HTMLElement>(
      'p[data-source-line="10"]',
    )!;
    expect(bBlock.classList.contains("review-highlight-block")).toBe(false);
    expect(
      blockFor("c1")!.classList.contains("review-inline-comment--outdated"),
    ).toBe(true);
  });

  it("is outdated when two DOM questions share the same id (duplicate)", () => {
    // Both questions carry OQ-A: no unique owner.
    container.innerHTML = `
      <p data-source-line="10" data-vantage-question="true" id="OQ-A">Choose option A</p>
      <p data-source-line="35" data-vantage-question="true" id="OQ-A">Choose option C</p>
    `;
    const comment = baseComment({ anchor: anchorOldA(), question_id: "OQ-A" });
    renderInline([comment]);

    const bBlock = container.querySelector<HTMLElement>(
      'p[data-source-line="10"]',
    )!;
    expect(bBlock.classList.contains("review-highlight-block")).toBe(false);
    expect(
      blockFor("c1")!.classList.contains("review-inline-comment--outdated"),
    ).toBe(true);
  });

  it("cleans up the last attached container even when ref becomes null before unmount", () => {
    const refObj = { current: null as HTMLDivElement | null };
    const { rerender, unmount } = renderHook(
      ({ cs }: { cs: ReviewComment[] }) =>
        useReviewHighlights(refObj, cs, "doc content", actions),
      { initialProps: { cs: [] as ReviewComment[] } },
    );

    // Attach container after initial mount and render a comment
    refObj.current = container;
    rerender({ cs: [baseComment()] });
    const editBtn = blockFor("c1")?.querySelector<HTMLButtonElement>(
      ".review-inline-comment-edit",
    );
    expect(editBtn).not.toBeNull();
    fireEvent.click(editBtn!);
    expect(container.querySelector(".review-inline-box")).not.toBeNull();

    // Simulate React nulling ref.current before unmount cleanup runs
    refObj.current = null;
    unmount();
    expect(container.querySelector(".review-inline-box")).toBeNull();
  });
});

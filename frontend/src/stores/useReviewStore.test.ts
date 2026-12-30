import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { MockInstance } from "vitest";
import {
  answersPayload,
  bindCommentQuestion,
  bindRefusal,
  checkCommand,
  hasAgentReaction,
  isAnsweredByAgent,
  isAwaitingFirstResponse,
  isPendingForAgent,
  latestAgentReaction,
  linesOfText,
  newReviewComment,
  postCommentTo,
  reviewCommentsBlock,
  saveCommentText,
  saveNewComment,
  saveNewReply,
  saveReplyText,
  sessionApiFor,
  useReviewStore,
} from "./useReviewStore";
import { useRepoStore } from "./useRepoStore";
import axios from "axios";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  CommentReaction,
  ReactionActor,
  ReactionKind,
  ReviewComment,
  ReviewData,
} from "../types";

vi.mock("axios");
import { CommentBox, resetBoxesForTest } from "../lib/commentAutosave";
const mockedAxios = vi.mocked(axios, true);

const resetStores = () => {
  useReviewStore.setState({
    isReviewMode: false,
    filePath: null,
    repoBase: null,
    lastContent: null,
    comments: [],
    pendingSelection: null,
    commentsDrifted: false,
    commandError: null,
    isLoading: false,
  });
  useRepoStore.setState({
    currentRepo: null,
    isMultiRepo: false,
  });
};

describe("editing-session restore echoes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStores();
    useReviewStore.setState({
      filePath: "a.md",
      comments: [
        { id: "c1", comment: "Discard me", created_at: 1, reactions: [] },
      ],
    });
  });

  it("removes the discarded root from the open document immediately", async () => {
    mockedAxios.post.mockResolvedValueOnce({
      data: {
        session: {
          session_id: "s1",
          comment_id: "c1",
          state: "closed",
          outcome: "discarded",
        },
        review: { file_path: "a.md", comments: [] },
      },
    });
    await sessionApiFor({ base: "/api", path: "a.md" }, "c1").restore("s1");
    expect(useReviewStore.getState().comments).toEqual([]);
  });

  it("does not apply a late restore to a different open document", async () => {
    let release!: () => void;
    mockedAxios.post.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () =>
            resolve({
              data: {
                session: {
                  session_id: "s1",
                  comment_id: "c1",
                  state: "closed",
                  outcome: "discarded",
                },
                review: { file_path: "a.md", comments: [] },
              },
            });
        }),
    );
    const pending = sessionApiFor({ base: "/api", path: "a.md" }, "c1").restore(
      "s1",
    );
    const other = [
      { id: "other", comment: "Keep me", created_at: 1, reactions: [] },
    ];
    useReviewStore.setState({ filePath: "b.md", comments: other });
    release();
    await pending;
    expect(useReviewStore.getState().comments).toBe(other);
  });
});

const mkReaction = (
  actor: ReactionActor,
  kind: ReactionKind,
  summary: string,
  timestamp: number,
): CommentReaction => ({
  actor,
  kind,
  summary,
  before_text: "",
  after_text: "",
  timestamp,
});

// One back-and-forth: the agent answers, the reviewer pushes back, twice over.
// Timestamps are tiny so any real `Date.now()` stamp is unambiguously later.
const agentAddressed = mkReaction("agent", "addressed", "fixed it", 1);
const reviewerFollowup = mkReaction(
  "reviewer",
  "needs_clarification",
  "still wrong",
  2,
);
const agentAddressed2 = mkReaction(
  "agent",
  "addressed",
  "fixed it properly",
  3,
);
const reviewerFollowup2 = mkReaction(
  "reviewer",
  "needs_clarification",
  "closer, but no",
  4,
);
const reviewerAccepted = mkReaction("reviewer", "noted", "Accepted", 5);

const mk = (reactions: CommentReaction[], resolved = false): ReviewComment => ({
  id: "c1",
  selected_text: "x",
  comment: "y",
  created_at: 0,
  resolved,
  reactions,
});

const commentAnchor = {
  source_line: 2,
  block_text_hash: "",
  selection_offset: 0,
  selection_length: 0,
};

const mkThreadComment = (
  id: string,
  comment: string,
  reactions: CommentReaction[],
): ReviewComment => ({
  id,
  selected_text: "line two",
  fallback_text: "line two",
  comment,
  created_at: 0,
  anchor: commentAnchor,
  reactions,
});

/**
 * A thread that has been through every kind of turn: two agent responses, two
 * reviewer follow-ups, and a reviewer "accepted" in the middle (the reviewer
 * accepted, then reopened with one more request).
 */
// Carries a legacy "noted" turn on purpose: review files written before
// dismissal stopped being a conversation turn still contain them, and they must
// not reach the agent as something the reviewer said.
const multiRoundThread: CommentReaction[] = [
  mkReaction("agent", "addressed", "Split the paragraph", 1),
  mkReaction("reviewer", "needs_clarification", "Still ambiguous", 2),
  mkReaction("agent", "addressed", "Rewrote the second half", 3),
  mkReaction("reviewer", "noted", "Accepted", 4),
  mkReaction("reviewer", "needs_clarification", "One more thing", 5),
];

const multiRoundTurns = [
  "**Agent response:** Split the paragraph",
  "**Follow-up:** Still ambiguous",
  "**Agent response:** Rewrote the second half",
  "**Follow-up:** One more thing",
];

/** The blockquote the payload prepends when a batch contains follow-up rounds. */
const FOLLOWUP_NOTE = /^> \*\*[^*]*follow-up rounds?\.\*\*/m;

const expectTurnsInOrder = (payload: string, turns: string[]): void => {
  let cursor = -1;
  for (const turn of turns) {
    const at = payload.indexOf(turn);
    expect(at, `turn missing from payload: ${turn}`).toBeGreaterThan(-1);
    expect(at, `turn out of order: ${turn}`).toBeGreaterThan(cursor);
    cursor = at;
  }
};

/** A promise whose settlement the test controls, for racing two requests. */
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

describe("useReviewStore", () => {
  beforeEach(() => {
    resetStores();
    localStorage.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    localStorage.clear();
  });

  describe("toggleReviewMode", () => {
    it("flips isReviewMode", () => {
      useReviewStore.setState({ filePath: "doc.md" });
      expect(useReviewStore.getState().isReviewMode).toBe(false);
      useReviewStore.getState().toggleReviewMode();
      expect(useReviewStore.getState().isReviewMode).toBe(true);
      useReviewStore.getState().toggleReviewMode();
      expect(useReviewStore.getState().isReviewMode).toBe(false);
    });

    it("persists 'on' state to localStorage (single repo)", () => {
      useReviewStore.setState({ filePath: "docs/guide.md" });
      useReviewStore.getState().toggleReviewMode();
      expect(localStorage.getItem("vantage.reviewMode:docs/guide.md")).toBe(
        "on",
      );
    });

    it("clears localStorage when toggling off", () => {
      useReviewStore.setState({ filePath: "doc.md" });
      useReviewStore.getState().toggleReviewMode();
      expect(localStorage.getItem("vantage.reviewMode:doc.md")).toBe("on");
      useReviewStore.getState().toggleReviewMode();
      expect(localStorage.getItem("vantage.reviewMode:doc.md")).toBeNull();
    });

    it("namespaces localStorage key by repo in multi-repo mode", () => {
      useRepoStore.setState({ isMultiRepo: true, currentRepo: "my-repo" });
      useReviewStore.setState({ filePath: "doc.md" });
      useReviewStore.getState().toggleReviewMode();
      expect(localStorage.getItem("vantage.reviewMode:my-repo:doc.md")).toBe(
        "on",
      );
      expect(localStorage.getItem("vantage.reviewMode:doc.md")).toBeNull();
    });

    it("skips persistence when no filePath", () => {
      useReviewStore.getState().toggleReviewMode();
      expect(useReviewStore.getState().isReviewMode).toBe(true);
      // Nothing should be written for a null path
      expect(localStorage.length).toBe(0);
    });

    it("clears pendingSelection on toggle", () => {
      useReviewStore.setState({
        filePath: "doc.md",
        pendingSelection: { text: "hi", rect: new DOMRect() },
      });
      useReviewStore.getState().toggleReviewMode();
      expect(useReviewStore.getState().pendingSelection).toBeNull();
    });
  });

  describe("loadReview — review-mode persistence", () => {
    it("enables review mode on refresh when localStorage has the toggle", async () => {
      // Simulate: user toggled review mode on before the refresh
      localStorage.setItem("vantage.reviewMode:doc.md", "on");
      // Server returns empty (no comments yet)
      const emptyReview: ReviewData = {
        file_path: "doc.md",
        comments: [],
      };
      mockedAxios.get.mockResolvedValueOnce({ data: emptyReview });

      await useReviewStore.getState().loadReview("doc.md");

      expect(useReviewStore.getState().isReviewMode).toBe(true);
    });

    it("enables review mode when server has saved comments", async () => {
      const comment: ReviewComment = {
        id: "c1",
        selected_text: "hello",
        comment: "note",
        created_at: 0,
      };
      const review: ReviewData = {
        file_path: "doc.md",
        comments: [comment],
      };
      mockedAxios.get.mockResolvedValueOnce({ data: review });

      await useReviewStore.getState().loadReview("doc.md");

      expect(useReviewStore.getState().isReviewMode).toBe(true);
      expect(useReviewStore.getState().comments).toHaveLength(1);
    });

    it("keeps review mode off when neither storage nor server has state", async () => {
      const emptyReview: ReviewData = {
        file_path: "doc.md",
        comments: [],
      };
      mockedAxios.get.mockResolvedValueOnce({ data: emptyReview });

      await useReviewStore.getState().loadReview("doc.md");

      expect(useReviewStore.getState().isReviewMode).toBe(false);
    });

    it("honors persisted toggle when server returns null", async () => {
      localStorage.setItem("vantage.reviewMode:doc.md", "on");
      mockedAxios.get.mockResolvedValueOnce({ data: null });

      await useReviewStore.getState().loadReview("doc.md");

      expect(useReviewStore.getState().isReviewMode).toBe(true);
    });

    it("honors persisted toggle when server request fails", async () => {
      localStorage.setItem("vantage.reviewMode:doc.md", "on");
      mockedAxios.get.mockRejectedValueOnce(new Error("404"));

      await useReviewStore.getState().loadReview("doc.md");

      expect(useReviewStore.getState().isReviewMode).toBe(true);
    });

    it("resets comments when switching files", async () => {
      // Set up state as if the user had been reviewing doc-a
      useReviewStore.setState({
        filePath: "doc-a.md",
        comments: [
          {
            id: "c1",
            selected_text: "x",
            comment: "y",
            created_at: 0,
          },
        ],
        isReviewMode: true,
      });

      mockedAxios.get.mockResolvedValueOnce({
        data: {
          file_path: "doc-b.md",
          comments: [],
        },
      });

      await useReviewStore.getState().loadReview("doc-b.md");

      expect(useReviewStore.getState().comments).toEqual([]);
      expect(useReviewStore.getState().filePath).toBe("doc-b.md");
    });
  });

  // useWebSocket reports a document whose directory was renamed under it, and
  // the viewer follows it to its new path. A reader who was reviewing it goes on
  // reviewing it there.
  describe("followDocument", () => {
    it("keeps review mode on at the document's new path, from the moment it switches", async () => {
      useReviewStore.setState({
        filePath: "docs/old/a.md",
        isReviewMode: true,
      });
      useReviewStore
        .getState()
        .followDocument("docs/old/a.md", "docs/new/a.md");

      const answer = deferred<{ data: ReviewData | null }>();
      mockedAxios.get.mockReturnValueOnce(answer.promise);
      const loading = useReviewStore.getState().loadReview("docs/new/a.md");
      // Not only once the server answers: review mode's bar going and coming
      // back would move the document twice while the reader is in it.
      expect(useReviewStore.getState().isReviewMode).toBe(true);
      expect(useReviewStore.getState().filePath).toBe("docs/new/a.md");

      answer.resolve({ data: null });
      await loading;
      expect(useReviewStore.getState().isReviewMode).toBe(true);
    });

    it("leaves review mode off where it was off", async () => {
      useReviewStore.setState({
        filePath: "docs/old/a.md",
        isReviewMode: false,
      });
      useReviewStore
        .getState()
        .followDocument("docs/old/a.md", "docs/new/a.md");
      mockedAxios.get.mockResolvedValueOnce({ data: null });
      await useReviewStore.getState().loadReview("docs/new/a.md");
      expect(useReviewStore.getState().isReviewMode).toBe(false);
    });

    it("moves nothing for a document it is not reviewing", async () => {
      useReviewStore.setState({ filePath: "other.md", isReviewMode: true });
      useReviewStore
        .getState()
        .followDocument("docs/old/a.md", "docs/new/a.md");
      expect(localStorage.length).toBe(0);
      expect(useReviewStore.getState().filePath).toBe("other.md");
    });

    // The same document under a new path: what the reader has on screen of its
    // review stays, above all what they are in the middle of writing.
    describe("the review it had", () => {
      const comment: ReviewComment = {
        id: "c1",
        selected_text: "selected",
        comment: "please fix",
        fallback_text: "line",
        reactions: [],
      };
      const selection = {
        anchor: commentAnchor,
        rect: new DOMRect(0, 0, 10, 10),
        displayText: "some words",
        clamped: false,
      };
      const reviewing = () =>
        useReviewStore.setState({
          filePath: "docs/old/a.md",
          isReviewMode: true,
          comments: [comment],
          pendingSelection: selection,
        });
      const moveCalls = () =>
        mockedAxios.post.mock.calls.filter(([url]) =>
          String(url).endsWith("/review/move"),
        );

      it("keeps its comments and the comment being written through the reload at the new path", async () => {
        reviewing();
        mockedAxios.post.mockResolvedValueOnce({ data: null });
        useReviewStore
          .getState()
          .followDocument("docs/old/a.md", "docs/new/a.md");
        const answer = deferred<{ data: ReviewData | null }>();
        mockedAxios.get.mockReturnValueOnce(answer.promise);
        const loading = useReviewStore.getState().loadReview("docs/new/a.md");

        // Not a switch to another file, which clears both.
        const state = useReviewStore.getState();
        expect(state.comments).toEqual([comment]);
        expect(state.pendingSelection).toBe(selection);
        expect(state.isReviewMode).toBe(true);

        await vi.waitFor(() => expect(mockedAxios.get).toHaveBeenCalled());
        answer.resolve({
          data: { file_path: "docs/new/a.md", comments: [comment] },
        });
        await loading;
        expect(useReviewStore.getState().comments).toEqual([comment]);
        expect(useReviewStore.getState().pendingSelection).toBe(selection);
      });

      it("asks the server to file the review where the document is now", async () => {
        reviewing();
        mockedAxios.post.mockResolvedValueOnce({ data: null });
        useReviewStore
          .getState()
          .followDocument("docs/old/a.md", "docs/new/a.md");
        await vi.waitFor(() =>
          expect(moveCalls()).toEqual([
            [
              "/api/review/move",
              { to: "docs/new/a.md" },
              { params: { path: "docs/old/a.md" } },
            ],
          ]),
        );
      });

      // Asked for before the move has landed, the new path has no review yet.
      it("reloads the review at the new path only once the move has landed", async () => {
        reviewing();
        const moved = deferred<{ data: ReviewData | null }>();
        mockedAxios.post.mockReturnValueOnce(moved.promise);
        useReviewStore
          .getState()
          .followDocument("docs/old/a.md", "docs/new/a.md");
        mockedAxios.get.mockResolvedValueOnce({
          data: { file_path: "docs/new/a.md", comments: [comment] },
        });
        const loading = useReviewStore.getState().loadReview("docs/new/a.md");
        await Promise.resolve();
        expect(mockedAxios.get).not.toHaveBeenCalled();

        moved.resolve({
          data: { file_path: "docs/new/a.md", comments: [comment] },
        });
        await loading;
        expect(mockedAxios.get).toHaveBeenCalledWith("/api/review", {
          params: { path: "docs/new/a.md" },
        });
        expect(useReviewStore.getState().comments).toEqual([comment]);
      });

      it("adopts what the server filed there, merged with a review already there", async () => {
        reviewing();
        const already: ReviewComment = { ...comment, id: "c0" };
        mockedAxios.post.mockResolvedValueOnce({
          data: { file_path: "docs/new/a.md", comments: [already, comment] },
        });
        useReviewStore
          .getState()
          .followDocument("docs/old/a.md", "docs/new/a.md");
        await vi.waitFor(() =>
          expect(useReviewStore.getState().comments).toEqual([
            already,
            comment,
          ]),
        );
      });

      // Saved a moment after the follow, the comment lands in the review
      // where it has been moved, not in a new one beside it.
      it("writes a comment saved during the move where the move puts the review", async () => {
        reviewing();
        const moved = deferred<{ data: ReviewData | null }>();
        mockedAxios.post.mockReturnValueOnce(moved.promise);
        useReviewStore
          .getState()
          .followDocument("docs/old/a.md", "docs/new/a.md");
        mockedAxios.post.mockResolvedValueOnce({ data: null });
        const saving = useReviewStore
          .getState()
          .addComment(commentAnchor, "my new comment", "quoted");
        await Promise.resolve();
        expect(
          mockedAxios.post.mock.calls.some(([url]) =>
            String(url).endsWith("/review/comments"),
          ),
        ).toBe(false);

        moved.resolve({ data: null });
        await saving;
        const created = mockedAxios.post.mock.calls.find(([url]) =>
          String(url).endsWith("/review/comments"),
        );
        expect(created?.[2]).toEqual({ params: { path: "docs/new/a.md" } });
      });

      // A folder renamed twice in quick succession: the second move carries the
      // review on from where the first put it, so it is asked for after it.
      it("moves it along a chain of renames one after another", async () => {
        reviewing();
        const first = deferred<{ data: ReviewData | null }>();
        mockedAxios.post.mockReturnValueOnce(first.promise);
        mockedAxios.post.mockResolvedValueOnce({ data: null });
        const store = useReviewStore.getState();
        store.followDocument("docs/old/a.md", "docs/new/a.md");
        store.followDocument("docs/new/a.md", "docs/newer/a.md");
        expect(useReviewStore.getState().filePath).toBe("docs/newer/a.md");
        await Promise.resolve();
        expect(moveCalls()).toHaveLength(1);

        first.resolve({ data: null });
        await vi.waitFor(() => expect(moveCalls()).toHaveLength(2));
        expect(moveCalls()[1][2]).toEqual({
          params: { path: "docs/new/a.md" },
        });
      });
    });
  });

  describe("comment mutations", () => {
    const baseComment: ReviewComment = {
      id: "c1",
      selected_text: "selected",
      comment: "original",
      created_at: 0,
    };

    beforeEach(() => {
      useReviewStore.setState({
        filePath: "doc.md",
        comments: [baseComment],
      });
      mockedAxios.post.mockResolvedValue({ data: null });
      mockedAxios.patch.mockResolvedValue({ data: null });
      mockedAxios.delete.mockResolvedValue({ data: null });
    });

    it("editComment updates the comment text", () => {
      useReviewStore.getState().editComment("c1", "revised");
      expect(useReviewStore.getState().comments[0].comment).toBe("revised");
    });

    it("editComment saves to the server", () => {
      useReviewStore.getState().editComment("c1", "revised");
      expect(mockedAxios.patch).toHaveBeenCalledWith(
        "/api/review/comments/c1",
        { comment: "revised" },
        { params: { path: "doc.md" } },
      );
    });

    it("editComment leaves other comments untouched", () => {
      useReviewStore.setState({
        comments: [baseComment, { ...baseComment, id: "c2", comment: "other" }],
      });
      useReviewStore.getState().editComment("c1", "revised");
      const [c1, c2] = useReviewStore.getState().comments;
      expect(c1.comment).toBe("revised");
      expect(c2.comment).toBe("other");
    });

    it("editComment stamps edited_at", () => {
      const before = Date.now() / 1000;
      useReviewStore.getState().editComment("c1", "revised");
      const editedAt = useReviewStore.getState().comments[0].edited_at;
      expect(editedAt).toBeDefined();
      expect(editedAt as number).toBeGreaterThanOrEqual(before);
    });

    it("editComment sends only the new text — the server stamps edited_at", () => {
      useReviewStore.getState().editComment("c1", "revised");
      const body = mockedAxios.patch.mock.calls[0][1];
      expect(body).toEqual({ comment: "revised" });
    });

    it("editComment re-queues a comment the agent had already addressed", () => {
      useReviewStore.setState({
        comments: [{ ...baseComment, reactions: [agentAddressed] }],
      });
      expect(isPendingForAgent(useReviewStore.getState().comments[0])).toBe(
        false,
      );

      useReviewStore.getState().editComment("c1", "actually, also mention X");

      const edited = useReviewStore.getState().comments[0];
      expect(edited.comment).toBe("actually, also mention X");
      expect(isPendingForAgent(edited)).toBe(true);
      expect(isAnsweredByAgent(edited)).toBe(false);
      // The agent's answer stays in the thread — it answered the old wording.
      expect(edited.reactions).toEqual([agentAddressed]);
    });

    it("deleteComment removes the comment", () => {
      useReviewStore.getState().deleteComment("c1");
      expect(useReviewStore.getState().comments).toEqual([]);
    });
  });

  describe("unresolveComment", () => {
    beforeEach(() => {
      mockedAxios.patch.mockResolvedValue({ data: null });
    });

    it("reopens an accepted comment without adding a reaction", () => {
      useReviewStore.setState({
        filePath: "doc.md",
        comments: [
          { ...mk([agentAddressed, reviewerAccepted], true), id: "c1" },
        ],
      });

      useReviewStore.getState().unresolveComment("c1");

      const c = useReviewStore.getState().comments[0];
      expect(c.resolved).toBe(false);
      // Reopening records no turn of its own — the thread is exactly as the
      // reviewer left it, so the agent sees no phantom follow-up.
      expect(c.reactions).toEqual([agentAddressed, reviewerAccepted]);
      expect(hasAgentReaction(c)).toBe(true);
    });

    it("makes a comment dismissed before the agent saw it pending again", () => {
      useReviewStore.setState({
        filePath: "doc.md",
        comments: [{ ...mk([], true), id: "c1" }],
      });
      expect(isPendingForAgent(useReviewStore.getState().comments[0])).toBe(
        false,
      );

      useReviewStore.getState().unresolveComment("c1");

      const c = useReviewStore.getState().comments[0];
      expect(c.resolved).toBe(false);
      expect(c.reactions).toEqual([]);
      expect(isPendingForAgent(c)).toBe(true);
      expect(isAwaitingFirstResponse(c)).toBe(true);
    });

    it("persists the reopen to the server", () => {
      useReviewStore.setState({
        filePath: "doc.md",
        comments: [{ ...mk([], true), id: "c1" }],
      });

      useReviewStore.getState().unresolveComment("c1");

      expect(mockedAxios.patch).toHaveBeenCalledWith(
        "/api/review/comments/c1",
        { resolved: false },
        { params: { path: "doc.md" } },
      );
    });

    it("leaves other comments alone", () => {
      useReviewStore.setState({
        filePath: "doc.md",
        comments: [
          { ...mk([], true), id: "c1" },
          { ...mk([], true), id: "c2" },
        ],
      });

      useReviewStore.getState().unresolveComment("c1");

      const [c1, c2] = useReviewStore.getState().comments;
      expect(c1.resolved).toBe(false);
      expect(c2.resolved).toBe(true);
    });
  });

  describe("endReview", () => {
    it("clears localStorage persistence for the file", async () => {
      localStorage.setItem("vantage.reviewMode:doc.md", "on");
      useReviewStore.setState({
        filePath: "doc.md",
        isReviewMode: true,
      });
      mockedAxios.delete.mockResolvedValueOnce({ data: {} });

      await useReviewStore.getState().endReview();

      expect(localStorage.getItem("vantage.reviewMode:doc.md")).toBeNull();
      expect(useReviewStore.getState().isReviewMode).toBe(false);
    });

    it("clears all review data (comments)", async () => {
      useReviewStore.setState({
        filePath: "doc.md",
        isReviewMode: true,
        comments: [
          { id: "c1", selected_text: "x", comment: "y", created_at: 0 },
        ],
      });
      mockedAxios.delete.mockResolvedValueOnce({ data: {} });

      await useReviewStore.getState().endReview();

      expect(useReviewStore.getState().comments).toEqual([]);
    });

    it("surfaces commandError and resyncs via loadReview when server delete fails", async () => {
      const existing = [
        { id: "c1", selected_text: "x", comment: "y", created_at: 0 },
      ];
      localStorage.setItem("vantage.reviewMode:doc.md", "on");
      useReviewStore.setState({
        filePath: "doc.md",
        isReviewMode: true,
        comments: existing,
      });
      mockedAxios.delete.mockRejectedValueOnce({
        response: { status: 500, data: { error: "Delete failed" } },
      });
      mockedAxios.get.mockResolvedValueOnce({
        data: { file_path: "doc.md", comments: existing },
      });

      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      await useReviewStore.getState().endReview();
      errSpy.mockRestore();

      expect(useReviewStore.getState().isReviewMode).toBe(true);
      expect(useReviewStore.getState().commandError?.message).toBe(
        "Delete failed",
      );
      expect(localStorage.getItem("vantage.reviewMode:doc.md")).toBe("on");
      expect(mockedAxios.get).toHaveBeenCalledWith("/api/review", {
        params: { path: "doc.md" },
      });
    });

    it("does not mutate the active document when endReview settles after navigation", async () => {
      const slow = deferred<{ data: Record<string, never> }>();
      mockedAxios.delete.mockReturnValueOnce(slow.promise);
      localStorage.setItem("vantage.reviewMode:doc-a.md", "on");
      useReviewStore.setState({
        filePath: "doc-a.md",
        repoBase: "/api",
        isReviewMode: true,
        comments: [
          { id: "c1", selected_text: "x", comment: "y", created_at: 0 },
        ],
      });

      const pending = useReviewStore.getState().endReview();

      const other = [
        { id: "c2", selected_text: "a", comment: "b", created_at: 1 },
      ];
      useReviewStore.setState({
        filePath: "doc-b.md",
        repoBase: "/api",
        isReviewMode: true,
        comments: other,
      });

      slow.resolve({ data: {} });
      await pending;

      expect(useReviewStore.getState().isReviewMode).toBe(true);
      expect(useReviewStore.getState().comments).toBe(other);
      expect(localStorage.getItem("vantage.reviewMode:doc-a.md")).toBe("on");
    });
  });

  describe("deleteReview", () => {
    it("clears comments on success", async () => {
      useReviewStore.setState({
        filePath: "doc.md",
        repoBase: "/api",
        comments: [
          { id: "c1", selected_text: "x", comment: "y", created_at: 0 },
        ],
      });
      mockedAxios.delete.mockResolvedValueOnce({ data: {} });

      await useReviewStore.getState().deleteReview();

      expect(useReviewStore.getState().comments).toEqual([]);
      expect(useReviewStore.getState().commandError).toBeNull();
    });

    it("surfaces commandError and resyncs via loadReview when server delete fails", async () => {
      const existing = [
        { id: "c1", selected_text: "x", comment: "y", created_at: 0 },
      ];
      useReviewStore.setState({
        filePath: "doc.md",
        repoBase: "/api",
        isReviewMode: true,
        comments: existing,
      });
      mockedAxios.delete.mockRejectedValueOnce({
        response: { status: 500, data: { error: "Delete failed" } },
      });
      mockedAxios.get.mockResolvedValueOnce({
        data: { file_path: "doc.md", comments: existing },
      });

      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      await useReviewStore.getState().deleteReview();
      errSpy.mockRestore();

      expect(useReviewStore.getState().commandError?.message).toBe(
        "Delete failed",
      );
      expect(mockedAxios.get).toHaveBeenCalledWith("/api/review", {
        params: { path: "doc.md" },
      });
    });

    it("does not clear comments or set commandError when settled after repo switch", async () => {
      useRepoStore.setState({ isMultiRepo: true, currentRepo: "repo-a" });
      let rejectDelete!: (err: unknown) => void;
      mockedAxios.delete.mockReturnValueOnce(
        new Promise((_, rej) => {
          rejectDelete = rej;
        }),
      );
      useReviewStore.setState({
        filePath: "README.md",
        repoBase: "/api/r/repo-a",
        comments: [
          { id: "c1", selected_text: "x", comment: "y", created_at: 0 },
        ],
      });

      const pending = useReviewStore.getState().deleteReview();

      useRepoStore.setState({ isMultiRepo: true, currentRepo: "repo-b" });
      const repoBComments = [
        { id: "c2", selected_text: "b", comment: "keep", created_at: 1 },
      ];
      useReviewStore.setState({
        filePath: "README.md",
        repoBase: "/api/r/repo-b",
        comments: repoBComments,
      });

      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      rejectDelete(new Error("500"));
      await pending;
      errSpy.mockRestore();

      expect(useReviewStore.getState().comments).toBe(repoBComments);
      expect(useReviewStore.getState().commandError).toBeNull();
      expect(mockedAxios.get).not.toHaveBeenCalled();
    });
  });

  describe("hasReviewData", () => {
    it("returns false for empty state", () => {
      expect(useReviewStore.getState().hasReviewData()).toBe(false);
    });

    it("returns true when any comments exist", () => {
      useReviewStore.setState({
        comments: [
          { id: "c1", selected_text: "x", comment: "y", created_at: 0 },
        ],
      });
      expect(useReviewStore.getState().hasReviewData()).toBe(true);
    });
  });

  describe("commentsDrifted", () => {
    // Published by useReviewHighlights, which owns the anchor comparison that
    // decides it; the store's only job is to hold it and not wake subscribers
    // for a write that changes nothing.
    it("setCommentsDrifted round-trips", () => {
      expect(useReviewStore.getState().commentsDrifted).toBe(false);

      useReviewStore.getState().setCommentsDrifted(true);
      expect(useReviewStore.getState().commentsDrifted).toBe(true);

      useReviewStore.getState().setCommentsDrifted(false);
      expect(useReviewStore.getState().commentsDrifted).toBe(false);
    });

    it("does not notify subscribers when the value is unchanged", () => {
      const seen = vi.fn();
      const unsub = useReviewStore.subscribe(seen);
      useReviewStore.getState().setCommentsDrifted(false);
      unsub();
      expect(seen).not.toHaveBeenCalled();
    });
  });

  describe("isPendingForAgent", () => {
    it("is pending when there are no reactions yet", () => {
      expect(isPendingForAgent(mk([]))).toBe(true);
    });

    it("is not pending once the agent has addressed it", () => {
      expect(isPendingForAgent(mk([agentAddressed]))).toBe(false);
    });

    it("is pending again after a reviewer follow-up", () => {
      expect(isPendingForAgent(mk([agentAddressed, reviewerFollowup]))).toBe(
        true,
      );
    });

    it("is never pending when resolved", () => {
      expect(
        isPendingForAgent(mk([agentAddressed, reviewerFollowup], true)),
      ).toBe(false);
    });
  });

  describe("comment-state predicates over the full thread table", () => {
    // Expectations are written out per shape rather than derived, so a broken
    // predicate cannot quietly agree with a broken expectation.
    const shapes: Array<{
      name: string;
      reactions: CommentReaction[];
      pending: boolean;
      hasAgent: boolean;
      awaitingFirst: boolean;
      answered: boolean;
    }> = [
      {
        name: "no reactions yet",
        reactions: [],
        pending: true,
        hasAgent: false,
        awaitingFirst: true,
        answered: false,
      },
      {
        name: "agent addressed",
        reactions: [agentAddressed],
        pending: false,
        hasAgent: true,
        awaitingFirst: false,
        answered: true,
      },
      {
        name: "agent addressed then reviewer follow-up",
        reactions: [agentAddressed, reviewerFollowup],
        pending: true,
        hasAgent: true,
        awaitingFirst: false,
        answered: false,
      },
      {
        name: "two rounds ending with the agent",
        reactions: [agentAddressed, reviewerFollowup, agentAddressed2],
        pending: false,
        hasAgent: true,
        awaitingFirst: false,
        answered: true,
      },
      {
        name: "two rounds ending with the reviewer",
        reactions: [
          agentAddressed,
          reviewerFollowup,
          agentAddressed2,
          reviewerFollowup2,
        ],
        pending: true,
        hasAgent: true,
        awaitingFirst: false,
        answered: false,
      },
    ];

    for (const shape of shapes) {
      it(`unresolved — ${shape.name}`, () => {
        const c = mk(shape.reactions);
        expect(isPendingForAgent(c)).toBe(shape.pending);
        expect(hasAgentReaction(c)).toBe(shape.hasAgent);
        expect(isAwaitingFirstResponse(c)).toBe(shape.awaitingFirst);
        expect(isAnsweredByAgent(c)).toBe(shape.answered);
        // Whose turn it is must be unambiguous: an unresolved comment is owed
        // either by the agent or by the reviewer, never by both or neither.
        expect(
          [isPendingForAgent(c), isAnsweredByAgent(c)].filter(Boolean),
        ).toHaveLength(1);
        // "Never answered" is always a case of "still owed to the agent".
        if (shape.awaitingFirst) expect(isPendingForAgent(c)).toBe(true);
      });

      it(`resolved — ${shape.name}`, () => {
        const c = mk(shape.reactions, true);
        expect(isPendingForAgent(c)).toBe(false);
        expect(isAwaitingFirstResponse(c)).toBe(false);
        expect(isAnsweredByAgent(c)).toBe(false);
        // hasAgentReaction is a fact about history, not about whose turn it is.
        expect(hasAgentReaction(c)).toBe(shape.hasAgent);
      });
    }

    it("re-queues an addressed comment edited after the agent's response", () => {
      const c: ReviewComment = {
        ...mk([agentAddressed]),
        edited_at: agentAddressed.timestamp + 1,
      };
      expect(isPendingForAgent(c)).toBe(true);
      expect(isAnsweredByAgent(c)).toBe(false);
      expect(hasAgentReaction(c)).toBe(true);
    });

    it("stays answered when the edit predates the agent's response", () => {
      const c: ReviewComment = {
        ...mk([agentAddressed]),
        edited_at: agentAddressed.timestamp - 0.5,
      };
      expect(isPendingForAgent(c)).toBe(false);
      expect(isAnsweredByAgent(c)).toBe(true);
    });

    it("an edit does not re-queue a resolved comment", () => {
      const c: ReviewComment = {
        ...mk([agentAddressed], true),
        edited_at: agentAddressed.timestamp + 1,
      };
      expect(isPendingForAgent(c)).toBe(false);
    });

    it("a declined (wont_fix) response answers the comment", () => {
      // Declining is a response: the agent has spoken, so the ball is back
      // with the reviewer. Counting it as pending re-sent the comment on
      // every Copy forever, with no exit but dismissing it.
      const c = mk([mkReaction("agent", "wont_fix", "out of scope", 1)]);
      expect(hasAgentReaction(c)).toBe(true);
      expect(isPendingForAgent(c)).toBe(false);
      expect(isAnsweredByAgent(c)).toBe(true);
    });

    it("a follow-up after a declined response re-queues the comment", () => {
      const c = mk([
        mkReaction("agent", "wont_fix", "out of scope", 1),
        mkReaction("reviewer", "needs_clarification", "please reconsider", 2),
      ]);
      expect(isPendingForAgent(c)).toBe(true);
      expect(isAnsweredByAgent(c)).toBe(false);
    });

    it("an edit after a declined response re-queues the comment", () => {
      const c = {
        ...mk([mkReaction("agent", "wont_fix", "out of scope", 10)]),
        edited_at: 20,
      };
      expect(isPendingForAgent(c)).toBe(true);
    });

    it("latestAgentReaction returns the agent's most recent turn", () => {
      const c = mk([
        agentAddressed,
        reviewerFollowup,
        agentAddressed2,
        reviewerFollowup2,
      ]);
      expect(latestAgentReaction(c)).toBe(agentAddressed2);
    });

    it("treats a comment with no reactions field as a first round", () => {
      const legacy: ReviewComment = { id: "c1", comment: "y", created_at: 0 };
      expect(isPendingForAgent(legacy)).toBe(true);
      expect(hasAgentReaction(legacy)).toBe(false);
      expect(isAwaitingFirstResponse(legacy)).toBe(true);
      expect(isAnsweredByAgent(legacy)).toBe(false);
      expect(latestAgentReaction(legacy)).toBeUndefined();
    });
  });

  describe("copyCommentToClipboard", () => {
    const writeText = vi.fn().mockResolvedValue(undefined);

    beforeEach(() => {
      writeText.mockClear();
      Object.assign(navigator, { clipboard: { writeText } });
    });

    it("includes the agent response and reviewer follow-up in the payload", async () => {
      useReviewStore.setState({
        filePath: "doc.md",
        lastContent: "line one\nline two\n",
        comments: [
          {
            id: "abcdef12-0000",
            selected_text: "line two",
            fallback_text: "line two",
            comment: "please clarify",
            created_at: 0,
            anchor: {
              source_line: 2,
              block_text_hash: "",
              selection_offset: 0,
              selection_length: 0,
            },
            reactions: [
              {
                actor: "agent",
                kind: "addressed",
                summary: "I clarified it",
                before_text: "",
                after_text: "",
                timestamp: 1,
              },
              {
                actor: "reviewer",
                kind: "needs_clarification",
                summary: "not quite, expand more",
                before_text: "",
                after_text: "",
                timestamp: 2,
              },
            ],
          },
        ],
      });

      const ok = await useReviewStore
        .getState()
        .copyCommentToClipboard("abcdef12-0000");

      expect(ok).toBe(true);
      const payload = writeText.mock.calls[0][0] as string;
      expect(payload).toContain("please clarify");
      expect(payload).toContain("**Agent response:** I clarified it");
      expect(payload).toContain("**Follow-up:** not quite, expand more");
    });

    it("returns false for an unknown comment id", async () => {
      useReviewStore.setState({ filePath: "doc.md", comments: [] });
      const ok = await useReviewStore
        .getState()
        .copyCommentToClipboard("missing");
      expect(ok).toBe(false);
    });

    it("renders every turn of a multi-round thread in order", async () => {
      useReviewStore.setState({
        filePath: "doc.md",
        lastContent: "line one\nline two\n",
        comments: [
          mkThreadComment("abcdef12-0000", "please clarify", multiRoundThread),
        ],
      });

      const ok = await useReviewStore
        .getState()
        .copyCommentToClipboard("abcdef12-0000");

      expect(ok).toBe(true);
      expectTurnsInOrder(writeText.mock.calls[0][0] as string, multiRoundTurns);
    });

    it("renders an agent's declined turn", async () => {
      useReviewStore.setState({
        filePath: "doc.md",
        lastContent: "line one\nline two\n",
        comments: [
          mkThreadComment("abcdef12-0000", "please clarify", [
            mkReaction("agent", "wont_fix", "intentional, leaving as is", 1),
          ]),
        ],
      });

      await useReviewStore.getState().copyCommentToClipboard("abcdef12-0000");

      expect(writeText.mock.calls[0][0]).toContain(
        "**Agent declined:** intentional, leaving as is",
      );
    });

    it("notes that the reviewer edited the comment", async () => {
      useReviewStore.setState({
        filePath: "doc.md",
        lastContent: "line one\nline two\n",
        comments: [
          {
            ...mkThreadComment("abcdef12-0000", "please clarify", [
              agentAddressed,
            ]),
            edited_at: agentAddressed.timestamp + 1,
          },
        ],
      });

      await useReviewStore.getState().copyCommentToClipboard("abcdef12-0000");

      expect(writeText.mock.calls[0][0]).toContain(
        "_(the reviewer edited this comment)_",
      );
    });

    it("adds the follow-up-round note once the agent has responded", async () => {
      useReviewStore.setState({
        filePath: "doc.md",
        lastContent: "line one\nline two\n",
        comments: [
          mkThreadComment("abcdef12-0000", "please clarify", multiRoundThread),
        ],
      });

      await useReviewStore.getState().copyCommentToClipboard("abcdef12-0000");

      expect(writeText.mock.calls[0][0]).toMatch(FOLLOWUP_NOTE);
    });

    it("omits the follow-up-round note on a first round", async () => {
      useReviewStore.setState({
        filePath: "doc.md",
        lastContent: "line one\nline two\n",
        comments: [mkThreadComment("abcdef12-0000", "please clarify", [])],
      });

      await useReviewStore.getState().copyCommentToClipboard("abcdef12-0000");

      expect(writeText.mock.calls[0][0]).not.toMatch(FOLLOWUP_NOTE);
    });
  });

  describe("copyAllToClipboard", () => {
    const writeText = vi.fn().mockResolvedValue(undefined);

    const seedBatch = () => {
      useReviewStore.setState({
        filePath: "doc.md",
        lastContent: "line one\nline two\n",
        comments: [
          mkThreadComment("aaaaaaaa-0001", "please clarify", multiRoundThread),
          mkThreadComment("bbbbbbbb-0002", "typo in this line", []),
          mkThreadComment("cccccccc-0003", "already handled", [agentAddressed]),
        ],
      });
    };

    beforeEach(() => {
      writeText.mockClear();
      Object.assign(navigator, { clipboard: { writeText } });
    });

    it("renders every turn of each pending thread, skipping answered ones", async () => {
      seedBatch();

      const ok = await useReviewStore.getState().copyAllToClipboard();

      expect(ok).toBe(true);
      const payload = writeText.mock.calls[0][0] as string;
      expectTurnsInOrder(payload, multiRoundTurns);
      expect(payload).toContain("typo in this line");
      expect(payload).not.toContain("already handled");
    });

    it("does not send a legacy 'noted' turn to the agent", async () => {
      // multiRoundThread carries one. It recorded a dismissal, not something
      // the reviewer said — relabeling it "Follow-up" would put a question in
      // their mouth that the agent would then try to answer.
      seedBatch();

      await useReviewStore.getState().copyAllToClipboard();

      const payload = writeText.mock.calls[0][0] as string;
      expect(payload).not.toContain("Accepted");
      expect(payload).not.toContain("Reviewer accepted");
    });

    it("reports how many of the batch are follow-up rounds", async () => {
      seedBatch();

      await useReviewStore.getState().copyAllToClipboard();

      const payload = writeText.mock.calls[0][0] as string;
      expect(payload).toMatch(FOLLOWUP_NOTE);
      expect(payload).toContain("1 of these are");
    });

    it("omits the follow-up-round note when every comment is a first round", async () => {
      useReviewStore.setState({
        filePath: "doc.md",
        lastContent: "line one\nline two\n",
        comments: [mkThreadComment("bbbbbbbb-0002", "typo in this line", [])],
      });

      await useReviewStore.getState().copyAllToClipboard();

      expect(writeText.mock.calls[0][0]).not.toMatch(FOLLOWUP_NOTE);
    });

    it("writes nothing when no comment is owed to the agent", async () => {
      useReviewStore.setState({
        filePath: "doc.md",
        lastContent: "line one\nline two\n",
        comments: [
          mkThreadComment("cccccccc-0003", "already handled", [agentAddressed]),
          {
            ...mkThreadComment("dddddddd-0004", "dismissed", []),
            resolved: true,
          },
        ],
      });

      const ok = await useReviewStore.getState().copyAllToClipboard();

      expect(ok).toBe(false);
      expect(writeText).not.toHaveBeenCalled();
    });
  });

  describe("clipboard payload — inbox delivery protocol", () => {
    // These pin the agent-facing contract: the payload must teach the inbox
    // line protocol (design §6.2) and must no longer teach the retired
    // changelog protocol — a stale instruction here would send agents back to
    // writing response blocks into the reviewed document.
    const writeText = vi.fn().mockResolvedValue(undefined);

    beforeEach(() => {
      writeText.mockClear();
      Object.assign(navigator, { clipboard: { writeText } });
    });

    // A nested path proves the separator flattening, not just interpolation.
    const seedNested = () =>
      useReviewStore.setState({
        filePath: "docs/design/guide.md",
        lastContent: "line one\nline two\n",
        comments: [mkThreadComment("abcdef12-0000", "please clarify", [])],
      });

    const copiedPayload = async (): Promise<string> => {
      const ok = await useReviewStore.getState().copyAllToClipboard();
      expect(ok).toBe(true);
      return writeText.mock.calls[0][0] as string;
    };

    it("hands over a ready-to-run write-then-rename delivery command", async () => {
      seedNested();
      const payload = await copiedPayload();
      // Write to a .writing scratch name, then mv onto the .jsonl name. The
      // rename is the atomic completion signal the consumer relies on; writing
      // directly to .jsonl races the watcher, which can consume the empty file
      // the shell creates before the write lands.
      expect(payload).toContain(
        "mkdir -p .vantage/inbox && f=.vantage/inbox/docs__design__guide.md.$RANDOM.jsonl && cat > \"$f.writing\" <<'EOF'",
      );
      expect(payload).toContain('mv "$f.writing" "$f"');
      expect(payload).toContain("from the root of this document's repository");
    });

    // Consumption deletes the file, so the shell that delivered it sees the
    // path disappear — which reads exactly like a failed write. The command
    // therefore waits for the disappearance and names it, rather than leaving
    // every agent to re-derive that a missing file means success.
    it("waits for the consume and prints the outcome in words", async () => {
      seedNested();
      const payload = await copiedPayload();
      expect(payload).toContain(
        'n=0; while [ -e "$f" ] && [ "$n" -lt 50 ]; do sleep 0.1; n=$((n + 1)); done',
      );
      expect(payload).toContain('echo "delivered: Vantage consumed $f"');
      // File presence proves only that consumption is not yet confirmed,
      // not that the server is absent: its watcher may be stalled.
      expect(payload).not.toContain("Vantage is not running");
      expect(payload).toContain(
        'echo "queued: consumption is unconfirmed; check the server logs and inbox path"',
      );
      expect(payload).toContain("Any .jsonl filename");
    });

    it("says the vanished delivery file is the receipt, not a failure", async () => {
      seedNested();
      const payload = await copiedPayload();
      expect(payload).toContain("**The file is meant to vanish.**");
      expect(payload).toContain("No such file or directory");
      expect(payload).toContain("do not re-send it");
    });

    it("warns against writing directly to the .jsonl name", async () => {
      seedNested();
      const payload = await copiedPayload();
      expect(payload).toContain("Do not write directly to the `.jsonl` name");
      expect(payload).toContain("Never append line-by-line");
    });

    it("spells out the JSON line format with this document's path embedded", async () => {
      seedNested();
      const payload = await copiedPayload();
      expect(payload).toContain(
        '{"path":"docs/design/guide.md","id":"<short-id>","round":<round>,"root_text_version":"<the root_text_version shown beside that id; omit when none>","outcome":"<optional: recorded | clarification | deferred>","summary":"<one sentence: what you changed>","nonce":"<fresh random string>"}',
      );
    });

    it("shows an example line using a real short id from the batch", async () => {
      seedNested();
      const payload = await copiedPayload();
      expect(payload).toContain('"id":"abcdef12"');
    });

    // The CLI is only useful if agents hear about it, and this payload is the
    // one channel that reaches them on every turn without anyone installing
    // anything.
    it("points the agent at vantage-check before it delivers", async () => {
      seedNested();
      const payload = await copiedPayload();
      expect(payload).toContain("uvx vantage-check docs/design/guide.md");
      // A development build names no viewer release: the bare command
      // (viewerReleasePayload.test.ts covers a release build).
      expect(payload).toContain(
        "From the root of this repository run `uvx vantage-check docs/design/guide.md` — no install",
      );
      expect(payload).not.toContain("VANTAGE_VIEWER");
      // The checker must never be able to block a delivery.
      expect(payload).toContain("not a delivery dependency");
      expect(payload).toContain("**Before delivering, check the document.**");
    });

    // Frozen into every viewer that ships it, and the one way a later
    // release's refusal reaches an agent this viewer briefs: exit 2 means the
    // checker ran, so the agent is told not to "fix" the config it refused
    // (docs/reference/checker-version-skew.md §5).
    it("tells the agent that exit 2 is no reason to edit .vantage.toml", async () => {
      seedNested();
      const payload = await copiedPayload();
      expect(payload).toContain(
        "If the command cannot run, or exits 2 (a configuration error or a refusal), deliver anyway and leave `.vantage.toml` as it is — this is a quality gate, not a delivery dependency.",
      );
    });

    it("includes a read-only proactive pointer to uvx vantage-check init on every Copy surface", async () => {
      seedNested();
      const all = await copiedPayload();
      await useReviewStore.getState().copyCommentToClipboard("abcdef12-0000");
      const one = writeText.mock.calls[1][0] as string;
      const planning = answersPayload([
        {
          path: "docs/design/guide.md",
          comments: useReviewStore.getState().comments,
          lines: linesOfText("line one\nline two\n"),
        },
        {
          path: "docs/other.md",
          comments: [mkThreadComment("12345678-0000", "use option A", [])],
          lines: linesOfText("other\n"),
        },
      ])!;
      const proactiveSentence =
        "For future documents, `uvx vantage-check init` prints a reusable setup pointer to stdout without modifying repository files.";
      for (const payload of [all, one, planning]) {
        const fixativeIdx = payload.indexOf("**Before delivering, check");
        const proactiveIdx = payload.indexOf(proactiveSentence);
        const deliverIdx = payload.indexOf("After addressing your comments:");
        expect(fixativeIdx).toBeGreaterThanOrEqual(0);
        expect(proactiveIdx).toBeGreaterThan(fixativeIdx);
        expect(proactiveIdx).toBeLessThan(deliverIdx);
        expect(payload).not.toContain("--write");
        expect(payload).not.toContain("AGENTS.md");
        expect(payload).not.toContain("SKILL.md");
      }
    });

    it("prioritizes recording rulings in the served checkout on every Copy surface", async () => {
      seedNested();
      const all = await copiedPayload();
      await useReviewStore.getState().copyCommentToClipboard("abcdef12-0000");
      const one = writeText.mock.calls[1][0] as string;
      const planning = answersPayload([
        {
          path: "docs/design/guide.md",
          comments: useReviewStore.getState().comments,
          lines: linesOfText("line one\nline two\n"),
        },
        {
          path: "docs/other.md",
          comments: [mkThreadComment("12345678-0000", "use option A", [])],
          lines: linesOfText("other\n"),
        },
      ])!;
      for (const payload of [all, one, planning]) {
        const recording = payload.indexOf(
          "### Record rulings before downstream work",
        );
        expect(recording).toBeGreaterThanOrEqual(0);
        expect(recording).toBeLessThan(
          payload.indexOf("**Before delivering, check"),
        );
        expect(payload).toContain("the checkout Vantage serves");
        expect(payload).toContain(
          "before launching or continuing downstream work",
        );
        expect(payload).toContain(
          "Do not wait for a larger rewrite, implementation, independent review, a full test suite, or a commit",
        );
        expect(payload).toContain("A clarification request is not a ruling");
        expect(payload).toContain(
          "A decision is not evidence that it has been implemented",
        );
        expect(payload).toContain("Do not overwrite another writer's changes");
        expect(payload).toContain(
          "Do not claim the question is settled while its document is still open",
        );
      }
    });

    it("instructs saving the document before delivering", async () => {
      seedNested();
      const payload = await copiedPayload();
      expect(payload).toContain("**save the document first**");
      expect(payload).toContain("Save the document before delivering");
    });

    it("requires a fresh nonce per line and forbids re-delivery", async () => {
      seedNested();
      const payload = await copiedPayload();
      expect(payload).toContain("fresh random nonce for every line");
      expect(payload).toContain(
        "do not re-deliver a line you have already delivered",
      );
    });

    it("keeps one line per comment acted on, skipping the rest", async () => {
      seedNested();
      const payload = await copiedPayload();
      expect(payload).toContain("One line per comment you acted on");
    });

    it("no longer offers the chat-reply fallback", async () => {
      seedNested();
      const payload = await copiedPayload();
      expect(payload).not.toContain("If you cannot write files");
      expect(payload).not.toContain("paste it into the Review panel");
      expect(payload).not.toContain("Reply in chat");
    });

    it("no longer teaches the changelog protocol", async () => {
      seedNested();
      const payload = await copiedPayload();
      expect(payload).not.toContain("<!-- changelog -->");
      expect(payload.toLowerCase()).not.toContain("changelog");
      expect(payload).not.toContain("no-op entry");
      expect(payload).not.toContain("END of this document");
    });

    it("copyCommentToClipboard carries the same delivery instructions", async () => {
      seedNested();
      const ok = await useReviewStore
        .getState()
        .copyCommentToClipboard("abcdef12-0000");
      expect(ok).toBe(true);
      const payload = writeText.mock.calls[0][0] as string;
      expect(payload).toContain(
        ".vantage/inbox/docs__design__guide.md.$RANDOM.jsonl",
      );
      expect(payload).toContain('"id":"abcdef12"');
      expect(payload).toContain("uvx vantage-check docs/design/guide.md");
      expect(payload.toLowerCase()).not.toContain("changelog");
    });
  });

  describe("loadReview — race guards", () => {
    it("ignores a response that lands after the user moved to another file", async () => {
      const slow = deferred<{ data: ReviewData }>();
      mockedAxios.get.mockReturnValueOnce(slow.promise);
      const inFlight = useReviewStore.getState().loadReview("doc-a.md");

      // The user navigates to another document before doc-a's GET comes back.
      mockedAxios.get.mockResolvedValueOnce({
        data: { file_path: "doc-b.md", comments: [] },
      });
      await useReviewStore.getState().loadReview("doc-b.md");

      slow.resolve({
        data: {
          file_path: "doc-a.md",
          comments: [mkThreadComment("aaaaaaaa-0001", "doc-a comment", [])],
        },
      });
      await inFlight;

      const state = useReviewStore.getState();
      expect(state.filePath).toBe("doc-b.md");
      expect(state.comments).toEqual([]);
    });

    it("does not revert a reply the reviewer made while the reload was in flight", async () => {
      const seeded = mkThreadComment("aaaaaaaa-0001", "please clarify", [
        agentAddressed,
      ]);
      useReviewStore.setState({
        filePath: "doc.md",
        isReviewMode: true,
        comments: [seeded],
      });
      mockedAxios.post.mockResolvedValue({ data: null });

      // A websocket file-change event triggers a reload...
      const slow = deferred<{ data: ReviewData }>();
      mockedAxios.get.mockReturnValueOnce(slow.promise);
      const inFlight = useReviewStore.getState().loadReview("doc.md");

      // ...and the reviewer replies before it comes back.
      useReviewStore.getState().replyToComment("aaaaaaaa-0001", "expand on it");

      // The response was rendered server-side before the reply was saved.
      slow.resolve({
        data: { file_path: "doc.md", comments: [seeded] },
      });
      await inFlight;

      const c = useReviewStore.getState().comments[0];
      expect(c.reactions).toHaveLength(2);
      expect(c.reactions?.[1].summary).toBe("expand on it");
      expect(isPendingForAgent(c)).toBe(true);
    });
  });

  describe("command endpoints", () => {
    const baseComment: ReviewComment = {
      id: "c1",
      comment: "original",
      created_at: 0,
      anchor: commentAnchor,
      fallback_text: "line two",
      reactions: [],
    };

    beforeEach(() => {
      useReviewStore.setState({
        filePath: "doc.md",
        comments: [baseComment],
      });
      mockedAxios.post.mockResolvedValue({ data: null });
      mockedAxios.patch.mockResolvedValue({ data: null });
      mockedAxios.delete.mockResolvedValue({ data: null });
    });

    it("addComment POSTs the new comment with its client-side id and stamp", () => {
      useReviewStore.getState().addComment(commentAnchor, "new note", "quoted");

      const created = useReviewStore.getState().comments.at(-1)!;
      expect(created.comment).toBe("new note");
      expect(mockedAxios.post).toHaveBeenCalledWith(
        "/api/review/comments",
        {
          id: created.id,
          comment: "new note",
          anchor: commentAnchor,
          fallback_text: "quoted",
          created_at: created.created_at,
        },
        { params: { path: "doc.md" } },
      );
    });

    it("dismissing an answered comment records no turn", () => {
      // Regression: dismissing used to post to /accept and append a reviewer
      // "noted" turn, which reopening did not retract — so dismiss/reopen/
      // dismiss stacked up "Accepted" rows the reviewer never wrote.
      const answered = {
        ...baseComment,
        reactions: [
          {
            actor: "agent" as const,
            kind: "addressed" as const,
            summary: "Fixed it.",
            before_text: "",
            after_text: "",
            timestamp: 100,
          },
        ],
      };
      useReviewStore.setState({ comments: [answered] });

      useReviewStore.getState().dismissComment("c1");

      const c = useReviewStore.getState().comments[0];
      expect(c.resolved).toBe(true);
      expect(c.reactions).toHaveLength(1);
      expect(c.reactions?.[0].actor).toBe("agent");
      expect(mockedAxios.post).not.toHaveBeenCalled();
    });

    it("dismissComment PATCHes resolved:true", () => {
      useReviewStore.getState().dismissComment("c1");

      expect(useReviewStore.getState().comments[0].resolved).toBe(true);
      expect(mockedAxios.patch).toHaveBeenCalledWith(
        "/api/review/comments/c1",
        { resolved: true },
        { params: { path: "doc.md" } },
      );
    });

    it("replyToComment POSTs the reply text", () => {
      useReviewStore.getState().replyToComment("c1", "expand on it");

      expect(mockedAxios.post).toHaveBeenCalledWith(
        "/api/review/comments/c1/replies",
        { text: "expand on it" },
        { params: { path: "doc.md" } },
      );
    });

    it("reopenAndReply POSTs through reopen-reply", () => {
      useReviewStore.setState({
        comments: [{ ...baseComment, resolved: true }],
      });

      useReviewStore.getState().reopenAndReply("c1", "one more thing");

      const c = useReviewStore.getState().comments[0];
      expect(c.resolved).toBe(false);
      expect(mockedAxios.post).toHaveBeenCalledWith(
        "/api/review/comments/c1/reopen-reply",
        { text: "one more thing" },
        { params: { path: "doc.md" } },
      );
    });

    it("deleteComment DELETEs the comment", () => {
      useReviewStore.getState().deleteComment("c1");

      expect(useReviewStore.getState().comments).toEqual([]);
      expect(mockedAxios.delete).toHaveBeenCalledWith(
        "/api/review/comments/c1",
        { params: { path: "doc.md" } },
      );
    });

    it("dismissAll POSTs a single scope:all dismissal", () => {
      useReviewStore.setState({
        comments: [baseComment, { ...baseComment, id: "c2" }],
      });

      useReviewStore.getState().dismissAll();

      expect(useReviewStore.getState().comments.every((c) => c.resolved)).toBe(
        true,
      );
      expect(mockedAxios.post).toHaveBeenCalledTimes(1);
      expect(mockedAxios.post).toHaveBeenCalledWith(
        "/api/review/dismissals",
        { scope: "all" },
        { params: { path: "doc.md" } },
      );
    });

    it("dismissAnswered POSTs only the ids the agent has answered", () => {
      // The bulk action targets *answered* comments, not orphaned ones. It used
      // to dismiss by anchor state, which grouped comments by "the text this
      // was written against is gone" — a fact nobody is thinking about when
      // they reach for a bulk dismiss.
      const agentTurn = {
        actor: "agent" as const,
        kind: "addressed" as const,
        summary: "Fixed it.",
        before_text: "",
        after_text: "",
        timestamp: 100,
      };
      useReviewStore.setState({
        comments: [
          { ...baseComment, reactions: [agentTurn] }, // answered → dismissed
          { ...baseComment, id: "c2", resolved: true, reactions: [agentTurn] }, // already dismissed → skipped
          { ...baseComment, id: "c3" }, // never answered → untouched
        ],
      });

      useReviewStore.getState().dismissAnswered();

      const [c1, , c3] = useReviewStore.getState().comments;
      expect(c1.resolved).toBe(true);
      expect(c3.resolved).toBeFalsy();
      expect(mockedAxios.post).toHaveBeenCalledWith(
        "/api/review/dismissals",
        { scope: "ids", ids: ["c1"] },
        { params: { path: "doc.md" } },
      );
    });

    it("dismissAnswered skips a comment re-queued by a follow-up", () => {
      // Answered *then replied to* is pending again, so a bulk dismiss must
      // not sweep away a question the agent has not come back to.
      useReviewStore.setState({
        comments: [
          {
            ...baseComment,
            reactions: [
              {
                actor: "agent" as const,
                kind: "addressed" as const,
                summary: "Fixed it.",
                before_text: "",
                after_text: "",
                timestamp: 100,
              },
              {
                actor: "reviewer" as const,
                kind: "needs_clarification" as const,
                summary: "Not quite — what about X?",
                before_text: "",
                after_text: "",
                timestamp: 200,
              },
            ],
          },
        ],
      });

      useReviewStore.getState().dismissAnswered();

      expect(useReviewStore.getState().comments[0].resolved).toBeFalsy();
      expect(mockedAxios.post).not.toHaveBeenCalled();
    });

    it("dismissAnswered sends nothing when nothing is answered", () => {
      useReviewStore.setState({ comments: [{ ...baseComment }] });

      useReviewStore.getState().dismissAnswered();

      expect(mockedAxios.post).not.toHaveBeenCalled();
    });

    it("routes through the repo base in multi-repo mode", () => {
      useRepoStore.setState({ isMultiRepo: true, currentRepo: "my-repo" });

      useReviewStore.getState().replyToComment("c1", "more");

      expect(mockedAxios.post).toHaveBeenCalledWith(
        "/api/r/my-repo/review/comments/c1/replies",
        { text: "more" },
        { params: { path: "doc.md" } },
      );
    });

    it("keeps the optimistic mutation but skips the request before a repo is selected", () => {
      useRepoStore.setState({ isMultiRepo: true, currentRepo: null });

      useReviewStore.getState().dismissComment("c1");

      expect(useReviewStore.getState().comments[0].resolved).toBe(true);
      expect(mockedAxios.patch).not.toHaveBeenCalled();
    });
  });

  describe("review commands — echo adoption and error resync", () => {
    const seeded = () => mkThreadComment("aaaaaaaa-0001", "please clarify", []);

    const serverCopy = (comments: ReviewComment[]): { data: ReviewData } => ({
      data: { file_path: "doc.md", comments },
    });

    /** Lets a fire-and-forget command's await chain drain. */
    const flushCommands = () => new Promise((r) => setTimeout(r, 0));

    let consoleError: MockInstance;
    beforeEach(() => {
      consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    });
    afterEach(() => {
      consoleError.mockRestore();
    });

    it("adopts the persisted copy when nothing newer landed meanwhile", async () => {
      const local = seeded();
      useReviewStore.setState({ filePath: "doc.md", comments: [local] });

      // The server re-captured the anchored block and stamped the reply.
      mockedAxios.post.mockResolvedValueOnce(
        serverCopy([
          {
            ...local,
            captured_block: "line two",
            reactions: [reviewerFollowup],
          },
        ]),
      );

      useReviewStore.getState().replyToComment("aaaaaaaa-0001", "still wrong");
      await flushCommands();

      const c = useReviewStore.getState().comments[0];
      expect(c.captured_block).toBe("line two");
      expect(c.reactions).toEqual([reviewerFollowup]);
      expect(consoleError).not.toHaveBeenCalled();
    });

    it("discards an echo overtaken by a newer write", async () => {
      const local = seeded();
      useReviewStore.setState({ filePath: "doc.md", comments: [local] });

      const slow = deferred<{ data: ReviewData }>();
      mockedAxios.post.mockReturnValueOnce(slow.promise);
      useReviewStore.getState().replyToComment("aaaaaaaa-0001", "first");

      // A second reply lands before the first echo returns; adopting the
      // stale echo would swallow it.
      mockedAxios.post.mockResolvedValueOnce({ data: null });
      useReviewStore.getState().replyToComment("aaaaaaaa-0001", "second");

      slow.resolve(serverCopy([{ ...local, reactions: [reviewerFollowup] }]));
      await flushCommands();

      const c = useReviewStore.getState().comments[0];
      expect(c.reactions?.map((r) => r.summary)).toEqual(["first", "second"]);
    });

    it("discards an echo for a file the reviewer has already left", async () => {
      const local = seeded();
      useReviewStore.setState({ filePath: "doc-a.md", comments: [local] });

      const slow = deferred<{ data: ReviewData }>();
      mockedAxios.post.mockReturnValueOnce(slow.promise);
      useReviewStore.getState().replyToComment("aaaaaaaa-0001", "for doc-a");

      mockedAxios.get.mockResolvedValueOnce({
        data: { file_path: "doc-b.md", comments: [] },
      });
      await useReviewStore.getState().loadReview("doc-b.md");

      slow.resolve(serverCopy([{ ...local, reactions: [reviewerFollowup] }]));
      await flushCommands();

      const state = useReviewStore.getState();
      expect(state.filePath).toBe("doc-b.md");
      // doc-a's thread must not reappear under doc-b.
      expect(state.comments).toEqual([]);
    });

    it("discards an echo overtaken by a reload of the same file", async () => {
      const local = seeded();
      useReviewStore.setState({ filePath: "doc.md", comments: [local] });

      const slow = deferred<{ data: ReviewData }>();
      mockedAxios.post.mockReturnValueOnce(slow.promise);
      useReviewStore.getState().replyToComment("aaaaaaaa-0001", "mine");

      // Same file, reloaded while the command is still out — the reload
      // carries the server's own newer state.
      mockedAxios.get.mockResolvedValueOnce({
        data: {
          file_path: "doc.md",
          comments: [{ ...local, comment: "reloaded from the server" }],
        },
      });
      await useReviewStore.getState().loadReview("doc.md");

      slow.resolve(serverCopy([{ ...local, comment: "stale echo" }]));
      await flushCommands();

      expect(useReviewStore.getState().comments[0].comment).toBe(
        "reloaded from the server",
      );
    });

    it("resyncs from the server when a command fails", async () => {
      const local = seeded();
      useReviewStore.setState({ filePath: "doc.md", comments: [local] });

      mockedAxios.post.mockRejectedValueOnce(new Error("500"));
      // The resync GET returns server truth: the reply never landed.
      mockedAxios.get.mockResolvedValueOnce(serverCopy([local]));

      useReviewStore.getState().replyToComment("aaaaaaaa-0001", "lost reply");
      await flushCommands();

      expect(consoleError).toHaveBeenCalled();
      expect(mockedAxios.get).toHaveBeenCalledWith("/api/review", {
        params: { path: "doc.md" },
      });
      // The optimistic reply is rolled back to what the server actually has.
      expect(useReviewStore.getState().comments).toEqual([local]);
    });
  });
});

describe("loadReview null-at-200 clears local comments", () => {
  beforeEach(() => {
    resetStores();
    vi.clearAllMocks();
  });
  afterEach(() => localStorage.clear());

  // Null at 200 means specifically "no review file": deleting every comment
  // still persists an empty review. So it is proof the review is gone, and
  // holding on to local comments leaves the UI showing reviewer state the
  // server does not have — with every later command 404ing and no way back.
  it("drops comments when the server reports no review for this file", async () => {
    useReviewStore.setState({
      filePath: "doc.md",
      comments: [mkThreadComment("abcdef12-0000", "please clarify", [])],
    });
    mockedAxios.get.mockResolvedValueOnce({ data: null });

    await useReviewStore.getState().loadReview("doc.md");

    expect(useReviewStore.getState().comments).toEqual([]);
  });

  it("keeps review mode on so the reviewer is not ejected mid-session", async () => {
    localStorage.setItem("vantage.reviewMode:doc.md", "on");
    useReviewStore.setState({
      filePath: "doc.md",
      comments: [mkThreadComment("abcdef12-0000", "please clarify", [])],
    });
    mockedAxios.get.mockResolvedValueOnce({ data: null });

    await useReviewStore.getState().loadReview("doc.md");

    expect(useReviewStore.getState().comments).toEqual([]);
    expect(useReviewStore.getState().isReviewMode).toBe(true);
  });

  it("keeps comments when the GET itself fails", async () => {
    // A transport failure is not evidence the review is gone.
    useReviewStore.setState({
      filePath: "doc.md",
      comments: [mkThreadComment("abcdef12-0000", "please clarify", [])],
    });
    mockedAxios.get.mockRejectedValueOnce(new Error("network down"));

    await useReviewStore.getState().loadReview("doc.md");

    expect(useReviewStore.getState().comments).toHaveLength(1);
  });

  it("undoes the optimistic mutation when a command 404s into a deleted review", async () => {
    useReviewStore.setState({
      filePath: "doc.md",
      comments: [mkThreadComment("abcdef12-0000", "please clarify", [])],
    });
    mockedAxios.post.mockRejectedValueOnce({
      response: { status: 404, data: { error: "No comment found" } },
    });
    mockedAxios.get.mockResolvedValueOnce({ data: null });

    useReviewStore.getState().dismissAll();
    // dismissAll fires runCommand without awaiting the resync it queues.
    await new Promise((r) => setTimeout(r, 0));

    const state = useReviewStore.getState();
    expect(state.comments).toEqual([]);
    expect(state.commandError?.message).toBe("No comment found");
  });
});

describe("command failures are surfaced, not swallowed", () => {
  beforeEach(() => {
    resetStores();
    vi.clearAllMocks();
  });

  // A failed command is that operation lost — no later write retransmits it.
  // Resyncing silently just deletes the reviewer's turn from the screen.
  it("records the failure and the text the reviewer typed", async () => {
    useReviewStore.setState({
      filePath: "doc.md",
      comments: [
        mkThreadComment("abcdef12-0000", "please clarify", [agentAddressed]),
      ],
    });
    mockedAxios.post.mockRejectedValueOnce({
      response: { status: 404, data: { error: "No comment found" } },
    });
    mockedAxios.get.mockResolvedValueOnce({ data: null });

    await useReviewStore
      .getState()
      .replyToComment("abcdef12-0000", "you missed the point");

    const err = useReviewStore.getState().commandError;
    expect(err?.message).toBe("No comment found");
    expect(err?.draft).toBe("you missed the point");
  });

  it("clears the error when the next command succeeds", async () => {
    useReviewStore.setState({
      filePath: "doc.md",
      comments: [mkThreadComment("abcdef12-0000", "x", [])],
      commandError: { message: "stale", draft: "old" },
    });
    mockedAxios.patch.mockResolvedValueOnce({
      data: { file_path: "doc.md", comments: [] },
    });

    await useReviewStore.getState().editComment("abcdef12-0000", "reworded");

    expect(useReviewStore.getState().commandError).toBeNull();
  });

  it("does not hijack the active document when a failed command settles after navigation", async () => {
    useReviewStore.setState({
      filePath: "doc-a.md",
      repoBase: "/api",
      comments: [
        mkThreadComment("abcdef12-0000", "please clarify", [agentAddressed]),
      ],
    });
    let rejectCmd!: (err: unknown) => void;
    mockedAxios.post.mockReturnValueOnce(
      new Promise((_, rej) => {
        rejectCmd = rej;
      }),
    );

    const pending = useReviewStore
      .getState()
      .replyToComment("abcdef12-0000", "lost reply");

    // Navigate to doc-b.md before the command fails.
    mockedAxios.get.mockResolvedValueOnce({
      data: { file_path: "doc-b.md", comments: [] },
    });
    await useReviewStore.getState().loadReview("doc-b.md");
    mockedAxios.get.mockClear();

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    rejectCmd({
      response: { status: 500, data: { error: "Boom" } },
    });
    await pending;
    errSpy.mockRestore();

    expect(useReviewStore.getState().filePath).toBe("doc-b.md");
    expect(useReviewStore.getState().commandError).toBeNull();
    expect(mockedAxios.get).not.toHaveBeenCalled();
  });
});

describe("cross-repo isolation for matching file paths", () => {
  beforeEach(() => {
    resetStores();
    localStorage.clear();
    vi.clearAllMocks();
  });
  afterEach(() => localStorage.clear());

  it("resets review state when switching repos on matching README.md", async () => {
    useRepoStore.setState({ isMultiRepo: true, currentRepo: "repo-a" });
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        file_path: "README.md",
        comments: [mkThreadComment("c-a", "repo-a comment", [])],
      },
    });
    await useReviewStore.getState().loadReview("README.md");
    expect(useReviewStore.getState().isReviewMode).toBe(true);
    expect(useReviewStore.getState().comments).toHaveLength(1);
    expect(useReviewStore.getState().repoBase).toBe("/api/r/repo-a");

    // Switch to repo-b which also opens README.md with no review data.
    useRepoStore.setState({ isMultiRepo: true, currentRepo: "repo-b" });
    mockedAxios.get.mockResolvedValueOnce({ data: null });
    await useReviewStore.getState().loadReview("README.md");

    const state = useReviewStore.getState();
    expect(state.filePath).toBe("README.md");
    expect(state.repoBase).toBe("/api/r/repo-b");
    expect(state.comments).toEqual([]);
    expect(state.isReviewMode).toBe(false);
  });

  it("discards a stale loadReview response after switching repos", async () => {
    useRepoStore.setState({ isMultiRepo: true, currentRepo: "repo-a" });
    const slowA = deferred<{ data: ReviewData | null }>();
    mockedAxios.get.mockReturnValueOnce(slowA.promise);

    const loadingA = useReviewStore.getState().loadReview("README.md");

    useRepoStore.setState({ isMultiRepo: true, currentRepo: "repo-b" });
    slowA.resolve({
      data: {
        file_path: "README.md",
        comments: [mkThreadComment("c-a", "from repo-a", [])],
      },
    });
    await loadingA;

    expect(useReviewStore.getState().comments).toEqual([]);
    expect(useReviewStore.getState().isReviewMode).toBe(false);
  });

  it("resets isReviewMode when data is null and persisted preference is off", async () => {
    useReviewStore.setState({
      filePath: "doc.md",
      repoBase: "/api",
      isReviewMode: true,
      comments: [mkThreadComment("c1", "comment", [])],
    });
    mockedAxios.get.mockResolvedValueOnce({ data: null });

    await useReviewStore.getState().loadReview("doc.md");

    expect(useReviewStore.getState().comments).toEqual([]);
    expect(useReviewStore.getState().isReviewMode).toBe(false);
  });
});

describe("isPendingForAgent and the round a delivery answered", () => {
  const withRound = (r: CommentReaction, round: number): CommentReaction => ({
    ...r,
    answers_round: round,
  });

  // The agent read the payload when the thread was empty, worked, and the
  // reviewer posted a follow-up meanwhile. Its answer lands last and reads as
  // "agent had the last word", so the follow-up it never saw drops out of the
  // agent queue: a reviewer turn silently marked answered.
  it("re-queues when the agent answered a round older than the reviewer's follow-up", () => {
    const c = mk([
      mkReaction("agent", "addressed", "done", 1),
      mkReaction("reviewer", "needs_clarification", "not quite, also X", 2),
      withRound(mkReaction("agent", "addressed", "also fixed spelling", 3), 0),
    ]);
    expect(isPendingForAgent(c)).toBe(true);
    expect(isAnsweredByAgent(c)).toBe(false);
  });

  it("stays answered when the agent answered the current round", () => {
    const c = mk([
      mkReaction("agent", "addressed", "done", 1),
      mkReaction("reviewer", "needs_clarification", "not quite", 2),
      withRound(mkReaction("agent", "addressed", "fixed that too", 3), 2),
    ]);
    expect(isPendingForAgent(c)).toBe(false);
  });

  it("is unchanged for a delivery that names no round", () => {
    // The paste door and any payload predating the field.
    const c = mk([
      mkReaction("agent", "addressed", "done", 1),
      mkReaction("reviewer", "needs_clarification", "not quite", 2),
      mkReaction("agent", "addressed", "also fixed spelling", 3),
    ]);
    expect(isPendingForAgent(c)).toBe(false);
  });

  it("does not re-queue on a reviewer acceptance at or after the round", () => {
    // Accepting closes a round; it is not an unanswered follow-up.
    const c = mk([
      withRound(mkReaction("agent", "addressed", "done", 1), 0),
      mkReaction("reviewer", "noted", "Accepted", 2),
    ]);
    expect(isPendingForAgent(c)).toBe(false);
  });
});

describe("the follow-up note matches the turns actually in the payload", () => {
  const writeText = vi.fn().mockResolvedValue(undefined);

  /** Re-queued by a bare edit: an agent answer, then a reviewer edit, no reply. */
  const editRequeued = (): ReviewComment => ({
    ...mkThreadComment("abcdef12-0000", "please tighten (edited wording)", [
      mkReaction("agent", "addressed", "Tightened the paragraph", 100),
    ]),
    edited_at: 500,
  });

  beforeEach(() => {
    resetStores();
    writeText.mockClear();
    Object.assign(navigator, { clipboard: { writeText } });
  });

  const payloadFor = async (comments: ReviewComment[]): Promise<string> => {
    useReviewStore.setState({
      filePath: "doc.md",
      lastContent: "line one\nline two\n",
      comments,
    });
    await useReviewStore.getState().copyAllToClipboard();
    return writeText.mock.calls[0][0] as string;
  };

  // An edit re-queues a comment without appending any reviewer reaction, so
  // the thread has no turn labeled "Follow-up". Sending the agent to read one
  // points it at text that is not there.
  it("does not send the agent to a Follow-up turn that does not exist", async () => {
    const payload = await payloadFor([editRequeued()]);

    // No turn in the thread carries the "Follow-up" label...
    expect(payload).not.toContain("**Follow-up:**");
    // ...so the note must not tell the agent to go read one.
    expect(payload).not.toMatch(/followed by a \*\*Follow-up\*\*/);
    expect(payload).toContain("_(the reviewer edited this comment)_");
    expect(payload).toMatch(/rewrote the request itself/);
  });

  it("sends the agent to the Follow-up turn when the thread has one", async () => {
    const payload = await payloadFor([
      mkThreadComment("aaaaaaaa-0001", "please clarify", multiRoundThread),
    ]);

    expect(payload).toContain("**Follow-up:**");
    expect(payload).toMatch(/followed by a \*\*Follow-up\*\*/);
    expect(payload).not.toMatch(/rewrote the request itself/);
  });

  // A batch draws from both categories, so gating on either one alone drops
  // the guidance the other half needs.
  it("explains both reasons when the batch mixes them", async () => {
    const payload = await payloadFor([
      mkThreadComment("aaaaaaaa-0001", "please clarify", multiRoundThread),
      editRequeued(),
      mkThreadComment("bbbbbbbb-0002", "typo in this line", []),
    ]);

    expect(payload).toMatch(/followed by a \*\*Follow-up\*\*/);
    expect(payload).toMatch(/rewrote the request itself/);
    // Both returning threads are counted, not just the replied-to one.
    expect(payload).toContain("2 of these are follow-up rounds.");
  });
});

describe("comments written by a box that saves as you type", () => {
  const writeText = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    resetStores();
    writeText.mockClear();
    Object.assign(navigator, { clipboard: { writeText } });
  });
  afterEach(() => resetBoxesForTest());

  const payloadFor = async (comments: ReviewComment[]): Promise<string> => {
    useReviewStore.setState({
      filePath: "doc.md",
      lastContent: "line one\nline two\n",
      comments,
    });
    await useReviewStore.getState().copyAllToClipboard();
    return writeText.mock.calls[0][0] as string;
  };

  it("does not mark a comment edited while the agent has not answered it", async () => {
    const payload = await payloadFor([
      {
        ...mkThreadComment("abcdef12-0000", "typed over several saves", []),
        edited_at: 500,
      },
    ]);
    expect(payload).not.toContain("_(the reviewer edited this comment)_");
  });

  it("re-queues a thread whose reply was edited after the agent answered", async () => {
    const reply = {
      ...mkReaction("reviewer", "needs_clarification", "which part?", 100),
      id: "r1",
      edited_at: 300,
    };
    const answered = mkReaction("agent", "addressed", "Rewrote it", 200);
    const c = mkThreadComment("abcdef12-0000", "please fix", [reply, answered]);
    expect(isPendingForAgent(c)).toBe(true);
    // An edit before the answer changes nothing.
    expect(
      isPendingForAgent({
        ...c,
        reactions: [{ ...reply, edited_at: 150 }, answered],
      }),
    ).toBe(false);

    const payload = await payloadFor([c]);
    expect(payload).toContain("_(the reviewer edited this follow-up)_");
    expect(payload).toMatch(/A follow-up marked .* was rewritten/);
    expect(payload).not.toMatch(/rewrote the request itself/);
  });

  it("does not mark a follow-up the agent never saw, however often it was saved", async () => {
    // Answered at 100; the reviewer's follow-up written at 200 and saved again
    // at 201 as they went on typing. The agent has not read it at all.
    const c = mkThreadComment("abcdef12-0000", "please fix", [
      mkReaction("agent", "addressed", "Fixed", 100),
      {
        ...mkReaction("reviewer", "needs_clarification", "not quite", 200),
        id: "r1",
        edited_at: 201,
      },
    ]);
    expect(isPendingForAgent(c)).toBe(true);
    const payload = await payloadFor([c]);
    expect(payload).toContain("**Follow-up:** not quite");
    expect(payload).not.toContain("_(the reviewer edited this follow-up)_");
    expect(payload).not.toMatch(/A follow-up marked/);
  });

  it("does not mark an edit a later answer has already read", async () => {
    // A follow-up at 50, answered at 100, reworded at 150, answered again at
    // 200: the second answer read the rewording.
    const reply = {
      ...mkReaction("reviewer", "needs_clarification", "which part?", 50),
      id: "r1",
      edited_at: 150,
    };
    const c = mkThreadComment("abcdef12-0000", "please fix", [
      mkReaction("agent", "addressed", "Rewrote it", 0),
      reply,
      mkReaction("agent", "addressed", "This part", 100),
      mkReaction("agent", "addressed", "And this part", 200),
    ]);
    expect(isPendingForAgent(c)).toBe(false);
    // The comment's own wording, edited between two answers, likewise.
    const edited = {
      ...mkThreadComment("bbbbbbbb-0000", "tighten (reworded)", [
        mkReaction("agent", "addressed", "Tightened", 100),
        mkReaction("agent", "addressed", "Tightened again", 200),
      ]),
      edited_at: 150,
      // Re-queued by a later follow-up, so the payload carries it.
    };
    const followed = {
      ...edited,
      reactions: [
        ...edited.reactions!,
        mkReaction("reviewer", "needs_clarification", "still long", 300),
      ],
    };
    const payload = await payloadFor([
      {
        ...c,
        reactions: [
          ...c.reactions!,
          mkReaction("reviewer", "needs_clarification", "one more", 300),
        ],
      },
      followed,
    ]);
    expect(payload).not.toContain("_(the reviewer edited this follow-up)_");
    expect(payload).not.toContain("_(the reviewer edited this comment)_");
  });

  it("copies the text as last typed in this tab's open box", async () => {
    const c = mkThreadComment("abcdef12-0000", "saved wording", []);
    const box = new CommentBox(
      {
        kind: "edit",
        target: { base: "/api", path: "doc.md" },
        commentId: c.id,
        label: "Edited comment",
      },
      { update: () => new Promise(() => {}) },
      { text: c.comment, created: true },
    );
    box.open();
    box.input("typed wording, not saved yet");
    const payload = await payloadFor([c]);
    expect(payload).toContain("typed wording, not saved yet");
    expect(payload).not.toContain("saved wording\n");
  });

  it("sends a reply's id with its first save, and edits it by that id", async () => {
    mockedAxios.post.mockResolvedValue({ data: null });
    mockedAxios.patch.mockResolvedValue({ data: null });
    const target = { base: "/api", path: "doc.md" };
    await saveNewReply(target, "c1", "r1", "one", false);
    await saveNewReply(target, "c1", "r2", "two", true);
    await saveReplyText(target, "c1", "r1", "one, edited");
    expect(mockedAxios.post.mock.calls).toEqual([
      [
        "/api/review/comments/c1/replies",
        { id: "r1", text: "one" },
        { params: { path: "doc.md" } },
      ],
      [
        "/api/review/comments/c1/reopen-reply",
        { id: "r2", text: "two" },
        { params: { path: "doc.md" } },
      ],
    ]);
    expect(mockedAxios.patch).toHaveBeenCalledWith(
      "/api/review/comments/c1/replies/r1",
      { text: "one, edited" },
      { params: { path: "doc.md" } },
    );
  });

  it("adopts a save's answer for the document on screen, and rejects on failure without a banner", async () => {
    useReviewStore.setState({ filePath: "doc.md", comments: [] });
    const saved = mkThreadComment("abcdef12-0000", "landed", []);
    mockedAxios.post.mockResolvedValueOnce({
      data: { file_path: "doc.md", comments: [saved] },
    });
    const target = { base: "/api", path: "doc.md" };
    await saveNewComment(target, saved);
    expect(useReviewStore.getState().comments).toEqual([saved]);

    mockedAxios.patch.mockRejectedValueOnce(new Error("Network Error"));
    await expect(saveCommentText(target, saved.id, "x")).rejects.toThrow();
    expect(useReviewStore.getState().commandError).toBeNull();
    expect(useReviewStore.getState().comments).toEqual([saved]);
  });
});

// A static export (`vantage build`) ships the same SPA with no backend:
// internal/static/scheme.go emits no `review` path at all, and
// lib/staticMode.ts rewrites every /api/* URL and forces the method to GET.
// So review mode there offers a full set of controls whose writes cannot
// land — the comment appears optimistically and is gone on reload, and the
// reviewer believes they answered. Review mode must be unreachable, by every
// route into it, and the write path must refuse rather than trust the gate.
// (Design docs/reference/inline-markup.md D4 + R7.)
describe("static export — review mode is unreachable", () => {
  beforeEach(() => {
    resetStores();
    localStorage.clear();
    vi.clearAllMocks();
    window.__VANTAGE_STATIC__ = true;
  });

  afterEach(() => {
    localStorage.clear();
    delete window.__VANTAGE_STATIC__;
  });

  describe("toggleReviewMode", () => {
    it("refuses to enter review mode", () => {
      useReviewStore.setState({ filePath: "doc.md" });

      useReviewStore.getState().toggleReviewMode();

      expect(useReviewStore.getState().isReviewMode).toBe(false);
    });

    it("writes no persisted preference when it refuses", () => {
      // Otherwise the refusal is only skin deep: the preference outlives the
      // export and re-enters review mode on the next live server on this origin.
      useReviewStore.setState({ filePath: "doc.md" });

      useReviewStore.getState().toggleReviewMode();

      expect(localStorage.getItem("vantage.reviewMode:doc.md")).toBeNull();
    });

    it("still lets a session that is somehow in review mode leave it", () => {
      // Refusing both directions would trap a reviewer with no way out.
      useReviewStore.setState({ filePath: "doc.md", isReviewMode: true });

      useReviewStore.getState().toggleReviewMode();

      expect(useReviewStore.getState().isReviewMode).toBe(false);
    });
  });

  describe("loadReview", () => {
    it("ignores a persisted preference when the server answers empty", async () => {
      // localStorage is per-origin, not per-server: a live vantage on
      // localhost:8000 that persisted "on" for this path hands the toggle to
      // any static export later served from the same origin.
      localStorage.setItem("vantage.reviewMode:doc.md", "on");
      mockedAxios.get.mockResolvedValueOnce({
        data: { file_path: "doc.md", comments: [] } satisfies ReviewData,
      });

      await useReviewStore.getState().loadReview("doc.md");

      expect(useReviewStore.getState().isReviewMode).toBe(false);
    });

    it("ignores a persisted preference when the request 404s", async () => {
      // The likely shape in a real export: ./api/review.json was never written.
      localStorage.setItem("vantage.reviewMode:doc.md", "on");
      mockedAxios.get.mockRejectedValueOnce(new Error("404"));

      await useReviewStore.getState().loadReview("doc.md");

      expect(useReviewStore.getState().isReviewMode).toBe(false);
    });

    it("ignores a persisted preference when the response is null at 200", async () => {
      localStorage.setItem("vantage.reviewMode:doc.md", "on");
      mockedAxios.get.mockResolvedValueOnce({ data: null });

      await useReviewStore.getState().loadReview("doc.md");

      expect(useReviewStore.getState().isReviewMode).toBe(false);
    });

    it("ignores a persisted preference behind an SPA fallback", async () => {
      // The shape an export actually deployed to Cloudflare Pages produces:
      // builder.go writes `_redirects` as `/*  /index.html  200`, so the
      // missing ./api/review.json comes back as the page itself, at 200. This
      // is the quietest variant of the hole — no status code says anything is
      // wrong — which is exactly why the gate cannot be a response check.
      localStorage.setItem("vantage.reviewMode:doc.md", "on");
      mockedAxios.get.mockResolvedValueOnce({
        data: "<!doctype html><title>Vantage</title>",
      });

      await useReviewStore.getState().loadReview("doc.md");

      expect(useReviewStore.getState().isReviewMode).toBe(false);
    });

    it("does not enter review mode even if review data is somehow served", async () => {
      // Hand-placed api/review.json, or a future exporter that emits one:
      // the comments may be shown, but the mode that offers to write must not
      // switch on.
      mockedAxios.get.mockResolvedValueOnce({
        data: {
          file_path: "doc.md",
          comments: [{ id: "c1", comment: "note", created_at: 0 }],
        } satisfies ReviewData,
      });

      await useReviewStore.getState().loadReview("doc.md");

      expect(useReviewStore.getState().isReviewMode).toBe(false);
    });
  });

  describe("runCommand", () => {
    it("sends nothing, and says the write did not happen", async () => {
      // Defense in depth: the UI gate and the store gate both have to fail for
      // this to be reached, and if they do, silent loss is the worst outcome.
      useReviewStore.setState({ filePath: "doc.md", isReviewMode: true });

      await useReviewStore
        .getState()
        .addComment({ source_line: 1 }, "my answer", "the block");

      expect(mockedAxios.post).not.toHaveBeenCalled();
      const err = useReviewStore.getState().commandError;
      expect(err?.message).toMatch(/static export/i);
      expect(err?.draft).toBe("my answer");
    });
  });
});

/**
 * What the planning page files and copies (`docs/reference/planning-index.md`
 * §6.7): a comment on a document that is not the one on screen, and one
 * payload answering several documents, each group reading as that document's
 * own Copy would.
 */
describe("the planning page's review writes and payload", () => {
  const writeText = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    resetStores();
    writeText.mockClear();
    Object.assign(navigator, { clipboard: { writeText } });
    mockedAxios.post.mockReset();
  });

  describe("postCommentTo", () => {
    it("sends addComment's own request, to the path it names", async () => {
      mockedAxios.post.mockResolvedValue({ data: null });
      useReviewStore.setState({ filePath: "on-screen.md" });
      useReviewStore.getState().addComment(commentAnchor, "a note", "quoted");
      const [url, viaStore] = mockedAxios.post.mock.calls[0];

      const comment = newReviewComment(commentAnchor, "a note", "quoted");
      await postCommentTo("docs/elsewhere.md", comment);
      const [url2, direct, config] = mockedAxios.post.mock.calls[1];

      expect(url2).toBe(url);
      expect(Object.keys(direct as object).sort()).toEqual(
        Object.keys(viaStore as object).sort(),
      );
      expect(direct).toEqual({
        id: comment.id,
        comment: "a note",
        anchor: commentAnchor,
        fallback_text: "quoted",
        created_at: comment.created_at,
      });
      expect(config).toEqual({ params: { path: "docs/elsewhere.md" } });
    });

    it("posts under the repository in daemon mode, and returns what the server saved", async () => {
      useRepoStore.setState({ isMultiRepo: true, currentRepo: "alpha" });
      const saved: ReviewData = { file_path: "x.md", comments: [] };
      mockedAxios.post.mockResolvedValue({ data: saved });
      const result = await postCommentTo(
        "x.md",
        newReviewComment(commentAnchor, "n", "f"),
      );
      expect(mockedAxios.post.mock.calls[0][0]).toBe(
        "/api/r/alpha/review/comments",
      );
      expect(result).toBe(saved);
    });

    it("refuses in a static export rather than posting", async () => {
      window.__VANTAGE_STATIC__ = true;
      try {
        await expect(
          postCommentTo("x.md", newReviewComment(commentAnchor, "n", "f")),
        ).rejects.toThrow(/static export/);
        expect(mockedAxios.post).not.toHaveBeenCalled();
      } finally {
        delete window.__VANTAGE_STATIC__;
      }
    });

    it("gives each new comment its own id", () => {
      const a = newReviewComment(commentAnchor, "n", "f");
      const b = newReviewComment(commentAnchor, "n", "f");
      expect(a.id).not.toBe(b.id);
      expect(a.reactions).toEqual([]);
    });
  });

  // docs/reference/checker-version-skew.md §5: a release viewer names itself in
  // front of the command, and every other build sends the bare command.
  describe("checkCommand", () => {
    it("names a release viewer in front of the checker", () => {
      expect(checkCommand(["docs/a.md", "b.md"], "0.8.0")).toBe(
        "VANTAGE_VIEWER=0.8.0 uvx vantage-check docs/a.md b.md",
      );
    });

    it("is the bare command for a development build", () => {
      expect(checkCommand(["docs/a.md"], undefined)).toBe(
        "uvx vantage-check docs/a.md",
      );
      // The tests run as a development build, so that is the default here.
      expect(checkCommand(["docs/a.md"])).toBe("uvx vantage-check docs/a.md");
    });

    it("still quotes each path as one shell word", () => {
      expect(checkCommand(["docs/a b.md"], "0.8.0")).toBe(
        "VANTAGE_VIEWER=0.8.0 uvx vantage-check 'docs/a b.md'",
      );
    });
  });

  describe("answersPayload", () => {
    const first = mkThreadComment("aaaaaaaa-0001", "first doc's answer", []);
    const second = mkThreadComment("bbbbbbbb-0002", "second doc's answer", [
      agentAddressed,
      reviewerFollowup,
    ]);
    const content = "line one\nline two\n";
    const lines = linesOfText(content);

    it("is byte-identical to a document's own Copy for one document", async () => {
      useReviewStore.setState({
        filePath: "docs/design/guide.md",
        lastContent: content,
        comments: [first],
      });
      await useReviewStore.getState().copyAllToClipboard();
      expect(
        answersPayload([
          { path: "docs/design/guide.md", comments: [first], lines },
        ]),
      ).toBe(writeText.mock.calls[0][0]);
    });

    it("groups by document, each group the block that document's Copy produces", () => {
      const payload = answersPayload([
        { path: "a.md", comments: [first], lines },
        { path: "docs/b.md", comments: [second], lines },
      ])!;
      const blockA = reviewCommentsBlock("a.md", [first], content).join("\n");
      const blockB = reviewCommentsBlock("docs/b.md", [second], content).join(
        "\n",
      );
      expect(payload.startsWith(`${blockA}\n${blockB}\n`)).toBe(true);
      expect(payload.indexOf(blockA)).toBeLessThan(payload.indexOf(blockB));
    });

    it("closes with one set of instructions naming every document", () => {
      const payload = answersPayload([
        { path: "a.md", comments: [first], lines },
        { path: "docs/b.md", comments: [second], lines },
      ])!;
      expect(payload.match(/## Responding to Comments/g)).toHaveLength(1);
      expect(payload).toContain("`uvx vantage-check a.md docs/b.md`");
      // One example line per document, each with its own comment and nonce.
      expect(payload).toContain(
        '{"path":"a.md","id":"aaaaaaaa","round":0,"outcome":"recorded","summary":"Reworded the paragraph for clarity","nonce":"k7f29qd1x4"}',
      );
      expect(payload).toContain(
        '{"path":"docs/b.md","id":"bbbbbbbb","round":2,"outcome":"recorded","summary":"Reworded the paragraph for clarity","nonce":"k7f29qd1x4-2"}',
      );
      // A fixed stem, since the filename is advisory.
      expect(payload).toContain("f=.vantage/inbox/planning.$RANDOM.jsonl");
      expect(payload).toContain('{"path":"<the document\'s path>"');
      // The follow-up note covers the whole batch.
      expect(payload).toContain("1 of these are");
    });

    // The payload is a shell block the agent runs as written, and a path is
    // whatever the repository's file names are. Run the delivery half of it in
    // a scratch directory: a path must stay a word, never run as a command,
    // and come back out of the heredoc as the path it is.
    it("keeps a hostile path a word in every command it lands in", () => {
      const hostile = [
        "docs/$(touch pwned-a).md",
        "docs/`touch pwned-b`.md",
        "docs/q\"uote's.md",
        "docs/x\nEOF\ntouch pwned-c\ncat <<'EOF'\n.md",
      ];
      for (const paths of [[hostile[0]], [hostile[1]], hostile]) {
        const payload = answersPayload(
          paths.map((path) => ({ path, comments: [first], lines })),
        )!;
        const block = payload.split("```bash\n")[1].split("\n```")[0];
        // Everything up to the wait loop: the write and the rename.
        const deliver = block.split("\n# Vantage consumes")[0];
        const dir = mkdtempSync(join(tmpdir(), "vantage-payload-"));
        try {
          execFileSync("bash", ["-c", deliver], { cwd: dir });
          expect(readdirSync(dir).sort()).toEqual([".vantage"]);
          const inbox = join(dir, ".vantage/inbox");
          const files = readdirSync(inbox);
          expect(files).toHaveLength(1);
          const lines = readFileSync(join(inbox, files[0]), "utf8")
            .trimEnd()
            .split("\n");
          expect(lines.map((l) => JSON.parse(l).path)).toEqual(paths);
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
        // The check line quotes each path as one shell word.
        const check = payload.match(/`uvx vantage-check ([^`]*|[^]*?)` — no/)!;
        const words = execFileSync(
          "bash",
          ["-c", `printf '%s\\0' ${check[1]}`],
          { encoding: "utf8" },
        );
        expect(words.split("\0").slice(0, -1)).toEqual(paths);
      }
    });

    it("leaves an ordinary path exactly as it is", () => {
      const payload = answersPayload([
        { path: "docs/a-b_c.md", comments: [first], lines },
      ])!;
      expect(payload).toContain("`uvx vantage-check docs/a-b_c.md`");
      expect(payload).toContain(
        "f=.vantage/inbox/docs__a-b_c.md.$RANDOM.jsonl",
      );
    });

    // The planning page holds no document's text: only the lines its pending
    // comments quote, each anchor line and two either side, come from the scan
    // worker (planning-index.md §6.7).
    it("quotes from only the lines each comment needs as from the whole text", () => {
      const text = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`).join(
        "\n",
      );
      const at = (id: string, line: number): ReviewComment => ({
        ...mkThreadComment(id, `on line ${line}`, []),
        anchor: {
          source_line: line,
          block_text_hash: "00000000",
          selection_offset: 0,
          selection_length: 0,
        },
      });
      // Near the start, in the middle, at the last line, and past the end.
      const comments = [
        at("aaaa0001", 1),
        at("bbbb0002", 6),
        at("cccc0003", 12),
        at("dddd0004", 14),
      ];
      const held = new Map<number, string>();
      const whole = text.split("\n");
      for (const line of [1, 6, 12, 14]) {
        for (let n = line - 2; n <= line + 2; n++) {
          const had = whole[n - 1];
          if (n >= 1 && had !== undefined) held.set(n, had);
        }
      }
      const payload = answersPayload([
        { path: "a.md", comments, lines: (n) => held.get(n) },
      ]);
      expect(payload).toBe(
        answersPayload([{ path: "a.md", comments, lines: linesOfText(text) }]),
      );
      expect(payload).toContain(">   12 | line 12");
      expect(payload).not.toContain("line 9");
    });

    it("quotes nothing without the lines", () => {
      const payload = answersPayload([
        { path: "a.md", comments: [first], lines: null },
      ])!;
      expect(payload).not.toContain("| line");
      expect(payload).toContain("**Comment:** first doc's answer");
      // The whole text quotes the anchor's line.
      expect(
        answersPayload([{ path: "a.md", comments: [first], lines }]),
      ).toContain("| line two");
    });

    it("leaves out a group with nothing in it, and is null when every group is empty", () => {
      expect(
        answersPayload([
          { path: "a.md", comments: [], lines },
          { path: "b.md", comments: [first], lines },
        ]),
      ).not.toContain("a.md");
      expect(answersPayload([{ path: "a.md", comments: [], lines }])).toBe(
        null,
      );
      expect(answersPayload([])).toBe(null);
    });

    // Seam 5: a comment bound to a named question (question_id set) must never
    // quote the current ±2 lines at the original anchor line.  If the question
    // moved, the current line now holds an unrelated block ("B"), and quoting it
    // would put B's text in the clipboard as if it were the reviewer's original
    // context — which is exactly what the fix is preventing.
    it("does not quote current lines for a bound comment — only the question label", () => {
      // The document after A moved: line 2 now holds B's text.
      const docAfterMove = "line one\nB's text at old line\nline three";
      const linesAfterMove = linesOfText(docAfterMove);
      const bound: ReviewComment = {
        ...first,
        id: "bound-0001",
        fallback_text: "Choose option A",
        selected_text: "Choose option A",
        question_id: "OQ-A",
        anchor: {
          source_line: 2,
          block_text_hash: "oldhash",
          selection_offset: 0,
          selection_length: 0,
        },
        comment: "My ruling",
      };
      const payload = answersPayload([
        { path: "a.md", comments: [bound], lines: linesAfterMove },
      ])!;
      // Must not quote B's text as context.
      expect(payload).not.toContain("B's text at old line");
      // Must include the original fallback quote.
      expect(payload).toContain('"Choose option A"');
      // Must include the question id and original line.
      expect(payload).toContain("OQ-A");
      expect(payload).toContain("originally at line 2");
    });

    it("still quotes ±2 current lines for unbound comments (no question_id)", () => {
      const docWithB = "line one\nB's text at line 2\nline three";
      const linesWithB = linesOfText(docWithB);
      const unbound: ReviewComment = {
        ...first,
        id: "unbound-0001",
        anchor: {
          source_line: 2,
          block_text_hash: "oldhash",
          selection_offset: 0,
          selection_length: 0,
        },
        comment: "My note",
      };
      const payload = answersPayload([
        { path: "a.md", comments: [unbound], lines: linesWithB },
      ])!;
      // Unbound: current lines ARE quoted.
      expect(payload).toContain("B's text at line 2");
    });
  });
});

describe("create sends the evidence the server proves a binding with", () => {
  it("fetches the document evidence and sends preconditions and the quote with the question id", async () => {
    mockedAxios.get.mockResolvedValueOnce({
      data: {
        boot_id: "boot-1",
        document_generation: 3,
        content_hash: "h",
        mutation_revision: 7,
      },
    });
    mockedAxios.post.mockResolvedValue({ data: null });
    useRepoStore.setState({ activeRepo: "r" } as never);
    const { postCommentTo, newReviewComment } =
      await import("./useReviewStore");
    const c = newReviewComment(
      {
        source_line: 1,
        block_text_hash: "x",
        selection_offset: 0,
        selection_length: 0,
      },
      "hi",
      "quote",
      "OQ-A",
      "Question text",
    );
    await postCommentTo("a.md", c).catch(() => undefined);
    const body = mockedAxios.post.mock.calls.at(-1)?.[1] as Record<
      string,
      unknown
    >;
    expect(body.preconditions).toEqual({
      boot_id: "boot-1",
      document_generation: 3,
      mutation_revision: 7,
      content_hash: "h",
    });
    expect(body.question_evidence).toMatchObject({
      document_generation: 3,
      document_content_hash: "h",
      selected_quote: "Question text",
    });
  });

  it("sends the bare id alone when the evidence cannot be read", async () => {
    mockedAxios.get.mockRejectedValueOnce(new Error("down"));
    mockedAxios.post.mockResolvedValue({ data: null });
    const { postCommentTo, newReviewComment } =
      await import("./useReviewStore");
    const c = newReviewComment(
      {
        source_line: 1,
        block_text_hash: "x",
        selection_offset: 0,
        selection_length: 0,
      },
      "hi",
      "quote",
      "OQ-A",
      "Question text",
    );
    await postCommentTo("a.md", c).catch(() => undefined);
    const body = mockedAxios.post.mock.calls.at(-1)?.[1] as Record<
      string,
      unknown
    >;
    expect(body.question_id).toBe("OQ-A");
    expect(body.preconditions).toBeUndefined();
    expect(body.question_evidence).toBeUndefined();
  });
});

describe("bindCommentQuestion", () => {
  const reading = {
    boot_id: "b1",
    document_generation: 3,
    content_hash: "h3",
    mutation_revision: 7,
  };
  const target = {
    questionId: "OQ-A1",
    unitFingerprint: "f".repeat(32),
    selectedQuote: "The question",
  };

  it("posts the reading as preconditions and the scanner's fingerprint as evidence", async () => {
    vi.mocked(axios.post).mockResolvedValueOnce({ data: null });
    await bindCommentQuestion("plans/a.md", "c1", target, reading);
    const [url, body, config] = vi.mocked(axios.post).mock.calls.at(-1)!;
    expect(String(url)).toMatch(/\/review\/bind-comment-question$/);
    expect(body).toEqual({
      comment_id: "c1",
      question_id: "OQ-A1",
      evidence: {
        document_generation: 3,
        document_content_hash: "h3",
        unit_fingerprint: "f".repeat(32),
        selected_quote: "The question",
      },
      preconditions: reading,
      allow_rebind: false,
    });
    expect(config).toEqual({ params: { path: "plans/a.md" } });
  });

  it("asks to rebind only when told to", async () => {
    vi.mocked(axios.post).mockResolvedValueOnce({ data: null });
    await bindCommentQuestion("plans/a.md", "c1", target, reading, true);
    const body = vi.mocked(axios.post).mock.calls.at(-1)![1] as {
      allow_rebind: boolean;
    };
    expect(body.allow_rebind).toBe(true);
  });

  it("reads a 409 reason in plain words, and anything else as no refusal", () => {
    const refused = (reason: string) => ({
      response: { status: 409, data: { reason } },
    });
    expect(bindRefusal(refused("unit_fingerprint"))).toBe(
      "Not attached: the question's text is not what was checked.",
    );
    expect(bindRefusal(refused("mutation_revision"))).toBe(
      "Not attached: the comments changed since this was read.",
    );
    expect(bindRefusal(refused("scanner_unavailable"))).toBe(
      "Not attached: the checker is not installed on the server.",
    );
    expect(bindRefusal(refused("scan_refused"))).toBe(
      "Not attached: the checker refused the scan (too many documents).",
    );
    expect(bindRefusal(refused("scanner_failed"))).toBe(
      "Not attached: the checker failed on the server.",
    );
    expect(bindRefusal(refused("scan_raced"))).toBe(
      "Not attached: the document changed while it was checked.",
    );
    expect(bindRefusal(refused("something_new"))).toBe(
      "Not attached: something_new.",
    );
    expect(bindRefusal({ response: { status: 500, data: {} } })).toBeNull();
    expect(bindRefusal(new Error("offline"))).toBeNull();
  });
});

describe("answersPayload with reply outcomes", () => {
  const lines = ["First line", "Second line"];

  it("includes original answer, latest reply, and finish-recording instruction for recorded-disagreement and deferred threads", () => {
    const recordedDisagreement: ReviewComment = {
      ...mkThreadComment("rec-1111", "Take leaning A on OQ-1", [
        {
          actor: "agent",
          kind: "addressed",
          outcome: "recorded",
          summary: "Claimed recorded in draft",
          timestamp: 20,
        },
      ]),
      question_id: "OQ-1",
    };
    const deferredThread: ReviewComment = {
      ...mkThreadComment("def-2222", "Take leaning B on OQ-2", [
        {
          actor: "agent",
          kind: "addressed",
          outcome: "deferred",
          summary: "Blocked on worktree lock",
          timestamp: 20,
        },
      ]),
      question_id: "OQ-2",
    };
    const payload = answersPayload([
      {
        path: "plans/a.md",
        comments: [recordedDisagreement, deferredThread],
        lines,
      },
    ])!;
    expect(payload).toContain("**Comment:** Take leaning A on OQ-1");
    expect(payload).toContain(
      "**Agent response (recorded):** Claimed recorded in draft",
    );
    expect(payload).toContain("**Comment:** Take leaning B on OQ-2");
    expect(payload).toContain(
      "**Agent response (deferred):** Blocked on worktree lock",
    );
    expect(payload).toContain("finish recording the ruling");
    expect(payload).not.toContain("These are follow-up rounds.");
    expect(payload).toContain(
      '"outcome":"<optional: recorded | clarification | deferred>"',
    );
  });
});

import { describe, it, expect, vi, beforeEach } from "vitest";
import { GIT_PATHS_KEPT, resetGitAnswers, useGitStore } from "./useGitStore";
import { useRepoStore } from "./useRepoStore";
import axios from "axios";

vi.mock("axios");
const mockedAxios = vi.mocked(axios, true);

/** A promise and the functions that settle it, for answers out of order. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const commit = (message: string) => ({
  hexsha: "abc123",
  author_name: "Test Author",
  author_email: "test@example.com",
  date: "2024-01-01T00:00:00Z",
  message,
});

describe("useGitStore", () => {
  beforeEach(() => {
    // Reset store state before each test
    useGitStore.setState({
      history: [],
      isLoading: false,
      diff: null,
      isDiffLoading: false,
      showDiff: false,
      isRepoInfoLoading: false,
    });
    resetGitAnswers();
    useRepoStore.setState({ isMultiRepo: false, currentRepo: null });
    vi.clearAllMocks();
  });

  describe("fetchHistory", () => {
    it("fetches and stores git history", async () => {
      const mockHistory = [
        {
          hexsha: "abc123",
          author_name: "Test Author",
          author_email: "test@example.com",
          date: "2024-01-01T00:00:00Z",
          message: "Test commit",
        },
      ];
      mockedAxios.get.mockResolvedValueOnce({ data: mockHistory });

      await useGitStore.getState().fetchHistory("test.md");

      expect(mockedAxios.get).toHaveBeenCalledWith(
        "/api/git/history?path=test.md",
      );
      expect(useGitStore.getState().history).toEqual(mockHistory);
      expect(useGitStore.getState().isLoading).toBe(false);
    });

    it("handles fetch error gracefully", async () => {
      mockedAxios.get.mockRejectedValueOnce(new Error("Network error"));

      await useGitStore.getState().fetchHistory("test.md");

      expect(useGitStore.getState().history).toEqual([]);
      expect(useGitStore.getState().isLoading).toBe(false);
    });

    it("keeps each path's history under its path, a failure as none", async () => {
      const mockHistory = [commit("Test commit")];
      mockedAxios.get.mockResolvedValueOnce({ data: mockHistory });
      await useGitStore.getState().fetchHistory("a.md");
      mockedAxios.get.mockRejectedValueOnce(new Error("Network error"));
      await useGitStore.getState().fetchHistory("b.md");

      expect(useGitStore.getState().historyByPath).toEqual({
        "a.md": mockHistory,
        "b.md": [],
      });
    });
  });

  // The viewer asks for a document's status together with its content, while
  // the previous document is still on screen, and its header must neither show
  // the next document's commit nor lose its own
  // (docs/reference/planning-index.md §12.2).
  describe("fetchStatus", () => {
    it("keeps the answer under its path", async () => {
      const mockCommit = commit("Test commit");
      mockedAxios.get.mockResolvedValueOnce({
        data: { last_commit: mockCommit, git_status: "modified" },
      });

      await useGitStore.getState().fetchStatus("test.md");

      expect(mockedAxios.get).toHaveBeenCalledWith(
        "/api/git/status?path=test.md",
      );
      expect(useGitStore.getState().statusByPath).toEqual({
        "test.md": { lastCommit: mockCommit, gitStatus: "modified" },
      });
    });

    it("knows nothing of a path until the server answers for it", async () => {
      const answer = deferred<{ data: unknown }>();
      mockedAxios.get.mockReturnValueOnce(answer.promise);

      const pending = useGitStore.getState().fetchStatus("untracked.md");
      expect(useGitStore.getState().statusByPath["untracked.md"]).toBe(
        undefined,
      );

      answer.resolve({ data: { last_commit: null, git_status: "untracked" } });
      await pending;
      expect(useGitStore.getState().statusByPath["untracked.md"]).toEqual({
        lastCommit: null,
        gitStatus: "untracked",
      });
    });

    // A failure is an answer, so a first paint waiting on it stops waiting,
    // but not an untracked file's: with no commit and no mark it once read as
    // one, and the header said "Untracked file" of a tracked file (L3).
    it("answers a failed request as failed, not as a file with no commit", async () => {
      mockedAxios.get.mockRejectedValueOnce(new Error("Not found"));

      await useGitStore.getState().fetchStatus("test.md");

      expect(useGitStore.getState().statusByPath["test.md"]).toStrictEqual({
        lastCommit: null,
        gitStatus: null,
        failed: true,
      });

      // The next request for it answers properly.
      mockedAxios.get.mockResolvedValueOnce({
        data: { last_commit: commit("Tracked"), git_status: null },
      });
      await useGitStore.getState().fetchStatus("test.md");
      expect(useGitStore.getState().statusByPath["test.md"]).toStrictEqual({
        lastCommit: commit("Tracked"),
        gitStatus: null,
      });
    });

    it("leaves the previous path's answer while the next one's is asked", async () => {
      mockedAxios.get.mockResolvedValueOnce({
        data: { last_commit: commit("On a"), git_status: null },
      });
      await useGitStore.getState().fetchStatus("a.md");

      const answer = deferred<{ data: unknown }>();
      mockedAxios.get.mockReturnValueOnce(answer.promise);
      const pending = useGitStore.getState().fetchStatus("b.md");
      expect(
        useGitStore.getState().statusByPath["a.md"]?.lastCommit?.message,
      ).toBe("On a");

      answer.resolve({
        data: { last_commit: commit("On b"), git_status: null },
      });
      await pending;
      const { statusByPath } = useGitStore.getState();
      expect(statusByPath["a.md"]?.lastCommit?.message).toBe("On a");
      expect(statusByPath["b.md"]?.lastCommit?.message).toBe("On b");
    });

    it("drops an older answer for a path that lands after a newer one", async () => {
      const older = deferred<{ data: unknown }>();
      const newer = deferred<{ data: unknown }>();
      mockedAxios.get
        .mockReturnValueOnce(older.promise)
        .mockReturnValueOnce(newer.promise);

      const first = useGitStore.getState().fetchStatus("a.md");
      const second = useGitStore.getState().fetchStatus("a.md");
      newer.resolve({
        data: { last_commit: commit("Newer"), git_status: null },
      });
      await second;
      older.resolve({
        data: { last_commit: commit("Older"), git_status: null },
      });
      await first;

      expect(
        useGitStore.getState().statusByPath["a.md"]?.lastCommit?.message,
      ).toBe("Newer");
    });

    it("forgets one repository's answers at the first request for another", async () => {
      useRepoStore.setState({ isMultiRepo: true, currentRepo: "alpha" });
      mockedAxios.get.mockResolvedValueOnce({
        data: { last_commit: commit("In alpha"), git_status: null },
      });
      await useGitStore.getState().fetchStatus("README.md");

      // Alpha's late answer for another path lands after the switch.
      const late = deferred<{ data: unknown }>();
      mockedAxios.get.mockReturnValueOnce(late.promise);
      const lateAnswer = useGitStore.getState().fetchStatus("notes.md");

      useRepoStore.setState({ currentRepo: "beta" });
      const beta = deferred<{ data: unknown }>();
      mockedAxios.get.mockReturnValueOnce(beta.promise);
      const betaAnswer = useGitStore.getState().fetchStatus("README.md");
      expect(mockedAxios.get).toHaveBeenLastCalledWith(
        "/api/r/beta/git/status?path=README.md",
      );
      // Beta's README is another file: until beta answers, it is not known.
      expect(useGitStore.getState().statusByPath).toEqual({});

      late.resolve({
        data: { last_commit: commit("In alpha"), git_status: null },
      });
      await lateAnswer;
      beta.resolve({ data: { last_commit: null, git_status: "untracked" } });
      await betaAnswer;
      expect(useGitStore.getState().statusByPath).toEqual({
        "README.md": { lastCommit: null, gitStatus: "untracked" },
      });
    });

    it(`keeps the ${GIT_PATHS_KEPT} paths answered last`, async () => {
      mockedAxios.get.mockResolvedValue({
        data: { last_commit: null, git_status: null },
      });
      for (let i = 0; i <= GIT_PATHS_KEPT; i++) {
        await useGitStore.getState().fetchStatus(`doc-${i}.md`);
      }
      // doc-0 was answered first, so it went. doc-1, answered again, is the
      // newest now, so the next path to arrive pushes out doc-2 instead.
      await useGitStore.getState().fetchStatus("doc-1.md");
      await useGitStore.getState().fetchStatus("one-more.md");

      const paths = Object.keys(useGitStore.getState().statusByPath);
      expect(paths).toHaveLength(GIT_PATHS_KEPT);
      expect(paths).not.toContain("doc-0.md");
      expect(paths).not.toContain("doc-2.md");
      expect(paths.slice(-2)).toEqual(["doc-1.md", "one-more.md"]);
    });
  });

  describe("fetchRepoInfo", () => {
    it("says it is loading until /info answers, either way", async () => {
      const answer = deferred<{ data: unknown }>();
      mockedAxios.get.mockReturnValueOnce(answer.promise);
      const pending = useGitStore.getState().fetchRepoInfo();
      expect(useGitStore.getState().isRepoInfoLoading).toBe(true);
      answer.resolve({ data: { name: "repo", root_path: "/r" } });
      await pending;
      expect(useGitStore.getState()).toMatchObject({
        isRepoInfoLoading: false,
        repoRootPath: "/r",
      });

      mockedAxios.get.mockRejectedValueOnce(new Error("down"));
      await useGitStore.getState().fetchRepoInfo();
      expect(useGitStore.getState().isRepoInfoLoading).toBe(false);
    });
  });

  describe("fetchDiff", () => {
    it("fetches and stores diff", async () => {
      const mockDiff = {
        commit_hexsha: "abc123",
        commit_message: "Test commit",
        commit_author: "Test Author",
        commit_date: "2024-01-01T00:00:00Z",
        file_path: "test.md",
        hunks: [],
        raw_diff: "",
      };
      mockedAxios.get.mockResolvedValueOnce({ data: mockDiff });

      await useGitStore.getState().fetchDiff("test.md", "abc123");

      expect(mockedAxios.get).toHaveBeenCalledWith(
        "/api/git/diff?path=test.md&commit=abc123",
      );
      expect(useGitStore.getState().diff).toEqual(mockDiff);
      expect(useGitStore.getState().showDiff).toBe(true);
      expect(useGitStore.getState().isDiffLoading).toBe(false);
    });

    it("handles fetch error by setting diff to null", async () => {
      mockedAxios.get.mockRejectedValueOnce(new Error("Not found"));

      await useGitStore.getState().fetchDiff("test.md", "abc123");

      expect(useGitStore.getState().diff).toBeNull();
      expect(useGitStore.getState().isDiffLoading).toBe(false);
    });
  });

  describe("closeDiff", () => {
    it("closes diff modal and clears diff", () => {
      useGitStore.setState({
        showDiff: true,
        diff: {
          commit_hexsha: "abc123",
          commit_message: "Test",
          commit_author: "Author",
          commit_date: "2024-01-01",
          file_path: "test.md",
          hunks: [],
          raw_diff: "",
        },
      });

      useGitStore.getState().closeDiff();

      expect(useGitStore.getState().showDiff).toBe(false);
      expect(useGitStore.getState().diff).toBeNull();
    });
  });

  describe("cross-repo race guards and resets", () => {
    it("exposes historyError and ignores stale fetchHistory responses across repo switches", async () => {
      useRepoStore.setState({ isMultiRepo: true, currentRepo: "alpha" });
      const slowAlpha = deferred<{ data: unknown }>();
      mockedAxios.get.mockReturnValueOnce(slowAlpha.promise);

      const alphaReq = useGitStore.getState().fetchHistory("README.md");
      expect(useGitStore.getState().isLoading).toBe(true);

      // Switch to beta before alpha resolves
      useRepoStore.setState({ currentRepo: "beta" });
      expect(useGitStore.getState().isLoading).toBe(false);

      const betaHistory = [commit("Beta commit")];
      mockedAxios.get.mockResolvedValueOnce({ data: betaHistory });
      await useGitStore.getState().fetchHistory("README.md");
      expect(useGitStore.getState().history).toEqual(betaHistory);
      expect(useGitStore.getState().historyError).toBe(false);

      // Alpha's slow response lands — must not overwrite beta's state
      slowAlpha.resolve({ data: [commit("Alpha commit")] });
      await alphaReq;

      expect(useGitStore.getState().history).toEqual(betaHistory);
      expect(useGitStore.getState().historyByPath["README.md"]).toEqual(
        betaHistory,
      );

      // Error sets historyError = true
      mockedAxios.get.mockRejectedValueOnce(new Error("boom"));
      await useGitStore.getState().fetchHistory("README.md");
      expect(useGitStore.getState().historyError).toBe(true);
      expect(useGitStore.getState().isLoading).toBe(false);
    });

    it("ignores stale fetchHistory responses when a newer path is requested in the same repo", async () => {
      const slowA = deferred<{ data: unknown }>();
      const fastB = deferred<{ data: unknown }>();
      mockedAxios.get
        .mockReturnValueOnce(slowA.promise)
        .mockReturnValueOnce(fastB.promise);

      const reqA = useGitStore.getState().fetchHistory("a.md");
      const reqB = useGitStore.getState().fetchHistory("b.md");

      const bCommits = [commit("B")];
      fastB.resolve({ data: bCommits });
      await reqB;

      slowA.resolve({ data: [commit("A")] });
      await reqA;

      expect(useGitStore.getState().history).toEqual(bCommits);
      expect(useGitStore.getState().isLoading).toBe(false);
    });

    it("gates fetchDiff and fetchWorkingDiff against repo switches and newer requests", async () => {
      useRepoStore.setState({ isMultiRepo: true, currentRepo: "alpha" });
      const slowDiff = deferred<{ data: unknown }>();
      mockedAxios.get.mockReturnValueOnce(slowDiff.promise);

      const alphaDiffReq = useGitStore
        .getState()
        .fetchDiff("README.md", "abc123");
      expect(useGitStore.getState().isDiffLoading).toBe(true);

      useRepoStore.setState({ currentRepo: "beta" });
      expect(useGitStore.getState().showDiff).toBe(false);
      expect(useGitStore.getState().diff).toBeNull();

      slowDiff.resolve({ data: { file_path: "README.md", raw_diff: "alpha" } });
      await alphaDiffReq;
      expect(useGitStore.getState().diff).toBeNull();
      expect(useGitStore.getState().showDiff).toBe(false);

      // fetchWorkingDiff gated against closeDiff
      const slowWorking = deferred<{ data: unknown }>();
      mockedAxios.get.mockReturnValueOnce(slowWorking.promise);
      const workingReq = useGitStore.getState().fetchWorkingDiff("README.md");
      useGitStore.getState().closeDiff();
      slowWorking.resolve({
        data: { file_path: "README.md", raw_diff: "working" },
      });
      await workingReq;
      expect(useGitStore.getState().diff).toBeNull();
      expect(useGitStore.getState().showDiff).toBe(false);
    });

    it("keys _recentFilesPromise by apiBase and ignores stale fetchRecentFiles", async () => {
      useRepoStore.setState({ isMultiRepo: true, currentRepo: "alpha" });
      const alphaDeferred = deferred<{ data: unknown }>();
      const betaDeferred = deferred<{ data: unknown }>();
      mockedAxios.get
        .mockReturnValueOnce(alphaDeferred.promise)
        .mockReturnValueOnce(betaDeferred.promise);

      const alphaPromise = useGitStore.getState().fetchRecentFiles();
      useRepoStore.setState({ currentRepo: "beta" });
      const betaPromise = useGitStore.getState().fetchRecentFiles();

      // Must issue a separate request for beta instead of reusing alpha's promise
      expect(mockedAxios.get).toHaveBeenCalledTimes(2);
      expect(mockedAxios.get).toHaveBeenNthCalledWith(
        1,
        expect.stringContaining("/api/r/alpha/git/recent"),
      );
      expect(mockedAxios.get).toHaveBeenNthCalledWith(
        2,
        expect.stringContaining("/api/r/beta/git/recent"),
      );

      const betaFiles = [
        {
          path: "b.md",
          last_commit_date: "2024-01-01T00:00:00Z",
          last_commit_message: "Beta",
        },
      ];
      betaDeferred.resolve({ data: betaFiles });
      await betaPromise;

      alphaDeferred.resolve({
        data: [
          {
            path: "a.md",
            last_commit_date: "2024-01-01T00:00:00Z",
            last_commit_message: "Alpha",
          },
        ],
      });
      await alphaPromise;

      expect(useGitStore.getState().recentFiles).toEqual(betaFiles);
    });

    it("gates fetchRepoInfo and resets repo-scoped fields on repo change", async () => {
      useRepoStore.setState({ isMultiRepo: true, currentRepo: "alpha" });
      const slowInfo = deferred<{ data: unknown }>();
      mockedAxios.get.mockReturnValueOnce(slowInfo.promise);

      const alphaInfo = useGitStore.getState().fetchRepoInfo();
      useRepoStore.setState({ currentRepo: "beta" });

      slowInfo.resolve({ data: { name: "alpha", root_path: "/alpha" } });
      await alphaInfo;

      expect(useGitStore.getState().repoName).toBeNull();
      expect(useGitStore.getState().repoRootPath).toBeNull();
      expect(useGitStore.getState().isRepoInfoLoading).toBe(false);

      // Populate beta fields, then switch to gamma — all repo-scoped fields reset
      useGitStore.setState({
        history: [commit("Beta")],
        historyError: true,
        diff: {
          commit_hexsha: "123",
          commit_message: "m",
          commit_author: "a",
          commit_date: "d",
          file_path: "f",
          hunks: [],
          raw_diff: "",
        },
        showDiff: true,
        recentFiles: [
          {
            path: "b.md",
            last_commit_date: "2024-01-01T00:00:00Z",
            last_commit_message: "Beta",
          },
        ],
        repoName: "beta",
        repoRootPath: "/beta",
      });

      useRepoStore.setState({ currentRepo: "gamma" });
      expect(useGitStore.getState()).toMatchObject({
        history: [],
        historyError: false,
        diff: null,
        showDiff: false,
        recentFiles: [],
        repoName: null,
        repoRootPath: null,
        statusByPath: {},
        historyByPath: {},
      });
    });
  });
});

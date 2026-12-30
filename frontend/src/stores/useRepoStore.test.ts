import { describe, it, expect, vi, beforeEach } from "vitest";
import { useRepoStore } from "./useRepoStore";
import axios from "axios";

vi.mock("axios");
const mockedAxios = vi.mocked(axios, true);

describe("useRepoStore", () => {
  beforeEach(() => {
    // Reset store state before each test
    useRepoStore.setState({
      currentPath: null,
      requestedPath: null,
      currentRepo: null,
      isMultiRepo: false,
      reposLoaded: false,
      fileTree: [],
      fileContent: null,
      currentDirectory: null,
      isLoading: false,
      error: null,
      expandedDirs: {},
      showHidden: true,
      showGitignored: true,
    });
    vi.clearAllMocks();
  });

  describe("setCurrentPath", () => {
    it("sets the current path", () => {
      useRepoStore.getState().setCurrentPath("test/path");
      expect(useRepoStore.getState().currentPath).toBe("test/path");
    });

    it("can set path to null", () => {
      useRepoStore.setState({ currentPath: "some/path" });
      useRepoStore.getState().setCurrentPath(null);
      expect(useRepoStore.getState().currentPath).toBeNull();
    });
  });

  describe("toggleDir", () => {
    it("expands a collapsed directory", () => {
      useRepoStore.getState().toggleDir("subdir");
      expect(useRepoStore.getState().expandedDirs["subdir"]).toBe(true);
    });

    it("collapses an expanded directory", () => {
      useRepoStore.setState({ expandedDirs: { subdir: true } });
      useRepoStore.getState().toggleDir("subdir");
      expect(useRepoStore.getState().expandedDirs["subdir"]).toBe(false);
    });
  });

  describe("loadFile", () => {
    it("loads file content successfully", async () => {
      const mockContent = {
        path: "test.md",
        content: "# Hello World",
        encoding: "utf-8",
      };
      mockedAxios.get.mockResolvedValueOnce({ data: mockContent });

      await useRepoStore.getState().loadFile("test.md");

      expect(mockedAxios.get).toHaveBeenCalledWith("/api/content?path=test.md");
      expect(useRepoStore.getState().fileContent).toEqual(mockContent);
      expect(useRepoStore.getState().currentPath).toBe("test.md");
      expect(useRepoStore.getState().isLoading).toBe(false);
      expect(useRepoStore.getState().currentDirectory).toBeNull();
    });

    it("handles load error gracefully", async () => {
      mockedAxios.get.mockRejectedValueOnce(new Error("Not found"));

      await useRepoStore.getState().loadFile("nonexistent.md");

      expect(useRepoStore.getState().error).toBe("Failed to load file content");
      expect(useRepoStore.getState().isLoading).toBe(false);
    });

    // currentPath is the document the viewer is on, not the last one that
    // loaded. The error notice prints it, the live socket compares pushes
    // against it to reload when the file returns, and the "remove this
    // bookmark" offer is keyed on it — all three were wrong while a failure
    // left the previous document's path in place.
    it("records the failed path as the current one", async () => {
      useRepoStore.setState({ currentPath: "previous.md" });
      mockedAxios.get.mockRejectedValueOnce(new Error("Not found"));

      await useRepoStore.getState().loadFile("nonexistent.md");

      expect(useRepoStore.getState().currentPath).toBe("nonexistent.md");
    });

    // Neither loader can be canceled, so a slow request for a document the
    // reader has already navigated away from must not land on top of a newer
    // one — on either the success or the failure path.
    it("discards a response that lost the race to a newer load", async () => {
      let resolveSlow: (v: unknown) => void = () => {};
      mockedAxios.get
        .mockReturnValueOnce(
          new Promise((resolve) => {
            resolveSlow = resolve;
          }),
        )
        .mockResolvedValueOnce({
          data: { path: "new.md", content: "# New", encoding: "utf-8" },
        });

      const slow = useRepoStore.getState().loadFile("slow.md");
      await useRepoStore.getState().loadFile("new.md");

      resolveSlow({
        data: { path: "slow.md", content: "# Slow", encoding: "utf-8" },
      });
      await slow;

      expect(useRepoStore.getState().currentPath).toBe("new.md");
      expect(useRepoStore.getState().fileContent?.content).toBe("# New");
    });

    // Live reload refreshes requestedPath, so it has to name the destination
    // for the whole of the load, not just once it lands.
    it("records the requested path before the response, and keeps it", async () => {
      useRepoStore.setState({ currentPath: "previous.md" });
      let resolve: (v: unknown) => void = () => {};
      mockedAxios.get.mockReturnValueOnce(
        new Promise((r) => {
          resolve = r;
        }),
      );

      const load = useRepoStore.getState().loadFile("next.md");
      expect(useRepoStore.getState().requestedPath).toBe("next.md");
      expect(useRepoStore.getState().currentPath).toBe("previous.md");

      resolve({ data: { path: "next.md", content: "# N", encoding: "utf-8" } });
      await load;
      expect(useRepoStore.getState().requestedPath).toBe("next.md");
      expect(useRepoStore.getState().currentPath).toBe("next.md");
    });

    it("discards a failure that lost the race to a newer load", async () => {
      let rejectSlow: (e: unknown) => void = () => {};
      mockedAxios.get
        .mockReturnValueOnce(
          new Promise((_, reject) => {
            rejectSlow = reject;
          }),
        )
        .mockResolvedValueOnce({
          data: { path: "new.md", content: "# New", encoding: "utf-8" },
        });

      const slow = useRepoStore.getState().loadFile("gone.md");
      await useRepoStore.getState().loadFile("new.md");

      rejectSlow(new Error("Not found"));
      await slow;

      expect(useRepoStore.getState().error).toBeNull();
      expect(useRepoStore.getState().currentPath).toBe("new.md");
    });
  });

  // A document followed to where its renamed folder put it may have moved on
  // again before it is asked for. The page keeps what it shows until the next
  // push follows it further, rather than flashing the error on the way.
  describe("keepOnFailure", () => {
    const shown = { path: "r8/a.md", content: "# A", encoding: "utf-8" };

    it("keeps the document on screen when the followed path fails to load", async () => {
      useRepoStore.setState({ fileContent: shown, currentPath: "r8/a.md" });
      mockedAxios.get.mockRejectedValueOnce(new Error("Not found"));

      await useRepoStore
        .getState()
        .loadFile("r9/a.md", { keepOnFailure: true });

      const state = useRepoStore.getState();
      expect(state.error).toBeNull();
      expect(state.fileContent).toBe(shown);
      expect(state.currentPath).toBe("r8/a.md");
      expect(state.isLoading).toBe(false);
      // Still where the viewer was sent, so the next push is read against it.
      expect(state.requestedPath).toBe("r9/a.md");
    });

    it("keeps a folder view on screen likewise", async () => {
      const listing = [{ name: "a.md", path: "r8/a.md", is_dir: false }];
      useRepoStore.setState({ currentDirectory: listing, currentPath: "r8" });
      mockedAxios.get.mockRejectedValueOnce(new Error("Not found"));

      await useRepoStore
        .getState()
        .viewDirectory("r9", { keepOnFailure: true });

      const state = useRepoStore.getState();
      expect(state.error).toBeNull();
      expect(state.currentDirectory).toBe(listing);
      expect(state.currentPath).toBe("r8");
      expect(state.requestedPath).toBe("r9");
    });

    it("loads the followed path like any other when it is there", async () => {
      useRepoStore.setState({ fileContent: shown, currentPath: "r8/a.md" });
      const moved = { ...shown, path: "r9/a.md" };
      mockedAxios.get.mockResolvedValueOnce({ data: moved });

      await useRepoStore
        .getState()
        .loadFile("r9/a.md", { keepOnFailure: true });

      expect(useRepoStore.getState().fileContent).toEqual(moved);
      expect(useRepoStore.getState().currentPath).toBe("r9/a.md");
    });
  });

  describe("viewDirectory", () => {
    it("loads directory contents successfully", async () => {
      const mockNodes = [
        { name: "file1.md", path: "subdir/file1.md", is_dir: false },
        { name: "file2.md", path: "subdir/file2.md", is_dir: false },
      ];
      mockedAxios.get.mockResolvedValueOnce({ data: mockNodes });

      await useRepoStore.getState().viewDirectory("subdir");

      expect(mockedAxios.get).toHaveBeenCalledWith(
        "/api/tree?path=subdir&include_git=true",
      );
      expect(useRepoStore.getState().currentDirectory).toEqual(mockNodes);
      expect(useRepoStore.getState().currentPath).toBe("subdir");
      expect(useRepoStore.getState().isLoading).toBe(false);
      expect(useRepoStore.getState().fileContent).toBeNull();
    });

    it("handles load error gracefully", async () => {
      mockedAxios.get.mockRejectedValueOnce(new Error("Not found"));

      await useRepoStore.getState().viewDirectory("nonexistent");

      expect(useRepoStore.getState().error).toBe("Failed to load directory");
      expect(useRepoStore.getState().isLoading).toBe(false);
    });

    it("records the failed path as the current one", async () => {
      useRepoStore.setState({ currentPath: "previous.md" });
      mockedAxios.get.mockRejectedValueOnce(new Error("Not found"));

      await useRepoStore.getState().viewDirectory("nonexistent");

      expect(useRepoStore.getState().currentPath).toBe("nonexistent");
    });

    it("records the requested path before the response", async () => {
      useRepoStore.setState({ currentPath: "previous.md" });
      let resolve: (v: unknown) => void = () => {};
      mockedAxios.get.mockReturnValueOnce(
        new Promise((r) => {
          resolve = r;
        }),
      );

      const load = useRepoStore.getState().viewDirectory("docs");
      expect(useRepoStore.getState().requestedPath).toBe("docs");
      expect(useRepoStore.getState().currentPath).toBe("previous.md");

      resolve({ data: [] });
      await load;
      expect(useRepoStore.getState().currentPath).toBe("docs");
    });
  });

  // Switching repositories leaves the viewer nowhere until the new one's
  // document loads, so a refresh in between must not reload the old repo's path.
  it("setCurrentRepo forgets the requested path along with the current one", () => {
    useRepoStore.setState({ currentPath: "a.md", requestedPath: "a.md" });
    mockedAxios.get.mockResolvedValue({ data: [] });

    useRepoStore.getState().setCurrentRepo("other");

    expect(useRepoStore.getState().currentPath).toBeNull();
    expect(useRepoStore.getState().requestedPath).toBeNull();
  });

  describe("refreshTree", () => {
    it("loads root tree successfully", async () => {
      const mockNodes = [
        { name: "README.md", path: "README.md", is_dir: false },
        { name: "subdir", path: "subdir", is_dir: true },
      ];
      mockedAxios.get.mockResolvedValueOnce({ data: mockNodes });

      await useRepoStore.getState().refreshTree();

      expect(mockedAxios.get).toHaveBeenCalledWith("/api/tree?path=.");
      expect(useRepoStore.getState().fileTree).toEqual(mockNodes);
    });

    it("preserves existing children when refreshing", async () => {
      const existingTree = [
        {
          name: "subdir",
          path: "subdir",
          is_dir: true,
          children: [
            { name: "nested.md", path: "subdir/nested.md", is_dir: false },
          ],
        },
      ];
      useRepoStore.setState({ fileTree: existingTree });

      const refreshedNodes = [{ name: "subdir", path: "subdir", is_dir: true }];
      mockedAxios.get.mockResolvedValueOnce({ data: refreshedNodes });

      await useRepoStore.getState().refreshTree();

      const tree = useRepoStore.getState().fileTree;
      expect(tree[0].children).toBeDefined();
      expect(tree[0].children?.length).toBe(1);
    });
  });

  describe("loadDirChildren", () => {
    it("loads and updates tree with children", async () => {
      const initialTree = [{ name: "subdir", path: "subdir", is_dir: true }];
      useRepoStore.setState({ fileTree: initialTree });

      const mockChildren = [
        { name: "nested.md", path: "subdir/nested.md", is_dir: false },
      ];
      mockedAxios.get.mockResolvedValueOnce({ data: mockChildren });

      await useRepoStore.getState().loadDirChildren("subdir");

      expect(mockedAxios.get).toHaveBeenCalledWith("/api/tree?path=subdir", {
        timeout: 15_000,
      });
      const tree = useRepoStore.getState().fileTree;
      expect(tree[0].children).toEqual(mockChildren);
    });

    it("sets empty children on API error to clear spinner", async () => {
      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const initialTree = [{ name: "subdir", path: "subdir", is_dir: true }];
      useRepoStore.setState({ fileTree: initialTree });

      mockedAxios.get.mockRejectedValueOnce(new Error("Network error"));

      await useRepoStore.getState().loadDirChildren("subdir");
      consoleSpy.mockRestore();

      const tree = useRepoStore.getState().fileTree;
      // children should be empty array, not undefined — spinner must stop
      expect(tree[0].children).toEqual([]);
    });

    it("sets empty children on timeout to clear spinner", async () => {
      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const initialTree = [{ name: "subdir", path: "subdir", is_dir: true }];
      useRepoStore.setState({ fileTree: initialTree });

      mockedAxios.get.mockRejectedValueOnce(
        new Error("timeout of 15000ms exceeded"),
      );

      await useRepoStore.getState().loadDirChildren("subdir");
      consoleSpy.mockRestore();

      const tree = useRepoStore.getState().fileTree;
      expect(tree[0].children).toEqual([]);
    });

    it("does nothing when no repo selected in multi-repo mode", async () => {
      useRepoStore.setState({
        isMultiRepo: true,
        currentRepo: null,
        fileTree: [{ name: "subdir", path: "subdir", is_dir: true }],
      });

      await useRepoStore.getState().loadDirChildren("subdir");

      expect(mockedAxios.get).not.toHaveBeenCalled();
    });

    it("handles root path by merging nodes", async () => {
      const existingTree = [
        {
          name: "docs",
          path: "docs",
          is_dir: true,
          children: [{ name: "file.md", path: "docs/file.md", is_dir: false }],
        },
      ];
      useRepoStore.setState({ fileTree: existingTree });

      const newRootNodes = [
        { name: "docs", path: "docs", is_dir: true },
        { name: "README.md", path: "README.md", is_dir: false },
      ];
      mockedAxios.get.mockResolvedValueOnce({ data: newRootNodes });

      await useRepoStore.getState().loadDirChildren(".");

      const tree = useRepoStore.getState().fileTree;
      expect(tree).toHaveLength(2);
      // Existing children should be preserved via mergeNodes
      expect(tree[0].children).toHaveLength(1);
      expect(tree[0].children![0].path).toBe("docs/file.md");
    });
  });

  describe("loadPathDirectories", () => {
    it("loads directories sequentially for nested paths", async () => {
      // Set up root tree with a "docs" dir (no children loaded yet)
      useRepoStore.setState({
        fileTree: [{ name: "docs", path: "docs", is_dir: true }],
      });

      const callOrder: string[] = [];

      mockedAxios.get.mockImplementation(async (url: string) => {
        const path = decodeURIComponent(url.replace("/api/tree?path=", ""));
        callOrder.push(path);

        if (path === "docs") {
          return {
            data: [{ name: "design", path: "docs/design", is_dir: true }],
          };
        }
        if (path === "docs/design") {
          return {
            data: [
              {
                name: "spec.md",
                path: "docs/design/spec.md",
                is_dir: false,
              },
            ],
          };
        }
        return { data: [] };
      });

      await useRepoStore.getState().loadPathDirectories("docs/design/spec.md");

      // Verify sequential order: parent loaded before child
      expect(callOrder).toEqual(["docs", "docs/design"]);

      // Verify tree structure is complete
      const tree = useRepoStore.getState().fileTree;
      expect(tree[0].path).toBe("docs");
      expect(tree[0].children).toHaveLength(1);
      expect(tree[0].children![0].path).toBe("docs/design");
      expect(tree[0].children![0].children).toHaveLength(1);
      expect(tree[0].children![0].children![0].path).toBe(
        "docs/design/spec.md",
      );
    });

    it("skips directories that already have children loaded", async () => {
      useRepoStore.setState({
        fileTree: [
          {
            name: "docs",
            path: "docs",
            is_dir: true,
            children: [{ name: "design", path: "docs/design", is_dir: true }],
          },
        ],
      });

      mockedAxios.get.mockResolvedValueOnce({
        data: [
          {
            name: "spec.md",
            path: "docs/design/spec.md",
            is_dir: false,
          },
        ],
      });

      await useRepoStore.getState().loadPathDirectories("docs/design/spec.md");

      // Only "docs/design" should be loaded (docs already has children)
      expect(mockedAxios.get).toHaveBeenCalledTimes(1);
      expect(mockedAxios.get).toHaveBeenCalledWith(
        "/api/tree?path=docs%2Fdesign",
        { timeout: 15_000 },
      );
    });

    it("handles empty or root paths gracefully", async () => {
      await useRepoStore.getState().loadPathDirectories("");
      await useRepoStore.getState().loadPathDirectories(".");

      expect(mockedAxios.get).not.toHaveBeenCalled();
    });

    it("does not leave permanent spinners when parent loads after child would", async () => {
      // This test verifies the fix for the race condition.
      // With sequential loading, the parent always resolves before the child,
      // so the child node exists in the tree when updateTreeNode runs.
      useRepoStore.setState({
        fileTree: [{ name: "a", path: "a", is_dir: true }],
      });

      const resolveOrder: string[] = [];

      mockedAxios.get.mockImplementation(async (url: string) => {
        const path = decodeURIComponent(url.replace("/api/tree?path=", ""));
        resolveOrder.push(path);

        if (path === "a") {
          return {
            data: [{ name: "b", path: "a/b", is_dir: true }],
          };
        }
        if (path === "a/b") {
          return {
            data: [{ name: "file.md", path: "a/b/file.md", is_dir: false }],
          };
        }
        return { data: [] };
      });

      await useRepoStore.getState().loadPathDirectories("a/b/file.md");

      // Parent loaded first, child loaded second
      expect(resolveOrder).toEqual(["a", "a/b"]);

      // Both nodes have children — no spinners
      const tree = useRepoStore.getState().fileTree;
      const nodeA = tree.find((n) => n.path === "a");
      expect(nodeA?.children).toBeDefined();
      expect(nodeA!.children!.length).toBeGreaterThan(0);

      const nodeB = nodeA!.children!.find((n) => n.path === "a/b");
      expect(nodeB?.children).toBeDefined();
      expect(nodeB!.children!.length).toBeGreaterThan(0);
    });
  });

  // A folder renamed or removed stays gone from the tree, and a refresh that
  // still asked for it got a 400 every time, one more for every folder the
  // viewer followed away from.
  describe("forgetExpandedDirs", () => {
    it("forgets the removed folders and every folder inside them", () => {
      useRepoStore.setState({
        expandedDirs: {
          docs: true,
          "docs/old": true,
          "docs/old/sub": true,
          "docs/old-x": true,
          "docs/new": true,
        },
      });
      useRepoStore.getState().forgetExpandedDirs(["docs/old"]);
      expect(useRepoStore.getState().expandedDirs).toEqual({
        docs: true,
        "docs/old-x": true,
        "docs/new": true,
      });
    });

    it("keeps the folders holding a document that stays on screen", () => {
      useRepoStore.setState({
        expandedDirs: {
          gone: true,
          "gone/sub": true,
          "gone/other": true,
        },
      });
      useRepoStore.getState().forgetExpandedDirs(["gone"], "gone/sub/x.md");
      expect(useRepoStore.getState().expandedDirs).toEqual({
        gone: true,
        "gone/sub": true,
      });
    });

    it("leaves the state alone when nothing open was inside them", () => {
      useRepoStore.setState({ expandedDirs: { docs: true } });
      const expandedDirs = useRepoStore.getState().expandedDirs;
      useRepoStore.getState().forgetExpandedDirs(["elsewhere"]);
      expect(useRepoStore.getState().expandedDirs).toBe(expandedDirs);
    });
  });

  describe("expandToPath", () => {
    it("expands all parent directories of a path", () => {
      useRepoStore.getState().expandToPath("docs/design/technical_spec.md");

      const expandedDirs = useRepoStore.getState().expandedDirs;
      expect(expandedDirs["docs"]).toBe(true);
      expect(expandedDirs["docs/design"]).toBe(true);
      expect(expandedDirs["docs/design/technical_spec.md"]).toBeUndefined();
    });

    it("handles root-level files gracefully", () => {
      useRepoStore.getState().expandToPath("README.md");
      expect(Object.keys(useRepoStore.getState().expandedDirs).length).toBe(0);
    });

    it("handles single-level directory paths", () => {
      useRepoStore.getState().expandToPath("docs/file.md");
      expect(useRepoStore.getState().expandedDirs["docs"]).toBe(true);
    });

    it("expands directories when navigating to them directly", () => {
      useRepoStore.getState().expandToPath("docs");
      expect(useRepoStore.getState().expandedDirs["docs"]).toBe(true);
    });

    it("expands nested directories when navigating to them directly", () => {
      useRepoStore.getState().expandToPath("docs/design");
      const expandedDirs = useRepoStore.getState().expandedDirs;
      expect(expandedDirs["docs"]).toBe(true);
      expect(expandedDirs["docs/design"]).toBe(true);
    });

    it("handles empty path gracefully", () => {
      useRepoStore.getState().expandToPath("");
      expect(Object.keys(useRepoStore.getState().expandedDirs).length).toBe(0);
    });

    it("handles dot path gracefully", () => {
      useRepoStore.getState().expandToPath(".");
      expect(Object.keys(useRepoStore.getState().expandedDirs).length).toBe(0);
    });
  });

  describe("refreshExpandedTree", () => {
    it("refreshes root and all expanded directories", async () => {
      // Set up: docs is expanded with stale children
      useRepoStore.setState({
        fileTree: [
          {
            name: "docs",
            path: "docs",
            is_dir: true,
            children: [{ name: "old.md", path: "docs/old.md", is_dir: false }],
          },
        ],
        expandedDirs: { docs: true },
      });

      const callOrder: string[] = [];
      mockedAxios.get.mockImplementation(async (url: string) => {
        const path = decodeURIComponent(
          (url as string).replace("/api/tree?path=", ""),
        );
        callOrder.push(path);

        if (path === ".") {
          return {
            data: [
              {
                name: "docs",
                path: "docs",
                is_dir: true,
                git_status: "contains_changes",
              },
            ],
          };
        }
        if (path === "docs") {
          return {
            data: [
              { name: "old.md", path: "docs/old.md", is_dir: false },
              {
                name: "new-file.md",
                path: "docs/new-file.md",
                is_dir: false,
                git_status: "untracked",
              },
            ],
          };
        }
        return { data: [] };
      });

      await useRepoStore.getState().refreshExpandedTree();

      // Root refreshed first, then expanded dir
      expect(callOrder).toEqual([".", "docs"]);

      // New file should appear in the tree
      const tree = useRepoStore.getState().fileTree;
      expect(tree[0].git_status).toBe("contains_changes");
      expect(tree[0].children).toHaveLength(2);
      expect(tree[0].children!.map((c) => c.path)).toContain(
        "docs/new-file.md",
      );
    });

    it("refreshes nested expanded dirs in depth order", async () => {
      useRepoStore.setState({
        fileTree: [
          {
            name: "a",
            path: "a",
            is_dir: true,
            children: [
              {
                name: "b",
                path: "a/b",
                is_dir: true,
                children: [
                  { name: "old.md", path: "a/b/old.md", is_dir: false },
                ],
              },
            ],
          },
        ],
        expandedDirs: { a: true, "a/b": true },
      });

      const callOrder: string[] = [];
      mockedAxios.get.mockImplementation(async (url: string) => {
        const path = decodeURIComponent(
          (url as string).replace("/api/tree?path=", ""),
        );
        callOrder.push(path);

        if (path === ".") {
          return { data: [{ name: "a", path: "a", is_dir: true }] };
        }
        if (path === "a") {
          return {
            data: [{ name: "b", path: "a/b", is_dir: true }],
          };
        }
        if (path === "a/b") {
          return {
            data: [
              { name: "old.md", path: "a/b/old.md", is_dir: false },
              { name: "new.md", path: "a/b/new.md", is_dir: false },
            ],
          };
        }
        return { data: [] };
      });

      await useRepoStore.getState().refreshExpandedTree();

      // Must be depth-ordered: root → a → a/b
      expect(callOrder).toEqual([".", "a", "a/b"]);

      // Deep new file should appear
      const tree = useRepoStore.getState().fileTree;
      const aNode = tree[0];
      expect(aNode.children).toHaveLength(1);
      const bNode = aNode.children![0];
      expect(bNode.children).toHaveLength(2);
      expect(bNode.children!.map((c) => c.path)).toContain("a/b/new.md");
    });

    it("skips collapsed directories", async () => {
      useRepoStore.setState({
        fileTree: [
          {
            name: "open",
            path: "open",
            is_dir: true,
            children: [],
          },
          {
            name: "closed",
            path: "closed",
            is_dir: true,
            children: [],
          },
        ],
        expandedDirs: { open: true, closed: false },
      });

      const fetched: string[] = [];
      mockedAxios.get.mockImplementation(async (url: string) => {
        const path = decodeURIComponent(
          (url as string).replace("/api/tree?path=", ""),
        );
        fetched.push(path);
        if (path === ".") {
          return {
            data: [
              { name: "open", path: "open", is_dir: true },
              { name: "closed", path: "closed", is_dir: true },
            ],
          };
        }
        return { data: [] };
      });

      await useRepoStore.getState().refreshExpandedTree();

      // Root + only the expanded dir, NOT the collapsed one
      expect(fetched).toEqual([".", "open"]);
    });

    it("does nothing in multi-repo mode with no repo selected", async () => {
      useRepoStore.setState({
        isMultiRepo: true,
        currentRepo: null,
        expandedDirs: { docs: true },
      });

      await useRepoStore.getState().refreshExpandedTree();

      expect(mockedAxios.get).not.toHaveBeenCalled();
    });

    it("handles API errors gracefully without breaking other dirs", async () => {
      useRepoStore.setState({
        fileTree: [
          {
            name: "good",
            path: "good",
            is_dir: true,
            children: [],
          },
          {
            name: "bad",
            path: "bad",
            is_dir: true,
            children: [],
          },
        ],
        expandedDirs: { good: true, bad: true },
      });

      mockedAxios.get.mockImplementation(async (url: string) => {
        const path = decodeURIComponent(
          (url as string).replace("/api/tree?path=", ""),
        );
        if (path === ".") {
          return {
            data: [
              { name: "good", path: "good", is_dir: true },
              { name: "bad", path: "bad", is_dir: true },
            ],
          };
        }
        if (path === "good") {
          return {
            data: [{ name: "file.md", path: "good/file.md", is_dir: false }],
          };
        }
        if (path === "bad") {
          throw new Error("Network error");
        }
        return { data: [] };
      });

      await useRepoStore.getState().refreshExpandedTree();

      const tree = useRepoStore.getState().fileTree;
      // "good" dir should still be refreshed
      const goodNode = tree.find((n) => n.path === "good");
      expect(goodNode?.children).toHaveLength(1);
      // "bad" dir should have empty children (error fallback), not stuck spinner
      const badNode = tree.find((n) => n.path === "bad");
      expect(badNode?.children).toEqual([]);
    });

    it("updates git_status at all levels", async () => {
      useRepoStore.setState({
        fileTree: [
          {
            name: "docs",
            path: "docs",
            is_dir: true,
            children: [
              { name: "file.md", path: "docs/file.md", is_dir: false },
            ],
          },
        ],
        expandedDirs: { docs: true },
      });

      mockedAxios.get.mockImplementation(async (url: string) => {
        const path = decodeURIComponent(
          (url as string).replace("/api/tree?path=", ""),
        );
        if (path === ".") {
          return {
            data: [
              {
                name: "docs",
                path: "docs",
                is_dir: true,
                git_status: "contains_changes",
              },
            ],
          };
        }
        if (path === "docs") {
          return {
            data: [
              {
                name: "file.md",
                path: "docs/file.md",
                is_dir: false,
                git_status: "modified",
              },
            ],
          };
        }
        return { data: [] };
      });

      await useRepoStore.getState().refreshExpandedTree();

      const tree = useRepoStore.getState().fileTree;
      expect(tree[0].git_status).toBe("contains_changes");
      expect(tree[0].children![0].git_status).toBe("modified");
    });
  });

  // The loose project beside a directory of clones is listed first in both
  // sort orders (docs/reference/serve-clones-directory.md §4).
  describe("sortedRepos", () => {
    const repos = [
      { name: "beta", last_activity: "2026-09-02T00:00:00Z" },
      { name: "code", last_activity: null, pinned: true },
      { name: "alpha", last_activity: "2026-09-01T00:00:00Z" },
    ];

    it("lists a pinned project first in alphabetical order", () => {
      useRepoStore.setState({ repos, repoSortMode: "alphabetical" });
      expect(
        useRepoStore
          .getState()
          .sortedRepos()
          .map((r) => r.name),
      ).toEqual(["code", "alpha", "beta"]);
    });

    it("lists a pinned project first in recent order, even with no activity", () => {
      useRepoStore.setState({ repos, repoSortMode: "recent" });
      expect(
        useRepoStore
          .getState()
          .sortedRepos()
          .map((r) => r.name),
      ).toEqual(["code", "beta", "alpha"]);
    });
  });

  // The daemon discovers repositories under its source dirs while the app is
  // open, so the list has to be refreshable mid-session — without unpicking
  // the session that is in progress.
  describe("refreshRepos", () => {
    const seedSession = () =>
      useRepoStore.setState({
        isMultiRepo: true,
        reposLoaded: true,
        repos: [{ name: "alpha" }],
        currentRepo: "alpha",
        currentPath: "docs/a.md",
        fileTree: [{ name: "docs", path: "docs", is_dir: true }],
      });

    it("adds a newly served repo without disturbing the open one", async () => {
      seedSession();
      mockedAxios.get.mockResolvedValueOnce({
        data: [{ name: "alpha" }, { name: "beta" }],
      });

      await useRepoStore.getState().refreshRepos();

      const state = useRepoStore.getState();
      expect(state.repos.map((r) => r.name)).toEqual(["alpha", "beta"]);
      // loadRepos deselects the repo and drops the tree; a background refresh
      // doing that would throw the reader out of the document they are in.
      expect(state.currentRepo).toBe("alpha");
      expect(state.currentPath).toBe("docs/a.md");
      expect(state.fileTree).toHaveLength(1);
    });

    it("ignores a response that disagrees about the run mode", async () => {
      seedSession();
      // The single-repo sentinel: only a restarted server can answer this, and
      // the socket's version check already reloads the page for that.
      mockedAxios.get.mockResolvedValueOnce({ data: [{ name: "" }] });

      await useRepoStore.getState().refreshRepos();

      expect(useRepoStore.getState().repos.map((r) => r.name)).toEqual([
        "alpha",
      ]);
      expect(useRepoStore.getState().isMultiRepo).toBe(true);
    });

    it("keeps the existing list when the request fails", async () => {
      seedSession();
      vi.spyOn(console, "error").mockImplementation(() => {});
      mockedAxios.get.mockRejectedValueOnce(new Error("network"));

      await useRepoStore.getState().refreshRepos();

      expect(useRepoStore.getState().repos.map((r) => r.name)).toEqual([
        "alpha",
      ]);
    });
  });
});

/**
 * The tree filters and the sort order, followed between tabs.
 *
 * jsdom raises no `storage` event for this window's own writes, exactly as Chrome
 * does not, so a second tab is modeled the only way it can be: by dispatching
 * the event a real one would have caused. What is asserted is adoption into the
 * store, because that is the whole of the work — every component showing a filter
 * already re-renders from here.
 */
describe("another tab changing a tree setting", () => {
  function changeInAnotherTab(key: string, value: string | null) {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    window.dispatchEvent(
      new StorageEvent("storage", {
        key,
        newValue: value,
        storageArea: localStorage,
      }),
    );
  }

  beforeEach(() => {
    localStorage.clear();
    useRepoStore.setState({
      showEmptyDirs: true,
      showHidden: false,
      showGitignored: true,
      repoSortMode: "alphabetical",
    });
  });

  it("adopts each filter into the store", () => {
    changeInAnotherTab("vantage:showHidden", "true");
    expect(useRepoStore.getState().showHidden).toBe(true);

    changeInAnotherTab("vantage:showEmptyDirs", "false");
    expect(useRepoStore.getState().showEmptyDirs).toBe(false);

    changeInAnotherTab("vantage:showGitignored", "false");
    expect(useRepoStore.getState().showGitignored).toBe(false);
  });

  it("adopts the repository sort order", () => {
    changeInAnotherTab("vantage:repoSortMode", "recent");
    expect(useRepoStore.getState().repoSortMode).toBe("recent");

    changeInAnotherTab("vantage:repoSortMode", "alphabetical");
    expect(useRepoStore.getState().repoSortMode).toBe("alphabetical");
  });

  it("parses a removed value the way startup does, not as false", () => {
    // The trap two copies of this logic would fall into: these filters default
    // to on, so absence means on — and a filter that came back off after a
    // `clear()` in another tab would be a setting the reader never chose.
    useRepoStore.setState({ showEmptyDirs: false, showGitignored: false });

    changeInAnotherTab("vantage:showEmptyDirs", null);
    changeInAnotherTab("vantage:showGitignored", null);

    expect(useRepoStore.getState().showEmptyDirs).toBe(true);
    expect(useRepoStore.getState().showGitignored).toBe(true);
  });

  it("ignores a value it does not recognize for the sort order", () => {
    changeInAnotherTab("vantage:repoSortMode", "by vibes");
    expect(useRepoStore.getState().repoSortMode).toBe("alphabetical");
  });

  it("does not write back what it adopted", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: "vantage:showHidden",
        newValue: "true",
        storageArea: localStorage,
      }),
    );

    expect(useRepoStore.getState().showHidden).toBe(true);
    expect(setItem).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

describe("cross-repo and filter treeSeq / navSeq race guards", () => {
  beforeEach(() => {
    useRepoStore.setState({
      isMultiRepo: true,
      currentRepo: "alpha",
      fileTree: [],
      treeLoadedForRepo: null,
      fileContent: null,
      currentDirectory: null,
      currentPath: null,
      requestedPath: null,
      expandedDirs: {},
      isLoading: false,
      error: null,
      showHidden: false,
      showGitignored: true,
    });
    vi.clearAllMocks();
  });

  it("bails out of in-flight loadFile, refreshTree, loadDirChildren, and refreshExpandedTree on setCurrentRepo", async () => {
    let resolveFile: (v: unknown) => void = () => {};
    let resolveTree: (v: unknown) => void = () => {};
    let resolveChild: (v: unknown) => void = () => {};
    let resolveExpandedRoot: (v: unknown) => void = () => {};
    let resolveBetaTree: (v: unknown) => void = () => {};

    mockedAxios.get
      .mockReturnValueOnce(new Promise((r) => (resolveFile = r)))
      .mockReturnValueOnce(new Promise((r) => (resolveTree = r)))
      .mockReturnValueOnce(new Promise((r) => (resolveChild = r)))
      .mockReturnValueOnce(new Promise((r) => (resolveExpandedRoot = r)))
      .mockReturnValueOnce(new Promise((r) => (resolveBetaTree = r)));

    const fileReq = useRepoStore.getState().loadFile("a.md");
    const treeReq = useRepoStore.getState().refreshTree(".");
    const childReq = useRepoStore.getState().loadDirChildren("docs");
    const expReq = useRepoStore.getState().refreshExpandedTree();

    useRepoStore.getState().setCurrentRepo("beta");

    resolveFile({
      data: { path: "a.md", content: "# Alpha", encoding: "utf-8" },
    });
    resolveTree({ data: [{ name: "alpha.md", path: "alpha.md", type: "file" }] });
    resolveChild({ data: [{ name: "d.md", path: "docs/d.md", type: "file" }] });
    resolveExpandedRoot({
      data: [{ name: "alpha2.md", path: "alpha2.md", type: "file" }],
    });
    await Promise.all([fileReq, treeReq, childReq, expReq]);

    expect(useRepoStore.getState().currentRepo).toBe("beta");
    expect(useRepoStore.getState().fileContent).toBeNull();
    expect(useRepoStore.getState().fileTree).toEqual([]);
    expect(useRepoStore.getState().treeLoadedForRepo).toBeNull();

    resolveBetaTree({
      data: [{ name: "beta.md", path: "beta.md", type: "file" }],
    });
    await new Promise((r) => setTimeout(r, 0));

    expect(useRepoStore.getState().fileTree).toEqual([
      { name: "beta.md", path: "beta.md", type: "file" },
    ]);
    expect(useRepoStore.getState().treeLoadedForRepo).toBe("beta");
  });

  it("bails out of in-flight loadPathDirectories when setCurrentRepo is called mid-loop", async () => {
    let resolveFirst: (v: unknown) => void = () => {};
    mockedAxios.get
      .mockReturnValueOnce(new Promise((r) => (resolveFirst = r)))
      .mockResolvedValue({ data: [] });

    const pathReq = useRepoStore.getState().loadPathDirectories("a/b/c.md");
    useRepoStore.getState().setCurrentRepo("beta", { refreshTree: false });

    resolveFirst({ data: [{ name: "b", path: "a/b", type: "dir" }] });
    await pathReq;

    // Only the first directory ("a") was requested before switching; "a/b" was never requested
    expect(mockedAxios.get).toHaveBeenCalledTimes(1);
    expect(useRepoStore.getState().fileTree).toEqual([]);
  });

  it("bails out of in-flight tree and directory loads when filters change", async () => {
    let resolveTree: (v: unknown) => void = () => {};
    let resolveDir: (v: unknown) => void = () => {};
    mockedAxios.get
      .mockReturnValueOnce(new Promise((r) => (resolveTree = r)))
      .mockReturnValueOnce(new Promise((r) => (resolveDir = r)));

    const treeReq = useRepoStore.getState().refreshTree(".");
    const dirReq = useRepoStore.getState().viewDirectory("docs");

    useRepoStore.getState().setShowHidden(true);

    resolveTree({ data: [{ name: "stale.md", path: "stale.md", type: "file" }] });
    resolveDir({ data: [{ name: "stale.md", path: "docs/stale.md", type: "file" }] });
    await Promise.all([treeReq, dirReq]);

    expect(useRepoStore.getState().fileTree).toEqual([]);
    expect(useRepoStore.getState().currentDirectory).toBeNull();
    expect(useRepoStore.getState().treeLoadedForRepo).toBeNull();
  });

  it("clears treeLoadedForRepo when setCurrentRepo is called with refreshTree: false", () => {
    useRepoStore.setState({
      currentRepo: "alpha",
      treeLoadedForRepo: "alpha",
      fileTree: [{ name: "a.md", path: "a.md", type: "file" }],
    });

    useRepoStore
      .getState()
      .setCurrentRepo("beta", { refreshTree: false });

    expect(useRepoStore.getState().currentRepo).toBe("beta");
    expect(useRepoStore.getState().treeLoadedForRepo).toBeNull();
    expect(useRepoStore.getState().fileTree).toEqual([]);
  });
});

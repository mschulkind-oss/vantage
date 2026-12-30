import { create } from "zustand";
import axios from "axios";
import {
  readPreference,
  subscribePreference,
  writePreference,
} from "../lib/preferences";
import { FileNode, FileContent, RepoInfo } from "../types";

interface RepoState {
  currentPath: string | null;
  /**
   * The path the viewer was last sent to. loadFile and viewDirectory set it the
   * moment they start, where `currentPath` waits for the response — so while a
   * navigation is in flight the two differ, and this one is where the reader is
   * going. Live reload refreshes this path, never `currentPath`: refreshing the
   * page being left is itself a load, the newer one, so it would win the race
   * against the navigation and send the reader back. A document's review is
   * the exception: it follows the page on screen, so live reload reloads it
   * only while the two paths agree (`reviewPath` in useWebSocket.ts).
   */
  requestedPath: string | null;
  currentRepo: string | null; // Current repo name (null for single-repo mode)
  repos: RepoInfo[]; // Available repos (empty for single-repo mode)
  isMultiRepo: boolean; // Whether running in multi-repo mode
  reposLoaded: boolean; // Whether repos have been loaded
  repoSortMode: "alphabetical" | "recent"; // How to sort repos in the list
  fileTree: FileNode[];
  treeLoadedForRepo: string | null;
  fileContent: FileContent | null;
  currentDirectory: FileNode[] | null;
  isLoading: boolean;
  error: string | null;
  expandedDirs: Record<string, boolean>;
  showEmptyDirs: boolean; // Whether to show non-markdown directories
  showHidden: boolean; // Whether to show hidden (dot-prefixed) files/dirs
  showGitignored: boolean; // Whether to show gitignored files/dirs
  recentlyChangedPaths: ReadonlySet<string>; // Paths that just changed (for flash animation)

  loadRepos: () => Promise<void>;
  refreshRepos: () => Promise<void>;
  setCurrentRepo: (
    repo: string | null,
    options?: { refreshTree?: boolean },
  ) => void;
  setRepoSortMode: (mode: "alphabetical" | "recent") => void;
  sortedRepos: () => RepoInfo[];
  loadFile: (path: string, options?: LoadOptions) => Promise<void>;
  viewDirectory: (path: string, options?: LoadOptions) => Promise<void>;
  refreshTree: (path?: string) => Promise<void>;
  refreshExpandedTree: () => Promise<void>;
  setCurrentPath: (path: string | null) => void;
  loadDirChildren: (path: string) => Promise<void>;
  toggleDir: (path: string) => void;
  expandToPath: (path: string) => void;
  /**
   * Forget that the folders inside any of `dirs` were open, since they are
   * gone: left in `expandedDirs`, every later refresh of the tree asked for
   * each of them again, and every follow of a renamed folder added one. The
   * folders holding `keep`, when it is given, stay open, and `keep` itself: a
   * document or folder view that stays on screen where it was, and loads again
   * if its folder comes back.
   */
  forgetExpandedDirs: (dirs: readonly string[], keep?: string | null) => void;
  loadPathDirectories: (path: string) => Promise<void>;
  setShowEmptyDirs: (show: boolean) => void;
  setShowHidden: (show: boolean) => void;
  setShowGitignored: (show: boolean) => void;
  markPathsChanged: (paths: Iterable<string>) => void;
}

/** How `loadFile` and `viewDirectory` load. */
export interface LoadOptions {
  /**
   * When the load fails, keep what the page shows and say nothing, instead of
   * replacing it with the error. For a document or folder the viewer followed
   * to where its renamed directory put it: renamed again before it was asked
   * for, it is not there either, and the next push follows it on. The caller
   * loads it again, without this, once it has waited long enough.
   */
  keepOnFailure?: boolean;
}

/**
 * Monotonic counter making document loads safe against races, the same device
 * useReviewStore's loadSeq is.
 *
 * loadFile and viewDirectory have no cancellation, so a slow request for the
 * document the reader has already navigated away from can land after a newer
 * one and overwrite it — including on the error path, where it would leave the
 * notice naming the wrong document, the live socket watching for the wrong
 * path to return, and the bookmark offer keyed to it.
 */
let navSeq = 0;
/**
 * Monotonic counter making tree and directory-children loads safe against
 * repository switches and filter changes.
 */
let treeSeq = 0;

// Helper to get API base path.
// Returns null in multi-repo mode when no repo is selected, to prevent
// accidental calls to legacy endpoints (which would serve CWD).
const getApiBase = (
  repo: string | null,
  isMultiRepo: boolean,
): string | null => {
  if (isMultiRepo) {
    if (!repo) return null; // No repo selected — caller must not proceed
    return `/api/r/${encodeURIComponent(repo)}`;
  }
  return "/api";
};

// Build query string for tree endpoints, including filter state
const getTreeParams = (
  path: string,
  extra?: Record<string, string>,
): string => {
  const { showHidden, showGitignored } = useRepoStore.getState();
  const params = new URLSearchParams({ path });
  if (!showHidden) params.set("show_hidden", "false");
  if (!showGitignored) params.set("show_gitignored", "false");
  if (extra) {
    for (const [k, v] of Object.entries(extra)) params.set(k, v);
  }
  return params.toString();
};

// Helper function to recursively update tree nodes
const updateTreeNode = (
  nodes: FileNode[],
  path: string,
  children: FileNode[],
): FileNode[] => {
  return nodes.map((node) => {
    if (node.path === path) {
      return { ...node, children };
    }
    if (node.children) {
      return {
        ...node,
        children: updateTreeNode(node.children, path, children),
      };
    }
    return node;
  });
};

// Helper to merge new nodes with existing nodes, preserving children of existing nodes
const mergeNodes = (
  existingNodes: FileNode[],
  newNodes: FileNode[],
): FileNode[] => {
  return newNodes.map((newNode) => {
    const existing = existingNodes.find((n) => n.path === newNode.path);
    if (existing && existing.children) {
      return { ...newNode, children: existing.children };
    }
    return newNode;
  });
};

/**
 * The stored form of each remembered tree setting, parsed in one place.
 *
 * Each of these is read twice — once to seed the store at startup, once when
 * another tab changes it — and two copies of "absent means on" is exactly how a
 * filter ends up defaulting one way on load and the other way when the next tab
 * touches it.
 */
const parseSortMode = (raw: string | null): "alphabetical" | "recent" =>
  raw === "recent" ? "recent" : "alphabetical";

/** `!== "false"` because these default to on: only the explicit opt-out is off. */
const parseDefaultOn = (raw: string | null): boolean => raw !== "false";

/** And this one defaults to off, so only the explicit opt-in is on. */
const parseDefaultOff = (raw: string | null): boolean => raw === "true";

export const useRepoStore = create<RepoState>((set, get) => ({
  currentPath: null,
  requestedPath: null,
  currentRepo: null,
  repos: [],
  isMultiRepo: false,
  reposLoaded: false,
  repoSortMode: parseSortMode(readPreference("vantage:repoSortMode")),
  fileTree: [],
  treeLoadedForRepo: null,
  fileContent: null,
  currentDirectory: null,
  isLoading: false,
  error: null,
  expandedDirs: {},
  showEmptyDirs: parseDefaultOn(readPreference("vantage:showEmptyDirs")),
  showHidden: parseDefaultOff(readPreference("vantage:showHidden")),
  showGitignored: parseDefaultOn(readPreference("vantage:showGitignored")),
  recentlyChangedPaths: new Set<string>(),

  markPathsChanged: (paths) => {
    const pathSet = new Set(paths);
    set({ recentlyChangedPaths: pathSet });
    setTimeout(() => {
      // Only clear if the set hasn't been replaced by a newer update
      if (get().recentlyChangedPaths === pathSet) {
        set({ recentlyChangedPaths: new Set<string>() });
      }
    }, 1500);
  },

  setShowEmptyDirs: (show) => {
    writePreference("vantage:showEmptyDirs", String(show));
    set({ showEmptyDirs: show });
  },

  setShowHidden: (show) => {
    treeSeq++;
    writePreference("vantage:showHidden", String(show));
    set({ showHidden: show });
  },

  setShowGitignored: (show) => {
    treeSeq++;
    writePreference("vantage:showGitignored", String(show));
    set({ showGitignored: show });
  },

  loadRepos: async () => {
    try {
      const response = await axios.get<RepoInfo[]>("/api/repos");
      const repos = response.data;
      // If there's exactly one repo with empty name, we're in single-repo mode
      const isMultiRepo = !(repos.length === 1 && repos[0].name === "");
      set({
        repos,
        isMultiRepo,
        reposLoaded: true,
        currentRepo: isMultiRepo ? null : null,
        // Clear directory when switching to multi-repo mode
        currentDirectory: isMultiRepo ? null : get().currentDirectory,
        fileContent: isMultiRepo ? null : get().fileContent,
        fileTree: isMultiRepo ? [] : get().fileTree,
        treeLoadedForRepo: isMultiRepo ? null : get().treeLoadedForRepo,
      });
    } catch (error) {
      console.error("Failed to load repos", error);
      set({ reposLoaded: true }); // Mark as loaded even on error to avoid infinite loop
    }
  },

  // loadRepos, but for a list that changed under a session already in
  // progress — the daemon discovering a repository in a source dir. It writes
  // only `repos`, because everything else loadRepos sets is a fresh-start
  // decision: re-running those would drop the open document and deselect the
  // repository being read, which is a worse interruption than the stale
  // sidebar it fixes.
  refreshRepos: async () => {
    try {
      const response = await axios.get<RepoInfo[]>("/api/repos");
      const repos = response.data;
      const isMultiRepo = !(repos.length === 1 && repos[0].name === "");
      // A mode flip cannot happen without a server restart, and a restart is
      // already handled by the version check on the socket's hello. Bailing
      // beats re-routing the whole app from a background refresh.
      if (isMultiRepo !== get().isMultiRepo) return;
      set({ repos });
    } catch (error) {
      console.error("Failed to refresh repos", error);
    }
  },

  setCurrentRepo: (repo, options) => {
    // Skip full reset if already on this repo (e.g. coming back from HistoryPage)
    if (repo === get().currentRepo) return;
    navSeq++;
    treeSeq++;
    set({
      currentRepo: repo,
      fileTree: [],
      treeLoadedForRepo: null,
      fileContent: null,
      currentDirectory: null,
      currentPath: null,
      requestedPath: null,
      expandedDirs: {},
      isLoading: false,
      error: null,
    });
    // Refresh tree for the new repo unless a route opening only needs to scope
    // its own evidence request (for example scan analysis).
    if (options?.refreshTree !== false) get().refreshTree();
  },

  setRepoSortMode: (mode) => {
    set({ repoSortMode: mode });
    writePreference("vantage:repoSortMode", mode);
  },

  sortedRepos: () => {
    const { repos, repoSortMode } = get();
    const sorted = [...repos];
    if (repoSortMode === "recent") {
      sorted.sort((a, b) => {
        if (!a.last_activity && !b.last_activity)
          return a.name.localeCompare(b.name);
        if (!a.last_activity) return 1;
        if (!b.last_activity) return -1;
        return (
          new Date(b.last_activity).getTime() -
          new Date(a.last_activity).getTime()
        );
      });
    } else {
      sorted.sort((a, b) => a.name.localeCompare(b.name));
    }
    // A pinned project — the Markdown beside a directory of clones, served
    // under the directory's own name — leads in either order. Array sort is
    // stable, so the order chosen above holds within each group.
    sorted.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
    return sorted;
  },

  setCurrentPath: (path) => set({ currentPath: path, requestedPath: path }),

  toggleDir: (path) =>
    set((state) => {
      const isExpanded = state.expandedDirs[path];
      return {
        expandedDirs: {
          ...state.expandedDirs,
          [path]: !isExpanded,
        },
      };
    }),

  expandToPath: (path) =>
    set((state) => {
      // Handle empty or root paths
      if (!path || path === ".") {
        return state;
      }

      // Split path and build directory paths
      const parts = path.split("/");

      // Check if the last part is a file (has an extension like .md)
      const lastPart = parts[parts.length - 1] || "";
      const isFile = lastPart.includes(".");

      // If it's a file, remove it from parts (we don't expand files, only directories)
      if (isFile) {
        parts.pop();
      }

      // Build all directory paths and mark them as expanded
      const newExpandedDirs = { ...state.expandedDirs };
      let currentPath = "";
      for (const part of parts) {
        currentPath = currentPath ? `${currentPath}/${part}` : part;
        newExpandedDirs[currentPath] = true;
      }

      return { expandedDirs: newExpandedDirs };
    }),

  forgetExpandedDirs: (dirs, keep = null) =>
    set((state) => {
      const within = (path: string, dir: string) =>
        path === dir || path.startsWith(`${dir}/`);
      const holdsKeep = (dir: string) => keep !== null && within(keep, dir);
      const gone = Object.keys(state.expandedDirs).filter(
        (dir) => dirs.some((d) => within(dir, d)) && !holdsKeep(dir),
      );
      if (gone.length === 0) return state;
      const expandedDirs = { ...state.expandedDirs };
      for (const dir of gone) delete expandedDirs[dir];
      return { expandedDirs };
    }),

  // Load directory children for all expanded directories along a path
  loadPathDirectories: async (path: string) => {
    if (!path || path === ".") return;

    const parts = path.split("/");
    parts.pop(); // Remove file name

    // Build the list of directory paths along the way
    const paths: string[] = [];
    let currentPath = "";
    for (const part of parts) {
      currentPath = currentPath ? `${currentPath}/${part}` : part;
      paths.push(currentPath);
    }

    // Helper: find a node in the tree by path
    const findNode = (
      nodes: FileNode[],
      targetPath: string,
    ): FileNode | undefined => {
      for (const node of nodes) {
        if (node.path === targetPath) return node;
        if (node.children) {
          const found = findNode(node.children, targetPath);
          if (found) return found;
        }
      }
      return undefined;
    };

    // Load directories sequentially (parent before child) so that
    // updateTreeNode can locate each child in the already-updated tree.
    // Using Promise.all here would race: a child dir response arriving
    // before its parent causes updateTreeNode to silently drop the update,
    // leaving the child expanded with no children (permanent spinner).
    const seq = treeSeq;
    const repo = get().currentRepo;
    const { loadDirChildren } = useRepoStore.getState();
    for (const p of paths) {
      if (seq !== treeSeq || get().currentRepo !== repo) return;
      const { fileTree: currentTree } = useRepoStore.getState();
      const node = findNode(currentTree, p);
      if (!node || !node.children) {
        await loadDirChildren(p);
        if (seq !== treeSeq || get().currentRepo !== repo) return;
      }
    }
  },

  loadDirChildren: async (path) => {
    const seq = treeSeq;
    const { currentRepo, isMultiRepo } = get();
    const apiBase = getApiBase(currentRepo, isMultiRepo);
    if (!apiBase) return; // No repo selected in multi-repo mode
    try {
      const response = await axios.get<FileNode[]>(
        `${apiBase}/tree?${getTreeParams(path)}`,
        { timeout: 15_000 },
      );
      if (seq !== treeSeq || get().currentRepo !== currentRepo) return;
      set((state) => {
        if (path === ".") {
          return {
            fileTree: mergeNodes(state.fileTree, response.data),
            treeLoadedForRepo: currentRepo,
          };
        }
        return {
          fileTree: updateTreeNode(state.fileTree, path, response.data),
        };
      });
    } catch (error) {
      if (seq !== treeSeq || get().currentRepo !== currentRepo) return;
      console.error("Failed to load directory children", error);
      // Set empty children so the loading skeleton doesn't get stuck
      set((state) => ({
        fileTree: updateTreeNode(state.fileTree, path, []),
      }));
    }
  },

  loadFile: async (path, options) => {
    const seq = ++navSeq;
    const { currentRepo, isMultiRepo } = get();
    const apiBase = getApiBase(currentRepo, isMultiRepo);
    if (!apiBase) return; // No repo selected in multi-repo mode
    // Don't clear existing content until new content arrives — avoids flash
    set({ isLoading: true, error: null, requestedPath: path });
    try {
      const response = await axios.get<FileContent>(
        `${apiBase}/content?path=${encodeURIComponent(path)}`,
      );
      if (seq !== navSeq || get().currentRepo !== currentRepo) return;
      set({
        fileContent: response.data,
        currentPath: path,
        isLoading: false,
        currentDirectory: null,
      });
    } catch {
      if (seq !== navSeq || get().currentRepo !== currentRepo) return;
      if (options?.keepOnFailure) {
        set({ isLoading: false });
        return;
      }
      set({
        error: "Failed to load file content",
        isLoading: false,
        fileContent: null,
        currentDirectory: null,
        // currentPath is the document the viewer is *on*, not the last one that
        // loaded. Leaving the previous value here made the error notice print
        // the wrong path (or none at all, when the failure was the first load
        // of the session), and left the live socket comparing pushes against a
        // stale path — so the notice's promise that the page reloads itself
        // when the file comes back went unkept.
        currentPath: path,
      });
    }
  },

  viewDirectory: async (path, options) => {
    const seq = ++navSeq;
    const tSeq = treeSeq;
    const { currentRepo, isMultiRepo } = get();
    const apiBase = getApiBase(currentRepo, isMultiRepo);
    if (!apiBase) return; // No repo selected in multi-repo mode
    // Don't clear existing content until new content arrives — avoids flash
    set({ isLoading: true, error: null, requestedPath: path });
    try {
      // include_git=true because DirectoryViewer shows commit messages/dates
      const response = await axios.get<FileNode[]>(
        `${apiBase}/tree?${getTreeParams(path, { include_git: "true" })}`,
      );
      if (seq !== navSeq || tSeq !== treeSeq || get().currentRepo !== currentRepo)
        return;
      set({
        currentDirectory: response.data,
        currentPath: path,
        isLoading: false,
        fileContent: null,
      });
    } catch {
      if (seq !== navSeq || tSeq !== treeSeq || get().currentRepo !== currentRepo)
        return;
      if (options?.keepOnFailure) {
        set({ isLoading: false });
        return;
      }
      set({
        error: "Failed to load directory",
        isLoading: false,
        currentDirectory: null,
        fileContent: null,
        // See loadFile's catch: the viewer is on this path whether or not it
        // loaded.
        currentPath: path,
      });
    }
  },

  refreshTree: async (path = ".") => {
    const seq = treeSeq;
    const { currentRepo, isMultiRepo } = get();
    const apiBase = getApiBase(currentRepo, isMultiRepo);
    if (!apiBase) return; // No repo selected in multi-repo mode
    try {
      const response = await axios.get<FileNode[]>(
        `${apiBase}/tree?${getTreeParams(path)}`,
      );
      if (seq !== treeSeq || get().currentRepo !== currentRepo) return;
      if (path === ".") {
        set((state) => ({
          fileTree: mergeNodes(state.fileTree, response.data),
          treeLoadedForRepo: currentRepo,
        }));
      } else {
        set((state) => ({
          fileTree: updateTreeNode(state.fileTree, path, response.data),
        }));
      }
    } catch (error) {
      if (seq !== treeSeq || get().currentRepo !== currentRepo) return;
      console.error("Failed to refresh tree", error);
    }
  },

  refreshExpandedTree: async () => {
    const seq = treeSeq;
    const { currentRepo, isMultiRepo } = get();
    const apiBase = getApiBase(currentRepo, isMultiRepo);
    if (!apiBase) return;

    // 1. Fetch root tree data
    let rootData: FileNode[] | null = null;
    try {
      const response = await axios.get<FileNode[]>(
        `${apiBase}/tree?${getTreeParams(".")}`,
      );
      if (seq !== treeSeq || get().currentRepo !== currentRepo) return;
      rootData = response.data;
    } catch (error) {
      if (seq !== treeSeq || get().currentRepo !== currentRepo) return;
      console.error("Failed to refresh root tree", error);
    }

    // 2. Collect expanded dirs, sorted parent-before-child
    const { expandedDirs } = get();
    const expanded = Object.entries(expandedDirs)
      .filter(([, v]) => v)
      .map(([k]) => k)
      .sort((a, b) => a.split("/").length - b.split("/").length);

    // 3. Fetch all expanded dirs in parallel
    const dirResults: Array<{ path: string; children: FileNode[] }> = [];
    const fetches = expanded.map(async (dir) => {
      try {
        const response = await axios.get<FileNode[]>(
          `${apiBase}/tree?${getTreeParams(dir)}`,
          { timeout: 15_000 },
        );
        return { path: dir, children: response.data };
      } catch {
        return { path: dir, children: [] as FileNode[] };
      }
    });
    dirResults.push(...(await Promise.all(fetches)));
    if (seq !== treeSeq || get().currentRepo !== currentRepo) return;

    // 4. Apply ALL updates in a single set() — one render instead of N+1
    set((state) => {
      let tree = rootData
        ? mergeNodes(state.fileTree, rootData)
        : state.fileTree;
      // Apply in depth order so parent nodes exist before children
      for (const { path, children } of dirResults) {
        if (path === ".") {
          tree = mergeNodes(tree, children);
        } else {
          tree = updateTreeNode(tree, path, children);
        }
      }
      return {
        fileTree: tree,
        ...(rootData ? { treeLoadedForRepo: currentRepo } : {}),
      };
    });
  },
}));

/**
 * The tree filters and the repository sort order, followed between tabs.
 *
 * Each one is adopted straight into the store, which is the whole of the work:
 * every component that shows a filter already re-renders from here, so there is
 * nobody else to tell. Adopting deliberately does not write — the tab that heard
 * this event is not the tab that made the choice, and re-storing it would put
 * every read on the write path.
 *
 * These subscriptions are never torn down, because the store is module state and
 * lives exactly as long as the tab does.
 */
subscribePreference("vantage:showEmptyDirs", (raw) =>
  useRepoStore.setState({ showEmptyDirs: parseDefaultOn(raw) }),
);
subscribePreference("vantage:showHidden", (raw) => {
  treeSeq++;
  useRepoStore.setState({ showHidden: parseDefaultOff(raw) });
});
subscribePreference("vantage:showGitignored", (raw) => {
  treeSeq++;
  useRepoStore.setState({ showGitignored: parseDefaultOn(raw) });
});
subscribePreference("vantage:repoSortMode", (raw) =>
  useRepoStore.setState({ repoSortMode: parseSortMode(raw) }),
);

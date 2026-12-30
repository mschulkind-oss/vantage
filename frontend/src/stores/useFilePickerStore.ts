import { create } from "zustand";
import axios from "axios";
import { useRepoStore } from "./useRepoStore";
import type { GlobalFile } from "../components/FilePicker";

const getApiBase = (): string | null => {
  const { currentRepo, isMultiRepo } = useRepoStore.getState();
  if (isMultiRepo) {
    if (!currentRepo) return null; // No repo selected — the caller wants global
    return `/api/r/${encodeURIComponent(currentRepo)}`;
  }
  return "/api";
};

// Out-of-order responses: a refresh can overtake the fetch an open fired, and
// the older answer must not land on top of the newer one.
let localSeq = 0;
let globalSeq = 0;

/**
 * Which list the global picker is showing. Only every file, now: `Shift+R`'s
 * recently changed files moved to RecentsModal, which also shows who changed
 * each one and in which commit. The parameter stays so a second list can come
 * back without changing every caller.
 */
export type GlobalFileSource = "all";

const GLOBAL_ENDPOINTS: Record<GlobalFileSource, string> = {
  all: "/api/files/all",
};

interface FilePickerState {
  /** Which picker is on screen, if any. */
  open: "local" | "global" | null;
  /** Files in the current repository. */
  files: string[];
  /** The repository `files` was fetched for. */
  filesRepo: string | null;
  /** Files across every repository, from whichever endpoint `globalSource` names. */
  globalFiles: GlobalFile[];
  globalSource: GlobalFileSource | null;
  loading: boolean;
  error: string | null;

  openLocal: () => Promise<void>;
  openGlobal: (source: GlobalFileSource) => Promise<void>;
  close: () => void;
  /**
   * Refetch the open picker's list, keeping the one on screen until the answer
   * arrives. A no-op when no picker is open.
   */
  refresh: () => Promise<void>;
}

/**
 * The file pickers' lists.
 *
 * They live in a store rather than in the page because the filesystem changes
 * under them — watching that happen is what this app is for. The watcher's
 * pushes reach them the same way they reach the tree, the recents list and the
 * bookmarks: useWebSocket refreshes the store. A list held in component state
 * could only ever be as fresh as the moment the picker opened.
 */
export const useFilePickerStore = create<FilePickerState>((set, get) => {
  const loadLocal = async () => {
    const apiBase = getApiBase();
    if (!apiBase) {
      set({ loading: false });
      return;
    }
    const expectedRepo = useRepoStore.getState().currentRepo;
    const seq = ++localSeq;
    set({ loading: true, error: null });
    try {
      const res = await axios.get<string[]>(`${apiBase}/files`);
      if (
        seq !== localSeq ||
        get().filesRepo !== expectedRepo ||
        useRepoStore.getState().currentRepo !== expectedRepo
      ) {
        return;
      }
      set({ files: res.data, filesRepo: expectedRepo, error: null });
    } catch (error) {
      // Keep whatever is on screen rather than blanking the picker on a
      // transient failure — the same choice useStarredStore makes for bookmarks.
      console.error("Failed to load the file list:", error);
      if (seq === localSeq) {
        set({
          error:
            error instanceof Error
              ? error.message
              : "Failed to load the file list",
        });
      }
    } finally {
      if (seq === localSeq) set({ loading: false });
    }
  };

  const loadGlobal = async (source: GlobalFileSource) => {
    const seq = ++globalSeq;
    set({ loading: true, error: null });
    try {
      const res = await axios.get<GlobalFile[]>(GLOBAL_ENDPOINTS[source]);
      if (seq !== globalSeq) return;
      set({ globalFiles: res.data, error: null });
    } catch (error) {
      console.error("Failed to load the file list:", error);
      if (seq === globalSeq) {
        set({
          error:
            error instanceof Error
              ? error.message
              : "Failed to load the file list",
        });
      }
    } finally {
      if (seq === globalSeq) set({ loading: false });
    }
  };

  return {
    open: null,
    files: [],
    filesRepo: null,
    globalFiles: [],
    globalSource: null,
    loading: false,
    error: null,

    openLocal: async () => {
      ++globalSeq;
      const repo = useRepoStore.getState().currentRepo;
      // A list belonging to another repository is not stale data worth showing
      // while the refetch is in flight — it is the wrong list.
      if (get().filesRepo !== repo) set({ files: [], filesRepo: repo });
      set({ open: "local", error: null });
      await loadLocal();
    },

    openGlobal: async (source) => {
      ++localSeq;
      // Same for another source's answer: it is not a stale version of this
      // one.
      if (get().globalSource !== source) {
        set({ globalFiles: [], globalSource: source });
      }
      set({ open: "global", error: null });
      await loadGlobal(source);
    },

    close: () => {
      ++localSeq;
      ++globalSeq;
      set({ open: null, loading: false, error: null });
    },

    refresh: async () => {
      const { open, globalSource } = get();
      if (open === "local") {
        await loadLocal();
      } else if (open === "global" && globalSource) {
        await loadGlobal(globalSource);
      }
    },
  };
});

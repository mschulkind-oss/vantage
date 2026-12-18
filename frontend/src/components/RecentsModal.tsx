import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useGitStore } from "../stores/useGitStore";
import { useAllRecentsStore } from "../stores/useAllRecentsStore";
import type { RecentFile } from "../types";
import { useRepoStore } from "../stores/useRepoStore";
import { AppLink } from "./AppLink";
import {
  Clock,
  User,
  GitCommitHorizontal,
  FileQuestion,
  X,
  AlertCircle,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { format } from "date-fns";
import { RelativeTime } from "./RelativeTime";
import { MiddleEllipsis } from "./MiddleEllipsis";
import { cn } from "../lib/utils";
import { isNewTabEnter, openInNewTab } from "../lib/navigation";

/**
 * Which files the modal lists: the current project's (`r`) or every
 * project's (`Shift+R`, and `r` on the project list, where no project is
 * chosen). Nothing else about the modal differs between them.
 */
export type RecentsScope = "project" | "all";

interface RecentsModalProps {
  isOpen: boolean;
  onClose: () => void;
  scope?: RecentsScope;
}

/** A row of either scope: the file, and the project it belongs to if shown. */
type RecentRow = RecentFile & { repo?: string };

export const RecentsModal: React.FC<RecentsModalProps> = ({
  isOpen,
  onClose,
  scope = "project",
}) => {
  const project = useGitStore();
  const all = useAllRecentsStore();
  const { isMultiRepo, currentRepo } = useRepoStore();
  // On the project list no project is chosen, so the current project's list
  // would be empty: it lists every project's instead, as `t` searches them.
  const isAll = scope === "all" || (isMultiRepo && !currentRepo);

  const recentFiles: RecentRow[] = isAll ? all.files : project.recentFiles;
  const isRecentLoading = isAll ? all.loading : project.isRecentLoading;
  const recentFilesError = isAll ? all.error : project.recentFilesError;
  const { fetchRecentFiles } = project;
  const { open: openAll, close: closeAll, refresh: refreshAll } = all;
  const retry = () => (isAll ? refreshAll() : fetchRecentFiles());

  const buildPath = (file: RecentRow): string => {
    // All-projects rows name their own project; "" is single-repo mode.
    if (isAll)
      return file.repo ? `/${file.repo}/${file.path}` : `/${file.path}`;
    if (isMultiRepo && currentRepo) {
      return `/${currentRepo}/${file.path}`;
    }
    return `/${file.path}`;
  };

  // Fetch fresh data every time the modal opens. The all-projects list is also
  // marked as on screen, so the watcher's pushes keep it live until it closes.
  useEffect(() => {
    if (!isOpen) return;
    if (!isAll) {
      fetchRecentFiles(true);
      return;
    }
    void openAll();
    return () => closeAll();
  }, [isOpen, isAll, fetchRecentFiles, openAll, closeAll]);

  const navigate = useNavigate();
  const [selectedIndex, setSelectedIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  // Every open starts at the top row. Derived during render rather than in an
  // effect, the same "adjusting state during render" pattern FilePicker uses.
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) setSelectedIndex(0);
  }
  // The watcher refreshes the list while the modal is open, and a refresh can
  // shorten it past the selection.
  const lastIndex = Math.max(recentFiles.length - 1, 0);
  const selected = Math.min(selectedIndex, lastIndex);

  // Scroll the highlighted row into view as the arrow keys move it.
  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const items = listRef.current.querySelectorAll("[data-recent-item]");
    items[selected]?.scrollIntoView({ block: "nearest" });
  }, [isOpen, selected]);

  // The modal's keys. Registered in the capture phase and stopped there, like
  // KeyboardShortcutsModal's Escape: the global shortcut handler listens on
  // `document` too, and without this `j`/`k` would scroll the page behind the
  // modal, `t` would stack a picker on it, and Escape would also leave raw view.
  useEffect(() => {
    if (!isOpen) return;

    const handleKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      // j/k mirror the arrows, as in the file viewer. The modal has no text
      // input to type them into; modified chords are left to the browser.
      const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
      const key =
        plain && e.key === "j"
          ? "ArrowDown"
          : plain && e.key === "k"
            ? "ArrowUp"
            : e.key;
      switch (key) {
        case "Escape":
          onClose();
          break;
        // Updater form, clamped inside it: two keydowns in one tick both read
        // the same rendered value, so a held arrow key would otherwise advance
        // one row for the pair.
        case "ArrowDown":
          e.preventDefault();
          setSelectedIndex((i) =>
            Math.min(Math.min(i, lastIndex) + 1, lastIndex),
          );
          break;
        case "ArrowUp":
          e.preventDefault();
          setSelectedIndex((i) => Math.max(Math.min(i, lastIndex) - 1, 0));
          break;
        case "Enter": {
          const file = recentFiles[selected];
          if (!file) break;
          e.preventDefault();
          const href = buildPath(file);
          onClose();
          if (isNewTabEnter(e)) {
            openInNewTab(href);
          } else {
            navigate(href);
          }
          break;
        }
      }
    };

    document.addEventListener("keydown", handleKey, { capture: true });
    return () =>
      document.removeEventListener("keydown", handleKey, { capture: true });
  });

  // Prevent body scroll when modal is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = "";
      };
    }
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop — no backdrop-blur to avoid GPU recomposite on every scroll frame */}
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />

      {/* Modal */}
      <div className="relative w-full max-w-4xl max-h-[80vh] mx-4 bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden flex flex-col">
        {/* Header */}
        <div className="border-b border-slate-200 dark:border-slate-700 px-5 py-3.5 flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-3">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center">
              <Clock size={14} className="text-white" />
            </div>
            <div>
              <h2 className="font-semibold text-base text-slate-900 dark:text-slate-100">
                Recently Changed
              </h2>
              {isAll ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  All projects
                </p>
              ) : (
                isMultiRepo &&
                currentRepo && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {currentRepo}
                  </p>
                )
              )}
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors text-slate-500 dark:text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto relative will-change-scroll">
          {/* Subtle loading bar for refreshes when data already exists */}
          {isRecentLoading && recentFiles.length > 0 && (
            <div className="absolute top-0 left-0 right-0 h-0.5 bg-slate-100 dark:bg-slate-700 overflow-hidden z-10">
              <div className="h-full bg-blue-500 animate-pulse w-full" />
            </div>
          )}

          {/* Error banner with retry */}
          {recentFilesError && !isRecentLoading && (
            <div className="mx-4 mt-3 flex items-center gap-2 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 px-4 py-2.5 text-sm text-amber-700 dark:text-amber-300">
              <AlertCircle size={16} className="shrink-0" />
              <span className="flex-1">Failed to load recent files.</span>
              <button
                onClick={() => void retry()}
                className="flex items-center gap-1 rounded px-2 py-1 text-xs font-medium hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors"
              >
                <RefreshCw size={12} />
                Retry
              </button>
            </div>
          )}

          {isRecentLoading && recentFiles.length === 0 ? (
            <div className="flex items-center justify-center py-20">
              <Loader2
                size={32}
                className="animate-spin text-blue-600 dark:text-blue-400"
              />
            </div>
          ) : recentFiles.length === 0 && !recentFilesError ? (
            <div className="text-center py-20 text-slate-500 dark:text-slate-400">
              <p className="text-lg font-medium text-slate-500 dark:text-slate-400">
                No recent files found
              </p>
              <p className="text-sm mt-1">
                Start editing Markdown files to see them here.
              </p>
            </div>
          ) : (
            <div
              ref={listRef}
              className="divide-y divide-slate-100 dark:divide-slate-700/50"
            >
              {recentFiles.map((file, index) => {
                const parts = file.path.split("/");
                const fileName = parts.pop() || "";
                const parentDir = parts.length > 0 ? parts.join("/") : "";
                const isEven = index % 2 === 0;
                const isSelected = index === selected;
                const href = buildPath(file);

                return (
                  <AppLink
                    key={href}
                    to={href}
                    data-recent-item
                    data-selected={isSelected || undefined}
                    onBeforeNavigate={() => {
                      onClose();
                    }}
                    onMouseEnter={() => setSelectedIndex(index)}
                    className={cn(
                      "block px-5 py-3 transition-colors no-underline",
                      isSelected
                        ? "bg-blue-50 dark:bg-blue-900/30"
                        : isEven
                          ? "bg-slate-50 dark:bg-slate-700/20"
                          : "bg-white dark:bg-slate-800",
                    )}
                  >
                    {/* Row 1: Filename + time */}
                    <div className="flex items-center justify-between gap-3 mb-0.5">
                      <div className="flex-1 min-w-0">
                        <MiddleEllipsis
                          text={fileName}
                          className="font-medium text-sm text-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <span
                        className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0 tabular-nums"
                        title={format(new Date(file.date), "PPpp")}
                      >
                        <RelativeTime date={file.date} />
                      </span>
                    </div>

                    {/* Row 2: Project (all-projects scope) + directory path */}
                    {(file.repo || parentDir) && (
                      <div
                        className="text-xs text-slate-500 dark:text-slate-400 truncate mb-0.5"
                        title={[file.repo, parentDir].filter(Boolean).join("/")}
                      >
                        {file.repo && (
                          <span
                            data-recent-project
                            className="font-medium text-slate-600 dark:text-slate-300"
                          >
                            {file.repo}
                          </span>
                        )}
                        {file.repo && parentDir && " / "}
                        {parentDir && <span>{parentDir}</span>}
                      </div>
                    )}

                    {/* Row 3: Metadata line */}
                    <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      {file.untracked ? (
                        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
                          <FileQuestion size={11} className="shrink-0" />
                          Untracked
                        </span>
                      ) : (
                        <>
                          {file.message && (
                            <span className="truncate" title={file.message}>
                              {file.message}
                            </span>
                          )}
                          {file.message &&
                            (file.author_name || file.hexsha) && (
                              <span className="text-slate-500 dark:text-slate-400">
                                ·
                              </span>
                            )}
                          {file.author_name && (
                            <span className="shrink-0 inline-flex items-center gap-0.5">
                              <User size={10} />
                              {file.author_name}
                            </span>
                          )}
                          {file.hexsha && (
                            <span className="shrink-0 inline-flex items-center gap-0.5 font-mono text-[10px]">
                              <GitCommitHorizontal size={10} />
                              {file.hexsha.slice(0, 7)}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </AppLink>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

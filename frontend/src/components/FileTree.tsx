import React, { memo, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Folder,
  File,
  ChevronRight,
  ChevronDown,
  Link,
  AlertTriangle,
} from "lucide-react";
import { FileNode } from "../types";
import { useRepoStore } from "../stores/useRepoStore";
import { cn } from "../lib/utils";
import { useNavigate } from "react-router-dom";
import { shouldHandleInternalNavigation } from "../lib/navigation";
import { useEnsurePlanningIndex } from "../stores/usePlanningStore";
import { usePlanningTreeBadge } from "../hooks/usePlanningTreeBadge";
import { PlanningTreeBadge } from "./PlanningTreeBadge";
import { routeHref } from "../lib/staticMode";

interface FileTreeProps {
  nodes: FileNode[];
}

interface FileTreeNodeProps {
  node: FileNode;
}

const FileTreeNodeInner: React.FC<FileTreeNodeProps> = ({ node }) => {
  // Use shallow selectors to only subscribe to the specific pieces of state we need
  const currentPath = useRepoStore((state) => state.currentPath);
  const isExpanded = useRepoStore(
    (state) => state.expandedDirs[node.path] ?? false,
  );
  const toggleDir = useRepoStore((state) => state.toggleDir);
  const loadDirChildren = useRepoStore((state) => state.loadDirChildren);
  const isMultiRepo = useRepoStore((state) => state.isMultiRepo);
  const currentRepo = useRepoStore((state) => state.currentRepo);
  const showEmptyDirs = useRepoStore((state) => state.showEmptyDirs);
  const isRecentlyChanged = useRepoStore((state) =>
    state.recentlyChangedPaths.has(node.path),
  );
  // What the row shows of its planning document (planning-index.md §7).
  // Files only: a directory is never a planning document.
  const planningBadge = usePlanningTreeBadge(node.is_dir ? null : node.path);
  const navigate = useNavigate();

  // Build path with repo prefix in multi-repo mode
  const buildPath = useCallback(
    (filePath: string): string => {
      if (isMultiRepo && currentRepo) {
        return `/${currentRepo}/${filePath}`;
      }
      return `/${filePath}`;
    },
    [isMultiRepo, currentRepo],
  );

  // Arrow click: only expand/collapse, don't navigate
  const handleToggleExpand = useCallback(
    async (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (node.is_dir) {
        // If stuck in loading state (expanded, no children), retry load
        if (isExpanded && !node.children) {
          await loadDirChildren(node.path);
          return;
        }
        toggleDir(node.path);
        if (!node.children && !isExpanded) {
          await loadDirChildren(node.path);
        }
      }
    },
    [
      node.is_dir,
      node.path,
      node.children,
      isExpanded,
      toggleDir,
      loadDirChildren,
    ],
  );

  // Name/row click: for dirs → navigate to dir + expand; for files → navigate to file
  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      if (node.is_dir) {
        e.preventDefault();
        e.stopPropagation();
        // Navigate to the directory (shows README in DirectoryViewer)
        navigate(buildPath(node.path));
        // Also expand it if not already expanded
        if (!isExpanded) {
          toggleDir(node.path);
          if (!node.children) {
            loadDirChildren(node.path);
          }
        } else if (!node.children) {
          // Expanded but no children (stuck spinner) — retry load
          loadDirChildren(node.path);
        }
        return;
      }

      // For files: Allow browser default for Ctrl+click, Cmd+click, middle-click, etc.
      if (!shouldHandleInternalNavigation(e)) {
        return;
      }

      e.preventDefault();
      e.stopPropagation();
      navigate(buildPath(node.path));
    },
    [
      navigate,
      node.path,
      node.is_dir,
      buildPath,
      isExpanded,
      toggleDir,
      node.children,
      loadDirChildren,
    ],
  );

  const nameRef = useRef<HTMLSpanElement>(null);
  const [hoverOverlay, setHoverOverlay] = useState<{
    left: number;
    top: number;
    height: number;
  } | null>(null);

  const handleNameHover = useCallback(() => {
    const span = nameRef.current;
    if (!span) return;
    if (span.scrollWidth <= span.clientWidth + 1) return;
    const rect = span.getBoundingClientRect();
    setHoverOverlay({
      left: rect.left,
      top: rect.top,
      height: rect.height,
    });
  }, []);
  const clearHoverOverlay = useCallback(() => setHoverOverlay(null), []);

  useEffect(() => {
    if (!hoverOverlay) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") clearHoverOverlay();
    };
    window.addEventListener("scroll", clearHoverOverlay, true);
    window.addEventListener("resize", clearHoverOverlay);
    window.addEventListener("blur", clearHoverOverlay);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", clearHoverOverlay, true);
      window.removeEventListener("resize", clearHoverOverlay);
      window.removeEventListener("blur", clearHoverOverlay);
      document.removeEventListener("keydown", onKey);
    };
  }, [hoverOverlay, clearHoverOverlay]);

  const isActive = currentPath === node.path;
  // What "Copy link" and a middle-click read, so in a static export it is the
  // hash route a click navigates to (`routeHref`).
  const nodeHref = routeHref(buildPath(node.path));
  const isDimmed = node.is_dir && node.has_markdown === false;
  const gitStatus = node.git_status;
  const hasGitChange =
    gitStatus === "modified" ||
    gitStatus === "added" ||
    gitStatus === "untracked";
  const dirHasChanges = gitStatus === "contains_changes";
  const isSymlink = node.is_symlink === true;
  const isSymlinkError = isSymlink && node.symlink_target == null;

  // Hide non-markdown directories when the toggle is off
  if (isDimmed && !showEmptyDirs) return null;

  // Determine file icon color based on git status.
  //
  // The git colors step per mode — `700` light, `400` dark — like `nameColor`
  // below and for the same reason: one shade cannot be ink on both surfaces.
  // `green-500`/`amber-500` read 2.0:1 and 1.9:1 on a light panel, which is a
  // status you cannot see; `green-700`/`amber-700` are 4.5:1 there, and the
  // `400`s are 8:1 on the dark sidebar.
  const fileIconColor = isSymlinkError
    ? "text-danger"
    : isSymlink
      ? "text-muted"
      : hasGitChange
        ? gitStatus === "untracked"
          ? "text-success"
          : "text-warning"
        : "text-muted";
  const folderIconColor = isSymlinkError
    ? "text-danger"
    : isSymlink
      ? "text-muted"
      : isDimmed
        ? "text-muted"
        : dirHasChanges
          ? "text-warning"
          : isExpanded
            ? "text-accent"
            : "text-accent";
  const nameColor = isSymlinkError
    ? "text-danger line-through"
    : isSymlink
      ? "text-muted italic"
      : isDimmed
        ? "text-muted"
        : hasGitChange
          ? gitStatus === "untracked"
            ? "text-success"
            : "text-warning"
          : dirHasChanges
            ? "text-warning"
            : "text-body";

  return (
    <div>
      <a
        href={isSymlinkError ? undefined : nodeHref}
        className={cn(
          "relative flex items-center py-1.5 px-2 cursor-pointer rounded-md text-sm transition-all duration-150",
          "hover:bg-surface-hover no-underline",
          isActive &&
            !isSymlinkError &&
            "bg-accent-wash text-accent-strong font-medium",
          // A directory with no Markdown in it is de-emphasized by COLOR
          // alone. It used to also take `opacity-40`, and dimming twice put the
          // name at 1.6:1 against the sidebar in dark mode and 1.4:1 in light —
          // a row the reader had asked to see (it renders only with "show empty
          // directories" on) and then could not read. `nameColor` and
          // `folderIconColor` each drop one step for `isDimmed`, which is the
          // same signal at 4.8:1 and above.
          isRecentlyChanged && "animate-flash-update",
          isSymlinkError && "cursor-not-allowed opacity-60",
        )}
        onMouseEnter={handleNameHover}
        onMouseLeave={clearHoverOverlay}
        onClick={
          isSymlinkError
            ? (e: React.MouseEvent) => e.preventDefault()
            : handleClick
        }
        title={
          isSymlinkError
            ? "Symlink target is outside this project or broken"
            : isSymlink
              ? `Symlink → ${node.symlink_target}`
              : undefined
        }
      >
        {/* Arrow toggle — large click target with visible hover feedback */}
        <span
          className={cn(
            "mr-1 p-1 -ml-1 rounded transition-colors",
            node.is_dir &&
              !isSymlinkError &&
              "cursor-pointer hover:bg-surface-strong active:bg-surface-strong",
          )}
          onClick={
            node.is_dir && !isSymlinkError ? handleToggleExpand : undefined
          }
        >
          {node.is_dir ? (
            isExpanded ? (
              <ChevronDown size={14} className="text-muted" />
            ) : (
              <ChevronRight size={14} className="text-muted" />
            )
          ) : (
            <span className="w-3.5 block" />
          )}
        </span>
        <span className="mr-2 relative">
          {node.is_dir ? (
            <Folder
              size={15}
              className={cn("transition-colors", folderIconColor)}
            />
          ) : (
            <File size={15} className={fileIconColor} />
          )}
          {isSymlink && (
            <span className="absolute -bottom-0.5 -right-1">
              {isSymlinkError ? (
                <AlertTriangle size={8} className="text-danger" />
              ) : (
                <Link size={7} className="text-muted" />
              )}
            </span>
          )}
        </span>
        <span
          ref={nameRef}
          className={cn(
            "truncate",
            isActive && !isSymlinkError ? undefined : nameColor,
          )}
          // The badge's words, for a pointer resting on the name, which is
          // all of the row there is when the badge has no room. Not on the
          // row: a link's title is its accessible description, and the
          // badge's accessible name already says them once.
          title={isSymlink ? undefined : planningBadge?.title}
        >
          {node.name}
        </span>
        {/* Takes no width from the name: only what is left over, and only
            when the whole badge fits there (planning-index.md §7). */}
        {planningBadge && <PlanningTreeBadge badge={planningBadge} />}
        {hasGitChange && !isSymlink && (
          <span
            className={cn(
              "ml-auto shrink-0 w-1.5 h-1.5 rounded-full",
              gitStatus === "untracked"
                ? "bg-success-solid"
                : "bg-warning-solid",
            )}
          />
        )}
      </a>
      {hoverOverlay &&
        createPortal(
          <span
            aria-hidden="true"
            style={{
              position: "fixed",
              left: hoverOverlay.left,
              top: hoverOverlay.top,
              height: hoverOverlay.height,
              lineHeight: `${hoverOverlay.height}px`,
              paddingRight: "0.5rem",
              whiteSpace: "nowrap",
              width: "max-content",
              maxWidth: `calc(100vw - ${hoverOverlay.left}px)`,
              zIndex: 60,
              pointerEvents: "none",
            }}
            className={cn(
              "text-sm",
              isActive && !isSymlinkError
                ? "bg-accent-wash text-accent-strong font-medium"
                : cn("bg-surface-subtle", nameColor),
            )}
          >
            {node.name}
          </span>,
          document.body,
        )}
      {node.is_dir &&
        isExpanded &&
        (node.children ? (
          <div className="ml-3 pl-2 border-l border-default">
            <FileTree nodes={node.children} />
          </div>
        ) : (
          <div className="ml-3 pl-2 border-l border-default py-1.5 px-2">
            <div className="flex items-center space-x-2 animate-pulse">
              <div className="w-3 h-3 bg-surface-strong rounded" />
              <div className="h-3 bg-surface-strong rounded w-24" />
            </div>
          </div>
        ))}
    </div>
  );
};

// Memoize to prevent re-renders when parent re-renders
const FileTreeNode = memo(FileTreeNodeInner, (prevProps, nextProps) => {
  // Re-render only if the node reference or its key properties change
  return (
    prevProps.node === nextProps.node ||
    (prevProps.node.path === nextProps.node.path &&
      prevProps.node.name === nextProps.node.name &&
      prevProps.node.is_dir === nextProps.node.is_dir &&
      prevProps.node.has_markdown === nextProps.node.has_markdown &&
      prevProps.node.git_status === nextProps.node.git_status &&
      prevProps.node.is_symlink === nextProps.node.is_symlink &&
      prevProps.node.symlink_target === nextProps.node.symlink_target &&
      prevProps.node.children === nextProps.node.children)
  );
});

const FileTreeInner: React.FC<FileTreeProps> = ({ nodes }) => {
  // The tree is one of the index's first needs (planning-index.md §8.2). Each
  // nested list asks too, which is idempotent.
  useEnsurePlanningIndex();
  return (
    <div className="flex flex-col space-y-0.5">
      {nodes.map((node) => (
        <FileTreeNode key={node.path} node={node} />
      ))}
    </div>
  );
};

// Export memoized FileTree
export const FileTree = memo(FileTreeInner);

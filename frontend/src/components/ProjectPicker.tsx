import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { FolderGit2, Search } from "lucide-react";
import { isNewTabEnter, openInNewTab } from "../lib/navigation";
import { cn } from "../lib/utils";
import { AppLink } from "./AppLink";
import { RelativeTime } from "./RelativeTime";

interface RepoItem {
  name: string;
  last_activity?: string | null;
}

interface ProjectPickerProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (repoName: string) => void;
  /**
   * The SPA route a row leads to. Each row is a real link to it, so the browser
   * can open it in a new tab (Ctrl/Cmd-click, middle-click).
   */
  hrefFor: (repoName: string) => string;
  repos: RepoItem[];
}

/** Subsequence fuzzy match. */
function fuzzyMatch(
  query: string,
  str: string,
): { match: boolean; score: number; indices: number[] } {
  const q = query.toLowerCase();
  const s = str.toLowerCase();
  const indices: number[] = [];
  let qi = 0;

  for (let si = 0; si < s.length && qi < q.length; si++) {
    if (s[si] === q[qi]) {
      indices.push(si);
      qi++;
    }
  }

  if (qi !== q.length) return { match: false, score: 0, indices: [] };

  let score = 0;
  for (let i = 1; i < indices.length; i++) {
    if (indices[i] === indices[i - 1] + 1) score += 10;
  }
  if (indices[0] === 0) score += 5;
  score -= str.length * 0.1;

  return { match: true, score, indices };
}

function HighlightedName({
  name,
  indices,
}: {
  name: string;
  indices: number[];
}) {
  const indexSet = new Set(indices);
  return (
    <span className="truncate">
      {name.split("").map((char, i) => (
        <span
          key={i}
          // Stepped per mode, as in `FilePicker`: `blue-600` alone is 2.8:1 on
          // the dark panel these matched characters are read on.
          className={cn(indexSet.has(i) && "text-accent font-semibold")}
        >
          {char}
        </span>
      ))}
    </span>
  );
}

export const ProjectPicker: React.FC<ProjectPickerProps> = ({
  isOpen,
  onClose,
  onSelect,
  hrefFor,
  repos,
}) => {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const results = useMemo(() => {
    if (!query.trim()) {
      return repos.map((r) => ({ ...r, score: 0, indices: [] as number[] }));
    }
    const matched: (RepoItem & { score: number; indices: number[] })[] = [];
    for (const repo of repos) {
      const { match, score, indices } = fuzzyMatch(query, repo.name);
      if (match) {
        matched.push({ ...repo, score, indices });
      }
    }
    matched.sort((a, b) => b.score - a.score);
    return matched;
  }, [query, repos]);

  useEffect(() => {
    setSelectedIndex(0); // eslint-disable-line react-hooks/set-state-in-effect
  }, [results]);

  useEffect(() => {
    if (!isOpen) return;
    setQuery(""); // eslint-disable-line react-hooks/set-state-in-effect
    setSelectedIndex(0);
    const prevFocus = document.activeElement as HTMLElement | null;
    const rafId = requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      cancelAnimationFrame(rafId);
      if (prevFocus && document.contains(prevFocus)) {
        prevFocus.focus();
      }
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleDocKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", handleDocKeyDown);
    return () => document.removeEventListener("keydown", handleDocKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!listRef.current) return;
    const items = listRef.current.querySelectorAll("[data-project-item]");
    items[selectedIndex]?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      switch (e.key) {
        case "ArrowDown":
          e.preventDefault();
          setSelectedIndex((i) => Math.min(i + 1, results.length - 1));
          break;
        case "ArrowUp":
          e.preventDefault();
          setSelectedIndex((i) => Math.max(i - 1, 0));
          break;
        case "Enter": {
          e.preventDefault();
          const row = results[selectedIndex];
          if (!row) break;
          // Alt+Enter or Ctrl/Cmd+Enter opens the row in a new tab instead
          if (isNewTabEnter(e)) {
            openInNewTab(hrefFor(row.name));
          } else {
            onSelect(row.name);
          }
          onClose();
          break;
        }
        case "Escape":
          e.preventDefault();
          onClose();
          break;
      }
    },
    [results, selectedIndex, onSelect, hrefFor, onClose],
  );

  if (!isOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[15vh] bg-surface-scrim backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Switch project"
        className="bg-surface-chrome rounded-xl shadow-2xl w-full max-w-md flex flex-col overflow-hidden border border-default"
      >
        {/* Search input */}
        <div className="flex items-center px-4 border-b border-default">
          <Search size={16} className="text-muted shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search projects..."
            className="w-full px-3 py-3 text-sm outline-none bg-transparent placeholder:text-muted text-primary"
            autoComplete="off"
            spellCheck={false}
          />
          <kbd className="text-[10px] text-muted border border-default rounded px-1.5 py-0.5 font-mono shrink-0">
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div ref={listRef} className="overflow-y-auto max-h-80">
          {results.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted">
              {query ? "No matching projects" : "No projects found"}
            </div>
          ) : (
            results.map((result, i) => (
              <AppLink
                key={result.name}
                to={hrefFor(result.name)}
                data-project-item
                tabIndex={-1}
                className={cn(
                  "flex items-center px-4 py-3 cursor-pointer transition-colors no-underline",
                  i === selectedIndex
                    ? "bg-accent-wash text-blue-900 dark:text-blue-100"
                    : "hover:bg-surface-hover text-body",
                )}
                // A plain click goes through onSelect, like Enter, so it cancels
                // both AppLink's navigation and the browser's. AppLink hands
                // modified and middle clicks to the browser before this runs.
                onBeforeNavigate={(e) => {
                  e.preventDefault();
                  onSelect(result.name);
                  onClose();
                  return false;
                }}
                // Keep focus in the search box, so the arrow keys still work
                // after a Ctrl-click has opened a row in the background.
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setSelectedIndex(i)}
              >
                <FolderGit2
                  size={16}
                  className={cn(
                    "shrink-0 mr-3",
                    i === selectedIndex ? "text-accent" : "text-muted",
                  )}
                />
                <HighlightedName name={result.name} indices={result.indices} />
                {result.last_activity && (
                  <span className="ml-auto pl-4 text-xs text-muted whitespace-nowrap shrink-0">
                    <RelativeTime date={result.last_activity} />
                  </span>
                )}
              </AppLink>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2 border-t border-subtle flex items-center justify-between text-[11px] text-muted">
          <span>
            {results.length} {results.length === 1 ? "project" : "projects"}
          </span>
          <div className="flex items-center space-x-2">
            <span>
              <kbd className="border border-default rounded px-1 py-0.5 font-mono">
                ↑↓
              </kbd>{" "}
              navigate
            </span>
            <span>
              <kbd className="border border-default rounded px-1 py-0.5 font-mono">
                ↵
              </kbd>{" "}
              open
            </span>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};

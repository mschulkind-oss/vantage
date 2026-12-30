import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { File, Search } from "lucide-react";
import { isNewTabEnter, openInNewTab } from "../lib/navigation";
import { cn } from "../lib/utils";
import { AppLink } from "./AppLink";

export interface GlobalFile {
  repo: string;
  path: string;
}

interface FilePickerProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (path: string, repo?: string) => void;
  /**
   * The SPA route a row leads to. Each row is a real link to it, so the browser
   * can open it in a new tab (Ctrl/Cmd-click, middle-click).
   */
  hrefFor: (path: string, repo?: string) => string;
  files: string[];
  /** Global mode: search across all repos */
  globalFiles?: GlobalFile[];
  mode?: "local" | "global";
  placeholder?: string;
  /** Show a loading spinner while file data is being fetched */
  loading?: boolean;
}

const WORD_SEPARATORS = new Set(["/", ".", "-", "_", " "]);

/**
 * Fuzzy match optimized for file paths.
 * Strategy: try basename first (huge bonus), then full path.
 * Heavily penalizes gaps between matched characters.
 */
function fuzzyMatch(
  query: string,
  str: string,
): { match: boolean; score: number; indices: number[] } {
  const q = query.toLowerCase();
  const s = str.toLowerCase();

  if (q.length === 0) return { match: true, score: 0, indices: [] };
  if (q.length > s.length) return { match: false, score: 0, indices: [] };

  // Exact substring match — best possible result
  const substringIdx = s.indexOf(q);
  if (substringIdx !== -1) {
    const indices = Array.from(
      { length: q.length },
      (_, i) => substringIdx + i,
    );
    let score = 1000; // huge bonus for exact substring
    // Extra bonus if it matches in basename
    const lastSlash = s.lastIndexOf("/");
    if (substringIdx > lastSlash) score += 500;
    // Bonus for matching at a word boundary
    if (substringIdx === 0 || WORD_SEPARATORS.has(s[substringIdx - 1]))
      score += 200;
    // Prefer shorter paths
    score -= s.length * 0.5;
    return { match: true, score, indices };
  }

  // Subsequence match with smart index selection
  const indices = subsequenceMatch(q, s);
  if (!indices) return { match: false, score: 0, indices: [] };

  // Score the match
  let score = 0;
  const lastSlash = s.lastIndexOf("/");
  const basenameStart = lastSlash + 1;

  for (let i = 0; i < indices.length; i++) {
    const idx = indices[i];

    // Consecutive character bonus
    if (i > 0 && idx === indices[i - 1] + 1) {
      score += 15;
    } else if (i > 0) {
      // Gap penalty — larger gaps are worse
      const gap = idx - indices[i - 1];
      score -= gap * 2;
    }

    // Word boundary bonus
    if (idx === 0 || WORD_SEPARATORS.has(s[idx - 1])) {
      score += 20;
    }

    // Basename match bonus
    if (idx >= basenameStart) {
      score += 10;
    }

    // CamelCase boundary bonus
    if (idx > 0 && s[idx] >= "a" && str[idx] >= "A" && str[idx] <= "Z") {
      score += 10;
    }
  }

  // Prefer shorter paths
  score -= s.length * 0.5;

  return { match: true, score, indices };
}

/**
 * Find the best subsequence match indices.
 * Uses a two-pass approach: forward scan to verify match exists,
 * then backward scan from the end to prefer tighter groupings.
 */
function subsequenceMatch(query: string, str: string): number[] | null {
  // Forward pass: verify match exists and find rightmost possible positions
  let qi = 0;
  for (let si = 0; si < str.length && qi < query.length; si++) {
    if (str[si] === query[qi]) qi++;
  }
  if (qi !== query.length) return null;

  // Backward pass: prefer matches closer together and near the end (basename)
  const indices: number[] = new Array(query.length);
  qi = query.length - 1;
  for (let si = str.length - 1; si >= 0 && qi >= 0; si--) {
    if (str[si] === query[qi]) {
      indices[qi] = si;
      qi--;
    }
  }

  return indices;
}

interface MatchedFile {
  path: string;
  score: number;
  indices: number[];
  repo?: string;
}

function filterFileResults(
  searchQuery: string,
  files: string[],
  isGlobal: boolean,
  globalFiles?: GlobalFile[],
): MatchedFile[] {
  if (isGlobal) {
    if (!searchQuery.trim()) {
      return (globalFiles || [])
        .slice(0, 100)
        .map((f) => ({ path: f.path, repo: f.repo, score: 0, indices: [] }));
    }
    const matched: MatchedFile[] = [];
    for (const f of globalFiles || []) {
      // Match against path first (most relevant)
      const {
        match: pathMatch,
        score: pathScore,
        indices: pathIndices,
      } = fuzzyMatch(searchQuery, f.path);
      if (pathMatch) {
        matched.push({
          path: f.path,
          repo: f.repo,
          score: pathScore,
          indices: pathIndices,
        });
        continue;
      }
      // Fall back to matching against "repo/path" for repo-name searches
      const display = `${f.repo}/${f.path}`;
      const { match, score, indices } = fuzzyMatch(searchQuery, display);
      if (match) {
        const repoOffset = f.repo.length + 1;
        matched.push({
          path: f.path,
          repo: f.repo,
          score: score - 100,
          // Convert indices to be relative to path only
          indices: indices
            .filter((i) => i >= repoOffset)
            .map((i) => i - repoOffset),
        });
      }
    }
    matched.sort((a, b) => b.score - a.score);
    return matched.slice(0, 100);
  }

  if (!searchQuery.trim()) {
    return files.slice(0, 100).map((f) => ({ path: f, score: 0, indices: [] }));
  }
  const matched: MatchedFile[] = [];
  for (const path of files) {
    const { match, score, indices } = fuzzyMatch(searchQuery, path);
    if (match) {
      matched.push({ path, score, indices });
    }
  }
  matched.sort((a, b) => b.score - a.score);
  return matched.slice(0, 100);
}

function HighlightedPath({
  path,
  indices,
}: {
  path: string;
  indices: number[];
}) {
  const indexSet = new Set(indices);
  const lastSlash = path.lastIndexOf("/");

  return (
    <span className="truncate">
      {path.split("").map((char, i) => {
        const isHighlighted = indexSet.has(i);
        const isDir = i <= lastSlash;
        return (
          <span
            key={i}
            className={cn(
              // Stepped like the dimmed characters below it: `blue-600` alone is
              // 2.8:1 on the dark panel, and these are the characters the
              // reader's own keystrokes matched.
              isHighlighted && "text-accent font-semibold",
              isDir && !isHighlighted && "text-muted",
            )}
          >
            {char}
          </span>
        );
      })}
    </span>
  );
}

export const FilePicker: React.FC<FilePickerProps> = ({
  isOpen,
  onClose,
  onSelect,
  hrefFor,
  files,
  globalFiles,
  mode = "local",
  placeholder,
  loading = false,
}) => {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const isGlobal = Boolean(mode === "global" && globalFiles);

  // Debounce the search query (100ms)
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), 100);
    return () => clearTimeout(timer);
  }, [query]);

  // Filter + rank
  const results: MatchedFile[] = useMemo(
    () => filterFileResults(debouncedQuery, files, isGlobal, globalFiles),
    [debouncedQuery, files, isGlobal, globalFiles],
  );

  // Reset selection to the top whenever the query changes — but deliberately
  // not when the list changes under it. The watcher refreshes an open picker, so
  // a document being written elsewhere would otherwise move the row out from
  // under the reader mid-keystroke. This is the "adjusting state during render"
  // pattern (react.dev/learn/you-might-not-need-an-effect): deriving it here
  // instead of in an effect avoids the extra render pass — and the
  // react-hooks/set-state-in-effect error — that a useEffect would cause.
  const [prevQuery, setPrevQuery] = useState(debouncedQuery);
  if (debouncedQuery !== prevQuery) {
    setPrevQuery(debouncedQuery);
    setSelectedIndex(0);
  }
  // A refresh can also shorten the list past the selection.
  const lastIndex = Math.max(results.length - 1, 0);
  const selected = Math.min(selectedIndex, lastIndex);

  // Focus input when opened
  useEffect(() => {
    if (isOpen) {
      setQuery(""); // eslint-disable-line react-hooks/set-state-in-effect
      setDebouncedQuery("");
      setSelectedIndex(0);
      // Small delay to ensure DOM is ready
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }, [isOpen]);

  // Scroll selected item into view
  useEffect(() => {
    if (!listRef.current) return;
    const items = listRef.current.querySelectorAll("[data-file-item]");
    items[selected]?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      switch (e.key) {
        // Updater form, and clamped inside it: two keydowns in one tick both
        // read the same rendered value and a held arrow key would advance one
        // row for the pair.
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
          e.preventDefault();
          // If the user pressed Enter before the 100ms debounce settled,
          // compute matches for the live query so fast Enter picks the top
          // match for what they typed rather than the stale debounced list.
          const activeResults =
            query !== debouncedQuery
              ? filterFileResults(query, files, isGlobal, globalFiles)
              : results;
          const activeIndex = query !== debouncedQuery ? 0 : selected;
          const row = activeResults[activeIndex];
          if (!row) break;
          // Alt+Enter or Ctrl/Cmd+Enter opens the row in a new tab instead
          if (isNewTabEnter(e)) {
            openInNewTab(hrefFor(row.path, row.repo));
          } else {
            onSelect(row.path, row.repo);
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
    [
      query,
      debouncedQuery,
      files,
      isGlobal,
      globalFiles,
      results,
      selected,
      lastIndex,
      onSelect,
      hrefFor,
      onClose,
    ],
  );

  if (!isOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[15vh] bg-surface-scrim backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-surface-chrome rounded-xl shadow-2xl w-full max-w-xl flex flex-col overflow-hidden border border-default">
        {/* Search input */}
        <div className="flex items-center px-4 border-b border-default">
          <Search size={16} className="text-muted shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder || "Search files by name..."}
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
          {loading ? (
            <div className="py-8 flex flex-col items-center text-sm text-muted">
              <svg
                className="animate-spin h-5 w-5 mb-2 text-accent"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                />
              </svg>
              Loading files...
            </div>
          ) : results.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted">
              {query ? "No matching files" : "No files found"}
            </div>
          ) : (
            results.map((result, i) => (
              <AppLink
                key={
                  result.repo ? `${result.repo}/${result.path}` : result.path
                }
                to={hrefFor(result.path, result.repo)}
                data-file-item
                tabIndex={-1}
                className={cn(
                  "flex items-center px-4 py-2 text-sm cursor-pointer transition-colors no-underline",
                  i === selected
                    ? "bg-accent-wash text-blue-900 dark:text-blue-100"
                    : "hover:bg-surface-hover text-body",
                )}
                // A plain click goes through onSelect, like Enter, so it cancels
                // both AppLink's navigation and the browser's. AppLink hands
                // modified and middle clicks to the browser before this runs.
                onBeforeNavigate={(e) => {
                  e.preventDefault();
                  onSelect(result.path, result.repo);
                  onClose();
                  return false;
                }}
                // Keep focus in the search box, so the arrow keys still work
                // after a Ctrl-click has opened a row in the background.
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setSelectedIndex(i)}
              >
                <File
                  size={14}
                  className={cn(
                    "shrink-0 mr-2.5",
                    i === selected ? "text-accent" : "text-muted",
                  )}
                />
                {isGlobal && result.repo && (
                  <span className="text-xs font-medium text-muted mr-1.5 shrink-0">
                    {result.repo}/
                  </span>
                )}
                <HighlightedPath path={result.path} indices={result.indices} />
              </AppLink>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2 border-t border-subtle flex items-center justify-between text-[11px] text-muted">
          <span>
            {results.length} {results.length === 1 ? "file" : "files"}
            {query && ` matching "${query}"`}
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

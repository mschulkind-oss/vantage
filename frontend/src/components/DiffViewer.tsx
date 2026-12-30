import React, { useEffect, useRef } from "react";
import { X, GitCommit as GitCommitIcon, User, Calendar } from "lucide-react";
import { RelativeTime } from "./RelativeTime";
import { FileDiff, DiffLine } from "../types";
import { cn } from "../lib/utils";

interface DiffViewerProps {
  diff: FileDiff;
  onClose: () => void;
}

const LineNumber: React.FC<{ num: number | null; side: "old" | "new" }> = ({
  num,
  side,
}) => (
  <span
    className={cn(
      "inline-block w-10 text-right pr-2 text-xs select-none",
      side === "old" ? "text-danger" : "text-success",
      num === null && "opacity-0",
    )}
  >
    {num ?? " "}
  </span>
);

const DiffLineComponent: React.FC<{ line: DiffLine }> = ({ line }) => {
  const lineClasses = {
    add: "bg-success-wash border-l-4 border-success-strong",
    delete: "bg-danger-wash border-l-4 border-danger-strong",
    context: "bg-surface border-l-4 border-transparent",
    header:
      "bg-accent-wash text-accent-strong font-mono text-xs border-l-4 border-accent-strong",
  };

  // The `+`/`-`/`@@` markers are the only thing that says which side a line is
  // on when the row tints are as faint as they are in dark mode, so they carry
  // their own dark values. The 600 shades are tuned against a white page and
  // land at 3.6:1 or less on the tinted rows here; the 400 shades clear 4.5:1.
  const prefixClasses = {
    add: "text-success",
    delete: "text-danger",
    context: "text-muted",
    header: "text-accent",
  };

  const prefixChar = {
    add: "+",
    delete: "-",
    context: " ",
    header: "",
  };

  if (line.type === "header") {
    return (
      <div
        className={cn("px-3 py-1.5 font-mono text-sm", lineClasses[line.type])}
      >
        {line.content}
      </div>
    );
  }

  return (
    <div className={cn("flex font-mono text-sm", lineClasses[line.type])}>
      <div className="flex-shrink-0 bg-surface-backdrop border-r border-default px-1">
        <LineNumber num={line.old_line_no} side="old" />
        <LineNumber num={line.new_line_no} side="new" />
      </div>
      <span
        className={cn(
          "flex-shrink-0 w-5 text-center",
          prefixClasses[line.type],
        )}
      >
        {prefixChar[line.type]}
      </span>
      <pre className="flex-1 whitespace-pre-wrap break-all pr-4">
        {line.content || " "}
      </pre>
    </div>
  );
};

export const DiffViewer: React.FC<DiffViewerProps> = ({ diff, onClose }) => {
  const isWorkingDiff = diff.commit_hexsha === "working";
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    return () => {
      if (prevFocus && document.contains(prevFocus)) {
        prevFocus.focus();
      }
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-surface-scrim backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={isWorkingDiff ? "Uncommitted Changes" : "Commit Diff"}
        tabIndex={-1}
        className="bg-surface rounded-xl shadow-2xl w-full max-w-4xl max-h-[85vh] flex flex-col mx-4 overflow-hidden outline-none"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-default bg-slate-50 dark:bg-slate-800">
          <div className="flex flex-col space-y-2">
            <div className="flex items-center space-x-3">
              <div
                className={cn(
                  "w-8 h-8 rounded-lg flex items-center justify-center",
                  isWorkingDiff
                    ? "bg-gradient-to-br from-green-500 to-emerald-600"
                    : "bg-gradient-to-br from-amber-500 to-orange-600",
                )}
              >
                <GitCommitIcon size={16} className="text-white" />
              </div>
              <div>
                <h2 className="font-semibold text-primary">
                  {isWorkingDiff ? "Uncommitted Changes" : "Commit Diff"}
                </h2>
                {!isWorkingDiff && (
                  <p className="text-xs text-muted font-mono">
                    {diff.commit_hexsha.slice(0, 8)}
                  </p>
                )}
              </div>
            </div>
            <p className="text-sm text-body font-medium pl-11">
              {diff.commit_message}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-surface-strong transition-colors text-muted hover:text-body"
            aria-label="Close diff viewer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Commit metadata */}
        <div className="flex items-center space-x-6 px-6 py-3 border-b border-subtle bg-surface text-sm">
          <div className="flex items-center space-x-2 text-secondary">
            <User size={14} className="text-muted" />
            <span>{diff.commit_author}</span>
          </div>
          <div className="flex items-center space-x-2 text-secondary">
            <Calendar size={14} className="text-muted" />
            <span>
              <RelativeTime date={diff.commit_date} />
            </span>
          </div>
          <div className="flex-1 text-right">
            <span className="text-muted font-mono text-xs bg-surface-subtle px-2 py-1 rounded border border-default/50">
              {diff.file_path}
            </span>
          </div>
        </div>

        {/* Diff content */}
        <div className="flex-1 overflow-auto">
          {diff.hunks.length === 0 ? (
            <div className="flex items-center justify-center h-48 text-muted">
              <p>No changes in this file for this commit</p>
            </div>
          ) : (
            <div className="divide-y divide-default">
              {diff.hunks.map((hunk, hunkIndex) => (
                <div key={hunkIndex} className="bg-surface">
                  {hunk.lines.map((line, lineIndex) => (
                    <DiffLineComponent
                      key={`${hunkIndex}-${lineIndex}`}
                      line={line}
                    />
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-default bg-slate-50 dark:bg-slate-800 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-surface-inverted text-inverted text-sm font-medium rounded-lg hover:bg-surface-inverted/90 transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

import React, { useState, useRef, useCallback, useEffect } from "react";
import ReactDOM from "react-dom";
import { format } from "date-fns";
import {
  MessageSquare,
  User,
  Clock,
  GitCommitHorizontal,
  FileText,
} from "lucide-react";
import type { RecentFile } from "../types";
import { sideAnchoredPosition } from "../lib/popoverPosition";
import { cn } from "../lib/utils";

interface RecentFilePopoverProps {
  file: RecentFile;
  children: React.ReactNode;
}

const SHOW_DELAY = 150;
const HIDE_DELAY = 150;

export const RecentFilePopover: React.FC<RecentFilePopoverProps> = ({
  file,
  children,
}) => {
  const [isVisible, setIsVisible] = useState(false);
  const showTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const clearTimers = useCallback(() => {
    if (showTimerRef.current) {
      clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

  useEffect(() => {
    if (!isVisible) return;
    const hideImmediately = () => {
      clearTimers();
      setIsVisible(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") hideImmediately();
    };
    window.addEventListener("scroll", hideImmediately, true);
    window.addEventListener("resize", hideImmediately);
    window.addEventListener("blur", hideImmediately);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", hideImmediately, true);
      window.removeEventListener("resize", hideImmediately);
      window.removeEventListener("blur", hideImmediately);
      document.removeEventListener("keydown", onKey);
    };
  }, [isVisible, clearTimers]);

  const handleMouseEnter = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (!isVisible && !showTimerRef.current) {
      showTimerRef.current = setTimeout(() => {
        setIsVisible(true);
        showTimerRef.current = null;
      }, SHOW_DELAY);
    }
  }, [isVisible]);

  const handleMouseLeave = useCallback(() => {
    if (showTimerRef.current) {
      clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
    if (!hideTimerRef.current) {
      hideTimerRef.current = setTimeout(() => {
        setIsVisible(false);
        hideTimerRef.current = null;
      }, HIDE_DELAY);
    }
  }, []);

  const handlePopoverMouseEnter = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const handlePopoverMouseLeave = useCallback(() => {
    hideTimerRef.current = setTimeout(() => {
      setIsVisible(false);
      hideTimerRef.current = null;
    }, HIDE_DELAY);
  }, []);

  return (
    <div
      ref={wrapperRef}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {children}
      {isVisible && (
        <PopoverCard
          file={file}
          anchorRef={wrapperRef}
          onMouseEnter={handlePopoverMouseEnter}
          onMouseLeave={handlePopoverMouseLeave}
        />
      )}
    </div>
  );
};

interface PopoverCardProps {
  file: RecentFile;
  anchorRef: React.RefObject<HTMLDivElement | null>;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}

const PopoverCard: React.FC<PopoverCardProps> = ({
  file,
  anchorRef,
  onMouseEnter,
  onMouseLeave,
}) => {
  // Position the popover via a callback ref to avoid accessing refs during render
  const popoverCallbackRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node || !anchorRef.current) return;
      const rect = anchorRef.current.getBoundingClientRect();
      const { top, left } = sideAnchoredPosition(
        { left: rect.left, right: rect.right, top: rect.top },
        320, // w-80
        180,
        window.innerWidth,
        window.innerHeight,
      );

      node.style.top = `${top}px`;
      node.style.left = `${left}px`;
    },
    [anchorRef],
  );

  const content = (
    <div
      ref={popoverCallbackRef}
      data-testid="recent-file-popover"
      className={cn(
        "fixed z-[9999] w-80",
        "bg-surface-chrome rounded-lg shadow-xl",
        "border border-default",
        "p-3 text-sm",
      )}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      {/* File path */}
      <div className="flex items-center gap-2 mb-2">
        <FileText size={14} className="shrink-0 text-accent" />
        <span className="font-medium text-primary break-all text-xs">
          {file.path}
        </span>
      </div>

      {file.untracked ? (
        <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-warning-wash text-warning text-xs font-medium">
          Untracked
        </div>
      ) : (
        <div className="space-y-2">
          {/* Commit message */}
          {file.message && (
            <div className="flex items-start gap-2">
              <MessageSquare size={13} className="shrink-0 mt-0.5 text-muted" />
              <span className="text-body text-xs leading-relaxed">
                {file.message}
              </span>
            </div>
          )}

          {/* Author & Date row */}
          <div className="flex items-center gap-3 text-xs text-muted">
            {file.author_name && (
              <div className="flex items-center gap-1">
                <User size={12} className="shrink-0" />
                <span>{file.author_name}</span>
              </div>
            )}
            {(() => {
              const parsed = file.date ? new Date(file.date) : null;
              const valid = parsed !== null && !Number.isNaN(parsed.getTime());
              if (!valid) return null;
              return (
                <div className="flex items-center gap-1">
                  <Clock size={12} className="shrink-0" />
                  <span>{format(parsed, "MMM d, yyyy 'at' h:mm a")}</span>
                </div>
              );
            })()}
          </div>

          {/* SHA */}
          {file.hexsha && (
            <div className="flex items-center gap-1.5">
              <GitCommitHorizontal size={12} className="shrink-0 text-muted" />
              <span className="font-mono text-[11px] text-muted bg-surface-subtle px-1.5 py-0.5 rounded border border-subtle">
                {file.hexsha.slice(0, 8)}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );

  return ReactDOM.createPortal(content, document.body);
};

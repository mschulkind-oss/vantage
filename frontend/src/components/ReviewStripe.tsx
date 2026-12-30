import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
  type RefObject,
} from "react";
import { ChevronUp, ChevronDown } from "lucide-react";
import { fitsToTheRight } from "../lib/popoverPosition";
import type { ReviewComment } from "../types";
import { isPendingForAgent } from "../stores/useReviewStore";

interface ReviewStripeProps {
  scrollRef: RefObject<HTMLElement | null>;
  comments: ReviewComment[];
}

interface MarkerInfo {
  id: string;
  topPct: number;
  heightPct: number;
  addressed: boolean;
}

/** Mirrors .review-stripe-tooltip in index.css. */
const TOOLTIP_WIDTH = 220;
const TOOLTIP_GAP = 8;

export function ReviewStripe({ scrollRef, comments }: ReviewStripeProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [viewportPct, setViewportPct] = useState({ top: 0, height: 100 });
  const [currentIdx, setCurrentIdx] = useState(-1);
  const [visibleSet, setVisibleSet] = useState<Set<number>>(new Set());
  const [markers, setMarkers] = useState<MarkerInfo[]>([]);
  const [dragging, setDragging] = useState(false);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{
    top: number;
    flipped: boolean;
  } | null>(null);

  const active = useMemo(() => comments.filter((c) => !c.resolved), [comments]);
  // "Addressed" on the minimap must mean "the agent has answered the current
  // wording" — not merely "the agent replied at some point". Deriving it from
  // the canonical predicate keeps a replied-to thread showing as still open.
  const isAddressed = (c: ReviewComment) => !isPendingForAgent(c);

  const measureMarkers = useCallback(() => {
    const scrollEl = scrollRef.current;
    if (!scrollEl || active.length === 0) {
      setMarkers([]);
      return;
    }

    const scrollHeight = scrollEl.scrollHeight;
    if (scrollHeight === 0) {
      setMarkers([]);
      return;
    }

    const scrollRect = scrollEl.getBoundingClientRect();
    const result: MarkerInfo[] = [];
    for (const comment of active) {
      const target = scrollEl.querySelector(
        `[data-review-inline-comment="${comment.id}"]`,
      ) as HTMLElement | null;
      if (!target) continue;

      const rect = target.getBoundingClientRect();
      const top = rect.top - scrollRect.top + scrollEl.scrollTop;
      const height = rect.height;
      result.push({
        id: comment.id,
        topPct: (top / scrollHeight) * 100,
        heightPct: Math.max((height / scrollHeight) * 100, 0.8),
        addressed: isAddressed(comment),
      });
    }
    result.sort((a, b) => a.topPct - b.topPct);
    setMarkers(result);
  }, [scrollRef, active]);

  const updateVisibility = useCallback(() => {
    const scrollEl = scrollRef.current;
    if (!scrollEl || markers.length === 0) {
      setCurrentIdx(-1);
      setVisibleSet(new Set());
      return;
    }

    const scrollTop = scrollEl.scrollTop;
    const clientHeight = scrollEl.clientHeight;
    const scrollHeight = scrollEl.scrollHeight;

    const viewTop = (scrollTop / scrollHeight) * 100;
    const viewBottom = ((scrollTop + clientHeight) / scrollHeight) * 100;

    const visible = new Set<number>();
    let first = -1;
    for (let i = 0; i < markers.length; i++) {
      const mTop = markers[i].topPct;
      const mBottom = mTop + markers[i].heightPct;
      if (mBottom >= viewTop && mTop <= viewBottom) {
        visible.add(i);
        if (first < 0) first = i;
      }
    }

    setVisibleSet(visible);
    if (first >= 0) {
      setCurrentIdx(first);
    } else {
      let closest = 0;
      for (let i = markers.length - 1; i >= 0; i--) {
        if (markers[i].topPct < viewTop) {
          closest = i;
          break;
        }
      }
      setCurrentIdx(closest);
    }
  }, [scrollRef, markers]);

  const scrollToMarker = useCallback(
    (idx: number) => {
      const scrollEl = scrollRef.current;
      if (!scrollEl || idx < 0 || idx >= markers.length) return;

      const marker = markers[idx];
      const scrollHeight = scrollEl.scrollHeight;
      const clientHeight = scrollEl.clientHeight;
      const targetTop = (marker.topPct / 100) * scrollHeight;
      const scrollTarget = targetTop - clientHeight / 3;
      scrollEl.scrollTo({
        top: Math.max(0, scrollTarget),
        behavior: "smooth",
      });
      setCurrentIdx(idx);
    },
    [scrollRef, markers],
  );

  const navigateComment = useCallback(
    (direction: "next" | "prev") => {
      if (markers.length === 0) return;

      let nextIdx: number;
      if (currentIdx < 0) {
        nextIdx = 0;
      } else if (direction === "next") {
        nextIdx = (currentIdx + 1) % markers.length;
      } else {
        nextIdx = (currentIdx - 1 + markers.length) % markers.length;
      }

      scrollToMarker(nextIdx);
    },
    [markers, currentIdx, scrollToMarker],
  );

  // Keyboard shortcuts: ] for next, [ for prev
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable)
      )
        return;
      if (active.length === 0) return;
      if (e.key === "]") {
        e.preventDefault();
        navigateComment("next");
      } else if (e.key === "[") {
        e.preventDefault();
        navigateComment("prev");
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [active.length, navigateComment]);

  // Track scroll position for viewport indicator + visibility
  useEffect(() => {
    const scrollEl = scrollRef.current;
    if (!scrollEl) return;

    const update = () => {
      const { scrollTop, scrollHeight, clientHeight } = scrollEl;
      if (scrollHeight <= 0) return;
      const top = (scrollTop / scrollHeight) * 100;
      const height = (clientHeight / scrollHeight) * 100;
      setViewportPct({ top, height: Math.min(height, 100) });
      updateVisibility();
    };

    update();
    scrollEl.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(scrollEl);

    return () => {
      scrollEl.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, [scrollRef, updateVisibility]);

  // Measure markers after DOM settles
  useEffect(() => {
    const scrollEl = scrollRef.current;
    if (!scrollEl || active.length === 0) return;

    const raf = requestAnimationFrame(() => {
      measureMarkers();
    });
    return () => cancelAnimationFrame(raf);
  }, [scrollRef, active, measureMarkers]);

  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  // Draggable viewport handle
  const handleDragStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const scrollEl = scrollRef.current;
      const trackEl = trackRef.current;
      if (!scrollEl || !trackEl) return;

      dragCleanupRef.current?.();
      setDragging(true);
      const trackRect = trackEl.getBoundingClientRect();

      const onMove = (ev: MouseEvent) => {
        const y = ev.clientY - trackRect.top;
        const pct = Math.max(0, Math.min(1, y / trackRect.height));
        const maxScroll = scrollEl.scrollHeight - scrollEl.clientHeight;
        scrollEl.scrollTop = pct * maxScroll;
      };

      const cleanup = () => {
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
        if (dragCleanupRef.current === cleanup) {
          dragCleanupRef.current = null;
        }
      };

      const onUp = () => {
        setDragging(false);
        cleanup();
      };

      dragCleanupRef.current = cleanup;
      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    },
    [scrollRef],
  );

  // Click on track to jump
  const handleTrackClick = useCallback(
    (e: React.MouseEvent) => {
      const scrollEl = scrollRef.current;
      const trackEl = trackRef.current;
      if (!scrollEl || !trackEl) return;
      if ((e.target as HTMLElement).closest(".review-stripe-viewport")) return;
      if ((e.target as HTMLElement).closest(".review-stripe-marker")) return;

      const trackRect = trackEl.getBoundingClientRect();
      const y = e.clientY - trackRect.top;
      const pct = Math.max(0, Math.min(1, y / trackRect.height));
      const maxScroll = scrollEl.scrollHeight - scrollEl.clientHeight;
      scrollEl.scrollTo({ top: pct * maxScroll, behavior: "smooth" });
    },
    [scrollRef],
  );

  const handleMarkerHover = useCallback((idx: number, e: React.MouseEvent) => {
    const trackEl = trackRef.current;
    if (!trackEl) return;
    const trackRect = trackEl.getBoundingClientRect();
    const markerRect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const top = markerRect.top - trackRect.top + markerRect.height / 2;
    // The stripe sits at the right edge of the content pane, so the tooltip's
    // default side — 8px to its right — is the one most likely to be off
    // screen. Flip it to the left when it will not fit.
    const flipped = !fitsToTheRight(
      trackRect.right,
      TOOLTIP_WIDTH,
      window.innerWidth,
      TOOLTIP_GAP,
    );
    setHoveredIdx(idx);
    setTooltipPos({ top, flipped });
  }, []);

  if (active.length === 0) {
    return (
      <div className="review-stripe review-stripe--empty" data-review-stripe="">
        <div className="review-stripe-header">
          <span className="review-stripe-count">0</span>
        </div>
        <div className="review-stripe-track" />
      </div>
    );
  }

  const label =
    currentIdx >= 0
      ? `${currentIdx + 1} / ${markers.length}`
      : `${active.length}`;

  const hoveredComment =
    hoveredIdx !== null
      ? active.find((c) => c.id === markers[hoveredIdx]?.id)
      : null;

  return (
    <div className="review-stripe" data-review-stripe="">
      {/* Header with N of M */}
      <div className="review-stripe-header">
        <span className="review-stripe-count">{label}</span>
      </div>

      {/* Prev button */}
      <button
        className="review-stripe-nav"
        onClick={() => navigateComment("prev")}
        title="Previous comment ( [ )"
      >
        <ChevronUp size={16} />
      </button>

      {/* Track with viewport + markers */}
      <div
        ref={trackRef}
        className="review-stripe-track"
        onClick={handleTrackClick}
      >
        <div
          className={`review-stripe-viewport${dragging ? " review-stripe-viewport--dragging" : ""}`}
          style={{
            top: `${viewportPct.top}%`,
            height: `${viewportPct.height}%`,
          }}
          onMouseDown={handleDragStart}
        />
        {markers.map((m, i) => (
          <button
            key={m.id}
            className={[
              "review-stripe-marker",
              m.addressed && "review-stripe-marker--addressed",
              visibleSet.has(i) && "review-stripe-marker--visible",
              i === currentIdx && "review-stripe-marker--active",
            ]
              .filter(Boolean)
              .join(" ")}
            style={{
              top: `${m.topPct}%`,
              height: `${m.heightPct}%`,
            }}
            onClick={(e) => {
              e.stopPropagation();
              scrollToMarker(i);
            }}
            onMouseEnter={(e) => {
              handleMarkerHover(i, e);
            }}
            onMouseLeave={() => {
              setHoveredIdx(null);
              setTooltipPos(null);
            }}
          />
        ))}

        {/* Tooltip */}
        {hoveredComment && tooltipPos && (
          <div
            className={
              tooltipPos.flipped
                ? "review-stripe-tooltip review-stripe-tooltip--left"
                : "review-stripe-tooltip"
            }
            style={{ top: tooltipPos.top }}
          >
            <div className="review-stripe-tooltip-comment">
              {hoveredComment.comment.length > 120
                ? hoveredComment.comment.slice(0, 120) + "…"
                : hoveredComment.comment}
            </div>
            {hoveredComment.reactions &&
              hoveredComment.reactions.length > 0 &&
              (() => {
                // Label the last turn by its actor. Unlabeled, the reviewer's
                // own follow-up rendered in agent styling, so a thread still
                // waiting on the agent read as already answered.
                const last =
                  hoveredComment.reactions[hoveredComment.reactions.length - 1];
                return (
                  <div className="review-stripe-tooltip-reaction">
                    <span className="review-stripe-tooltip-actor">
                      {last.actor === "agent" ? "Agent" : "You"}
                    </span>
                    {last.summary.slice(0, 80)}
                  </div>
                );
              })()}
            {hoveredComment.fallback_text && (
              <div className="review-stripe-tooltip-context">
                &ldquo;
                {hoveredComment.fallback_text.length > 60
                  ? hoveredComment.fallback_text.slice(0, 60) + "…"
                  : hoveredComment.fallback_text}
                &rdquo;
              </div>
            )}
          </div>
        )}
      </div>

      {/* Next button */}
      <button
        className="review-stripe-nav"
        onClick={() => navigateComment("next")}
        title="Next comment ( ] )"
      >
        <ChevronDown size={16} />
      </button>
    </div>
  );
}

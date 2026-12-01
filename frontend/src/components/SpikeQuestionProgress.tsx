/**
 * SPIKE (throwaway): the contents column's question tally as the way in.
 * `💬 3 of 5 left · Next ▸` goes to the next open question after where you are
 * reading, and `n` / `N` do the same from the keyboard. Once every open
 * question is answered it says so and links back to the map.
 */
import React, { useCallback, useEffect, useMemo, type RefObject } from "react";
import { scrollToAnchorElement } from "../lib/anchorScroll";
import {
  questionState,
  useQuestionStatesVersion,
} from "../lib/spikeQuestionStates";
import type { OutlineEntry } from "../hooks/useDocumentOutline";

const QUESTION = "[data-vantage-oq], [data-vantage-question]";

/** The state the answer-row pass recorded for this entry's question. */
function stateOf(entry: OutlineEntry): string | undefined {
  const el = entry.element;
  const own = questionState(el);
  if (own !== undefined) return own;
  for (const inner of el.querySelectorAll(QUESTION)) {
    const s = questionState(inner);
    if (s !== undefined) return s;
  }
  // The outline's element may sit inside the block the pass keyed.
  let up: Element | null = el.parentElement;
  for (let i = 0; up !== null && i < 3; i += 1, up = up.parentElement) {
    const s = questionState(up);
    if (s !== undefined) return s;
  }
  return undefined;
}

/** `take` or `retake`: the question still wants you. */
const needsYou = (s: string | undefined) =>
  s === undefined || s === "take" || s === "retake";

export const SpikeQuestionProgress: React.FC<{
  entries: OutlineEntry[];
  containerRef: RefObject<HTMLElement | null>;
  mapHref: string | null;
}> = ({ entries, containerRef, mapHref }) => {
  const version = useQuestionStatesVersion();
  const open = useMemo(
    () => entries.filter((e) => e.kind === "question" && e.oneClick),
    [entries],
  );
  const left = useMemo(
    () => open.filter((e) => needsYou(stateOf(e))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open, version],
  );

  const go = useCallback(
    (dir: 1 | -1) => {
      const container = containerRef.current;
      if (left.length === 0) return;
      // Where reading is: just under the top of the pane.
      const top = (container?.getBoundingClientRect().top ?? 0) + 24;
      const ahead =
        dir === 1
          ? left.find((e) => e.element.getBoundingClientRect().top > top + 8)
          : [...left]
              .reverse()
              .find((e) => e.element.getBoundingClientRect().top < top - 8);
      const target = ahead ?? (dir === 1 ? left[0] : left[left.length - 1]);
      scrollToAnchorElement(target.element, container);
      target.element.classList.add("spike-oq-flash");
      window.setTimeout(
        () => target.element.classList.remove("spike-oq-flash"),
        1200,
      );
    },
    [left, containerRef],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "n" && e.key !== "N") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (
        t !== null &&
        (t.closest("input, textarea, select, [contenteditable='true']") !==
          null ||
          t.isContentEditable)
      )
        return;
      e.preventDefault();
      go(e.key === "n" ? 1 : -1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  if (open.length === 0) return null;

  if (left.length === 0) {
    return (
      <div className="mb-3 rounded-md bg-emerald-50 px-2 py-1.5 text-[13px] text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300">
        ✓ All {open.length} answered
        {mapHref !== null && (
          <>
            {" · "}
            <a href={mapHref} className="font-medium underline">
              Back to the map
            </a>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="mb-3 flex items-center gap-2 rounded-md bg-amber-50 px-2 py-1.5 text-[13px] text-amber-900 dark:bg-amber-900/25 dark:text-amber-200">
      <span className="tabular-nums">
        💬{" "}
        {left.length === open.length
          ? `${left.length} open`
          : `${left.length} of ${open.length} left`}
      </span>
      <button
        type="button"
        onClick={() => go(1)}
        title="Next open question (n; N for the previous)"
        className="ml-auto rounded px-1.5 font-medium text-amber-900 hover:bg-amber-100 dark:text-amber-100 dark:hover:bg-amber-800/40"
      >
        Next ▸
      </button>
    </div>
  );
};

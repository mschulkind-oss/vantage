/**
 * Custom searchable roadmap scope picker for the Questions page.
 *
 * Replaces the native `<select>` so repositories with 20–30+ roadmaps can be
 * scanned and filtered quickly by human-readable title or path, with explicit
 * ordering (*Needs you · most first*, then *All clear*), plus dedicated
 * *All open questions* and *Not on a roadmap* scopes.
 *
 * Renders its popover in a portal (`position: fixed`) so the sticky sidebar's
 * `overflow-y: auto` never clips it.
 */
import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Loader2, Search, X } from "lucide-react";
import type { PlanningRoadmap } from "vantage-md/planning";
import {
  PLANNING_ROADMAP_ALL,
  PLANNING_ROADMAP_UNROUTED,
  roadmapDisplayTitle,
} from "../lib/planningPages";
import { cn } from "../lib/utils";

export interface RoadmapPickerOption {
  value: string;
  title: string;
  subtitle: string;
  count: number;
  group: "scope" | "needs-you" | "clear";
}

export interface RoadmapPickerProps {
  roadmaps: readonly PlanningRoadmap[];
  /** Document display titles by repo-relative path (`doc.title`). */
  titles?: ReadonlyMap<string, string>;
  /** Live open-question count per roadmap path (minus pending answers). */
  needYou?: ReadonlyMap<string, number>;
  /** Currently selected scope: a roadmap path, `"all"`, or `"unrouted"`. */
  value: string;
  /** Open questions on roadmaps other than the chosen one. */
  othersLeft: number;
  /** Open questions not listed on any roadmap. */
  unroutedLeft: number;
  /** Total open questions across all roadmaps and off-roadmap documents. */
  allLeft: number;
  busy: boolean;
  onPick: (value: string) => void;
  /** Stacked in the left outline column vs inline in the heading row. */
  stacked?: boolean;
  inline?: boolean;
  /** Optional ref allowing external buttons (e.g. end-of-roadmap) to open the picker. */
  openRef?: React.RefObject<(() => void) | null>;
}

const fmt = (n: number) => n.toLocaleString("en-US");

export const RoadmapPicker: React.FC<RoadmapPickerProps> = ({
  roadmaps,
  titles,
  needYou,
  value,
  othersLeft,
  unroutedLeft,
  allLeft,
  busy,
  onPick,
  stacked = false,
  inline = false,
  openRef,
}) => {
  const labelId = useId();
  const listboxId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);

  const countOf = useCallback(
    (roadmap: PlanningRoadmap) =>
      needYou?.get(roadmap.path) ?? roadmap.needsYouCount,
    [needYou],
  );

  // Build explicitly ordered options:
  // 1. Scope modes (All open questions, Not on a roadmap)
  // 2. Roadmaps with open questions (sorted most-first, then path)
  // 3. Roadmaps with 0 open questions (sorted alphabetically by path)
  const allOptions = useMemo<RoadmapPickerOption[]>(() => {
    const scope: RoadmapPickerOption[] = [
      {
        value: PLANNING_ROADMAP_ALL,
        title: "All open questions",
        subtitle:
          unroutedLeft > 0
            ? `Across ${fmt(roadmaps.length)} ${roadmaps.length === 1 ? "roadmap" : "roadmaps"} & off-roadmap`
            : `Across ${fmt(roadmaps.length)} ${roadmaps.length === 1 ? "roadmap" : "roadmaps"}`,
        count: allLeft,
        group: "scope",
      },
    ];
    if (unroutedLeft > 0 || value === PLANNING_ROADMAP_UNROUTED) {
      scope.push({
        value: PLANNING_ROADMAP_UNROUTED,
        title: "Not on a roadmap",
        subtitle: "Open questions not listed on any roadmap",
        count: unroutedLeft,
        group: "scope",
      });
    }

    const withCounts = roadmaps.map((roadmap) => ({
      value: roadmap.path,
      title: roadmapDisplayTitle(roadmap.path, titles?.get(roadmap.path)),
      subtitle: roadmap.path,
      count: countOf(roadmap),
    }));

    const needing: RoadmapPickerOption[] = withCounts
      .filter((r) => r.count > 0)
      .sort((a, b) => b.count - a.count || a.subtitle.localeCompare(b.subtitle))
      .map((r) => ({ ...r, group: "needs-you" as const }));

    const clear: RoadmapPickerOption[] = withCounts
      .filter((r) => r.count === 0)
      .sort((a, b) => a.subtitle.localeCompare(b.subtitle))
      .map((r) => ({ ...r, group: "clear" as const }));

    return [...scope, ...needing, ...clear];
  }, [roadmaps, titles, countOf, unroutedLeft, allLeft, value]);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q === "") return allOptions;
    const tokens = q.split(/\s+/).filter(Boolean);
    return allOptions.filter((opt) => {
      const hay = `${opt.title} ${opt.subtitle}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
  }, [allOptions, query]);

  const selectedOption = useMemo(
    () =>
      allOptions.find((o) => o.value === value) ?? {
        value,
        title: roadmapDisplayTitle(value, titles?.get(value)),
        subtitle: value,
        count: 0,
        group: "needs-you" as const,
      },
    [allOptions, value, titles],
  );

  const openPicker = useCallback(() => {
    setQuery("");
    const idx = allOptions.findIndex((o) => o.value === value);
    setActiveIndex(idx >= 0 ? idx : 0);
    setOpen(true);
  }, [allOptions, value]);

  const closePicker = useCallback((returnFocus = false) => {
    setOpen(false);
    setQuery("");
    if (returnFocus) {
      queueMicrotask(() => triggerRef.current?.focus());
    }
  }, []);

  useEffect(() => {
    if (openRef === undefined) return;
    openRef.current = openPicker;
    return () => {
      openRef.current = null;
    };
  }, [openRef, openPicker]);

  // Compute portal coordinates relative to trigger, clamping within viewport.
  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (el === null) return;
    const rect = el.getBoundingClientRect();
    const margin = 12;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(
      Math.max(rect.width, 320),
      Math.min(420, vw - margin * 2),
    );
    const left = Math.min(Math.max(margin, rect.left), vw - width - margin);
    const spaceBelow = vh - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const preferBelow = spaceBelow >= 240 || spaceBelow >= spaceAbove;
    const maxHeight = Math.max(
      180,
      Math.min(440, (preferBelow ? spaceBelow : spaceAbove) - 6),
    );
    const top = preferBelow
      ? rect.bottom + 6
      : Math.max(margin, rect.top - maxHeight - 6);
    setCoords({ top, left, width, maxHeight });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    searchRef.current?.focus();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        target !== null &&
        !triggerRef.current?.contains(target) &&
        !panelRef.current?.contains(target)
      ) {
        closePicker(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closePicker(true);
      }
    };
    const onResizeOrScroll = () => updatePosition();
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResizeOrScroll);
    window.addEventListener("scroll", onResizeOrScroll, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResizeOrScroll);
      window.removeEventListener("scroll", onResizeOrScroll, true);
    };
  }, [open, closePicker, updatePosition]);

  // Keep activeIndex in bounds as search narrows results.
  const clampedIndex =
    filteredOptions.length === 0
      ? -1
      : Math.min(activeIndex, filteredOptions.length - 1);

  const selectOption = useCallback(
    (opt: RoadmapPickerOption) => {
      closePicker(true);
      if (opt.value !== value) onPick(opt.value);
    },
    [closePicker, onPick, value],
  );

  const onSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      closePicker(true);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (filteredOptions.length > 0) {
        setActiveIndex((i) => (i + 1) % filteredOptions.length);
      }
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (filteredOptions.length > 0) {
        setActiveIndex(
          (i) => (i - 1 + filteredOptions.length) % filteredOptions.length,
        );
      }
      return;
    }
    if (e.key === "Home") {
      e.preventDefault();
      setActiveIndex(0);
      return;
    }
    if (e.key === "End") {
      e.preventDefault();
      if (filteredOptions.length > 0)
        setActiveIndex(filteredOptions.length - 1);
      return;
    }
    if (e.key === "Enter" && clampedIndex >= 0) {
      e.preventDefault();
      selectOption(filteredOptions[clampedIndex]);
    }
  };

  // Group filtered options for rendering headers.
  const sections = useMemo(() => {
    const groups: {
      id: RoadmapPickerOption["group"];
      label: string;
      items: { option: RoadmapPickerOption; flatIndex: number }[];
    }[] = [];
    const byId = new Map<
      RoadmapPickerOption["group"],
      { option: RoadmapPickerOption; flatIndex: number }[]
    >();
    filteredOptions.forEach((option, flatIndex) => {
      const list = byId.get(option.group) ?? [];
      list.push({ option, flatIndex });
      byId.set(option.group, list);
    });
    const order: { id: RoadmapPickerOption["group"]; label: string }[] = [
      { id: "scope", label: "Scope" },
      { id: "needs-you", label: "Needs you · most first" },
      { id: "clear", label: "All clear · alphabetical" },
    ];
    for (const entry of order) {
      const items = byId.get(entry.id);
      if (items !== undefined && items.length > 0) {
        groups.push({ ...entry, items });
      }
    }
    return groups;
  }, [filteredOptions]);

  // Quiet summary of open questions outside the current scope.
  const outsideParts: { label: string; target?: string }[] = [];
  if (value === PLANNING_ROADMAP_ALL) {
    // Everything is already shown.
  } else if (value === PLANNING_ROADMAP_UNROUTED) {
    const onRoadmaps = Math.max(0, allLeft - unroutedLeft);
    if (onRoadmaps > 0) {
      outsideParts.push({
        label: `${fmt(onRoadmaps)} on roadmaps`,
        target: PLANNING_ROADMAP_ALL,
      });
    }
  } else {
    if (othersLeft > 0) {
      outsideParts.push({
        label: `${fmt(othersLeft)} on other roadmaps`,
      });
    }
    if (unroutedLeft > 0) {
      outsideParts.push({
        label: `${fmt(unroutedLeft)} off-roadmap`,
        target: PLANNING_ROADMAP_UNROUTED,
      });
    }
  }

  return (
    <div
      data-testid="roadmap-line"
      className={
        stacked
          ? "mb-5 flex flex-col gap-1.5 text-[13px] text-slate-600 dark:text-slate-300"
          : cn(
              "flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm font-normal tracking-normal normal-case text-slate-600 dark:text-slate-300",
              !inline && "mb-3",
            )
      }
    >
      <div className="flex items-center justify-between gap-2">
        <span
          id={labelId}
          className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
        >
          Roadmap
        </span>
        {stacked && roadmaps.length > 1 && (
          <span className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            {fmt(roadmaps.length)} total
          </span>
        )}
      </div>
      <div
        className={cn(
          "flex max-w-full min-w-0 items-center gap-1.5",
          stacked && "w-full",
        )}
      >
        <button
          ref={triggerRef}
          type="button"
          role="combobox"
          data-testid="roadmap-picker-trigger"
          data-value={value}
          aria-labelledby={labelId}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          title={selectedOption.subtitle}
          onClick={() => (open ? closePicker(false) : openPicker())}
          className={cn(
            "group flex min-w-0 items-start justify-between gap-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-left text-slate-800 transition-colors hover:border-slate-400 hover:bg-slate-50/70 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:border-slate-500 dark:hover:bg-slate-700/70",
            stacked ? "w-full" : "max-w-sm",
            open && "border-blue-500 dark:border-blue-400",
          )}
        >
          <span data-testid="roadmap-shown" className="min-w-0 flex-1">
            <span className="block text-[13px] leading-snug font-medium text-slate-900 [overflow-wrap:anywhere] dark:text-slate-100">
              {selectedOption.title}
            </span>
            {selectedOption.group !== "scope" && (
              <span className="mt-0.5 block text-[11px] leading-snug text-slate-500 [overflow-wrap:anywhere] dark:text-slate-400">
                {selectedOption.subtitle}
              </span>
            )}
          </span>
          <span className="mt-0.5 flex shrink-0 items-center gap-1.5">
            <span
              className={cn(
                "rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular-nums",
                selectedOption.count > 0
                  ? "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400"
                  : "bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400",
              )}
            >
              {fmt(selectedOption.count)}
            </span>
            <ChevronDown
              aria-hidden="true"
              size={14}
              className={cn(
                "shrink-0 text-slate-500 transition-transform duration-150 dark:text-slate-400",
                open && "rotate-180",
              )}
            />
          </span>
        </button>
        <span
          data-testid="roadmap-spinner-slot"
          className="flex size-3.5 shrink-0 items-center justify-center"
        >
          {busy && (
            <Loader2
              size={14}
              aria-hidden="true"
              data-testid="roadmap-spinner"
              className="animate-spin text-blue-600 dark:text-blue-400"
            />
          )}
        </span>
      </div>
      {outsideParts.length > 0 && (
        <p
          data-testid="other-roadmaps"
          className={cn(
            "text-xs text-slate-500 dark:text-slate-400",
            stacked && "leading-snug",
          )}
        >
          {outsideParts.map((part, i) => (
            <React.Fragment key={part.label}>
              {i > 0 && " · "}
              {part.target !== undefined ? (
                <button
                  type="button"
                  onClick={() => onPick(part.target!)}
                  className="text-blue-600 hover:underline dark:text-blue-400"
                >
                  {part.label}
                </button>
              ) : (
                <span>{part.label}</span>
              )}
            </React.Fragment>
          ))}
        </p>
      )}

      {open &&
        coords !== null &&
        createPortal(
          <div
            ref={panelRef}
            data-testid="roadmap-picker-popover"
            style={{
              position: "fixed",
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              maxHeight: `${coords.maxHeight}px`,
            }}
            className="z-50 flex flex-col overflow-hidden rounded-xl bg-white shadow-xl ring-1 ring-slate-900/10 dark:bg-slate-800 dark:ring-slate-100/15"
          >
            <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2 dark:border-slate-700">
              <Search
                size={14}
                aria-hidden="true"
                className="shrink-0 text-slate-500 dark:text-slate-400"
              />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={onSearchKeyDown}
                placeholder={`Search ${fmt(roadmaps.length)} roadmaps…`}
                aria-label="Search roadmaps"
                aria-controls={listboxId}
                aria-activedescendant={
                  clampedIndex >= 0
                    ? `${listboxId}-opt-${clampedIndex}`
                    : undefined
                }
                className="min-w-0 flex-1 bg-transparent text-[13px] text-slate-800 outline-none placeholder:text-slate-500 dark:text-slate-100 dark:placeholder:text-slate-400"
              />
              {query !== "" && (
                <button
                  type="button"
                  aria-label="Clear roadmap search"
                  onClick={() => {
                    setQuery("");
                    setActiveIndex(0);
                    searchRef.current?.focus();
                  }}
                  className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                >
                  <X size={13} aria-hidden="true" />
                </button>
              )}
            </div>
            <div
              id={listboxId}
              role="listbox"
              aria-labelledby={labelId}
              className="flex-1 overflow-y-auto p-1.5"
            >
              {sections.length === 0 ? (
                <p className="px-3 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No roadmaps match “{query}”.
                </p>
              ) : (
                sections.map((section, sIdx) => (
                  <div
                    key={section.id}
                    className={cn(
                      sIdx > 0 &&
                        "mt-2 border-t border-slate-100 pt-2 dark:border-slate-700/70",
                    )}
                  >
                    <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {section.label}
                    </p>
                    <div className="space-y-0.5">
                      {section.items.map(({ option, flatIndex }) => {
                        const selected = option.value === value;
                        const highlighted = flatIndex === clampedIndex;
                        return (
                          <button
                            key={option.value}
                            id={`${listboxId}-opt-${flatIndex}`}
                            type="button"
                            role="option"
                            aria-selected={selected}
                            data-roadmap-option={option.value}
                            onMouseEnter={() => setActiveIndex(flatIndex)}
                            onClick={() => {
                              setOpen(false);
                              setQuery("");
                              triggerRef.current?.focus();
                              if (option.value !== value) onPick(option.value);
                            }}
                            className={cn(
                              "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors",
                              highlighted
                                ? "bg-slate-100 dark:bg-slate-700/80"
                                : "hover:bg-slate-50 dark:hover:bg-slate-700/40",
                              selected && "bg-blue-50/70 dark:bg-blue-950/40",
                            )}
                          >
                            <span className="flex size-4 shrink-0 items-center justify-center">
                              {selected && (
                                <Check
                                  size={14}
                                  aria-hidden="true"
                                  className="text-blue-600 dark:text-blue-400"
                                />
                              )}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span
                                className={cn(
                                  "block truncate text-[13px] leading-snug",
                                  selected
                                    ? "font-semibold text-blue-700 dark:text-blue-400"
                                    : option.group === "clear"
                                      ? "font-normal text-slate-600 dark:text-slate-300"
                                      : "font-medium text-slate-800 dark:text-slate-100",
                                )}
                              >
                                {option.title}
                              </span>
                              <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">
                                {option.subtitle}
                              </span>
                            </span>
                            <span
                              className={cn(
                                "shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular-nums",
                                option.count > 0
                                  ? "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400"
                                  : "text-slate-500 dark:text-slate-400",
                              )}
                            >
                              {fmt(option.count)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};

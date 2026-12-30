import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { PlanningRoadmap } from "vantage-md/planning";
import {
  PLANNING_ROADMAP_ALL,
  PLANNING_ROADMAP_UNROUTED,
} from "../lib/planningPages";
import { RoadmapPicker } from "./RoadmapPicker";

const ROADMAPS: PlanningRoadmap[] = [
  { path: "roadmap.md", state: "routes", needsYouCount: 2 },
  { path: "docs/e2e/roadmap.md", state: "routes", needsYouCount: 12 },
  { path: "wharf/docs/roadmap.md", state: "routes", needsYouCount: 0 },
  { path: "apps/billing/roadmap.md", state: "routes", needsYouCount: 0 },
];

const TITLES = new Map<string, string>([
  ["roadmap.md", "Core Platform"],
  ["docs/e2e/roadmap.md", "E2E Acceleration"],
  ["wharf/docs/roadmap.md", "Roadmap"],
  ["apps/billing/roadmap.md", "Billing"],
]);

describe("RoadmapPicker", () => {
  it("groups options into Scope, Needs you (most first), and All clear (alphabetical)", () => {
    const onPick = vi.fn();
    render(
      <RoadmapPicker
        roadmaps={ROADMAPS}
        titles={TITLES}
        value="roadmap.md"
        othersLeft={12}
        unroutedLeft={5}
        allLeft={19}
        busy={false}
        onPick={onPick}
        stacked
      />,
    );

    const trigger = screen.getByRole("combobox", { name: "Roadmap" });
    expect(trigger).toHaveTextContent("Core Platform");
    expect(trigger).toHaveTextContent("roadmap.md");
    expect(trigger).toHaveTextContent("2");

    fireEvent.click(trigger);
    const popover = screen.getByTestId("roadmap-picker-popover");
    const options = within(popover).getAllByRole("option");
    expect(options.map((o) => o.getAttribute("data-roadmap-option"))).toEqual([
      PLANNING_ROADMAP_ALL,
      PLANNING_ROADMAP_UNROUTED,
      // Needs you · most first (12 before 2)
      "docs/e2e/roadmap.md",
      "roadmap.md",
      // All clear · alphabetical (apps/billing before wharf/docs)
      "apps/billing/roadmap.md",
      "wharf/docs/roadmap.md",
    ]);
    // Generic "Roadmap" title falls back to directory name "wharf".
    expect(options[5]).toHaveTextContent("wharf");
    expect(options[5]).toHaveTextContent("wharf/docs/roadmap.md");
  });

  it("filters roadmaps by search text and supports keyboard selection", () => {
    const onPick = vi.fn();
    render(
      <RoadmapPicker
        roadmaps={ROADMAPS}
        titles={TITLES}
        value="roadmap.md"
        othersLeft={12}
        unroutedLeft={5}
        allLeft={19}
        busy={false}
        onPick={onPick}
      />,
    );

    fireEvent.click(screen.getByRole("combobox", { name: "Roadmap" }));
    const search = screen.getByRole("textbox", { name: "Search roadmaps" });
    fireEvent.change(search, { target: { value: "e2e" } });

    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent("E2E Acceleration");

    fireEvent.keyDown(search, { key: "Enter" });
    expect(onPick).toHaveBeenCalledWith("docs/e2e/roadmap.md");
    expect(screen.queryByTestId("roadmap-picker-popover")).toBeNull();
  });

  it("picks All open questions and Not on a roadmap scopes", () => {
    const onPick = vi.fn();
    render(
      <RoadmapPicker
        roadmaps={ROADMAPS}
        titles={TITLES}
        value="roadmap.md"
        othersLeft={12}
        unroutedLeft={5}
        allLeft={19}
        busy={false}
        onPick={onPick}
        stacked
      />,
    );

    fireEvent.click(screen.getByRole("combobox", { name: "Roadmap" }));
    fireEvent.click(
      screen.getByRole("option", { name: /All open questions/i }),
    );
    expect(onPick).toHaveBeenCalledWith(PLANNING_ROADMAP_ALL);
  });

  it("wraps long roadmap titles and paths in the closed trigger instead of truncating", () => {
    const longPath = "docs/e2e-acceleration/roadmap.md";
    const longTitle = "Local E2E Acceleration Roadmap";
    render(
      <RoadmapPicker
        roadmaps={[
          {
            path: longPath,
            state: "routes",
            needsYouCount: 7,
            questionCount: 7,
            routedPaths: [],
          },
        ]}
        titles={new Map([[longPath, longTitle]])}
        value={longPath}
        othersLeft={0}
        unroutedLeft={0}
        allLeft={7}
        busy={false}
        onPick={vi.fn()}
        stacked
      />,
    );

    const shown = screen.getByTestId("roadmap-shown");
    const titleEl = screen.getByText(longTitle);
    const pathEl = screen.getByText(longPath);
    expect(shown).toContainElement(titleEl);
    expect(shown).toContainElement(pathEl);
    expect(titleEl).not.toHaveClass("truncate");
    expect(pathEl).not.toHaveClass("truncate");
    expect(titleEl).toHaveClass("[overflow-wrap:anywhere]");
    expect(pathEl).toHaveClass("[overflow-wrap:anywhere]");
  });

  it("focuses the search input on first open and scrolls highlighted option into view", () => {
    const scrollIntoView = vi.fn();
    const origScroll = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    try {
      render(
        <RoadmapPicker
          roadmaps={[
            {
              path: "docs/a/roadmap.md",
              state: "routes",
              needsYouCount: 2,
              questionCount: 2,
              routedPaths: [],
            },
            {
              path: "docs/b/roadmap.md",
              state: "routes",
              needsYouCount: 1,
              questionCount: 1,
              routedPaths: [],
            },
          ]}
          titles={new Map()}
          value="__all__"
          othersLeft={0}
          unroutedLeft={0}
          allLeft={3}
          busy={false}
          onPick={vi.fn()}
        />,
      );

      fireEvent.click(screen.getByTestId("roadmap-picker-trigger"));
      const searchInput = screen.getByLabelText("Search roadmaps");
      expect(document.activeElement).toBe(searchInput);

      fireEvent.keyDown(searchInput, { key: "ArrowDown" });
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    } finally {
      HTMLElement.prototype.scrollIntoView = origScroll;
    }
  });
});

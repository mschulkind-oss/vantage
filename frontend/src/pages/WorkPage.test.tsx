import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import {
  indexOf,
  questionDirective,
  type PlanningConfig,
} from "../test/planning";
import { usePlanningStore } from "../stores/usePlanningStore";
import { useRepoStore } from "../stores/useRepoStore";
import { SUMMARY_FIRST_THRESHOLD, WorkPage } from "./WorkPage";

const { loadWorkHistory, copyTextOrWarn, setCurrentRepo } = vi.hoisted(() => ({
  loadWorkHistory: vi.fn(),
  copyTextOrWarn: vi.fn(),
  setCurrentRepo: vi.fn(),
}));

vi.mock("../lib/workHistory", () => ({ loadWorkHistory }));
vi.mock("../lib/clipboard", () => ({ copyTextOrWarn }));
vi.mock("../hooks/useWebSocket", () => ({ useWebSocket: vi.fn() }));
vi.mock("../hooks/useShellPage", () => ({
  useShellPage: () => ({
    sidebarCollapsed: true,
    openSidebar: vi.fn(),
    bannerSpace: 0,
  }),
}));
vi.mock("../components/AppShell", () => ({
  OpenSidebarButton: () => null,
}));

const frontmatter = (stage: string, extra = "") =>
  `---\nstage: ${stage}\n${extra}---\n`;
const history = {
  status: "complete" as const,
  commitsExamined: 1,
  truncated: false,
  events: [],
};

function renderWork(path = "/.vantage/work") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/*" element={<WorkPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

function detailsSummary(path: string): HTMLElement {
  return document.querySelector(
    `[data-work-document="${path}"] summary`,
  ) as HTMLElement;
}

function MultiRepoWorkRoute() {
  const navigate = useNavigate();
  return (
    <>
      <button onClick={() => navigate("/.vantage/work/repo-b")}>
        Switch to repo B
      </button>
      <Routes>
        <Route path="/.vantage/work/:repo" element={<WorkPage />} />
      </Routes>
    </>
  );
}

function seedIndex(
  tree: Record<string, string>,
  version = 1,
  config: Partial<PlanningConfig> = {},
) {
  const index = indexOf(tree, config);
  usePlanningStore.setState({
    byRepo: {
      "": { status: "ready", index, version, rescanning: false, hashes: {} },
    },
    ensure: vi.fn(),
    rescan: vi.fn(),
  });
  return index;
}

function seedRepo(multi = false, repos: { name: string }[] = []) {
  useRepoStore.setState({
    isMultiRepo: multi,
    currentRepo: null,
    repos,
    reposLoaded: true,
    setCurrentRepo,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  window.__VANTAGE_STATIC__ = false;
  loadWorkHistory.mockResolvedValue(history);
  copyTextOrWarn.mockResolvedValue(true);
  seedRepo();
});

afterEach(() => {
  window.__VANTAGE_STATIC__ = false;
});

describe("WorkPage", () => {
  it("shows the saved overview without an unconditional source-claims disclaimer", async () => {
    seedIndex(
      {
        "docs/design/a.md":
          frontmatter(
            "DESIGN",
            'title: "A custom document"\nnext: Review OQ-1\n',
          ) +
          '\n1. 💬 **OQ-1: Is this ready?**\n\n   <!-- vantage: question id=OQ-1 leaning="Check it." -->\n\n   _Leaning:_ Check it.\n',
        "roadmap.md": "---\nstage: DESIGN\n---\n# Roadmap\n",
      },
      1,
      { stages: { DESIGN: "open" } },
    );
    renderWork();
    expect(
      await screen.findByRole("heading", { name: "Work overview" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(
        /Vantage does not verify implementation or write source files/,
      ),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Questions" })).toHaveAttribute(
      "href",
      "/.vantage/planning",
    );
    expect(
      screen.getByRole("link", { name: "1 question on Questions" }),
    ).toHaveAttribute(
      "href",
      "/.vantage/planning?filter=path:/docs/design/a.md",
    );
    expect(
      screen.getByRole("link", {
        name: "A custom document — docs/design/a.md",
      }),
    ).toBeInTheDocument();
    fireEvent.click(detailsSummary("docs/design/a.md"));
    const customCard = document.querySelector(
      '[data-work-document="docs/design/a.md"]',
    ) as HTMLElement;
    expect(
      within(customCard).getByRole("link", { name: "Review OQ-1" }),
    ).toHaveAttribute(
      "href",
      "/.vantage/planning?filter=path:/docs/design/a.md",
    );
    expect(
      within(customCard).getByRole("button", { name: "Copy change request" }),
    ).toBeInTheDocument();
    await waitFor(() => expect(loadWorkHistory).toHaveBeenCalledTimes(1));
  });

  it("shows effective question state, waiting dependencies, and ready/built conflicts", async () => {
    const question =
      '\n1. 💬 **OQ-1: What blocks this?**\n\n   <!-- vantage: question id=OQ-1 leaning="Review it." -->\n\n   _Leaning:_ Review it.\n';
    seedIndex(
      {
        "docs/target.md": frontmatter("DESIGN") + question,
        "docs/waiting.md":
          frontmatter("READY", "depends-on: target.md#OQ-1\n") + question,
      },
      1,
      { stages: { DESIGN: "open", READY: "ready" } },
    );
    renderWork();
    fireEvent.click(detailsSummary("docs/target.md"));
    fireEvent.click(detailsSummary("docs/waiting.md"));
    expect(screen.getByText("Conflict")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Stage conflict: a ready/built stage has an open question.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "docs/target.md#OQ-1" }),
    ).toHaveAttribute("href", "/docs/target.md");
    expect(screen.getAllByText(/1 open · 0 waiting · 0 answered/)).toHaveLength(
      2,
    );
  });

  it("keeps missing and configured-unknown stages visible under classification", async () => {
    seedIndex(
      {
        "docs/unknown.md": frontmatter("MYSTERY"),
        "docs/missing.md": "---\nstatus: draft\n---\n",
      },
      1,
      { stages: { DESIGN: "open" } },
    );
    renderWork();
    expect(
      screen.getByRole("region", {
        name: "Needs classification: Missing stage",
      }),
    ).toHaveTextContent("docs/missing.md");
    expect(
      screen.getByRole("region", { name: "Unknown stage: MYSTERY" }),
    ).toHaveTextContent("docs/unknown.md");
  });

  it("shows every active tile and keeps terminal items collapsed with a count", async () => {
    const tree = Object.fromEntries(
      Array.from({ length: 12 }, (_, index) => [
        `docs/${String(index).padStart(2, "0")}.md`,
        frontmatter("DESIGN"),
      ]),
    );
    tree["docs/terminal.md"] = frontmatter("SUPERSEDED");
    seedIndex(tree, 1, { stages: { DESIGN: "open", SUPERSEDED: "done" } });
    renderWork();
    await screen.findByRole("heading", { name: "Work overview" });
    expect(document.querySelectorAll("[data-work-document]")).toHaveLength(12);
    expect(screen.queryByText("docs/terminal.md")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: /Terminal\/reference.*1 matching.*1 applied/,
      }),
    ).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(
      screen.getByRole("button", {
        name: /Terminal\/reference.*1 matching.*1 applied/,
      }),
    );
    expect(
      screen.getByRole("link", { name: "terminal.md — docs/terminal.md" }),
    ).toBeInTheDocument();
  });

  it("voluntarily collapses exact stages while preserving counts, destinations and terminal access", async () => {
    seedIndex(
      {
        "docs/open.md": frontmatter("DESIGN"),
        "docs/ready.md": frontmatter("DECIDED"),
        "docs/missing.md": "---\nstatus: draft\n---\n",
        "docs/unknown.md": frontmatter("MYSTERY"),
        "docs/terminal.md": frontmatter("CURRENT"),
      },
      1,
      { stages: { DESIGN: "open", DECIDED: "ready", CURRENT: "done" } },
    );
    renderWork();
    await screen.findByRole("heading", { name: "Work overview" });
    expect(document.querySelectorAll("[data-work-document]")).toHaveLength(4);
    expect(
      screen.queryByRole("button", { name: "Expand all active stages" }),
    ).not.toBeInTheDocument();
    for (const label of ["DESIGN", "DECIDED", "Missing stage", "MYSTERY"]) {
      const toggle = screen.getByRole("button", {
        name: `Collapse ${label} stage`,
      });
      expect(toggle).toHaveAttribute("aria-expanded", "true");
      fireEvent.click(toggle);
      const reveal = screen.getByRole("button", {
        name: `Expand ${label} stage`,
      });
      expect(reveal).toHaveAttribute("aria-expanded", "false");
      expect(
        screen.getByRole("heading", { name: label, exact: true }),
      ).toBeInTheDocument();
      const jump = screen.getByRole("link", {
        name: `Jump to ${label}: 1 matching of 1 applied documents`,
      });
      expect(
        document.getElementById(jump.getAttribute("href")!.slice(1)),
      ).toContainElement(reveal);
    }
    expect(document.querySelectorAll("[data-work-document]")).toHaveLength(0);
    fireEvent.click(
      screen.getByRole("button", { name: "Expand all active stages" }),
    );
    expect(document.querySelectorAll("[data-work-document]")).toHaveLength(4);
    expect(
      screen.getByRole("button", { name: /Terminal\/reference.*Show/ }),
    ).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(
      screen.getByRole("button", { name: "Collapse MYSTERY stage" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Expand MYSTERY stage" }),
    );
    expect(
      screen.getByRole("link", { name: "unknown.md — docs/unknown.md" }),
    ).toBeInTheDocument();
  });

  it("keeps group keys and controlled destinations distinct for stage words resembling synthetic groups", async () => {
    seedIndex(
      {
        "docs/missing-word.md": frontmatter("missing"),
        "docs/terminal-word.md": frontmatter("terminal"),
        "docs/unknown.md": frontmatter("Missing stage"),
        "docs/unmapped-prefix.md": frontmatter("open:DESIGN"),
        "docs/missing.md": "---\nstatus: draft\n---\n",
        "docs/archive.md": frontmatter("CURRENT"),
      },
      1,
      { stages: { missing: "open", terminal: "built", CURRENT: "done" } },
    );
    renderWork();
    await screen.findByRole("heading", { name: "Work overview" });
    const controls = screen.getAllByRole("button", {
      name: /^Collapse .* stage$/,
    });
    expect(controls).toHaveLength(5);
    const ids = controls.map((control) =>
      control.getAttribute("aria-controls"),
    );
    expect(new Set(ids).size).toBe(5);
    for (const id of ids)
      expect(document.getElementById(id!)).toBeInTheDocument();
    const missing = screen.getByRole("region", {
      name: "Needs classification: Missing stage",
    });
    fireEvent.click(
      within(missing).getByRole("button", {
        name: "Collapse Missing stage stage",
      }),
    );
    expect(within(missing).queryByRole("link")).not.toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Unknown stage: Missing stage" }),
    ).toHaveTextContent("docs/unknown.md");
    expect(
      screen.getByRole("region", { name: "open: missing" }),
    ).toHaveTextContent("docs/missing-word.md");
    expect(
      screen.getByRole("region", { name: "built: terminal" }),
    ).toHaveTextContent("docs/terminal-word.md");
    const summary = screen.getByRole("navigation", {
      name: "Stage count and jump summary",
    });
    expect(
      new Set(
        within(summary)
          .getAllByRole("link")
          .map((link) => link.getAttribute("href")),
      ).size,
    ).toBe(5);
  });

  it("allows voluntary disclosure of every saved stage when no stages are configured", async () => {
    seedIndex({ "docs/unmapped.md": frontmatter("CUSTOM") });
    renderWork();
    await screen.findByRole("heading", { name: "Work overview" });
    const group = screen.getByRole("region", {
      name: "Unmapped saved stage: CUSTOM",
    });
    fireEvent.click(
      within(group).getByRole("button", { name: "Collapse CUSTOM stage" }),
    );
    expect(
      within(group).getByRole("button", { name: "Expand CUSTOM stage" }),
    ).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(
      screen.getByRole("button", { name: "Expand all active stages" }),
    );
    expect(
      within(group).getByRole("link", {
        name: "unmapped.md — docs/unmapped.md",
      }),
    ).toBeInTheDocument();
  });

  it("keeps voluntary collapse through filters and an automatic apply", async () => {
    seedIndex(
      {
        "docs/one.md": frontmatter("DESIGN"),
        "docs/ready.md": frontmatter("DECIDED"),
        "docs/archive.md": frontmatter("CURRENT"),
      },
      1,
      { stages: { DESIGN: "open", DECIDED: "ready", CURRENT: "done" } },
    );
    renderWork();
    fireEvent.click(
      screen.getByRole("button", { name: "Collapse DESIGN stage" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: /Terminal\/reference.*Show/ }),
    );
    act(() => {
      usePlanningStore.setState({
        byRepo: {
          "": {
            status: "ready",
            index: indexOf(
              {
                "docs/two.md": frontmatter("DESIGN"),
                "docs/archive.md": frontmatter("CURRENT"),
              },
              { stages: { DESIGN: "open", CURRENT: "done" } },
            ),
            version: 2,
            rescanning: false,
            hashes: {},
          },
        },
      });
    });
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "two.md" },
    });
    expect(
      screen.getByRole("region", { name: "open: DESIGN" }),
    ).toHaveTextContent("1 of 1");
    expect(
      screen.getByRole("button", { name: "Expand DESIGN stage" }),
    ).toHaveAttribute("aria-expanded", "false");
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "no-such-document" },
    });
    const zeroJump = screen.getByRole("link", {
      name: "Jump to DESIGN: 0 matching of 1 applied documents",
    });
    expect(
      document.getElementById(zeroJump.getAttribute("href")!.slice(1)),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "open: DESIGN" }),
    ).toHaveTextContent("0 of 1");
    fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(
      screen.getByRole("button", { name: "Expand DESIGN stage" }),
    ).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(
      screen.getByRole("button", { name: "Expand DESIGN stage" }),
    );
    expect(
      screen.getByRole("link", { name: "two.md — docs/two.md" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "one.md — docs/one.md" }),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Collapse DESIGN stage" }),
    );
    expect(
      screen.getByRole("button", { name: "Expand DESIGN stage" }),
    ).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByRole("link", { name: "two.md — docs/two.md" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Terminal\/reference.*Hide/ }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByRole("button", { name: "Expand all active stages" }),
    ).toBeInTheDocument();
  });

  it("resets card, terminal, and event expansion when switching repositories", async () => {
    const indexFor = (prefix: string) =>
      indexOf(
        {
          ...Object.fromEntries(
            Array.from({ length: 12 }, (_, index) => [
              `docs/${prefix}-${String(index).padStart(2, "0")}.md`,
              frontmatter("DESIGN"),
            ]),
          ),
          [`docs/${prefix}-terminal.md`]: frontmatter("SUPERSEDED"),
        },
        { stages: { DESIGN: "open", SUPERSEDED: "done" } },
      );
    const events = Array.from({ length: 6 }, (_, index) => ({
      key: `git:commit-${index}:docs/event-${index}.md`,
      path: `docs/event-${index}.md`,
      from: "DESIGN",
      to: "DECIDED",
      source: "git" as const,
      evidenceAt: new Date(Date.now() - index * 60_000).toISOString(),
      commit: `commit-${index}`,
      conflict: false,
    }));
    const repoHistory = { ...history, events };
    loadWorkHistory.mockResolvedValue(repoHistory);
    seedRepo(true, [{ name: "repo-a" }, { name: "repo-b" }]);
    usePlanningStore.setState({
      byRepo: {
        "repo-a": {
          status: "ready",
          index: indexFor("a"),
          version: 1,
          rescanning: false,
          hashes: {},
        },
        "repo-b": {
          status: "ready",
          index: indexFor("b"),
          version: 1,
          rescanning: false,
          hashes: {},
        },
      },
      ensure: vi.fn(),
      rescan: vi.fn(),
    });
    render(
      <MemoryRouter initialEntries={["/.vantage/work/repo-a"]}>
        <MultiRepoWorkRoute />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole("link", { name: "a-00.md — docs/a-00.md" }),
    ).toBeInTheDocument();
    fireEvent.click(detailsSummary("docs/a-00.md"));
    fireEvent.click(
      screen.getByRole("button", {
        name: /Terminal\/reference.*1 matching · 1 applied · Show/,
      }),
    );
    const showMoreEvents = await screen.findByRole("button", {
      name: /Show more \(1 remaining\)/,
    });
    fireEvent.click(showMoreEvents);
    expect(await screen.findByText("docs/event-5.md")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "a-11.md — docs/a-11.md" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "a-terminal.md — docs/a-terminal.md" }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Collapse DESIGN stage" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Switch to repo B" }));

    expect(
      await screen.findByRole("link", { name: "b-00.md — docs/b-00.md" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "b-11.md — docs/b-11.md" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("docs/b-terminal.md")).not.toBeInTheDocument();
    expect(screen.queryByText("docs/event-5.md")).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /^docs\/event-/ })).toHaveLength(
      5,
    );
    expect(document.querySelectorAll("[data-work-document]")).toHaveLength(12);
    expect(
      (
        document.querySelector(
          '[data-work-document="docs/b-00.md"] details',
        ) as HTMLDetailsElement
      ).open,
    ).toBe(false);
    expect(
      screen.getByRole("button", {
        name: /Terminal\/reference.*1 matching · 1 applied · Show/,
      }),
    ).toHaveAttribute("aria-expanded", "false");
    expect(
      await screen.findByRole("button", { name: /Show more \(1 remaining\)/ }),
    ).toBeInTheDocument();
  });

  it("filters titles and local card facts and offers a clear action when there are no matches", async () => {
    seedIndex(
      {
        "docs/alpha.md":
          frontmatter("DESIGN", "next: Inspect parser\n") +
          "\n# Parser mechanics\n",
        "docs/beta.md":
          frontmatter("DESIGN", "next: Nothing else\n") + "\n# Other title\n",
      },
      1,
      { stages: { DESIGN: "open" } },
    );
    renderWork();
    await screen.findByRole("heading", { name: "Work overview" });
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "Parser mechanics" },
    });
    expect(document.querySelectorAll("[data-work-document]")).toHaveLength(1);
    expect(screen.getByTestId("work-counts")).toHaveTextContent(
      "1 matching · 2 documents",
    );
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "missing" },
    });
    expect(screen.getByText(/No documents match/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(document.querySelectorAll("[data-work-document]")).toHaveLength(2);
  });

  it("applies an external index update as it arrives", async () => {
    const first = seedIndex({ "docs/one.md": frontmatter("DESIGN") }, 1, {
      stages: { DESIGN: "open" },
    });
    renderWork();
    await screen.findByRole("heading", { name: "Work overview" });
    act(() => {
      usePlanningStore.setState({
        byRepo: {
          "": {
            status: "ready",
            index: indexOf(
              { "docs/two.md": frontmatter("DESIGN") },
              { stages: { DESIGN: "open" } },
            ),
            version: 2,
            rescanning: false,
            hashes: {},
          },
        },
      });
    });
    await waitFor(() =>
      expect(
        screen.getByRole("link", { name: "two.md — docs/two.md" }),
      ).toBeInTheDocument(),
    );
    expect(
      screen.queryByRole("link", { name: "one.md — docs/one.md" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Refresh saved index updates/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/in applied snapshot/)).not.toBeInTheDocument();
    expect(first.documents).toHaveLength(1);
  });

  it("keeps Coverage details open across an automatic apply", async () => {
    const partial = {
      status: "partial" as const,
      commitsExamined: 1,
      truncated: true,
      reason: "The source-pair limit was reached.",
      events: [],
    };
    loadWorkHistory.mockResolvedValueOnce(partial);
    seedIndex({ "docs/one.md": frontmatter("DESIGN") }, 1, {
      stages: { DESIGN: "open" },
    });
    renderWork();
    const summary = await screen.findByText("Coverage details");
    const details = summary.closest("details")!;
    fireEvent.click(summary);
    expect(details).toHaveAttribute("open");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    let resolveNext: (value: typeof partial) => void = () => {};
    loadWorkHistory.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveNext = resolve;
      }),
    );
    act(() => {
      usePlanningStore.setState({
        byRepo: {
          "": {
            status: "ready",
            index: indexOf(
              { "docs/two.md": frontmatter("DESIGN") },
              { stages: { DESIGN: "open" } },
            ),
            version: 2,
            rescanning: false,
            hashes: {},
          },
        },
      });
    });
    await waitFor(() => expect(loadWorkHistory).toHaveBeenCalledTimes(2));
    expect(
      screen.getByText("Loading bounded transition evidence…"),
    ).toBeInTheDocument();
    await act(async () => {
      resolveNext(partial);
    });
    const reloaded = (await screen.findByText("Coverage details")).closest(
      "details",
    )!;
    expect(reloaded).toHaveAttribute("open");
  });

  it("does not show a different repository when the route names a missing one", async () => {
    seedRepo(true, [{ name: "available" }]);
    usePlanningStore.setState({
      byRepo: {
        available: {
          status: "ready",
          index: indexOf({ "docs/safe.md": frontmatter("DESIGN") }),
          version: 1,
          rescanning: false,
          hashes: {},
        },
      },
    });
    renderWork("/.vantage/work/missing");
    expect(
      await screen.findByText(/Repository “missing” is not available/),
    ).toBeInTheDocument();
    expect(screen.queryByText("docs/safe.md")).not.toBeInTheDocument();
    expect(loadWorkHistory).not.toHaveBeenCalled();
  });

  it("reconciles an encoded repository route and selects only its index", async () => {
    seedRepo(true, [{ name: "team #1" }]);
    usePlanningStore.setState({
      byRepo: {
        "team #1": {
          status: "ready",
          index: indexOf({ "docs/only.md": frontmatter("DESIGN") }),
          version: 1,
          rescanning: false,
          hashes: {},
        },
      },
    });
    renderWork("/.vantage/work/team%20%231");
    expect(
      await screen.findByRole("link", { name: "only.md — docs/only.md" }),
    ).toBeInTheDocument();
    await waitFor(() => expect(setCurrentRepo).toHaveBeenCalledWith("team #1"));
    expect(screen.getByRole("link", { name: "Questions" })).toHaveAttribute(
      "href",
      "/.vantage/planning/team%20%231",
    );
  });

  it("shows a project chooser instead of the single-repo index in daemon mode", async () => {
    seedRepo(true, [{ name: "one" }, { name: "two" }]);
    usePlanningStore.setState({
      byRepo: {
        one: {
          status: "ready",
          index: indexOf({ "docs/wrong.md": frontmatter("DESIGN") }),
          version: 1,
          rescanning: false,
          hashes: {},
        },
      },
    });
    renderWork("/.vantage/work");
    expect(
      await screen.findByText("Choose a repository to see its Work overview."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "one" })).toHaveAttribute(
      "href",
      "/.vantage/work/one",
    );
    expect(screen.queryByText("docs/wrong.md")).not.toBeInTheDocument();
  });

  it("keeps the static index unavailable and makes no history request", async () => {
    window.__VANTAGE_STATIC__ = true;
    usePlanningStore.setState({
      byRepo: {
        "": {
          status: "error",
          message:
            "This is a static export, which has no planning index: it needs the Vantage server.",
        },
      },
      ensure: vi.fn(),
    });
    renderWork();
    expect(
      await screen.findByRole("heading", {
        name: "Planning index unavailable",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/static export, which has no planning index/),
    ).toBeInTheDocument();
    expect(loadWorkHistory).not.toHaveBeenCalled();
  });

  it.each([
    "A shallow boundary was reached.",
    "The source-pair limit was reached. Older transitions were not inspected.",
  ])(
    "keeps partial Git coverage compact and preserves its full reason: %s",
    async (reason) => {
      loadWorkHistory.mockResolvedValueOnce({
        status: "partial",
        commitsExamined: 3,
        truncated: true,
        reason,
        events: [
          {
            key: "git:deadbeef:docs/gone.md",
            path: "docs/gone.md",
            from: "DESIGN",
            to: "Deleted",
            source: "git",
            evidenceAt: "2026-03-01T00:00:00.000Z",
            commit: "deadbeef",
            conflict: false,
          },
        ],
      });
      seedIndex({ "docs/current.md": frontmatter("DESIGN") }, 1, {
        stages: { DESIGN: "open" },
      });
      renderWork();
      await screen.findByText("Recent Git evidence is limited");
      expect(screen.getByText("Last 7 days")).toBeInTheDocument();
      expect(screen.queryByText(/Rolling 168-hour/)).not.toBeInTheDocument();
      expect(screen.getByRole("status")).toHaveTextContent(
        "Recent Git evidence is limited",
      );
      expect(screen.getByRole("status")).not.toHaveTextContent(reason);
      const summary = screen.getByText("Coverage details");
      const details = summary.closest("details")!;
      expect(details).not.toHaveAttribute("open");
      expect(within(details).getByText(reason)).toBeInTheDocument();
      expect(details).toHaveTextContent(
        "This limits automatic transition evidence only; saved stage counts are unaffected.",
      );
      fireEvent.click(summary);
      expect(details).toHaveAttribute("open");
      expect(screen.getByTestId("work-counts")).toHaveTextContent(
        "1 matching · 1 documents",
      );
      expect(
        screen.getByRole("link", { name: "docs/gone.md" }),
      ).toHaveAttribute("href", "/history/docs/gone.md");
      expect(
        screen.getByRole("link", { name: "View file history" }),
      ).toHaveAttribute("href", "/history/docs/gone.md");
      expect(screen.getByText("DESIGN → Deleted")).toBeInTheDocument();
      expect(
        screen.getByText(/Git commit evidence · deadbeef/),
      ).toBeInTheDocument();
    },
  );

  it("distinguishes unavailable Git from limited coverage while preserving metadata evidence", async () => {
    loadWorkHistory.mockResolvedValueOnce({
      status: "unavailable",
      commitsExamined: 0,
      truncated: false,
      reason: "This repository has no local Git history.",
      events: [
        {
          key: "metadata:docs/current.md",
          path: "docs/current.md",
          to: "DESIGN",
          source: "document-metadata",
          evidenceAt: "2026-03-01T00:00:00.000Z",
          conflict: false,
        },
      ],
    });
    seedIndex({ "docs/current.md": frontmatter("DESIGN") }, 1, {
      stages: { DESIGN: "open" },
    });
    renderWork();
    await screen.findByText("Recent Git evidence is unavailable");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Recent Git evidence is unavailable",
    );
    expect(
      screen.queryByText("Recent Git evidence is limited"),
    ).not.toBeInTheDocument();
    const details = screen.getByText("Coverage details").closest("details")!;
    expect(details).not.toHaveAttribute("open");
    expect(details).toHaveTextContent(
      "This repository has no local Git history.",
    );
    expect(details).toHaveTextContent(
      "Metadata evidence, if present, is still shown separately.",
    );
    expect(
      screen.getByText("Document metadata evidence: stage entered DESIGN"),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("link", { name: "docs/current.md" })[0],
    ).toHaveAttribute("href", "/docs/current.md");
    expect(screen.getByTestId("work-counts")).toHaveTextContent(
      "1 matching · 1 documents",
    );
    expect(
      screen.queryByRole("link", { name: "View file history" }),
    ).not.toBeInTheDocument();
  });

  it("keeps complete empty coverage free of a warning disclosure", async () => {
    seedIndex({});
    renderWork();
    expect(
      await screen.findByText(
        "No recent stage transitions were found in the inspected window.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("Coverage details")).not.toBeInTheDocument();
  });

  it("copies a proposal without changing the indexed source facts", async () => {
    const index = seedIndex({ "docs/proposal.md": frontmatter("DESIGN") }, 1, {
      stages: { DESIGN: "open" },
    });
    renderWork();
    fireEvent.click(detailsSummary("docs/proposal.md"));
    fireEvent.click(
      screen.getByRole("button", { name: "Copy change request" }),
    );
    await waitFor(() => expect(copyTextOrWarn).toHaveBeenCalled());
    expect(copyTextOrWarn.mock.calls[0]?.[0]).toContain("docs/proposal.md");
    expect(index.documents[0]?.stage).toBe("DESIGN");
    expect(index.documents[0]?.stageSince).toBeUndefined();
  });
});

describe("WorkPage and planning-actions: none", () => {
  it("says in the card's own details why the document is not in Ready, graduation or compaction, and nowhere else", async () => {
    seedIndex(
      {
        "docs/opted.md": frontmatter("DECIDED", "planning-actions: none\n"),
        "docs/plain.md": frontmatter("DECIDED"),
      },
      1,
      { stages: { DECIDED: "ready" } },
    );
    renderWork();
    await screen.findByRole("heading", { name: "Work overview" });
    const opted = document.querySelector(
      '[data-work-document="docs/opted.md"]',
    ) as HTMLElement;
    const plain = document.querySelector(
      '[data-work-document="docs/plain.md"]',
    ) as HTMLElement;
    const line = within(opted).getByText(
      "Planning actions: none — not offered as ready to build, ready to graduate or to fold into the ledger.",
    );
    // Inside the closed disclosure: the card's height does not move.
    expect(line.closest("details")).not.toBeNull();
    expect(within(plain).queryByText(/Planning actions:/)).toBeNull();
    // The stage stays where it was.
    expect(opted).toHaveTextContent("DECIDED");
  });
});

describe("WorkPage roadmap-first Overview", () => {
  const stages = {
    stages: { DESIGN: "open", DECIDED: "ready", OLD: "done" },
    roadmaps: ["roadmap.md"],
  } as const;
  const oq = (id: string) =>
    `1. \u{1F4AC} **${id}: A question?**\n\n   ${questionDirective("\u{1F4AC}", id, "Yes.")}\n\n   _Leaning:_ yes.\n\n`;
  const roadmapTree = () => ({
    "roadmap.md":
      '# Roadmap\n\n## v1 "core"\n\nShip the core.\n\n- [A](docs/a.md)\n- [B](docs/b.md)\n\n## Later\n\nNothing yet.\n',
    "docs/a.md": frontmatter("DESIGN"),
    "docs/b.md": frontmatter("DECIDED"),
    "docs/off.md": frontmatter("DESIGN"),
  });

  it("defaults to By roadmap with scope, counts, and a collapsed Not on roadmap", async () => {
    seedIndex(roadmapTree(), 1, stages);
    renderWork();
    await screen.findByRole("heading", { name: "Work overview" });
    expect(screen.getByRole("button", { name: "By roadmap" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByText("Ship the core.")).toBeInTheDocument();
    const later = screen.getByRole("button", { name: /Later/ });
    expect(later).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("0 linked documents")).not.toBeInTheDocument();
    fireEvent.click(later);
    expect(later).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Nothing yet.")).toBeInTheDocument();
    expect(screen.getByText("0 linked documents")).toBeInTheDocument();
    expect(screen.getByText("DESIGN 1")).toBeInTheDocument();
    expect(screen.getByText("DECIDED 1")).toBeInTheDocument();
    const off = screen.getByRole("button", { name: /Not on roadmap \(1 doc/ });
    expect(off).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("docs/off.md")).not.toBeInTheDocument();
    fireEvent.click(off);
    expect(off).toHaveAttribute("aria-expanded", "true");
  });

  it("defaults to By stage without a roadmap and disables By roadmap", async () => {
    seedIndex({ "docs/a.md": frontmatter("DESIGN") }, 1, stages);
    renderWork();
    await screen.findByRole("heading", { name: "Work overview" });
    expect(screen.getByRole("button", { name: "By stage" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "By roadmap" })).toBeDisabled();
  });

  it("links Answer N questions to Questions with the quoted section filter", async () => {
    const tree = roadmapTree();
    tree["docs/a.md"] = frontmatter("DESIGN") + "\n" + oq("OQ-1");
    seedIndex(tree, 1, stages);
    renderWork();
    const link = await screen.findByRole("link", {
      name: "Answer 1 question →",
    });
    const filter = new URL(
      link.getAttribute("href")!,
      "http://x",
    ).searchParams.get("filter");
    expect(filter).toBe('section:"v1 \\"core\\""');
  });

  it("toggles to By stage and back", async () => {
    seedIndex(roadmapTree(), 1, stages);
    renderWork();
    await screen.findByRole("heading", { name: "Work overview" });
    fireEvent.click(screen.getByRole("button", { name: "By stage" }));
    expect(screen.getByRole("heading", { name: "DESIGN" })).toBeInTheDocument();
    expect(screen.queryByTestId("roadmap-view")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "By roadmap" }));
    expect(screen.getByTestId("roadmap-view")).toBeInTheDocument();
  });
});

describe("WorkPage summary-first By stage", () => {
  const big = (count: number) =>
    Object.fromEntries(
      Array.from({ length: count }, (_, i) => [
        `docs/${String(i).padStart(3, "0")}.md`,
        frontmatter("DESIGN"),
      ]),
    );
  const cfg = { stages: { DESIGN: "open", OLD: "done" } } as const;

  it("exports a threshold of 40", () => {
    expect(SUMMARY_FIRST_THRESHOLD).toBe(40);
  });

  it("opens expanded at exactly the threshold", async () => {
    seedIndex(big(SUMMARY_FIRST_THRESHOLD), 1, cfg);
    renderWork();
    await screen.findByRole("heading", { name: "Work overview" });
    expect(document.querySelectorAll("[data-work-document]")).toHaveLength(40);
  });

  it("opens collapsed above the threshold, with counts, and expands per stage or all", async () => {
    seedIndex(big(SUMMARY_FIRST_THRESHOLD + 1), 1, cfg);
    renderWork();
    await screen.findByRole("heading", { name: "Work overview" });
    expect(document.querySelectorAll("[data-work-document]")).toHaveLength(0);
    expect(
      screen.getByRole("link", {
        name: "Jump to DESIGN: 41 matching of 41 applied documents",
      }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Expand DESIGN stage" }),
    );
    expect(document.querySelectorAll("[data-work-document]")).toHaveLength(41);
    fireEvent.click(
      screen.getByRole("button", { name: "Collapse DESIGN stage" }),
    );
    expect(document.querySelectorAll("[data-work-document]")).toHaveLength(0);
    fireEvent.click(
      screen.getByRole("button", { name: "Expand all active stages" }),
    );
    expect(document.querySelectorAll("[data-work-document]")).toHaveLength(41);
  });
});

describe("WorkPage roadmap cleanup", () => {
  const cfg = {
    stages: { SKETCH: "open", DECIDED: "ready", BUILT: "built" },
    roadmaps: ["roadmap.md"],
  } as const;

  it("omits empty excluded sections, collapses parked sections by default, and expands on click or filter", async () => {
    seedIndex(
      {
        "roadmap.md":
          frontmatter("SKETCH") +
          [
            "",
            "## Ordering basis",
            "",
            "Plain prose ordering rules.",
            "",
            "## v0.9: Active",
            "",
            "1. [Alpha](docs/a.md)",
            "",
            "## Parked, deferred, and opportunistic",
            "",
            "1. [Beta](docs/b.md)",
          ].join("\n"),
        "docs/a.md": frontmatter("DECIDED") + "\n# Alpha\n",
        "docs/b.md": frontmatter("SKETCH") + "\n# Beta\n",
      },
      1,
      cfg,
    );
    renderWork();
    await screen.findByTestId("roadmap-view");
    expect(
      screen.queryByRole("heading", { name: "Ordering basis" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.queryByText("Beta")).not.toBeInTheDocument();

    const parkedToggle = screen.getByRole("button", {
      name: /Parked, deferred, and opportunistic/,
    });
    expect(parkedToggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(parkedToggle);
    expect(screen.getByText("Beta")).toBeInTheDocument();

    fireEvent.click(parkedToggle);
    expect(screen.queryByText("Beta")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filter Overview"), {
      target: { value: "Beta" },
    });
    expect(screen.getByText("Beta")).toBeInTheDocument();
  });

  it("renders ### subheadings, clamps long scopes at word boundaries, and groups multi-link list items", async () => {
    const mediumScope = "word ".repeat(44).trim();
    const longScope = `${"word ".repeat(82).trim()} supercalifragilisticexpialidocious tail`;
    seedIndex(
      {
        "roadmap.md":
          frontmatter("SKETCH") +
          [
            "",
            "## v0.23",
            "",
            longScope,
            "",
            "### v0.23a: Core",
            "",
            "1. [Alpha](docs/a.md) and [Beta](docs/b.md)",
            "",
            "## v0.24",
            "",
            mediumScope,
            "",
            "1. [Beta](docs/b.md)",
          ].join("\n"),
        "docs/a.md": frontmatter("DECIDED") + "\n# Alpha\n",
        "docs/b.md": frontmatter("SKETCH") + "\n# Beta\n",
      },
      1,
      cfg,
    );
    renderWork();
    await screen.findByTestId("roadmap-view");
    expect(
      screen.getByRole("heading", { level: 3, name: "v0.23a: Core" }),
    ).toBeInTheDocument();
    expect(screen.getByText("1 linked doc")).toBeInTheDocument();
    // 220-char scope fits under the 420-char limit without clamping.
    expect(screen.getByText(mediumScope)).toBeInTheDocument();
    // >420-char scope clamps cleanly at a word boundary without cutting "supercalifragilisticexpialidocious".
    expect(screen.queryByText(/supercalifragilisticexpialidocious/)).toBeNull();
    expect(screen.queryByText(/supercalif/)).toBeNull();
    expect(screen.getByText(/Show more/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(screen.getByText(longScope)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Show less" }),
    ).toBeInTheDocument();
    expect(document.querySelectorAll("[data-roadmap-item]")).toHaveLength(2);
    expect(screen.getAllByText("Beta").length).toBeGreaterThanOrEqual(1);
  });

  it("toggles section and stage expansion in By roadmap and By stage views", async () => {
    seedIndex(
      {
        "roadmap.md":
          frontmatter("SKETCH") +
          [
            "",
            "## v0.23",
            "",
            "1. [Alpha](docs/a.md)",
            "",
            "## Empty milestone",
            "",
            "Waiting for scope.",
            "",
            "## Parked, deferred, and opportunistic",
            "",
            "1. [Beta](docs/b.md)",
          ].join("\n"),
        "docs/a.md": frontmatter("DECIDED") + "\n# Alpha\n",
        "docs/b.md": frontmatter("SKETCH") + "\n# Beta\n",
      },
      1,
      cfg,
    );
    renderWork();
    await screen.findByTestId("roadmap-view");
    expect(screen.queryByText("Beta")).not.toBeInTheDocument();
    expect(screen.queryByText("0 linked documents")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Expand sections" }));
    expect(screen.getByText("Beta")).toBeInTheDocument();
    expect(screen.getByText("0 linked documents")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Collapse sections" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Collapse sections" }));
    expect(screen.queryByText("Alpha")).not.toBeInTheDocument();
    expect(screen.queryByText("Beta")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Expand sections" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "By stage" }));
    const stageCollapse = screen.getByRole("button", { name: "Collapse all" });
    fireEvent.click(stageCollapse);
    expect(
      screen.getByRole("button", { name: "Expand all" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Expand all" }));
    expect(
      screen.getByRole("button", { name: "Collapse all" }),
    ).toBeInTheDocument();
  });

  it("keeps section expansion when an automatic apply shifts its heading lines", async () => {
    const roadmap = (lead: string[]) =>
      frontmatter("SKETCH") +
      [
        ...lead,
        "## v0.23",
        "",
        "1. [Alpha](docs/a.md)",
        "",
        "## Parked, deferred, and opportunistic",
        "",
        "1. [Beta](docs/b.md)",
      ].join("\n");
    const docs = {
      "docs/a.md": frontmatter("DECIDED") + "\n# Alpha\n",
      "docs/b.md": frontmatter("SKETCH") + "\n# Beta\n",
    };
    seedIndex({ "roadmap.md": roadmap([""]), ...docs }, 1, cfg);
    renderWork();
    await screen.findByTestId("roadmap-view");
    fireEvent.click(screen.getByRole("button", { name: /v0\.23/ }));
    fireEvent.click(screen.getByRole("button", { name: /Parked, deferred/ }));
    expect(screen.queryByText("Alpha")).not.toBeInTheDocument();
    expect(screen.getByText("Beta")).toBeInTheDocument();

    act(() => {
      usePlanningStore.setState({
        byRepo: {
          "": {
            status: "ready",
            index: indexOf({ "roadmap.md": roadmap(["", ""]), ...docs }, cfg),
            version: 2,
            rescanning: false,
            hashes: {},
          },
        },
      });
    });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /v0\.23/ })).toHaveAttribute(
        "aria-expanded",
        "false",
      ),
    );
    expect(screen.queryByText("Alpha")).not.toBeInTheDocument();
    expect(screen.getByText("Beta")).toBeInTheDocument();
  });

  it("names a row's details trigger by its content, title and path", async () => {
    seedIndex(
      {
        "roadmap.md":
          frontmatter("SKETCH") +
          "## v0.23\n\n1. [Alpha](docs/a.md) and [Beta](docs/b.md)\n",
        "docs/a.md":
          frontmatter("DECIDED", "title: Alpha\nnext: Ship the parser\n") +
          "\n# Alpha\n",
        "docs/b.md": frontmatter("SKETCH") + "\n# Beta\n",
      },
      1,
      cfg,
    );
    renderWork();
    await screen.findByTestId("roadmap-view");
    const row = document.querySelector('[data-roadmap-item="docs/a.md"]')!;
    const trigger = row.querySelector("details summary") as HTMLElement;
    expect(trigger).toHaveTextContent("Next step · 1 linked doc");
    expect(trigger).toHaveAccessibleName(
      "Next step · 1 linked doc — Alpha — docs/a.md",
    );
    fireEvent.click(trigger);
    expect(
      screen.getByText("Saved next step (frontmatter)"),
    ).toBeInTheDocument();
    expect(screen.getByText("Related documents")).toBeInTheDocument();
  });

  it("keeps a row's Details open when an automatic apply inserts a subgroup above it", async () => {
    const roadmap = (subgroups: string[]) =>
      frontmatter("SKETCH") +
      [
        "## v0.23",
        "",
        ...subgroups,
        "### v0.23a: Core",
        "",
        "1. [Alpha](docs/a.md) and [Beta](docs/b.md)",
      ].join("\n");
    const docs = {
      "docs/a.md": frontmatter("DECIDED") + "\n# Alpha\n",
      "docs/b.md": frontmatter("SKETCH") + "\n# Beta\n",
    };
    seedIndex({ "roadmap.md": roadmap([]), ...docs }, 1, cfg);
    renderWork();
    await screen.findByTestId("roadmap-view");
    const row = document.querySelector('[data-roadmap-item="docs/a.md"]')!;
    const details = row.querySelector("details")!;
    fireEvent.click(within(details).getByText("1 linked doc"));
    expect(details).toHaveAttribute("open");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    act(() => {
      usePlanningStore.setState({
        byRepo: {
          "": {
            status: "ready",
            index: indexOf(
              {
                "roadmap.md": roadmap([
                  "### v0.23b: Extra",
                  "",
                  "1. [Gamma](docs/c.md)",
                  "",
                ]),
                ...docs,
                "docs/c.md": frontmatter("SKETCH") + "\n# Gamma\n",
              },
              cfg,
            ),
            version: 2,
            rescanning: false,
            hashes: {},
          },
        },
      });
    });
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: "v0.23b: Extra" }),
      ).toBeInTheDocument(),
    );
    const reloaded = document
      .querySelector('[data-roadmap-item="docs/a.md"]')!
      .querySelector("details")!;
    expect(reloaded).toHaveAttribute("open");
  });

  it("color-codes stage roles with tooltips, omits zero blocked counts, and folds done items behind Show done", async () => {
    seedIndex(
      {
        "roadmap.md":
          frontmatter("SKETCH") +
          [
            "",
            "## Milestone 1",
            "",
            "1. [Open Doc](docs/open.md)",
            "2. [Ready Doc](docs/ready.md)",
            "3. [Built Doc](docs/built.md)",
            "4. [Evergreen Ref](docs/evergreen.md)",
            "5. [Done Doc](docs/done.md)",
          ].join("\n"),
        "docs/open.md": frontmatter("DESIGN") + "\n# Open Doc\n",
        "docs/ready.md": frontmatter("DECIDED") + "\n# Ready Doc\n",
        "docs/built.md": frontmatter("BUILT") + "\n# Built Doc\n",
        "docs/evergreen.md": frontmatter("CURRENT") + "\n# Evergreen Ref\n",
        "docs/done.md": frontmatter("GRADUATED") + "\n# Done Doc\n",
      },
      1,
      {
        stages: {
          SKETCH: "open",
          DESIGN: "open",
          DECIDED: "ready",
          BUILT: "built",
          CURRENT: "evergreen",
          GRADUATED: "done",
        },
        roadmaps: ["roadmap.md"],
      },
    );
    renderWork();
    await screen.findByTestId("roadmap-view");

    // Zero counts are omitted from milestone headers.
    expect(screen.queryByText("0 blocked")).not.toBeInTheDocument();
    expect(screen.queryByText("0 open questions")).not.toBeInTheDocument();

    // Done-role item is hidden by default behind Show done (1) and 1 hidden.
    expect(screen.queryByText("Done Doc")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "1 hidden" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/GRADUATED 1/)).not.toBeInTheDocument();

    // Stage badges carry semantic tooltips explaining the role.
    const openRow = document.querySelector(
      '[data-roadmap-item="docs/open.md"]',
    );
    expect(
      openRow?.querySelector('[title="DESIGN — open (needs decisions)"]'),
    ).toBeInTheDocument();
    const readyRow = document.querySelector(
      '[data-roadmap-item="docs/ready.md"]',
    );
    expect(
      readyRow?.querySelector(
        '[title="DECIDED — ready (decided, ready to build)"]',
      ),
    ).toBeInTheDocument();
    const builtRow = document.querySelector(
      '[data-roadmap-item="docs/built.md"]',
    );
    expect(
      builtRow?.querySelector('[title="BUILT — built (awaiting graduation)"]'),
    ).toBeInTheDocument();
    const evergreenRow = document.querySelector(
      '[data-roadmap-item="docs/evergreen.md"]',
    );
    expect(
      evergreenRow?.querySelector(
        '[title="CURRENT — evergreen (living reference, never retires)"]',
      ),
    ).toBeInTheDocument();

    // Filtering reveals matching done items even while Show done is off.
    fireEvent.change(screen.getByLabelText("Filter Overview"), {
      target: { value: "Done Doc" },
    });
    expect(screen.getByText("Done Doc")).toBeInTheDocument();

    // Clear filter and click Show done (1) to reveal done items explicitly.
    fireEvent.change(screen.getByLabelText("Filter Overview"), {
      target: { value: "" },
    });
    expect(screen.queryByText("Done Doc")).not.toBeInTheDocument();

    const showDoneBtn = screen.getByRole("button", { name: "Show done (1)" });
    expect(showDoneBtn).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(showDoneBtn);
    expect(screen.getByText("Done Doc")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Hide done (1)" }),
    ).toHaveAttribute("aria-pressed", "true");
    const doneRow = document.querySelector(
      '[data-roadmap-item="docs/done.md"]',
    );
    expect(
      doneRow?.querySelector(
        '[title="GRADUATED — done (no longer a live proposal)"]',
      ),
    ).toBeInTheDocument();
  });

  it("renders inline non-doc items, folds checked tasks behind Show done, and skips excluded sections", async () => {
    seedIndex(
      {
        "roadmap.md":
          frontmatter("SKETCH") +
          [
            "",
            "## Ordering basis",
            "",
            "1. **Ignore me:** ordering rule bullet.",
            "",
            "## Milestone 1: Active bugs",
            "",
            "- **Timeout pause:** Pause worker timer during live checks.",
            "1. **Pool leak:** Close failed run records.",
            "- [ ] **Open task:** Needs triage.",
            "- [x] **Shipped task:** Already landed.",
            "",
            "## Milestone 2: Mixed",
            "",
            "- [Alpha](docs/a.md) and [Beta](docs/b.md)",
          ].join("\n"),
        "docs/a.md": frontmatter("DECIDED") + "\n# Alpha\n",
        "docs/b.md": frontmatter("SKETCH") + "\n# Beta\n",
      },
      1,
      {
        stages: { SKETCH: "open", DECIDED: "ready" },
        roadmaps: ["roadmap.md"],
      },
    );
    renderWork();
    await screen.findByTestId("roadmap-view");

    // Excluded section with only inline bullets stays omitted.
    expect(
      screen.queryByRole("heading", { name: "Ordering basis" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Ignore me")).not.toBeInTheDocument();

    // Milestone 1 opens by default because it has 3 active inline items (checked task hidden).
    expect(screen.getByText("Timeout pause")).toBeInTheDocument();
    expect(
      screen.getByText("Pause worker timer during live checks."),
    ).toBeInTheDocument();
    expect(screen.getByText("Pool leak")).toBeInTheDocument();
    expect(screen.getByText("Open task")).toBeInTheDocument();
    expect(screen.queryByText("Shipped task")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "1 hidden" }),
    ).toBeInTheDocument();

    // Multi-link doc bullet in Milestone 2 does not duplicate as an inline item.
    expect(
      document.querySelectorAll("[data-roadmap-inline-item]"),
    ).toHaveLength(3);

    // Show done (1) reveals the checked inline task.
    fireEvent.click(screen.getByRole("button", { name: "Show done (1)" }));
    expect(screen.getByText("Shipped task")).toBeInTheDocument();
    expect(
      document.querySelectorAll("[data-roadmap-inline-item]"),
    ).toHaveLength(4);

    // Plain-text filter matches inline items by title or detail.
    fireEvent.click(screen.getByRole("button", { name: "Hide done (1)" }));
    fireEvent.change(screen.getByLabelText("Filter Overview"), {
      target: { value: "Pool leak" },
    });
    expect(screen.getByText("Pool leak")).toBeInTheDocument();
    expect(screen.queryByText("Timeout pause")).not.toBeInTheDocument();
  });

  it("explains each stage chip by its configured role, with saved names as written", async () => {
    seedIndex(
      {
        "roadmap.md":
          frontmatter("Draft-2") +
          [
            "",
            "## Milestone 1",
            "",
            "1. [Mixed](docs/mixed.md)",
            "2. [Shipped](docs/shipped.md)",
            "3. [Wip](docs/wip.md)",
          ].join("\n"),
        "docs/mixed.md": frontmatter("Draft-2") + "\n# Mixed\n",
        "docs/shipped.md": frontmatter("shipped") + "\n# Shipped\n",
        "docs/wip.md": frontmatter("wip") + "\n# Wip\n",
      },
      1,
      {
        stages: { "Draft-2": "open", shipped: "done" },
        roadmaps: ["roadmap.md"],
      },
    );
    renderWork();
    await screen.findByTestId("roadmap-view");
    expect(
      document.querySelector('[title="Draft-2 — open (needs decisions)"]'),
    ).toBeInTheDocument();
    expect(
      document.querySelector('[title="wip — no configured role"]'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show done (1)" }));
    expect(
      document.querySelector(
        '[title="shipped — done (no longer a live proposal)"]',
      ),
    ).toBeInTheDocument();
  });

  it("keeps a bullet with one live link visible behind Show done off", async () => {
    seedIndex(
      {
        "roadmap.md":
          frontmatter("SKETCH") +
          "\n## Milestone\n\n1. [Done](docs/done.md) and [Live](docs/live.md)\n2. [Only](docs/done2.md)\n",
        "docs/done.md": frontmatter("GRADUATED") + "\n# Done\n",
        "docs/live.md": frontmatter("DESIGN") + "\n# Live\n",
        "docs/done2.md": frontmatter("GRADUATED") + "\n# Only\n",
      },
      1,
      {
        stages: { SKETCH: "open", DESIGN: "open", GRADUATED: "done" },
        roadmaps: ["roadmap.md"],
      },
    );
    renderWork();
    await screen.findByTestId("roadmap-view");
    expect(screen.getAllByText("Live").length).toBeGreaterThan(0);
    expect(
      screen.getByRole("button", { name: "1 hidden" }),
    ).toBeInTheDocument();
  });
});

describe("WorkPage explicit choices survive automatic applies", () => {
  const big = (count: number) =>
    Object.fromEntries(
      Array.from({ length: count }, (_, i) => [
        `docs/${String(i).padStart(3, "0")}.md`,
        frontmatter("DESIGN"),
      ]),
    );
  const applyTree = (
    tree: Record<string, string>,
    version: number,
    config: Partial<PlanningConfig>,
  ) =>
    act(() => {
      usePlanningStore.setState({
        byRepo: {
          "": {
            status: "ready",
            index: indexOf(tree, config),
            version,
            rescanning: false,
            hashes: {},
          },
        },
      });
    });
  const cardDetails = (path: string): HTMLDetailsElement =>
    document.querySelector(
      `[data-work-document="${path}"] details`,
    ) as HTMLDetailsElement;

  it("keeps an open card's Full details open when its document moves stages", async () => {
    const cfg = { stages: { DESIGN: "open", DECIDED: "ready" } } as const;
    seedIndex({ "docs/a.md": frontmatter("DESIGN") + "\n# Alpha\n" }, 1, cfg);
    renderWork();
    await screen.findByRole("heading", { name: "Work overview" });
    fireEvent.click(detailsSummary("docs/a.md"));
    await waitFor(() => expect(cardDetails("docs/a.md").open).toBe(true));

    applyTree({ "docs/a.md": frontmatter("DECIDED") + "\n# Alpha\n" }, 2, cfg);
    await waitFor(() =>
      expect(
        document.querySelector('[data-work-document="docs/a.md"]')?.textContent,
      ).toContain("DECIDED"),
    );
    expect(cardDetails("docs/a.md").open).toBe(true);
  });

  it("keeps an explicit stage choice across the summary-first threshold and back", async () => {
    const cfg = { stages: { DESIGN: "open", OLD: "done" } } as const;
    seedIndex(big(SUMMARY_FIRST_THRESHOLD + 1), 1, cfg);
    renderWork();
    await screen.findByRole("heading", { name: "Work overview" });
    fireEvent.click(
      screen.getByRole("button", { name: "Expand DESIGN stage" }),
    );
    expect(document.querySelectorAll("[data-work-document]")).toHaveLength(41);

    applyTree(big(SUMMARY_FIRST_THRESHOLD - 1), 2, cfg);
    await screen.findByRole("button", { name: "Collapse DESIGN stage" });
    fireEvent.click(
      screen.getByRole("button", { name: "Collapse DESIGN stage" }),
    );
    expect(document.querySelectorAll("[data-work-document]")).toHaveLength(0);

    applyTree(big(SUMMARY_FIRST_THRESHOLD + 1), 3, cfg);
    await screen.findByRole("button", { name: "Expand DESIGN stage" });
    expect(document.querySelectorAll("[data-work-document]")).toHaveLength(0);
  });

  it("keeps the latest explicit section choice when its default flips open and closed", async () => {
    const cfg = { stages: { DESIGN: "open", SHIPPED: "done" } } as const;
    const tree = (alpha: string) => ({
      "roadmap.md":
        frontmatter("DESIGN") + "## v0.23\n\n1. [Alpha](docs/a.md)\n",
      "docs/a.md": frontmatter(alpha) + "\n# Alpha\n",
    });
    seedIndex(tree("SHIPPED"), 1, cfg);
    renderWork();
    await screen.findByTestId("roadmap-view");
    const section = () => screen.getByRole("button", { name: /v0\.23/ });
    expect(section()).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(section());
    expect(section()).toHaveAttribute("aria-expanded", "true");

    applyTree(tree("DESIGN"), 2, cfg);
    await waitFor(() =>
      expect(section()).toHaveAttribute("aria-expanded", "true"),
    );
    fireEvent.click(section());
    expect(section()).toHaveAttribute("aria-expanded", "false");

    applyTree(tree("SHIPPED"), 3, cfg);
    await waitFor(() =>
      expect(section()).toHaveAttribute("aria-expanded", "false"),
    );
  });
});

describe("WorkPage overview layout and filter totals", () => {
  const cfg = { stages: { DESIGN: "open", DECIDED: "ready" } } as const;
  const longDetail = `${"word ".repeat(100).trim()} endtail`;
  const roadmapWithBullets = [
    frontmatter("SKETCH"),
    "## Next",
    "",
    "1. [Live](docs/live.md)",
    "",
    "- **Zebra migration** — move the store",
    "- [x] **Zebra cleanup** — done already",
    "",
    `- **Long bullet** — ${longDetail}`,
  ].join("\n");

  it("counts linked documents and roadmap bullets in the filter totals", async () => {
    seedIndex(
      {
        "roadmap.md": roadmapWithBullets,
        "docs/live.md": frontmatter("DESIGN") + "\n# Live\n",
      },
      1,
      cfg,
    );
    renderWork();
    await screen.findByTestId("roadmap-view");
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "zebra" },
    });
    expect(screen.getByTestId("work-counts")).toHaveTextContent(
      "2 matching (0 documents, 2 roadmap bullets) · 2 documents",
    );
    expect(screen.queryByText(/No documents/)).toBeNull();
    expect(screen.getByText("Zebra migration")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/hidden rows/);

    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "live" },
    });
    expect(screen.getByTestId("work-counts")).toHaveTextContent(
      "1 matching · 2 documents",
    );

    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "nothing-here" },
    });
    expect(
      screen.getByText("No documents or roadmap bullets match “nothing-here”."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Clear filter" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "By stage" }));
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "zebra" },
    });
    expect(screen.getByTestId("work-counts")).toHaveTextContent(
      "0 matching · 2 documents",
    );
    expect(screen.getByText("No documents match “zebra”.")).toBeInTheDocument();
  });

  it("announces hidden-row search for nonempty filters in both views", async () => {
    seedIndex(
      {
        "roadmap.md": roadmapWithBullets,
        "docs/live.md": frontmatter("DESIGN") + "\n# Live\n",
      },
      1,
      cfg,
    );
    renderWork();
    await screen.findByTestId("roadmap-view");
    const hiddenStatus = () =>
      screen
        .queryAllByRole("status")
        .filter((el) => /hidden rows/.test(el.textContent ?? ""));

    expect(hiddenStatus()).toHaveLength(0);
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "zebra" },
    });
    expect(hiddenStatus()).toHaveLength(1);
    expect(hiddenStatus()[0]).toHaveTextContent(
      /done items and checked bullets/,
    );

    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "   " },
    });
    expect(hiddenStatus()).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "By stage" }));
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "live" },
    });
    expect(screen.getByTestId("work-counts")).toHaveTextContent(
      "1 matching · 2 documents",
    );
    expect(hiddenStatus()).toHaveLength(1);
    expect(hiddenStatus()[0]).toHaveTextContent(
      /collapsed stages and terminal\/reference/,
    );

    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "zebra" },
    });
    expect(screen.getByText("No documents match “zebra”.")).toBeInTheDocument();
    expect(hiddenStatus()).toHaveLength(1);
    expect(
      screen
        .queryAllByRole("status")
        .some((el) => el.textContent?.includes("No documents match")),
    ).toBe(true);

    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "" },
    });
    expect(hiddenStatus()).toHaveLength(0);
  });

  it("clamps long inline bullets with a keyboard-reachable Show more and a source link", async () => {
    seedIndex(
      {
        "roadmap.md": roadmapWithBullets,
        "docs/live.md": frontmatter("DESIGN") + "\n# Live\n",
      },
      1,
      cfg,
    );
    renderWork();
    await screen.findByTestId("roadmap-view");
    const lines = roadmapWithBullets.split("\n");
    const line = lines.findIndex((l) => l.startsWith("- **Long bullet**")) + 1;
    const item = document.querySelector(
      `[data-roadmap-inline-item="${line}"]`,
    ) as HTMLElement;
    expect(item).toBeInTheDocument();
    expect(item).not.toHaveTextContent("endtail");
    const button = within(item).getByRole("button", { name: "Show more" });
    expect(button.tagName).toBe("BUTTON");
    expect(button).toHaveAttribute("type", "button");
    expect(button).toHaveAttribute("aria-expanded", "false");
    button.focus();
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(item).toHaveTextContent("endtail");
    const less = within(item).getByRole("button", { name: "Show less" });
    expect(less).toHaveAttribute("aria-expanded", "true");
    expect(less).toBe(button);
    fireEvent.click(less);
    expect(item).not.toHaveTextContent("endtail");
    expect(
      within(item).getByRole("button", { name: "Show more" }),
    ).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(within(item).getByRole("button", { name: "Show more" }));
    expect(
      within(item).getByRole("link", { name: "Open in roadmap source" }),
    ).toHaveAttribute(
      "href",
      expect.stringMatching(new RegExp(`roadmap\\.md#L${line}$`)),
    );
    const shortLine =
      lines.indexOf("- **Zebra migration** — move the store") + 1;
    const short = document.querySelector(
      `[data-roadmap-inline-item="${shortLine}"]`,
    ) as HTMLElement;
    expect(within(short).queryByRole("button")).toBeNull();
    expect(within(short).queryByRole("link")).toBeNull();
  });
});

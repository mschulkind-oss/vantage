import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import axios from "axios";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "./AppShell";
import { useDegradedStore } from "../stores/useDegradedStore";
import { useGitStore } from "../stores/useGitStore";
import { useRepoStore } from "../stores/useRepoStore";
import { useStarredStore } from "../stores/useStarredStore";

vi.mock("axios");
const mockedAxios = vi.mocked(axios, true);

const originalRepoActions = useRepoStore.getState();
const originalGitActions = useGitStore.getState();
const originalDegradedLoad = useDegradedStore.getState().load;
const originalStarredLoad = useStarredStore.getState().loadStarred;

describe("AppShell sidebar inert state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    window.__VANTAGE_STATIC__ = false;
    mockedAxios.get.mockResolvedValue({ data: { default: "", themes: [] } });
    useRepoStore.setState({
      reposLoaded: true,
      isMultiRepo: false,
      currentRepo: null,
      repos: [],
      loadRepos: vi.fn(async () => {}),
      refreshRepos: vi.fn(async () => {}),
      refreshTree: vi.fn(async () => {}),
      refreshExpandedTree: vi.fn(async () => {}),
    });
    useGitStore.setState({
      fetchRecentFiles: vi.fn(async () => {}),
    });
    useDegradedStore.setState({ load: vi.fn(async () => {}) });
    useStarredStore.setState({ loadStarred: vi.fn(async () => {}) });
  });

  afterEach(() => {
    cleanup();
    useRepoStore.setState(originalRepoActions);
    useGitStore.setState(originalGitActions);
    useDegradedStore.setState({ load: originalDegradedLoad });
    useStarredStore.setState({ loadStarred: originalStarredLoad });
    vi.unstubAllGlobals();
  });

  it("marks the collapsed desktop sidebar inert and removes inert when expanded", () => {
    vi.stubGlobal("innerWidth", 1024);
    localStorage.setItem("vantage:sidebarCollapsed", "true");

    render(
      <MemoryRouter initialEntries={["/docs/a.md"]}>
        <AppShell>
          <div>content</div>
        </AppShell>
      </MemoryRouter>,
    );

    const sidebar = screen.getByTestId("sidebar");
    expect(sidebar).toHaveAttribute("inert");

    act(() => {
      fireEvent.keyDown(document, { key: "b" });
    });

    expect(sidebar).not.toHaveAttribute("inert");
  });

  it("marks the closed mobile sidebar inert", () => {
    vi.stubGlobal("innerWidth", 375);

    render(
      <MemoryRouter initialEntries={["/docs/a.md"]}>
        <AppShell>
          <div>content</div>
        </AppShell>
      </MemoryRouter>,
    );

    expect(screen.getByTestId("sidebar")).toHaveAttribute("inert");
  });

  it("labels the GitHub icon link and cleans up sidebar resize body styles on unmount", () => {
    vi.stubGlobal("innerWidth", 1200);

    const { unmount } = render(
      <MemoryRouter initialEntries={["/docs/a.md"]}>
        <AppShell>
          <div>content</div>
        </AppShell>
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("link", { name: "View on GitHub" }),
    ).toBeInTheDocument();

    const handle = screen.getByTestId("sidebar-resize-handle");
    fireEvent.pointerDown(handle, { clientX: 250 });
    expect(document.body.style.cursor).toBe("col-resize");
    expect(document.body.style.userSelect).toBe("none");

    unmount();
    expect(document.body.style.cursor).toBe("");
    expect(document.body.style.userSelect).toBe("");
  });
});

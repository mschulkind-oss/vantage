import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { RecentsModal } from "./RecentsModal";
import { BrowserRouter, MemoryRouter, useLocation } from "react-router-dom";
import axios from "axios";
import { useAllRecentsStore } from "../stores/useAllRecentsStore";
import { useRepoStore } from "../stores/useRepoStore";

// Mock stores
const mockUseGitStore = vi.fn();
vi.mock("../stores/useGitStore", () => ({
  useGitStore: (...args: unknown[]) => mockUseGitStore(...args),
  getRecentParams: (limit: number) => `limit=${limit}`,
}));

// The all-projects store is the real one; only the network under it is fake.
vi.mock("axios");
const mockedAxios = vi.mocked(axios, true);

vi.mock("../stores/useRepoStore", () => ({
  useRepoStore: vi.fn(() => ({
    isMultiRepo: false,
    currentRepo: null,
  })),
}));

const defaultStoreState = {
  recentFiles: [
    {
      path: "test.md",
      date: new Date().toISOString(),
      message: "Test commit",
      author_name: "Test Author",
      hexsha: "abc123",
      untracked: false,
    },
  ],
  isRecentLoading: false,
  recentFilesError: null,
  fetchRecentFiles: vi.fn(),
};

describe("RecentsModal", () => {
  const mockOnClose = vi.fn();

  beforeEach(() => {
    mockOnClose.mockClear();
    mockUseGitStore.mockReturnValue(defaultStoreState);
  });

  it("renders when open", () => {
    render(
      <BrowserRouter>
        <RecentsModal isOpen={true} onClose={mockOnClose} />
      </BrowserRouter>,
    );

    expect(screen.getByText("Recently Changed")).toBeInTheDocument();
    expect(screen.getByText("test.md")).toBeInTheDocument();
  });

  it("does not render when closed", () => {
    render(
      <BrowserRouter>
        <RecentsModal isOpen={false} onClose={mockOnClose} />
      </BrowserRouter>,
    );

    expect(screen.queryByText("Recently Changed")).not.toBeInTheDocument();
  });

  it("calls onClose when clicking backdrop", () => {
    render(
      <BrowserRouter>
        <RecentsModal isOpen={true} onClose={mockOnClose} />
      </BrowserRouter>,
    );

    const backdrop =
      screen.getByText("Recently Changed").parentElement?.parentElement
        ?.previousElementSibling;
    if (backdrop) {
      fireEvent.click(backdrop);
      expect(mockOnClose).toHaveBeenCalled();
    }
  });

  it("calls onClose when pressing Escape", async () => {
    render(
      <BrowserRouter>
        <RecentsModal isOpen={true} onClose={mockOnClose} />
      </BrowserRouter>,
    );

    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => {
      expect(mockOnClose).toHaveBeenCalled();
    });
  });

  it("calls onClose when clicking close button", () => {
    render(
      <BrowserRouter>
        <RecentsModal isOpen={true} onClose={mockOnClose} />
      </BrowserRouter>,
    );

    const closeButton = screen.getByLabelText("Close");
    fireEvent.click(closeButton);

    expect(mockOnClose).toHaveBeenCalled();
  });

  it("calls onClose when clicking a file link", () => {
    render(
      <BrowserRouter>
        <RecentsModal isOpen={true} onClose={mockOnClose} />
      </BrowserRouter>,
    );

    const fileLink = screen.getByText("test.md");
    fireEvent.click(fileLink);

    expect(mockOnClose).toHaveBeenCalled();
  });

  it("shows full commit message without truncation", () => {
    mockUseGitStore.mockReturnValue({
      ...defaultStoreState,
      recentFiles: [
        {
          path: "docs/design/technical_spec.md",
          date: new Date().toISOString(),
          message:
            "Fix TypeScript error: use onBeforeNavigate instead of onClick for better navigation handling in sidebar components",
          author_name: "Matt Schulkind",
          hexsha: "abc123def456",
          untracked: false,
        },
      ],
    });

    render(
      <BrowserRouter>
        <RecentsModal isOpen={true} onClose={mockOnClose} />
      </BrowserRouter>,
    );

    // Full message should be visible (not truncated)
    expect(
      screen.getByText(
        "Fix TypeScript error: use onBeforeNavigate instead of onClick for better navigation handling in sidebar components",
      ),
    ).toBeInTheDocument();
  });

  it("always shows parent directory path", () => {
    mockUseGitStore.mockReturnValue({
      ...defaultStoreState,
      recentFiles: [
        {
          path: "docs/design/technical_spec.md",
          date: new Date().toISOString(),
          message: "update",
          author_name: "Author",
          hexsha: "abc123",
          untracked: false,
        },
      ],
    });

    render(
      <BrowserRouter>
        <RecentsModal isOpen={true} onClose={mockOnClose} />
      </BrowserRouter>,
    );

    expect(screen.getByText("docs/design")).toBeInTheDocument();
  });

  it("shows author name for tracked files", () => {
    render(
      <BrowserRouter>
        <RecentsModal isOpen={true} onClose={mockOnClose} />
      </BrowserRouter>,
    );

    expect(screen.getByText("Test Author")).toBeInTheDocument();
  });

  it("shows Untracked badge for untracked files", () => {
    mockUseGitStore.mockReturnValue({
      ...defaultStoreState,
      recentFiles: [
        {
          path: "new-file.md",
          date: new Date().toISOString(),
          message: "",
          author_name: "",
          hexsha: "",
          untracked: true,
        },
      ],
    });

    render(
      <BrowserRouter>
        <RecentsModal isOpen={true} onClose={mockOnClose} />
      </BrowserRouter>,
    );

    expect(screen.getByText("Untracked")).toBeInTheDocument();
  });

  describe("keyboard navigation", () => {
    const threeFiles = ["a.md", "docs/b.md", "c.md"].map((path) => ({
      path,
      date: new Date().toISOString(),
      message: "m",
      author_name: "A",
      hexsha: "abc123",
      untracked: false,
    }));

    let location = "";
    const LocationProbe = () => {
      location = useLocation().pathname;
      return null;
    };

    const renderAt = () =>
      render(
        <MemoryRouter initialEntries={["/start"]}>
          <RecentsModal isOpen={true} onClose={mockOnClose} />
          <LocationProbe />
        </MemoryRouter>,
      );

    const selectedRow = () =>
      document.querySelector("[data-recent-item][data-selected]");

    // Keys reach the modal the way they do in a browser: dispatched at the
    // focused element (the body), so they pass `document` on the way down.
    const press = (key: string, init: KeyboardEventInit = {}) =>
      fireEvent.keyDown(document.body, { key, ...init });

    beforeEach(() => {
      mockUseGitStore.mockReturnValue({
        ...defaultStoreState,
        recentFiles: threeFiles,
      });
    });

    it("highlights the first row on open", () => {
      renderAt();
      expect(selectedRow()).toHaveAttribute("href", "/a.md");
    });

    it("moves the highlight with the arrow keys, clamped at both ends", () => {
      renderAt();
      press("ArrowDown");
      expect(selectedRow()).toHaveAttribute("href", "/docs/b.md");
      press("ArrowDown");
      press("ArrowDown");
      expect(selectedRow()).toHaveAttribute("href", "/c.md");
      press("ArrowUp");
      press("ArrowUp");
      press("ArrowUp");
      expect(selectedRow()).toHaveAttribute("href", "/a.md");
    });

    it("moves the highlight with j and k, clamped at both ends", () => {
      renderAt();
      press("j");
      expect(selectedRow()).toHaveAttribute("href", "/docs/b.md");
      press("j");
      press("j");
      expect(selectedRow()).toHaveAttribute("href", "/c.md");
      press("k");
      press("k");
      press("k");
      expect(selectedRow()).toHaveAttribute("href", "/a.md");
    });

    // Ctrl+J, Ctrl+K and the like belong to the browser, not the list.
    it.each([
      ["Ctrl", { ctrlKey: true }],
      ["Cmd", { metaKey: true }],
      ["Alt", { altKey: true }],
    ])("leaves %s+j alone", (_, mods) => {
      renderAt();
      press("j", mods);
      expect(selectedRow()).toHaveAttribute("href", "/a.md");
    });

    it("moves the highlight to the hovered row", () => {
      renderAt();
      fireEvent.mouseEnter(screen.getByText("c.md").closest("a")!);
      expect(selectedRow()).toHaveAttribute("href", "/c.md");
    });

    it("navigates to the highlighted file on Enter and closes", () => {
      renderAt();
      press("ArrowDown");
      press("Enter");
      expect(location).toBe("/docs/b.md");
      expect(mockOnClose).toHaveBeenCalled();
    });

    it.each([
      ["Alt", { altKey: true }],
      ["Ctrl", { ctrlKey: true }],
      ["Cmd", { metaKey: true }],
    ])("opens the highlighted file in a new tab on %s+Enter", (_, mods) => {
      const open = vi.spyOn(window, "open").mockImplementation(() => null);
      renderAt();
      press("ArrowDown");
      press("Enter", mods);
      expect(open).toHaveBeenCalledWith("/docs/b.md", "_blank", "noopener");
      expect(location).toBe("/start");
      expect(mockOnClose).toHaveBeenCalled();
      open.mockRestore();
    });

    // The global shortcut handler listens on `document` as well; a key the
    // modal owns must not also scroll the page or open another dialog.
    it("keeps its keys from reaching document listeners", () => {
      const outside = vi.fn();
      document.addEventListener("keydown", outside);
      renderAt();
      press("j");
      press("ArrowDown");
      press("Escape");
      document.removeEventListener("keydown", outside);
      expect(outside).not.toHaveBeenCalled();
    });

    it("clamps the highlight when a refresh shortens the list", () => {
      const { rerender } = renderAt();
      press("ArrowDown");
      press("ArrowDown");
      expect(selectedRow()).toHaveAttribute("href", "/c.md");

      mockUseGitStore.mockReturnValue({
        ...defaultStoreState,
        recentFiles: threeFiles.slice(0, 1),
      });
      rerender(
        <MemoryRouter initialEntries={["/start"]}>
          <RecentsModal isOpen={true} onClose={mockOnClose} />
          <LocationProbe />
        </MemoryRouter>,
      );
      expect(selectedRow()).toHaveAttribute("href", "/a.md");
      press("Enter");
      expect(location).toBe("/a.md");
    });
  });

  describe("all-projects scope", () => {
    const allFiles = [
      {
        repo: "notes",
        path: "docs/plan.md",
        date: new Date().toISOString(),
        message: "Plan the thing",
        author_name: "Ann",
        hexsha: "1234567890",
        untracked: false,
      },
      {
        repo: "code",
        path: "README.md",
        date: new Date().toISOString(),
        message: "",
        author_name: "",
        hexsha: "",
        untracked: true,
      },
    ];

    let location = "";
    const LocationProbe = () => {
      location = useLocation().pathname;
      return null;
    };

    const renderAll = (isOpen = true) =>
      render(
        <MemoryRouter initialEntries={["/start"]}>
          <RecentsModal isOpen={isOpen} onClose={mockOnClose} scope="all" />
          <LocationProbe />
        </MemoryRouter>,
      );

    beforeEach(() => {
      useAllRecentsStore.setState({
        active: false,
        files: [],
        loading: false,
        error: false,
      });
      defaultStoreState.fetchRecentFiles.mockClear();
      mockedAxios.get.mockReset();
      mockedAxios.get.mockResolvedValue({ data: allFiles });
    });

    it("fetches every project's recents when it opens", async () => {
      renderAll();
      await screen.findByText("plan.md");
      expect(mockedAxios.get).toHaveBeenCalledWith("/api/recent/all?limit=50");
      expect(useAllRecentsStore.getState().active).toBe(true);
      // Not the per-project list.
      expect(defaultStoreState.fetchRecentFiles).not.toHaveBeenCalledWith(true);
    });

    it("stops being refreshed once it closes", async () => {
      const { unmount } = renderAll();
      await screen.findByText("plan.md");
      unmount();
      expect(useAllRecentsStore.getState().active).toBe(false);
    });

    it("links each row to its own project, with the project shown", async () => {
      renderAll();
      const plan = (await screen.findByText("plan.md")).closest("a");
      expect(plan).toHaveAttribute("href", "/notes/docs/plan.md");
      expect(screen.getByText("README.md").closest("a")).toHaveAttribute(
        "href",
        "/code/README.md",
      );
      const projects = [
        ...document.querySelectorAll("[data-recent-project]"),
      ].map((el) => el.textContent);
      expect(projects).toEqual(["notes", "code"]);
      expect(screen.getByText("docs")).toBeInTheDocument();
      expect(screen.getByText("All projects")).toBeInTheDocument();
    });

    it("keeps the same metadata columns as the per-project scope", async () => {
      renderAll();
      await screen.findByText("plan.md");
      expect(screen.getByText("Plan the thing")).toBeInTheDocument();
      expect(screen.getByText("Ann")).toBeInTheDocument();
      expect(screen.getByText("1234567")).toBeInTheDocument();
      expect(screen.getByText("Untracked")).toBeInTheDocument();
    });

    it("navigates to the project's file on Enter", async () => {
      renderAll();
      await screen.findByText("plan.md");
      fireEvent.keyDown(document.body, { key: "ArrowDown" });
      fireEvent.keyDown(document.body, { key: "Enter" });
      expect(location).toBe("/code/README.md");
      expect(mockOnClose).toHaveBeenCalled();
    });

    it("opens the project's file in a new tab on Alt+Enter", async () => {
      const open = vi.spyOn(window, "open").mockImplementation(() => null);
      renderAll();
      await screen.findByText("plan.md");
      fireEvent.keyDown(document.body, { key: "Enter", altKey: true });
      expect(open).toHaveBeenCalledWith(
        "/notes/docs/plan.md",
        "_blank",
        "noopener",
      );
      open.mockRestore();
    });

    // On the project list no project is chosen, so `r` has no project to
    // list; it lists every project's rather than nothing.
    it("lists every project's on the project list, where r has no project", async () => {
      vi.mocked(useRepoStore).mockReturnValue({
        isMultiRepo: true,
        currentRepo: null,
      });
      try {
        render(
          <MemoryRouter initialEntries={["/"]}>
            <RecentsModal isOpen={true} onClose={mockOnClose} scope="project" />
          </MemoryRouter>,
        );
        await screen.findByText("plan.md");
        expect(mockedAxios.get).toHaveBeenCalledWith(
          "/api/recent/all?limit=50",
        );
        expect(screen.getByText("All projects")).toBeInTheDocument();
        expect(defaultStoreState.fetchRecentFiles).not.toHaveBeenCalled();
      } finally {
        vi.mocked(useRepoStore).mockReturnValue({
          isMultiRepo: false,
          currentRepo: null,
        });
      }
    });

    // Single-repo mode answers /recent/all with repo "", which is the root.
    it("links a single-repo row to the root, with no project shown", async () => {
      mockedAxios.get.mockResolvedValue({
        data: [{ ...allFiles[0], repo: "" }],
      });
      renderAll();
      const plan = (await screen.findByText("plan.md")).closest("a");
      expect(plan).toHaveAttribute("href", "/docs/plan.md");
      expect(document.querySelector("[data-recent-project]")).toBeNull();
    });
  });

  describe("button Enter activation and listener stability", () => {
    it("does not hijack Enter or stopPropagation when Close button is focused", () => {
      let location = "";
      const LocationProbe = () => {
        location = useLocation().pathname;
        return null;
      };
      render(
        <MemoryRouter initialEntries={["/start"]}>
          <RecentsModal isOpen={true} onClose={mockOnClose} />
          <LocationProbe />
        </MemoryRouter>,
      );

      const closeButton = screen.getByLabelText("Close");
      closeButton.focus();

      const ev = new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      });
      const notPrevented = closeButton.dispatchEvent(ev);
      expect(notPrevented).toBe(true);
      expect(location).toBe("/start");
    });

    it("does not hijack Enter when Retry button is focused", () => {
      const retrySpy = vi.fn();
      mockUseGitStore.mockReturnValue({
        ...defaultStoreState,
        recentFilesError: "boom",
        fetchRecentFiles: retrySpy,
      });
      let location = "";
      const LocationProbe = () => {
        location = useLocation().pathname;
        return null;
      };
      render(
        <MemoryRouter initialEntries={["/start"]}>
          <RecentsModal isOpen={true} onClose={mockOnClose} />
          <LocationProbe />
        </MemoryRouter>,
      );

      const retryButton = screen.getByRole("button", { name: /Retry/ });
      retryButton.focus();

      const ev = new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      });
      const notPrevented = retryButton.dispatchEvent(ev);
      expect(notPrevented).toBe(true);
      expect(location).toBe("/start");
    });

    it("does not re-register document keydown listener on unrelated re-renders", () => {
      const addSpy = vi.spyOn(document, "addEventListener");
      const removeSpy = vi.spyOn(document, "removeEventListener");

      const { rerender } = render(
        <BrowserRouter>
          <RecentsModal isOpen={true} onClose={mockOnClose} />
        </BrowserRouter>,
      );
      const addsAfterMount = addSpy.mock.calls.filter(
        ([type]) => type === "keydown",
      ).length;
      const removesAfterMount = removeSpy.mock.calls.filter(
        ([type]) => type === "keydown",
      ).length;

      rerender(
        <BrowserRouter>
          <RecentsModal isOpen={true} onClose={mockOnClose} />
        </BrowserRouter>,
      );
      const addsAfterRerender = addSpy.mock.calls.filter(
        ([type]) => type === "keydown",
      ).length;
      const removesAfterRerender = removeSpy.mock.calls.filter(
        ([type]) => type === "keydown",
      ).length;

      expect(addsAfterRerender).toBe(addsAfterMount);
      expect(removesAfterRerender).toBe(removesAfterMount);
      addSpy.mockRestore();
      removeSpy.mockRestore();
    });

    it("renders safely when file.date is invalid", () => {
      mockUseGitStore.mockReturnValue({
        ...defaultStoreState,
        recentFiles: [
          {
            path: "bad-date.md",
            date: "not-a-valid-date",
            message: "commit",
            author_name: "Test",
            hexsha: "abc123",
          },
        ],
      });
      render(
        <MemoryRouter initialEntries={["/start"]}>
          <RecentsModal isOpen={true} onClose={mockOnClose} />
        </MemoryRouter>,
      );
      expect(screen.getByText("bad-date.md")).toBeInTheDocument();
      expect(screen.getByText("—")).toBeInTheDocument();
    });
  });
});

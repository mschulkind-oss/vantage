import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { HistoryPage } from "./HistoryPage";
import { useRepoStore } from "../stores/useRepoStore";
import { useGitStore } from "../stores/useGitStore";
import { MemoryRouter } from "react-router-dom";

vi.mock("../stores/useRepoStore");
vi.mock("../stores/useGitStore");

const mockUseParams = vi.fn();

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return {
    ...actual,
    useParams: () => mockUseParams(),
  };
});

describe("HistoryPage", () => {
  const mockLoadRepos = vi.fn();
  const mockSetCurrentRepo = vi.fn();
  const mockFetchHistory = vi.fn();
  const mockFetchDiff = vi.fn();
  const mockCloseDiff = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();

    (useRepoStore as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      isMultiRepo: false,
      currentRepo: null,
      repos: [],
      reposLoaded: true,
      loadRepos: mockLoadRepos,
      setCurrentRepo: mockSetCurrentRepo,
    });

    (useGitStore as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      history: [],
      fetchHistory: mockFetchHistory,
      isLoading: false,
      fetchDiff: mockFetchDiff,
      showDiff: false,
      diff: null,
      isDiffLoading: false,
      closeDiff: mockCloseDiff,
    });

    mockUseParams.mockReturnValue({ "*": "docs/README.md" });
  });

  const renderPage = () =>
    render(
      <MemoryRouter>
        <HistoryPage />
      </MemoryRouter>,
    );

  it("guards invalid timestamps without throwing", () => {
    (useGitStore as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      history: [
        {
          hexsha: "abc12345deadbeef",
          author_name: "Alice",
          date: "not-a-valid-date",
          message: "Bad timestamp commit",
        },
      ],
      fetchHistory: mockFetchHistory,
      isLoading: false,
      fetchDiff: mockFetchDiff,
      showDiff: false,
      diff: null,
      isDiffLoading: false,
      closeDiff: mockCloseDiff,
    });

    renderPage();
    expect(screen.getByText("Bad timestamp commit")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("gates fetchHistory on reposLoaded and matching currentRepo in multi-repo mode", () => {
    mockUseParams.mockReturnValue({ "*": "beta/docs/a.md" });
    (useRepoStore as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      isMultiRepo: true,
      currentRepo: "alpha",
      repos: [{ name: "alpha" }, { name: "beta" }],
      reposLoaded: true,
      loadRepos: mockLoadRepos,
      setCurrentRepo: mockSetCurrentRepo,
    });

    renderPage();
    expect(mockSetCurrentRepo).toHaveBeenCalledWith("beta");
    expect(mockFetchHistory).not.toHaveBeenCalled();
  });

  it("shows Repository not found when repo does not exist in multi-repo mode", () => {
    mockUseParams.mockReturnValue({ "*": "missing/docs/a.md" });
    (useRepoStore as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      isMultiRepo: true,
      currentRepo: "alpha",
      repos: [{ name: "alpha" }],
      reposLoaded: true,
      loadRepos: mockLoadRepos,
      setCurrentRepo: mockSetCurrentRepo,
    });

    renderPage();
    expect(
      screen.getByText("Repository not found: missing"),
    ).toBeInTheDocument();
    expect(mockFetchHistory).not.toHaveBeenCalled();
  });

  it("calls closeDiff on unmount", () => {
    const { unmount } = renderPage();
    expect(mockCloseDiff).not.toHaveBeenCalled();
    unmount();
    expect(mockCloseDiff).toHaveBeenCalledTimes(1);
  });

  it("renders non-last breadcrumbs as links and encodes path segments", () => {
    mockUseParams.mockReturnValue({ "*": "dir #1/sub?2/file#3.md" });
    renderPage();

    const dirLink = screen.getByRole("link", { name: "dir #1" });
    expect(dirLink).toHaveAttribute("href", "/dir%20%231");

    const subLink = screen.getByRole("link", { name: "sub?2" });
    expect(subLink).toHaveAttribute("href", "/dir%20%231/sub%3F2");

    const backLink = screen.getByTitle("Back to file");
    expect(backLink).toHaveAttribute("href", "/dir%20%231/sub%3F2/file%233.md");
  });
});

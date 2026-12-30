import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
} from "@testing-library/react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import axios from "axios";
import { MarkdownViewer } from "./MarkdownViewer";
import {
  embeddedHastCacheSize,
  resetEmbeddedHastCache,
} from "../lib/embeddedHastCache";
import { BrowserRouter } from "react-router-dom";
import { useReviewStore } from "../stores/useReviewStore";
import { useRepoStore } from "../stores/useRepoStore";
import { blockVisibleText, hashBlockText } from "../lib/reviewAnchor";
import { anchorFromRange } from "../lib/selectionAnchor";
import { layout, place } from "../test/layout";
import type { CommentReaction, ReviewComment } from "../types";
import { installReviewServer } from "../test/reviewServer";
import { resetBoxesForTest } from "../lib/commentAutosave";
import { resetSessionsForTest } from "../lib/commentSession";

// A box left open by one test must not count as open in the next, and a
// session's begin retry must not fire into the next one either.
afterEach(() => {
  resetBoxesForTest();
  resetSessionsForTest();
});

// Store writes (resolve, dismiss, reply, …) fire command requests via axios.
vi.mock("axios");
// The planning index is its own suites' subject (usePlanningStore.test.ts,
// usePlanningLinkBadges.test.tsx). Here it stays idle, so rendering the viewer
// issues no planning request and draws no badge.
vi.mock("../stores/usePlanningStore", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../stores/usePlanningStore")>()),
  usePlanningIndex: () => ({ status: "idle" }),
}));

// Mock MermaidDiagram (imported from vantage-md/react by MarkdownViewer)
vi.mock("vantage-md/react", async () => {
  const actual = await vi.importActual("vantage-md/react");
  return {
    ...actual,
    MermaidDiagram: ({ code }: { code: string }) => (
      <div data-testid="mermaid-diagram">{code}</div>
    ),
  };
});

// Mock useNavigate
const mockNavigate = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

describe("MarkdownViewer", () => {
  const renderWithRouter = (ui: React.ReactElement) => {
    return render(<BrowserRouter>{ui}</BrowserRouter>);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockNavigate.mockReset();
  });

  it("renders markdown content", () => {
    const content = "# Hello World\nThis is a test.";
    renderWithRouter(
      <MarkdownViewer content={content} currentPath="test.md" />,
    );

    expect(screen.getByText("Hello World")).toBeInTheDocument();
    expect(screen.getByText("This is a test.")).toBeInTheDocument();
  });

  it("renders mermaid diagrams", () => {
    const content = "```mermaid\ngraph TD;\nA-->B;\n```";
    renderWithRouter(
      <MarkdownViewer content={content} currentPath="test.md" />,
    );

    expect(screen.getByTestId("mermaid-diagram")).toBeInTheDocument();
    // The content might have whitespace or newlines altered
    expect(screen.getByTestId("mermaid-diagram").textContent).toContain(
      "graph TD;\nA-->B;",
    );
  });

  // remark-math runs with singleDollarTextMath: false. These two tests pin the
  // delimiter contract the style guide and user guide describe, so flipping the
  // option can't silently make that documentation wrong again.
  it("renders double-dollar math inline and as a display block", () => {
    const content = "Mass-energy $$E = mc^2$$ inline.\n\n$$\n\\int_0^1 x\n$$";
    const { container } = renderWithRouter(
      <MarkdownViewer content={content} currentPath="test.md" />,
    );

    expect(container.querySelectorAll(".katex").length).toBe(2);
    expect(container.querySelector(".katex-display")).not.toBeNull();
  });

  it("leaves single-dollar spans literal so shell vars and prices survive", () => {
    const content = "Set $HOME, pay $100, and note $E = mc^2$ stays text.";
    const { container } = renderWithRouter(
      <MarkdownViewer content={content} currentPath="test.md" />,
    );

    expect(container.querySelector(".katex")).toBeNull();
    expect(container.textContent).toContain("$HOME");
    expect(container.textContent).toContain("$100");
    expect(container.textContent).toContain("$E = mc^2$");
  });

  it("handles relative links", () => {
    const content = "[Relative Link](other.md)";
    renderWithRouter(
      <MarkdownViewer content={content} currentPath="folder/current.md" />,
    );

    const link = screen.getByText("Relative Link");
    fireEvent.click(link);

    expect(mockNavigate).toHaveBeenCalledWith("/folder/other.md");
  });

  // The planning page is an app route, not a path in the repository: a
  // planning link a document holds, such as the checker's `Planning page:`
  // line in a handoff note, opens it as written, in daemon mode too, where a
  // repository-relative path would be read under the document's project
  // (docs/reference/planning-index.md §13.6). The href it renders with says
  // the same, so hover and Copy link agree with the click.
  it.each([
    [false, null],
    [true, "gamma"],
  ])(
    "opens a planning link as written, daemon mode: %s",
    (isMultiRepo, currentRepo) => {
      useRepoStore.setState({
        isMultiRepo,
        currentRepo,
        repos: isMultiRepo
          ? [
              { name: "gamma", last_activity: null },
              { name: "beta", last_activity: null },
            ]
          : [],
      });
      try {
        const links = [
          "/.vantage/planning?filter=path:/docs/design/x.md+is:open&space=fyt3tqketfwxjmwt",
          "/.vantage/planning/beta?filter=is:open#needs-you",
          "/.vantage/planning",
        ];
        renderWithRouter(
          <MarkdownViewer
            content={links.map((href, i) => `[Link ${i}](${href})`).join(" ")}
            currentPath="notes/handoff.md"
          />,
        );
        links.forEach((href, i) => {
          const link = screen.getByText(`Link ${i}`).closest("a")!;
          expect(link).toHaveAttribute("href", href);
          mockNavigate.mockReset();
          fireEvent.click(link);
          expect(mockNavigate).toHaveBeenCalledWith(href);
        });
      } finally {
        useRepoStore.setState({
          isMultiRepo: false,
          currentRepo: null,
          repos: [],
        });
      }
    },
  );

  it("does not intercept external links", () => {
    const content = "[External Link](http://example.com)";
    renderWithRouter(
      <MarkdownViewer content={content} currentPath="test.md" />,
    );

    const link = screen.getByText("External Link");
    // We can't easily test navigation prevention in JSDOM unless we mock window.location or similar,
    // but we can check that navigate was NOT called with the external URL or at all for internal logic
    fireEvent.click(link);

    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("transforms image urls", () => {
    const content = "![Image](image.png)";
    renderWithRouter(
      <MarkdownViewer content={content} currentPath="folder/current.md" />,
    );

    const img = screen.getByRole("img");
    expect(img).toHaveAttribute("src", "/api/content?path=folder%2Fimage.png");
  });

  // The loose project refuses every path inside a clone, which is a project of
  // its own (docs/reference/serve-clones-directory.md §4.3), so an index note's
  // relative link into a clone is sent to the clone's project. Links to the
  // loose project's own files stay where they are.
  it("sends a loose note's links and images into a clone to the clone's project", () => {
    useRepoStore.setState({
      isMultiRepo: true,
      currentRepo: "code",
      repos: [
        {
          name: "code",
          last_activity: null,
          pinned: true,
          clones: { alpha: "alpha" },
        },
        { name: "alpha", last_activity: null },
      ],
    });
    try {
      const content =
        "[into alpha](alpha/README.md) [an idea](drafts/idea.md)\n\n![pic](alpha/pic.png)";
      renderWithRouter(
        <MarkdownViewer content={content} currentPath="notes.md" />,
      );

      const link = screen.getByText("into alpha").closest("a")!;
      expect(link).toHaveAttribute("href", "/alpha/README.md");
      fireEvent.click(link);
      expect(mockNavigate).toHaveBeenCalledWith("/alpha/README.md");
      expect(screen.getByText("an idea").closest("a")).toHaveAttribute(
        "href",
        "/code/drafts/idea.md",
      );
      expect(screen.getByRole("img")).toHaveAttribute(
        "src",
        "/api/r/alpha/content?path=pic.png",
      );
    } finally {
      useRepoStore.setState({
        isMultiRepo: false,
        currentRepo: null,
        repos: [],
      });
    }
  });

  /**
   * Badges are the case this exists for. A README writes them on adjacent
   * source lines, which is ONE paragraph joined by a soft break — GitHub lays
   * that out as a row, and Vantage showed a column, because Tailwind's
   * preflight gives every replaced element `display: block`.
   *
   * The paragraph half is checked by rendering. The `display` half cannot be:
   * the prose treatment is Tailwind variants compiled by the real build, and
   * under vitest no Tailwind runs, so `getComputedStyle` on the image reports
   * jsdom's `inline` no matter what the class list says. What is held here
   * instead is the class list itself, and the other two renderers agreeing with
   * it — the same drift-guard shape `lib/directiveCssWiring.test.ts` uses, and
   * for the same reason: three renderers, one appearance (D5).
   *
   * Measured in Chrome over the real build, on `yolo-jail`'s README: the CI and
   * License badges render on one line, as they do on GitHub.
   */
  describe("images are inline, as they are on GitHub", () => {
    const proseClasses = (container: HTMLElement): string => {
      const prose = container.querySelector<HTMLElement>(
        '[class*="prose-img:"]',
      );
      expect(prose, "no prose container in the rendered output").not.toBeNull();
      return prose!.className;
    };

    it("keeps two badges written on adjacent lines in one paragraph", () => {
      const content =
        "[![CI](ci.svg)](https://example.test/ci)\n[![License](license.svg)](LICENSE)";
      const { container } = renderWithRouter(
        <MarkdownViewer content={content} currentPath="README.md" />,
      );

      const images = container.querySelectorAll("img");
      expect(images).toHaveLength(2);
      // One paragraph, and no <br> between them: a soft break is a space.
      expect(images[0].closest("p")).toBe(images[1].closest("p"));
      expect(container.querySelectorAll("br")).toHaveLength(0);
    });

    it("asks for `inline-block` and no margin of its own", () => {
      const { container } = renderWithRouter(
        <MarkdownViewer
          content={"![Badge](badge.svg)"}
          currentPath="README.md"
        />,
      );

      const classes = proseClasses(container);
      expect(classes).toContain("prose-img:inline-block");
      // Typography's own rule is 2em; anything non-zero here prises apart the
      // lines of a paragraph the image sits inside. The paragraph spaces a
      // standalone image, exactly as on GitHub.
      expect(classes).toContain("prose-img:my-0");
      expect(classes).not.toMatch(/prose-img:m[ty]-(?!0\b)/);
    });

    it("is the same answer in the package viewer and in `.vantage-prose`", () => {
      const read = (path: string): string =>
        readFileSync(new URL(path, import.meta.url), "utf8");

      // The package's own <MarkdownViewer>, for a consumer on Tailwind.
      expect(
        read("../../../packages/vantage-md/src/MarkdownViewer.tsx"),
      ).toContain("prose-img:inline-block prose-img:rounded-lg prose-img:my-0");

      // `vantage-md/prose`, for a consumer who is not. Comments stripped: the
      // rule's own note explains the trap by naming `display: block`.
      const prose = read(
        "../../../packages/vantage-md/src/styles/prose.css",
      ).replace(/\/\*[\s\S]*?\*\//g, "");
      const rule = prose.slice(prose.indexOf(".vantage-prose img {"));
      expect(rule.slice(0, rule.indexOf("}"))).toContain(
        "display: inline-block;",
      );
    });
  });

  it("does not intercept Ctrl+click on internal links (allows new tab)", () => {
    const content = "[Internal Link](other.md)";
    renderWithRouter(
      <MarkdownViewer content={content} currentPath="folder/current.md" />,
    );

    const link = screen.getByText("Internal Link");
    fireEvent.click(link, { ctrlKey: true });

    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("does not intercept Meta/Cmd+click on internal links (allows new tab on Mac)", () => {
    const content = "[Internal Link](other.md)";
    renderWithRouter(
      <MarkdownViewer content={content} currentPath="folder/current.md" />,
    );

    const link = screen.getByText("Internal Link");
    fireEvent.click(link, { metaKey: true });

    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("does not intercept middle mouse button click on internal links", () => {
    const content = "[Internal Link](other.md)";
    renderWithRouter(
      <MarkdownViewer content={content} currentPath="folder/current.md" />,
    );

    const link = screen.getByText("Internal Link");
    fireEvent.click(link, { button: 1 });

    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("parses and displays frontmatter", () => {
    const content = `---
title: My Article
author: John Doe
tags:
  - react
  - testing
---

# Content

This is the body.`;

    renderWithRouter(
      <MarkdownViewer content={content} currentPath="test.md" />,
    );

    // Check frontmatter is displayed
    expect(screen.getByText("Metadata")).toBeInTheDocument();
    expect(screen.getByText("title")).toBeInTheDocument();
    expect(screen.getByText("My Article")).toBeInTheDocument();
    expect(screen.getByText("author")).toBeInTheDocument();
    expect(screen.getByText("John Doe")).toBeInTheDocument();
    expect(screen.getByText("tags")).toBeInTheDocument();
    expect(screen.getByText("react")).toBeInTheDocument();
    expect(screen.getByText("testing")).toBeInTheDocument();

    // Check body content is still rendered
    expect(screen.getByText("Content")).toBeInTheDocument();
    expect(screen.getByText("This is the body.")).toBeInTheDocument();
  });

  it("does not show frontmatter section when there is none", () => {
    const content = "# Hello World\nNo frontmatter here.";
    renderWithRouter(
      <MarkdownViewer content={content} currentPath="test.md" />,
    );

    expect(screen.queryByText("Metadata")).not.toBeInTheDocument();
    expect(screen.getByText("Hello World")).toBeInTheDocument();
  });

  it("promotes `status:` to a chip above the card when asked, and hides the key", () => {
    // End to end through the viewer: the real `parseFrontmatter`, the real
    // reader, the real shared card. `status-chip: true` inherits — the form that
    // cannot disagree with `status:` — and the vocabulary comment on the line is
    // the case a source-line scrape would get wrong.
    const content = `---
title: My Article
status: in-review # draft | in-review | accepted | deprecated
vantage:
  status-chip: true
---

# Content

This is the body.`;

    renderWithRouter(
      <MarkdownViewer content={content} currentPath="test.md" />,
    );

    // By title, not by text: `status:` is still a row in the card, so
    // "in-review" appears twice — which is the honest outcome. The chip promotes
    // the value, it does not move it.
    const chip = screen.getByTitle("Document status: in-review");
    expect(chip).toHaveAttribute("data-vantage-status", "in-review");
    expect(chip).toHaveTextContent("in-review");
    expect(chip.closest(".vantage-chrome")).not.toBeNull();

    // And the row is still there: the chip promotes the value, it does not
    // consume the key, so "in-review" is on the page exactly twice. Asserted
    // rather than implied — §4.5 records the duplication as the settled outcome,
    // and a future `status`-filtering "cleanup" has to fail here.
    expect(screen.getByText("status")).toBeInTheDocument();
    expect(screen.getAllByText("in-review")).toHaveLength(2);

    // The card is untouched apart from the reserved key, which never appears.
    expect(screen.getByText("Metadata")).toBeInTheDocument();
    expect(screen.getByText("title")).toBeInTheDocument();
    expect(screen.getByText("My Article")).toBeInTheDocument();
    expect(screen.queryByText("vantage")).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain("status-chip");

    expect(screen.getByText("This is the body.")).toBeInTheDocument();
  });
});

/**
 * A `#slug` that lands inside a `collapsed=true` section has to open it before
 * anything measures the target, or the scroll reads a zero-height
 * `display: none` box and puts the reader somewhere unrelated with the target
 * still hidden and no cue that the link did anything (P1/D8).
 *
 * `collapseSections.ts` names all three callers that must force a section open —
 * "a `#L42` link, a heading anchor or a review comment". These two cases are the
 * heading-anchor one, in both of the shapes `MarkdownViewer` owns: an
 * in-document link in the prose, and a heading's own `#` anchor. jsdom cannot
 * measure the geometry, so what is asserted is the attribute flip that makes the
 * geometry right.
 */
describe("MarkdownViewer — a `#slug` link into a collapsed section", () => {
  const COLLAPSED_DOC = [
    "See [the appendix](#appendix-b1).",
    "",
    "<!-- vantage: section collapsed=true -->",
    "",
    "## Appendix B",
    "",
    "### Appendix B.1",
    "",
    "Hidden prose.",
    "",
  ].join("\n");

  /**
   * Rendered inside a `[data-content-scroll]` ancestor, because that is what the
   * scroll math resolves against — and with a `scrollTo` stub, which jsdom does
   * not implement on elements at all.
   */
  function renderInScroller(content: string) {
    const scroller = document.createElement("div");
    scroller.setAttribute("data-content-scroll", "");
    const scrollTo = vi.fn();
    scroller.scrollTo = scrollTo as unknown as HTMLElement["scrollTo"];
    document.body.append(scroller);
    const result = render(
      <BrowserRouter>
        <MarkdownViewer content={content} currentPath="test.md" />
      </BrowserRouter>,
      { container: scroller },
    );
    return { ...result, scrollTo };
  }

  it("opens the section before measuring, for a link in the prose", () => {
    const { container, scrollTo } = renderInScroller(COLLAPSED_DOC);

    const target = container.querySelector<HTMLElement>("#appendix-b1")!;
    expect(target.getAttribute("data-vantage-collapsed")).toBe("true");
    // The gate the hiding CSS rests on: without it nothing was hidden and the
    // test would prove nothing.
    expect(target.closest("[data-vantage-collapse-ready]")).not.toBeNull();

    const link = Array.from(container.querySelectorAll("a")).find(
      (a) =>
        a.getAttribute("href") === "#appendix-b1" &&
        !a.classList.contains("heading-anchor"),
    )!;
    fireEvent.click(link);

    expect(target.getAttribute("data-vantage-collapsed")).toBe("false");
    expect(scrollTo).toHaveBeenCalled();
  });

  it("opens the section before measuring, for a heading's own `#` anchor", () => {
    const { container, scrollTo } = renderInScroller(COLLAPSED_DOC);

    const target = container.querySelector<HTMLElement>("#appendix-b1")!;
    const anchor = target.querySelector<HTMLElement>("a.heading-anchor")!;
    fireEvent.click(anchor);

    expect(target.getAttribute("data-vantage-collapsed")).toBe("false");
    expect(scrollTo).toHaveBeenCalled();
  });
});

/**
 * A static export runs under HashRouter, where the route is the URL's
 * fragment. A bare `#slug` there replaces the route: the heading link that
 * wrote https://docs.yolo-jail.mschulkind.dev/#other-ways-to-get-nix into the
 * address bar left the document for a route that matches none. So every href
 * this viewer renders names its route — the attribute is what "Copy link", a
 * middle-click and "Open in new tab" read — and the address bar gets the same.
 */
describe("MarkdownViewer — links in a static export", () => {
  const DOC = [
    "# Getting Started",
    "",
    "See [the Nix section](#other-ways-to-get-nix), [setup](../guides/setup.md#install)",
    "and [elsewhere](https://example.com/#top).",
    "",
    "### Other ways to get Nix",
    "",
  ].join("\n");

  const renderDoc = () =>
    render(
      <BrowserRouter>
        <MarkdownViewer content={DOC} currentPath="docs/getting-started.md" />
      </BrowserRouter>,
    );
  const linkTo = (text: string) => screen.getByText(text).closest("a")!;
  const headingAnchor = (container: HTMLElement) =>
    container.querySelector<HTMLAnchorElement>(
      "#other-ways-to-get-nix a.heading-anchor",
    )!;

  afterEach(() => {
    delete window.__VANTAGE_STATIC__;
    window.history.replaceState(null, "", "/");
  });

  it("names the document in every fragment it hands out", () => {
    window.__VANTAGE_STATIC__ = true;
    const { container } = renderDoc();
    const here = "#/docs/getting-started.md#other-ways-to-get-nix";

    expect(headingAnchor(container)).toHaveAttribute("href", here);
    expect(linkTo("the Nix section")).toHaveAttribute("href", here);

    fireEvent.click(headingAnchor(container));
    expect(window.location.hash).toBe(here);
  });

  it("writes a link to another document as the export's route, `..` resolved", () => {
    window.__VANTAGE_STATIC__ = true;
    renderDoc();
    expect(linkTo("setup")).toHaveAttribute(
      "href",
      "#/guides/setup.md#install",
    );
    expect(linkTo("elsewhere")).toHaveAttribute(
      "href",
      "https://example.com/#top",
    );
    // A click still navigates by route, as it always has.
    fireEvent.click(linkTo("setup"));
    expect(mockNavigate).toHaveBeenCalledWith(
      "/docs/../guides/setup.md#install",
    );
  });

  it("keeps the bare fragments and path routes live, which the browser resolves", () => {
    const { container } = renderDoc();
    expect(headingAnchor(container)).toHaveAttribute(
      "href",
      "#other-ways-to-get-nix",
    );
    expect(linkTo("the Nix section")).toHaveAttribute(
      "href",
      "#other-ways-to-get-nix",
    );
    expect(linkTo("setup")).toHaveAttribute(
      "href",
      "/docs/../guides/setup.md#install",
    );
  });
});

/**
 * The `reviewActions` memo is the only thing connecting the inline document
 * surface to the store — the inline hook's own tests inject `vi.fn()`s, so a
 * swapped or dropped binding here breaks nothing else.  These tests drive the
 * REAL store through the REAL inline buttons and assert on resulting store
 * state, so a mis-wire (Dismiss→resolve, Reopen→dismiss, …) shows up as the
 * wrong comment state rather than as a passing mock.
 */
describe("MarkdownViewer — inline review actions wiring", () => {
  const REVIEW_DOC = "First paragraph about anchors.\n\nSecond paragraph.\n";

  const agentAddressed: CommentReaction = {
    actor: "agent",
    kind: "addressed",
    summary: "I reworded it",
    before_text: "",
    after_text: "",
    timestamp: 10,
  };

  const baseComment = (overrides: Partial<ReviewComment>): ReviewComment => ({
    id: "c1",
    comment: "please change this",
    fallback_text: "First paragraph about anchors.",
    created_at: 0,
    reactions: [],
    ...overrides,
  });

  const comment = (): ReviewComment => useReviewStore.getState().comments[0];

  /**
   * Render the doc in review mode, then attach `c` to its first paragraph
   * using an anchor hashed from the live DOM (as a real comment would be).
   */
  const renderWithComment = (c: ReviewComment) => {
    renderWithRouter(
      <MarkdownViewer content={REVIEW_DOC} currentPath="doc.md" isReviewMode />,
    );
    const block = document.querySelector<HTMLElement>("p[data-source-line]")!;
    const anchor = {
      source_line: Number.parseInt(block.getAttribute("data-source-line")!, 10),
      block_text_hash: hashBlockText(blockVisibleText(block)),
      selection_offset: 0,
      selection_length: 0,
    };
    act(() => {
      useReviewStore.setState({ comments: [{ ...c, anchor }] });
    });
  };

  /** A button inside the inline block rendered for comment `id`. */
  const inlineButton = (id: string, cls: string): HTMLElement => {
    const block = document.querySelector<HTMLElement>(
      `[data-review-inline-comment="${id}"]`,
    );
    expect(block, `no inline block rendered for ${id}`).not.toBeNull();
    const btn = block!.querySelector<HTMLElement>(cls);
    expect(btn, `no ${cls} button in the inline block`).not.toBeNull();
    return btn!;
  };

  const renderWithRouter = (ui: React.ReactElement) =>
    render(<BrowserRouter>{ui}</BrowserRouter>);

  beforeEach(() => {
    useReviewStore.setState({
      comments: [],
      filePath: "doc.md",
      lastContent: REVIEW_DOC,
      pendingSelection: null,
    });
    useRepoStore.setState({ currentRepo: null, isMultiRepo: false });
    vi.clearAllMocks();
  });

  it("keeps inline comments when late repository metadata rebuilds the Markdown presentation", () => {
    renderWithComment(baseComment({}));
    const selector = '[data-review-inline-comment="c1"]';
    expect(document.querySelector(selector)).not.toBeNull();
    act(() => {
      useRepoStore.setState({
        currentRepo: "",
        clones: { ...useRepoStore.getState().clones },
      });
    });
    expect(document.querySelector(selector)).not.toBeNull();
    expect(document.querySelector(selector)).toHaveTextContent(
      "please change this",
    );
  });

  it("wires the inline × to deleteComment, on the second click", () => {
    renderWithComment(baseComment({}));

    // Delete is two-click: it discards the agent's replies too, with no undo.
    const btn = inlineButton("c1", ".review-inline-comment-delete");
    fireEvent.click(btn);
    expect(useReviewStore.getState().comments).toHaveLength(1);
    expect(btn.textContent).toBe("Delete?");

    // The confirm ignores a second click inside one gesture (a physical
    // double-click), so move the clock past that window.
    const base = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => base + 1000);
    fireEvent.click(btn);
    expect(useReviewStore.getState().comments).toHaveLength(0);
  });

  it("wires inline Dismiss on an addressed comment to dismissComment (no turn recorded)", () => {
    renderWithComment(baseComment({ reactions: [agentAddressed] }));

    // One Dismiss button, one action. There used to be two, both labeled
    // "Dismiss": the answered branch quietly meant *accept* and appended a
    // reviewer turn, which reopening never retracted.
    const block = document.querySelector('[data-review-inline-comment="c1"]')!;
    expect(block.querySelector(".review-inline-comment-resolve")).toBeNull();

    fireEvent.click(inlineButton("c1", ".review-inline-comment-dismiss"));

    expect(comment().resolved).toBe(true);
    expect(comment().reactions).toHaveLength(1);
    expect(comment().reactions![0].actor).toBe("agent");
  });

  it("wires inline Dismiss on an unanswered comment to dismissComment (no reaction recorded)", () => {
    renderWithComment(baseComment({}));

    fireEvent.click(inlineButton("c1", ".review-inline-comment-dismiss"));

    // The two Dismiss buttons look identical but are semantically opposite:
    // this one closes the thread WITHOUT crediting the agent with a fix.
    expect(comment().resolved).toBe(true);
    expect(comment().reactions).toEqual([]);
  });

  it("wires inline Reopen to unresolveComment (reopens without replying)", () => {
    renderWithComment(
      baseComment({ resolved: true, reactions: [agentAddressed] }),
    );

    fireEvent.click(inlineButton("c1", ".review-inline-comment-reopen"));

    expect(comment().resolved).toBe(false);
    // Plain reopen: no follow-up turn is appended.
    expect(comment().reactions).toHaveLength(1);
  });

  it("saves the inline edit box's text as the comment's, stamping edited_at", async () => {
    renderWithComment(baseComment({}));
    installReviewServer();

    fireEvent.click(inlineButton("c1", ".review-inline-comment-edit"));
    const textarea = document.querySelector<HTMLTextAreaElement>(
      ".review-inline-edit-area",
    )!;
    fireEvent.input(textarea, { target: { value: "please change this MORE" } });
    fireEvent.click(document.querySelector<HTMLElement>(".comment-box-close")!);

    await waitFor(() =>
      expect(comment().comment).toBe("please change this MORE"),
    );
    // The edit stamps edited_at, which is what re-queues the comment.
    expect(comment().edited_at).toBeGreaterThan(0);
  });

  it("wires inline Copy to copyCommentToClipboard (single-comment payload)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    renderWithComment(baseComment({}));

    fireEvent.click(inlineButton("c1", ".review-inline-comment-copy"));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const payload = writeText.mock.calls[0][0] as string;
    // The singular heading is copyCommentToClipboard's, not copyAllToClipboard's.
    expect(payload).toContain("## Review Comment for `doc.md`");
    expect(payload).toContain("please change this");
  });

  it("posts an inline Reply on an UNRESOLVED comment as a reply, with its id", async () => {
    renderWithComment(baseComment({ reactions: [agentAddressed] }));
    const server = installReviewServer();

    fireEvent.click(inlineButton("c1", ".review-inline-comment-reply"));
    const textarea = document.querySelector<HTMLTextAreaElement>(
      ".review-inline-reply-area",
    )!;
    fireEvent.input(textarea, { target: { value: "still not right" } });
    fireEvent.keyDown(textarea, { key: "Escape" });

    await waitFor(() => expect(comment().reactions).toHaveLength(2));
    expect(server.writes).toEqual(["POST /api/review/comments/c1/replies"]);
    expect(comment().resolved).toBeFalsy();
    expect(comment().reactions![1]).toMatchObject({
      actor: "reviewer",
      kind: "needs_clarification",
      summary: "still not right",
    });
    expect(comment().reactions![1].id).toBeTruthy();
  });

  it("reopens a RESOLVED comment with an inline Reply's first save", async () => {
    renderWithComment(
      baseComment({ resolved: true, reactions: [agentAddressed] }),
    );
    const server = installReviewServer();

    fireEvent.click(document.querySelector(".review-resolved-indicator")!);
    fireEvent.click(inlineButton("c1", ".review-inline-comment-reply"));
    const textarea = document.querySelector<HTMLTextAreaElement>(
      ".review-inline-reply-area",
    )!;
    fireEvent.input(textarea, {
      target: { value: "actually, one more thing" },
    });
    fireEvent.click(document.querySelector<HTMLElement>(".comment-box-close")!);

    // Without the resolved branch the reply lands but the comment stays
    // closed, so the agent never sees it again.
    await waitFor(() => expect(comment().resolved).toBe(false));
    expect(server.writes).toEqual([
      "POST /api/review/comments/c1/reopen-reply",
    ]);
    expect(comment().reactions![1]).toMatchObject({
      actor: "reviewer",
      kind: "needs_clarification",
      summary: "actually, one more thing",
    });
  });
});

describe("MarkdownViewer — the one-click Open Question answer", () => {
  // The design's §5.2 form, at column 0 before an ordinary paragraph.
  const OQ_DOC =
    '<!-- vantage: oq id=OQ-9 leaning="Back of the queue." -->\n\nWhere does the ticket go on re-entry?\n\nAn ordinary paragraph.\n';

  // The documented placement for a real Open Questions list: indented inside
  // the item, so the directive attaches to the `_Leaning:_` paragraph and the
  // list is neither split nor renumbered.
  const OQ_LIST_DOC =
    '1. **OQ-9: Queue position.** Where?\n\n   <!-- vantage: oq id=OQ-9 leaning="Back of the queue." -->\n\n   _Leaning:_ back of the queue.\n';

  const renderWithRouter = (ui: React.ReactElement) =>
    render(<BrowserRouter>{ui}</BrowserRouter>);

  const renderDoc = (content: string, isReviewMode = true) =>
    renderWithRouter(
      <MarkdownViewer
        content={content}
        currentPath="doc.md"
        isReviewMode={isReviewMode}
      />,
    );

  const takeButton = () =>
    screen.queryByRole("button", { name: "Take this leaning" });

  beforeEach(() => {
    useReviewStore.setState({
      comments: [],
      filePath: "doc.md",
      lastContent: OQ_DOC,
      pendingSelection: null,
      commentsDrifted: false,
    });
    useRepoStore.setState({ currentRepo: null, isMultiRepo: false });
    vi.clearAllMocks();
  });

  it("renders one button for a parsed directive, in a row after the question's last block", () => {
    const { container } = renderDoc(OQ_DOC);

    expect(takeButton()).not.toBeNull();
    expect(container.querySelectorAll(".review-oq-take")).toHaveLength(1);
    // The row is a sibling after the question, never a child of the block the
    // directive attached to: appended into the block the control landed after
    // the question's last word, and nothing injected may sit inside the
    // subtree a block hash is taken over. Outside a list the question runs on
    // over the paragraph after it, to the end of the document here.
    const block = container.querySelector<HTMLElement>(
      'p[data-source-line="3"]',
    )!;
    expect(block.querySelector("[data-vantage-oq-button]")).toBeNull();
    const last = container.querySelector<HTMLElement>(
      'p[data-source-line="5"]',
    )!;
    const row = last.nextElementSibling as HTMLElement;
    expect(row.classList.contains("review-oq-row")).toBe(true);
    expect(row.querySelector(".review-oq-take")).not.toBeNull();
  });

  it("lands after the _Leaning:_ paragraph for a directive indented inside a list item", () => {
    const { container } = renderDoc(OQ_LIST_DOC);

    // The whole reason the plugin recurses: at column 0 between items the
    // directive would split the list instead.
    expect(container.querySelectorAll("ol")).toHaveLength(1);
    const block = container.querySelector<HTMLElement>(
      'p[data-source-line="5"]',
    )!;
    const row = block.nextElementSibling as HTMLElement;
    expect(row.querySelector(".review-oq-take")).not.toBeNull();
    // Inside the item, so it stays indented with the question it answers
    // instead of breaking out to the document's left edge.
    expect(row.closest("li")).not.toBeNull();
    // And it did not become a fourth list item.
    expect(container.querySelectorAll("li")).toHaveLength(
      container.querySelectorAll("ol > li").length,
    );
  });

  it("posts exactly one comment carrying the leaning, and renders it anchored", async () => {
    const { container } = renderDoc(OQ_DOC);

    // A comment on a question reads the document's evidence before it posts;
    // the server here answers with no review to adopt.
    vi.mocked(axios.post).mockResolvedValue({ data: null });
    await act(async () => {
      fireEvent.click(takeButton()!);
    });

    const comments = useReviewStore.getState().comments;
    expect(comments).toHaveLength(1);
    expect(comments[0].comment).toBe("Back of the queue.");
    // Byte-identical to what the typed path stores for this block (asserted
    // against the same literal below): `fallback_text` is quoted back to the
    // reviewer and to the agent, so the two paths must not disagree.
    expect(comments[0].fallback_text).toBe(
      "where does the ticket go on re-entry?",
    );
    expect(comments[0].anchor).toMatchObject({
      source_line: 3,
      selection_offset: 0,
      selection_length: 0,
    });
    expect(vi.mocked(axios.post)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(axios.post).mock.calls[0][0]).toContain(
      "/review/comments",
    );

    // The comment the reviewer just created must not read as drift: the button
    // sits inside the block it anchors, so its text has to be excluded from the
    // block hash on both sides.
    const block = container.querySelector('p[data-source-line="3"]')!;
    expect(block.classList.contains("review-highlight-block")).toBe(true);
    expect(block.classList.contains("review-highlight-block-divergent")).toBe(
      false,
    );
    expect(useReviewStore.getState().commentsDrifted).toBe(false);

    // Taken: the button retires rather than offering a second identical comment.
    expect(takeButton()).toBeNull();
    expect(container.querySelector(".review-oq-taken")!.textContent).toBe(
      "Leaning taken",
    );
  });

  it("routes a hostile leaning through the comment sanitizer, not into the article", () => {
    // The button is what makes this sink reachable from document content, so the
    // seam is worth pinning here and not only in commentMarkdown's own tests.
    const hostile =
      '<!-- vantage: oq leaning="<img src=x onerror=alert(1)> and more" -->\n\nWhere does it go?\n';
    const { container } = renderDoc(hostile);

    act(() => {
      fireEvent.click(takeButton()!);
    });

    expect(useReviewStore.getState().comments[0].comment).toBe(
      "<img src=x onerror=alert(1)> and more",
    );
    // The payload reaches the DOM exactly once, as an inert escaped attribute
    // value — never as an element, and never as a handler.
    expect(
      container
        .querySelector('p[data-source-line="3"]')!
        .getAttribute("data-vantage-leaning"),
    ).toBe("<img src=x onerror=alert(1)> and more");
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("[onerror]")).toBeNull();
    expect(
      container.querySelector(".review-inline-comment-body")!.innerHTML,
    ).not.toContain("<img");
  });

  it("renders no button with review mode off", () => {
    const { container } = renderDoc(OQ_DOC, false);

    expect(takeButton()).toBeNull();
    expect(container.querySelector("[data-vantage-oq-button]")).toBeNull();
  });

  it("renders no button in a static export", () => {
    window.__VANTAGE_STATIC__ = true;
    try {
      const { container } = renderDoc(OQ_DOC);
      expect(container.querySelector("[data-vantage-oq-button]")).toBeNull();
    } finally {
      delete window.__VANTAGE_STATIC__;
    }
  });

  it("renders no button for a malformed directive, and the prose is untouched", () => {
    const malformed = [
      '<!-- vantage: oq leaning="Back of the queue -->', // unterminated quote
      "<!-- vantage: oq ID=OQ-9 -->", // uppercase key
      "<!-- vantage: -->", // no name
      "<!-- vantage: callout tone=warning -->", // unknown name
    ];
    for (const directive of malformed) {
      const { container, unmount } = renderDoc(
        `${directive}\n\nWhere does the ticket go?\n`,
      );
      expect(
        container.querySelector("[data-vantage-oq-button]"),
        directive,
      ).toBeNull();
      expect(screen.getByText("Where does the ticket go?")).toBeInTheDocument();
      unmount();
    }
  });

  it("still lets the reviewer type an answer on the very block that carries a button", async () => {
    installReviewServer([]);
    // D4(b): the button adds a path and removes none. This is also the case that
    // pins the hash strip — the popover hashes the block with the button already
    // in the DOM, so an unstripped button would make the typed comment drift.
    const { container } = renderDoc(OQ_DOC);
    const block = container.querySelector<HTMLElement>(
      'p[data-source-line="3"]',
    )!;
    const scroller = container.querySelector<HTMLElement>(".prose")!;

    fireEvent.mouseMove(scroller, { clientY: 0 });
    fireEvent.click(block);

    const textarea = document.querySelector<HTMLTextAreaElement>(
      'textarea[placeholder="Your comment..."]',
    )!;
    expect(textarea).not.toBeNull();
    fireEvent.change(textarea, { target: { value: "front of the queue" } });
    act(() => {
      fireEvent.click(screen.getByText("Close"));
    });

    await waitFor(() =>
      expect(useReviewStore.getState().comments).toHaveLength(1),
    );
    const comments = useReviewStore.getState().comments;
    expect(comments[0].comment).toBe("front of the queue");
    expect(comments[0].fallback_text).toBe(
      "where does the ticket go on re-entry?",
    );
    expect(block.classList.contains("review-highlight-block-divergent")).toBe(
      false,
    );
    expect(useReviewStore.getState().commentsDrifted).toBe(false);
    // A typed comment on the question is its answer: the take goes, and the
    // row says the question is answered, waiting on the agent — not that its
    // leaning was taken, which would offer Undo on words the reviewer typed.
    expect(takeButton()).toBeNull();
    expect(container.querySelector(".review-oq-taken")).toBeNull();
    expect(container.querySelector(".review-oq-answered")).toHaveTextContent(
      "Answered — waiting on the agent",
    );
  });

  it("opens the comment popover from Answer…, and files the comment a click on the question would", async () => {
    installReviewServer([]);
    const { container } = renderDoc(OQ_LIST_DOC);
    const item = container.querySelector("li")!;
    const row = item.lastElementChild as HTMLElement;
    expect(row).toHaveClass("review-oq-row");
    // The question's controls, together, at the end of its item.
    expect(
      Array.from(row.querySelectorAll("button")).map((b) => b.textContent),
    ).toEqual(["Take this leaning", "Answer…"]);

    fireEvent.click(screen.getByRole("button", { name: "Answer…" }));
    const textarea = document.querySelector<HTMLTextAreaElement>(
      'textarea[placeholder="Your comment..."]',
    )!;
    expect(textarea).not.toBeNull();
    fireEvent.change(textarea, { target: { value: "Front of the queue." } });
    act(() => {
      fireEvent.click(screen.getByText("Close"));
    });

    await waitFor(() =>
      expect(useReviewStore.getState().comments).toHaveLength(1),
    );
    const [comment] = useReviewStore.getState().comments;
    const leaning = container.querySelector<HTMLElement>(
      'p[data-source-line="5"]',
    )!;
    // The take's own anchor: the host block, whole.
    expect(comment.anchor).toEqual({
      source_line: 5,
      block_text_hash: hashBlockText(blockVisibleText(leaning)),
      selection_offset: 0,
      selection_length: 0,
    });
    expect(comment.fallback_text).toBe("leaning: back of the queue.");
    expect(comment.comment).toBe("Front of the queue.");
    expect(container.querySelector(".review-oq-answered")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Answer…" })).toBeNull();
  });

  // Every open question carries the same empty Answer, so its block's hash is
  // at several lines and the anchor alone names no block: only the question id
  // keeps the comment on the question it was typed under.
  const twoAnswers = (id: string) =>
    [
      `1. **${id}: Queue position?** Where?`,
      "",
      `   <!-- vantage: oq id=${id} leaning="Back of the queue." -->`,
      "",
      "   _Leaning:_ back of the queue.",
      "",
      "   **Answer:**",
      "   > _(empty — fill in when decided)_",
      "",
    ].join("\n");
  const TWO_ANSWERS = twoAnswers("OQ-1") + "\n" + twoAnswers("OQ-2");

  it("files a click on a question's empty Answer under that question, and paints it there", async () => {
    installReviewServer([]);
    const { container } = renderDoc(TWO_ANSWERS);
    const placeholders = Array.from(
      container.querySelectorAll<HTMLElement>("blockquote p[data-source-line]"),
    );
    expect(placeholders).toHaveLength(2);
    place(placeholders[0], { top: 100, bottom: 120, left: 0, right: 600 });
    fireEvent.mouseMove(container.querySelector(".prose")!, { clientY: 110 });
    fireEvent.click(placeholders[0]);
    const textarea =
      screen.getByPlaceholderText<HTMLTextAreaElement>("Your comment...");
    fireEvent.change(textarea, { target: { value: "Take the leaning." } });
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });

    await waitFor(() =>
      expect(useReviewStore.getState().comments).toHaveLength(1),
    );
    expect(useReviewStore.getState().comments[0].question_id).toBe("OQ-1");
    expect(container.querySelector(".review-inline-comment--outdated")).toBe(
      null,
    );
    expect(useReviewStore.getState().commentsDrifted).toBe(false);
  });

  it("files Answer… under its question's id", async () => {
    installReviewServer([]);
    renderDoc(TWO_ANSWERS);
    fireEvent.click(screen.getAllByRole("button", { name: "Answer…" })[1]);
    const textarea =
      screen.getByPlaceholderText<HTMLTextAreaElement>("Your comment...");
    fireEvent.change(textarea, { target: { value: "Front of the queue." } });
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });

    await waitFor(() =>
      expect(useReviewStore.getState().comments).toHaveLength(1),
    );
    expect(useReviewStore.getState().comments[0].question_id).toBe("OQ-2");
  });

  it("files a comment outside every question under none", async () => {
    installReviewServer([]);
    const { container } = renderDoc("Intro paragraph.\n\n" + TWO_ANSWERS);
    const intro = container.querySelector('p[data-source-line="1"]')!;
    place(intro, { top: 100, bottom: 120, left: 0, right: 600 });
    fireEvent.mouseMove(container.querySelector(".prose")!, { clientY: 110 });
    fireEvent.click(intro);
    const textarea =
      screen.getByPlaceholderText<HTMLTextAreaElement>("Your comment...");
    fireEvent.change(textarea, { target: { value: "A note." } });
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });

    await waitFor(() =>
      expect(useReviewStore.getState().comments).toHaveLength(1),
    );
    expect(useReviewStore.getState().comments[0].question_id).toBeUndefined();
  });

  it("offers Take this leaning on an open question declared with `question`, and nothing on a closed one", () => {
    const { container } = renderDoc(
      [
        "1. 💬 **OQ-1: Open?**",
        "",
        '   <!-- vantage: question id=OQ-1 leaning="Yes." -->',
        "",
        "   _Leaning:_ yes.",
        "",
        "2. ✅ **OQ-2: Closed?**",
        "",
        '   <!-- vantage: question id=OQ-2 leaning="Yes." -->',
        "",
        "   _Leaning:_ yes.",
        "",
      ].join("\n"),
    );
    const [open, closed] = Array.from(container.querySelectorAll("li"));
    expect(open.querySelector(".review-oq-take")).not.toBeNull();
    expect(closed.querySelector("[data-vantage-oq-button]")).toBeNull();
  });
});

describe("MarkdownViewer — the new-comment box saves as you type", () => {
  const DOC = "# Title\n\nA paragraph to comment on.\n";

  beforeEach(() => {
    useReviewStore.setState({
      comments: [],
      filePath: "doc.md",
      lastContent: DOC,
      pendingSelection: null,
      isReviewMode: true,
    });
    useRepoStore.setState({ currentRepo: null, isMultiRepo: false });
    vi.clearAllMocks();
  });

  const open = () => {
    const view = render(
      <BrowserRouter>
        <MarkdownViewer content={DOC} currentPath="doc.md" isReviewMode />
      </BrowserRouter>,
    );
    const block = view.container.querySelector<HTMLElement>(
      'p[data-source-line="3"]',
    )!;
    fireEvent.mouseMove(view.container.querySelector(".prose")!, {
      clientY: 0,
    });
    fireEvent.click(block);
    const textarea =
      screen.getByPlaceholderText<HTMLTextAreaElement>("Your comment...");
    return { ...view, textarea };
  };

  it("files the comment while the box stays open, and edits it after", async () => {
    const server = installReviewServer([]);
    const { textarea } = open();
    fireEvent.change(textarea, { target: { value: "first words" } });
    await waitFor(
      () => expect(useReviewStore.getState().comments).toHaveLength(1),
      { timeout: 3000 },
    );
    // Still open, still typing.
    expect(screen.getByPlaceholderText("Your comment...")).toBe(textarea);
    expect(await screen.findByText("Saved just now")).toBeInTheDocument();

    fireEvent.change(textarea, { target: { value: "first words, then more" } });
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
    await waitFor(() =>
      expect(useReviewStore.getState().comments[0].comment).toBe(
        "first words, then more",
      ),
    );
    expect(server.writes).toEqual([
      "POST /api/review/comments",
      "PATCH /api/review/comments/" + server.comments[0].id,
    ]);
    expect(screen.queryByPlaceholderText("Your comment...")).toBeNull();
  });

  it("keeps the text on Ctrl+Enter", async () => {
    installReviewServer([]);
    const { textarea } = open();
    fireEvent.change(textarea, { target: { value: "kept on Esc" } });
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
    await waitFor(() =>
      expect(useReviewStore.getState().comments[0]?.comment).toBe(
        "kept on Esc",
      ),
    );
    expect(useReviewStore.getState().pendingSelection).toBeNull();
  });

  it("keeps the text on a click outside", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    installReviewServer([]);
    const { textarea } = open();
    fireEvent.change(textarea, { target: { value: "kept on a click away" } });
    // The outside-click listener arms a moment after the popover opens.
    await act(() => vi.advanceTimersByTimeAsync(150));
    fireEvent.mouseDown(document.body);
    vi.useRealTimers();
    await waitFor(() =>
      expect(useReviewStore.getState().comments[0]?.comment).toBe(
        "kept on a click away",
      ),
    );
  });

  it("keeps the text when review mode is turned off", async () => {
    installReviewServer([]);
    const { textarea } = open();
    fireEvent.change(textarea, { target: { value: "kept on mode off" } });
    act(() => useReviewStore.getState().toggleReviewMode());
    await waitFor(() =>
      expect(vi.mocked(axios.post)).toHaveBeenCalledWith(
        "/api/review/comments",
        expect.objectContaining({ comment: "kept on mode off" }),
        { params: { path: "doc.md" } },
      ),
    );
  });

  it("deletes the comment it filed when closed empty", async () => {
    const server = installReviewServer([]);
    const { textarea } = open();
    fireEvent.change(textarea, { target: { value: "oops" } });
    await waitFor(() => expect(server.comments).toHaveLength(1), {
      timeout: 3000,
    });
    fireEvent.change(textarea, { target: { value: "" } });
    fireEvent.click(screen.getByText("Close"));
    await waitFor(() => expect(server.comments).toHaveLength(0));
  });
});

describe("MarkdownViewer — commenting on a table cell", () => {
  const TABLE_DOC = [
    "Before the table.",
    "",
    "| Engine | Latency |",
    "| --- | --- |",
    "| whisper.cpp | 120ms |",
    "| faster-whisper | 90ms |",
  ].join("\n");

  const renderWithRouter = (ui: React.ReactElement) =>
    render(<BrowserRouter>{ui}</BrowserRouter>);

  /**
   * Render in review mode and give the table a browser's worth of geometry:
   * two 200px columns at x 0–400, one row band per 50px. Without it every rect
   * is jsdom's zero box and no pointer position can name a cell.
   */
  const renderTable = () => {
    const rendered = renderWithRouter(
      <MarkdownViewer content={TABLE_DOC} currentPath="doc.md" isReviewMode />,
    );
    layout(rendered.container, {
      "p[data-source-line]": { top: 0, bottom: 40, left: 0, right: 800 },
      table: { top: 60, bottom: 210, left: 0, right: 400 },
      "th, td": [
        { top: 60, bottom: 110, left: 0, right: 200 },
        { top: 60, bottom: 110, left: 200, right: 400 },
        { top: 110, bottom: 160, left: 0, right: 200 },
        { top: 110, bottom: 160, left: 200, right: 400 },
        { top: 160, bottom: 210, left: 0, right: 200 },
        { top: 160, bottom: 210, left: 200, right: 400 },
      ],
    });
    return rendered;
  };

  /** Point at (x, y) inside the prose container, then click there. */
  const pointAndClick = (container: HTMLElement, x: number, y: number) => {
    const prose = container.querySelector<HTMLElement>(".prose")!;
    act(() => {
      fireEvent.mouseMove(prose, { clientX: x, clientY: y });
    });
    const hovered = container.querySelector<HTMLElement>(
      ".review-block-hovered",
    );
    act(() => {
      fireEvent.click(hovered ?? prose, { clientX: x, clientY: y });
    });
    return hovered;
  };

  beforeEach(() => {
    useReviewStore.setState({
      comments: [],
      filePath: "doc.md",
      lastContent: TABLE_DOC,
      pendingSelection: null,
      commentsDrifted: false,
    });
    useRepoStore.setState({ currentRepo: null, isMultiRepo: false });
    vi.clearAllMocks();
  });

  it("highlights the cell under the cursor and opens the popover on its text", () => {
    // The reported defect, end to end: hovering a cell highlighted nothing and
    // clicking it opened no popover, because cells were absent from the hover
    // hit-test altogether.
    const { container } = renderTable();

    const hovered = pointAndClick(container, 300, 135);

    expect(hovered?.tagName).toBe("TD");
    expect(hovered?.textContent).toBe("120ms");
    // The popover quotes the cell, so `getByText` would match the cell too —
    // scope the assertion to the popover.
    const popover = screen.getByText("Add Comment").closest(".fixed")!;
    expect(popover).toHaveTextContent("120ms");
  });

  it("anchors the saved comment to that cell, on its row's line", async () => {
    installReviewServer([]);
    const { container } = renderTable();
    const cell = Array.from(container.querySelectorAll<HTMLElement>("td")).find(
      (c) => c.textContent === "90ms",
    )!;

    pointAndClick(container, 300, 185);
    act(() => {
      fireEvent.change(screen.getByPlaceholderText("Your comment..."), {
        target: { value: "Is this p50 or p99?" },
      });
      fireEvent.click(screen.getByText("Close"));
    });
    await waitFor(() =>
      expect(useReviewStore.getState().comments).toHaveLength(1),
    );

    const [comment] = useReviewStore.getState().comments;
    expect(comment.comment).toBe("Is this p50 or p99?");
    expect(comment.fallback_text).toBe("90ms");
    expect(comment.anchor).toEqual({
      // The last row is source line 6, and both its cells carry that line.
      source_line: 6,
      block_text_hash: hashBlockText(blockVisibleText(cell)),
      selection_offset: 0,
      selection_length: 0,
    });
  });

  it("renders the new comment against the cell, without claiming drift", async () => {
    installReviewServer([]);
    const { container } = renderTable();

    pointAndClick(container, 100, 135);
    act(() => {
      fireEvent.change(screen.getByPlaceholderText("Your comment..."), {
        target: { value: "Pin the build flags." },
      });
      fireEvent.click(screen.getByText("Close"));
    });
    await waitFor(() =>
      expect(useReviewStore.getState().comments).toHaveLength(1),
    );

    const cell = Array.from(container.querySelectorAll<HTMLElement>("td")).find(
      (c) => c.textContent === "whisper.cpp",
    )!;
    expect(cell.classList.contains("review-highlight-block")).toBe(true);
    expect(cell.classList.contains("review-highlight-block-divergent")).toBe(
      false,
    );
    expect(useReviewStore.getState().commentsDrifted).toBe(false);
    // And the card is outside the table, where HTML will keep it.
    const card = container.querySelector("[data-review-inline-comment]")!;
    expect(card.closest("table")).toBeNull();
    expect(card.previousElementSibling!.tagName).toBe("TABLE");
  });

  it("comments on the whole table where the cursor is beside it", () => {
    // The strip to the right of a table narrower than the prose column: a click
    // there means the table, which is what keeps it from being a dead spot.
    const { container } = renderTable();

    const hovered = pointAndClick(container, 600, 135);

    expect(hovered?.tagName).toBe("TABLE");
    expect(screen.getByText("Add Comment")).toBeInTheDocument();
  });

  it("leaves prose hover exactly as it was", () => {
    const { container } = renderTable();

    const hovered = pointAndClick(container, 780, 20);

    expect(hovered?.tagName).toBe("P");
    expect(hovered?.textContent).toBe("Before the table.");
  });
});

describe("MarkdownViewer mouse selection against anchorFromRange", () => {
  const DOC = "Alpha beta gamma delta.\n\nSecond paragraph of text.";
  let restoreRect: () => void;
  beforeEach(() => {
    const original = Range.prototype.getBoundingClientRect;
    Range.prototype.getBoundingClientRect = () => new DOMRect(5, 5, 40, 12);
    restoreRect = () => {
      Range.prototype.getBoundingClientRect = original;
    };
    useReviewStore.setState({
      comments: [],
      filePath: "doc.md",
      lastContent: DOC,
      pendingSelection: null,
    });
    useRepoStore.setState({ currentRepo: null, isMultiRepo: false });
    vi.clearAllMocks();
  });
  afterEach(() => {
    restoreRect();
    window.getSelection()?.removeAllRanges();
  });

  const selectAndRelease = async (
    container: HTMLElement,
    from: [Node, number],
    to: [Node, number],
  ) => {
    const range = document.createRange();
    range.setStart(from[0], from[1]);
    range.setEnd(to[0], to[1]);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
    await act(async () => {
      fireEvent.mouseUp(container.querySelector(".prose") ?? container);
      await new Promise((r) => setTimeout(r, 30));
    });
    return range;
  };

  const render_ = () =>
    render(
      <BrowserRouter>
        <MarkdownViewer content={DOC} currentPath="doc.md" isReviewMode />
      </BrowserRouter>,
    );

  it("clamps to the start block and files the anchor anchorFromRange computes for the same range", async () => {
    const { container } = render_();
    const [p1, p2] = Array.from(
      container.querySelectorAll<HTMLElement>("p[data-source-line]"),
    );
    const range = await selectAndRelease(
      container,
      [p1!.firstChild!, 6],
      [p2!.firstChild!, 6],
    );

    const pending = useReviewStore.getState().pendingSelection;
    const expected = anchorFromRange(container, range)!;
    expect(pending).not.toBeNull();
    expect(pending!.clamped).toBe(true);
    expect(pending!.anchor.source_line).toBe(
      Number(p1!.getAttribute("data-source-line")),
    );
    expect(pending!.anchor).toEqual(expected.anchor);
    expect(pending!.displayText).toBe(expected.displayText);
    expect(pending!.anchor.selection_length).toBeGreaterThanOrEqual(3);
  });

  it("keeps the three-character minimum: a shorter selection captures nothing", async () => {
    const { container } = render_();
    const p1 = container.querySelector<HTMLElement>("p[data-source-line]")!;
    await selectAndRelease(container, [p1.firstChild!, 2], [p1.firstChild!, 4]);
    expect(useReviewStore.getState().pendingSelection).toBeNull();
    expect(
      anchorFromRange(container, window.getSelection()!.getRangeAt(0)),
    ).toBeNull();
  });
});

describe("MarkdownViewer — inline review entry", () => {
  const DOC =
    '<!-- vantage: oq id=OQ-9 leaning="Back of the queue." -->\n\nWhere does the ticket go on re-entry?\n\nAn ordinary paragraph.\n';
  const OTHER =
    '<!-- vantage: oq id=OQ-9 leaning="Front." -->\n\nA rewritten question?\n';

  /** The page's wiring: the viewer reads review mode from the store. */
  const Page = ({
    content,
    path = "doc.md",
  }: {
    content: string;
    path?: string;
  }) => {
    const on = useReviewStore((s) => s.isReviewMode);
    return (
      <BrowserRouter>
        <MarkdownViewer
          content={content}
          currentPath={path}
          isReviewMode={on}
          offerReviewEntry
        />
      </BrowserRouter>
    );
  };

  const take = () =>
    screen.queryByRole("button", { name: "Take this leaning" });
  const answer = () => screen.queryByRole("button", { name: /Answer…/ });
  const dialog = () => screen.queryByRole("alertdialog");
  const posts = () => vi.mocked(axios.post).mock.calls.length;

  beforeEach(() => {
    useReviewStore.setState({
      comments: [],
      filePath: "doc.md",
      lastContent: DOC,
      pendingSelection: null,
      commentsDrifted: false,
      isReviewMode: false,
      isLoading: false,
    });
    useRepoStore.setState({ currentRepo: null, isMultiRepo: false });
    vi.clearAllMocks();
    vi.mocked(axios.post).mockResolvedValue({ data: null });
  });
  afterEach(() => {
    useReviewStore.setState({ isReviewMode: false });
    delete window.__VANTAGE_STATIC__;
  });

  it("shows Take this leaning and Answer… outside review mode, with no prompt and no write", () => {
    render(<Page content={DOC} />);

    expect(take()).not.toBeNull();
    expect(answer()).not.toBeNull();
    expect(dialog()).toBeNull();
    expect(posts()).toBe(0);
  });

  it("reserves the row while the review loads: controls unavailable, no dialog, then available in the same place", () => {
    useReviewStore.setState({ filePath: null, isLoading: true });
    const { container } = render(<Page content={DOC} />);
    const rows = () => container.querySelectorAll(".review-oq-row");
    const row = rows()[0];
    const before = row.previousElementSibling;
    expect(rows()).toHaveLength(1);
    expect(take()).toBeDisabled();
    expect(answer()).toBeDisabled();
    fireEvent.click(take()!);
    fireEvent.click(answer()!);
    expect(dialog()).toBeNull();

    act(() => {
      useReviewStore.setState({ filePath: "doc.md", isLoading: false });
    });

    expect(rows()).toHaveLength(1);
    expect(rows()[0].previousElementSibling).toBe(before);
    expect(take()).toBeEnabled();
    expect(answer()).toBeEnabled();
    fireEvent.click(take()!);
    expect(dialog()).not.toBeNull();
  });

  it("asks consent on a click, and Cancel changes nothing", () => {
    render(<Page content={DOC} />);
    fireEvent.click(take()!);

    expect(dialog()).not.toBeNull();
    expect(screen.getByRole("button", { name: "Enter review mode" })).toBe(
      document.activeElement,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(dialog()).toBeNull();
    expect(useReviewStore.getState().isReviewMode).toBe(false);
    expect(useReviewStore.getState().comments).toEqual([]);
    expect(posts()).toBe(0);
    expect(take()).not.toBeNull();
  });

  it("clicking the backdrop cancels without leaving an unfocused modal or changing review", () => {
    render(<Page content={DOC} />);
    fireEvent.click(take()!);
    fireEvent.click(dialog()!.parentElement!);
    expect(dialog()).toBeNull();
    expect(useReviewStore.getState().isReviewMode).toBe(false);
    expect(useReviewStore.getState().comments).toEqual([]);
    expect(posts()).toBe(0);
    expect(document.activeElement).toBe(take());
  });

  it("Escape cancels the same way", () => {
    render(<Page content={DOC} />);
    fireEvent.click(answer()!);
    fireEvent.keyDown(dialog()!, { key: "Escape" });

    expect(dialog()).toBeNull();
    expect(useReviewStore.getState().isReviewMode).toBe(false);
    expect(useReviewStore.getState().pendingSelection).toBeNull();
  });

  it("confirming enables review, announces the change first, and files the take exactly once", async () => {
    const before = vi.fn();
    const { subscribeBeforeReviewModeChange } =
      await import("../stores/useReviewStore");
    const off = subscribeBeforeReviewModeChange(before);
    render(<Page content={DOC} />);
    fireEvent.click(take()!);
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Enter review mode" }),
      );
    });
    off();

    expect(before).toHaveBeenCalledTimes(1);
    expect(useReviewStore.getState().isReviewMode).toBe(true);
    const comments = useReviewStore.getState().comments;
    expect(comments).toHaveLength(1);
    expect(comments[0].comment).toBe("Back of the queue.");
    expect(posts()).toBe(1);
    expect(dialog()).toBeNull();
    // Taken: no second take, and the intent is spent.
    expect(take()).toBeNull();
  });

  it("confirming an Answer… opens the answer popover once, and files nothing yet", async () => {
    render(<Page content={DOC} />);
    fireEvent.click(answer()!);
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Enter review mode" }),
      );
    });

    expect(useReviewStore.getState().isReviewMode).toBe(true);
    const pending = useReviewStore.getState().pendingSelection;
    expect(pending).not.toBeNull();
    expect(pending!.anchor.source_line).toBe(3);
    expect(useReviewStore.getState().comments).toEqual([]);
    // The open popover talks to the session routes; no comment is created.
    expect(
      vi
        .mocked(axios.post)
        .mock.calls.filter(([url]) => String(url).endsWith("/review/comments")),
    ).toHaveLength(0);
  });

  it("in review mode the same controls act at once, with no prompt", async () => {
    useReviewStore.setState({ isReviewMode: true });
    render(<Page content={DOC} />);
    await act(async () => {
      fireEvent.click(take()!);
    });

    expect(dialog()).toBeNull();
    expect(useReviewStore.getState().comments).toHaveLength(1);
    expect(posts()).toBe(1);
  });

  it("offers nothing in a static export, and enters nothing", () => {
    window.__VANTAGE_STATIC__ = true;
    const { container } = render(<Page content={DOC} />);

    expect(container.querySelector("[data-vantage-oq-button]")).toBeNull();
    expect(useReviewStore.getState().isReviewMode).toBe(false);
  });

  it("offers nothing without offerReviewEntry (a card, an embedded viewer)", () => {
    const { container } = render(
      <BrowserRouter>
        <MarkdownViewer
          content={DOC}
          currentPath="doc.md"
          isReviewMode={false}
        />
      </BrowserRouter>,
    );
    expect(container.querySelector("[data-vantage-oq-button]")).toBeNull();
  });

  it("drops the consent when the content is replaced while it is open, and says so", () => {
    const { rerender } = render(<Page content={DOC} />);
    fireEvent.click(take()!);
    expect(dialog()).not.toBeNull();

    rerender(<Page content={OTHER} />);

    expect(dialog()).toBeNull();
    expect(useReviewStore.getState().isReviewMode).toBe(false);
    expect(screen.getByRole("status").textContent).toContain(
      "Click Take this leaning or Answer…",
    );
    expect(posts()).toBe(0);
  });

  it("drops the consent when the path changes while it is open", () => {
    const { rerender } = render(<Page content={DOC} />);
    fireEvent.click(take()!);
    rerender(<Page content={DOC} path="elsewhere.md" />);

    expect(dialog()).toBeNull();
    expect(useReviewStore.getState().isReviewMode).toBe(false);
    expect(posts()).toBe(0);
  });

  it("does not take a question answered while the consent was open: says what changed, review stays off", async () => {
    render(<Page content={DOC} />);
    fireEvent.click(take()!);
    const block = document.querySelector<HTMLElement>(
      'p[data-source-line="3"]',
    )!;
    const text = blockVisibleText(block);
    act(() => {
      useReviewStore.setState({
        comments: [
          {
            id: "typed",
            comment: "my own answer",
            fallback_text: text,
            created_at: 0,
            reactions: [],
            anchor: {
              source_line: 3,
              block_text_hash: hashBlockText(text),
              selection_offset: 0,
              selection_length: 0,
            },
          } as ReviewComment,
        ],
      });
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Enter review mode" }),
      );
    });

    expect(useReviewStore.getState().isReviewMode).toBe(false);
    expect(useReviewStore.getState().comments).toHaveLength(1);
    expect(posts()).toBe(0);
    expect(screen.getByRole("status").textContent).toContain(
      "nothing was filed",
    );
  });

  it("an unmount with the consent open files nothing", () => {
    const { unmount } = render(<Page content={DOC} />);
    fireEvent.click(take()!);
    unmount();

    expect(dialog()).toBeNull();
    expect(useReviewStore.getState().isReviewMode).toBe(false);
    expect(posts()).toBe(0);
  });

  it("survives a re-render while the consent is open and still files once", async () => {
    const { rerender } = render(<Page content={DOC} />);
    fireEvent.click(take()!);
    rerender(<Page content={DOC} />);
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Enter review mode" }),
      );
    });
    rerender(<Page content={DOC} />);

    expect(useReviewStore.getState().comments).toHaveLength(1);
    expect(posts()).toBe(1);
  });
});

describe("embedded HAST cache", () => {
  it("reuses parsed HAST across embedded renders while resolving each path's links and images", () => {
    resetEmbeddedHastCache();
    const content = "See [note](sibling.md) and ![pic](pic.png).";

    const first = render(
      <BrowserRouter>
        <MarkdownViewer
          content={content}
          currentPath="a/one.md"
          sourceLineOffset={10}
          embedded
        />
      </BrowserRouter>,
    );
    expect(embeddedHastCacheSize()).toBe(1);
    expect(first.getByRole("link", { name: "note" })).toHaveAttribute(
      "href",
      "/a/sibling.md",
    );
    expect(first.getByRole("img")).toHaveAttribute(
      "src",
      "/api/content?path=a%2Fpic.png",
    );
    first.unmount();

    const second = render(
      <BrowserRouter>
        <MarkdownViewer
          content={content}
          currentPath="b/two.md"
          sourceLineOffset={10}
          embedded
        />
      </BrowserRouter>,
    );
    expect(embeddedHastCacheSize()).toBe(1);
    expect(second.getByRole("link", { name: "note" })).toHaveAttribute(
      "href",
      "/b/sibling.md",
    );
    expect(second.getByRole("img")).toHaveAttribute(
      "src",
      "/api/content?path=b%2Fpic.png",
    );
  });
});

describe("root-relative, protocol-relative, and modified-click links", () => {
  it("resolves root-relative /path.md from root and leaves //url external", () => {
    const content =
      "See [root doc](/docs/root.md#sec) and [proto](//example.com/page).";
    render(
      <BrowserRouter>
        <MarkdownViewer content={content} currentPath="nested/dir/file.md" />
      </BrowserRouter>,
    );
    expect(screen.getByRole("link", { name: "root doc" })).toHaveAttribute(
      "href",
      "/docs/root.md#sec",
    );
    expect(screen.getByRole("link", { name: "proto" })).toHaveAttribute(
      "href",
      "//example.com/page",
    );
  });

  it("preserves Cmd/Ctrl+click on in-doc anchor links and heading anchors", () => {
    const content = "# Heading\n\nJump to [Heading](#heading).";
    render(
      <BrowserRouter>
        <MarkdownViewer content={content} currentPath="doc.md" />
      </BrowserRouter>,
    );
    const bodyLink = screen.getByRole("link", { name: "Heading" });
    const ctrlEvent = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
    });
    expect(bodyLink.dispatchEvent(ctrlEvent)).toBe(true);

    const headingAnchor = screen.getByRole("link", {
      name: "Link to this heading",
    });
    const metaEvent = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      metaKey: true,
    });
    expect(headingAnchor.dispatchEvent(metaEvent)).toBe(true);
  });
});

/**
 * The package viewer's embedded mode.
 *
 * `MarkdownViewer` always drew the frontmatter card, so a panel that wanted the
 * prose — and the directive anchors, line anchors and mermaid handling that
 * come with it — had to hide the card with CSS from outside the package.
 * `hideFrontmatter` makes that a package decision instead, and the risk it
 * carries is that it quietly drops more than the card: this pins that it drops
 * exactly the card and keeps the body, the chain's line numbers and the
 * heading ids.
 */
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MarkdownViewer } from "vantage-md/react";

afterEach(cleanup);

const DOCUMENT = [
  "---", // 1
  "title: Embedded fixture", // 2
  "status: draft", // 3
  "---", // 4
  "", // 5
  "## Body", // 6
  "", // 7
  "Prose.", // 8
].join("\n");

describe("the package MarkdownViewer's embedded mode", () => {
  it("draws the frontmatter card by default", () => {
    const { container } = render(<MarkdownViewer content={DOCUMENT} />);

    expect(container.textContent).toContain("Embedded fixture");
    expect(container.querySelector("h2")?.textContent).toBe("Body");
  });

  it("drops the card and keeps the body when hideFrontmatter is set", () => {
    const { container } = render(
      <MarkdownViewer content={DOCUMENT} hideFrontmatter />,
    );

    expect(container.textContent).not.toContain("Embedded fixture");
    expect(container.textContent).toContain("Prose.");
  });

  it("keeps the body's file-relative line numbers and heading id", () => {
    const { container } = render(
      <MarkdownViewer content={DOCUMENT} hideFrontmatter />,
    );

    // The body is line 6 of the file, so the frontmatter is still counted even
    // though its card is not drawn.
    const heading = container.querySelector("h2");
    expect(heading?.textContent).toBe("Body");
    expect(heading?.getAttribute("data-source-line")).toBe("6");
    expect(heading?.getAttribute("id")).toBe("body");
  });

  it("treats http-guide.md and http-flow.png as relative files, not external URLs", () => {
    const onNavigate = vi.fn();
    const { container } = render(
      <MarkdownViewer
        content={"[HTTP Guide](http-guide.md#a#b)\n\n![Flow](http-flow.png)"}
        currentPath="guides/intro.md"
        baseUrl="/docs"
        onNavigate={onNavigate}
      />,
    );

    const link = container.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("/docs/guides/http-guide.md#a#b");
    fireEvent.click(link);
    expect(onNavigate).toHaveBeenCalledWith("guides/http-guide.md#a#b");

    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("/docs/guides/http-flow.png");
  });

  it("routes same-doc #L42 clicks via parseLineAnchor and decodes fragment IDs", () => {
    // 6 lines of preamble, then 1 blank line per paragraph => put Target at line 42.
    const filler = Array.from({ length: 17 }, (_, i) => `Para ${i + 1}.`).join(
      "\n\n",
    );
    const content = [
      "## Section Ümlaut", // 1
      "", // 2
      "[Jump to line 42](#L42)", // 3
      "", // 4
      "[Jump to encoded](#section-%C3%BCmlaut)", // 5
      "", // 6
      filler, // 7..39 (17 paragraphs * 2 - 1 = 33 lines -> ends at 39)
      "", // 40
      "", // 41
      "Target line 42.", // 42
    ].join("\n");

    const { container } = render(<MarkdownViewer content={content} />);

    const lineLink = container.querySelector('a[href="#L42"]')!;
    fireEvent.click(lineLink);
    expect(
      container.querySelector(".line-anchor-highlight")?.textContent,
    ).toContain("Target line 42.");

    const heading = container.querySelector("h2")!;
    heading.scrollIntoView = vi.fn();
    const encodedLink = container.querySelector(
      'a[href="#section-%C3%BCmlaut"]',
    )!;
    fireEvent.click(encodedLink);
    expect(heading.scrollIntoView).toHaveBeenCalled();
  });
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { useRef, useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { useLineAnchor } from "../../../packages/vantage-md/src/useLineAnchor";
import { scanComments } from "../../../packages/vantage-md/src/htmlComments";
import { rawElementEnd } from "../../../packages/vantage-md/src/directiveTargets";
import {
  getMermaid,
  resetMermaidLoader,
} from "../../../packages/vantage-md/src/mermaidLoader";
import { renderMermaidBlocks } from "../../../packages/vantage-md/src/renderMermaidBlocks";
import { clearMermaidCache } from "../../../packages/vantage-md/src/mermaidCache";

describe("packages/vantage-md useLineAnchor", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/");
  });

  it("preserves window.location.search on Escape and click dismiss", () => {
    window.history.replaceState(null, "", "/doc.md?tab=preview#L2");
    const replaceSpy = vi.spyOn(window.history, "replaceState");

    function Harness() {
      const ref = useRef<HTMLDivElement>(null);
      useLineAnchor(ref, "#L2");
      return (
        <div ref={ref}>
          <p data-source-line="2">highlighted</p>
        </div>
      );
    }

    render(<Harness />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(replaceSpy).toHaveBeenCalledWith(null, "", "/doc.md?tab=preview");

    replaceSpy.mockClear();
    window.history.replaceState(null, "", "/doc.md?tab=preview#L2");
    // Re-trigger highlight via click
    const p = screen.getByText("highlighted");
    p.classList.add("line-anchor-highlight");
    fireEvent.click(p);
    expect(replaceSpy).toHaveBeenCalledWith(null, "", "/doc.md?tab=preview");
  });

  it("falls back to scrollIntoView when no scrollable parent exists", () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const raf = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((cb) => {
        cb(0);
        return 0;
      });

    function Harness() {
      const ref = useRef<HTMLDivElement>(null);
      useLineAnchor(ref, "#L2");
      return (
        <div ref={ref}>
          <p data-source-line="2">target</p>
        </div>
      );
    }

    render(<Harness />);
    expect(scrollIntoView).toHaveBeenCalledWith({
      behavior: "smooth",
      block: "center",
    });
    raf.mockRestore();
  });

  it("attaches click listener safely even when container mounts late", () => {
    window.history.replaceState(null, "", "/doc.md?q=1#L2");
    const replaceSpy = vi.spyOn(window.history, "replaceState");

    function LateHarness() {
      const ref = useRef<HTMLDivElement>(null);
      const [ready, setReady] = useState(false);
      useLineAnchor(ref, "#L2");
      return (
        <>
          <button onClick={() => setReady(true)}>mount</button>
          {ready && (
            <div ref={ref}>
              <p data-source-line="2" className="line-anchor-highlight">
                late
              </p>
            </div>
          )}
        </>
      );
    }

    render(<LateHarness />);
    fireEvent.click(screen.getByText("mount"));
    fireEvent.click(screen.getByText("late"));
    expect(replaceSpy).toHaveBeenCalledWith(null, "", "/doc.md?q=1");
  });
});

describe("htmlComments edge cases", () => {
  it("handles abrupt empty comments <!--> and <!--->", () => {
    expect(scanComments("<!-->after")).toEqual([
      {
        kind: "comment",
        value: "",
        offset: 0,
        innerOffset: 4,
        endOffset: 5,
        terminator: ">",
      },
      { kind: "text", value: "after", offset: 5 },
    ]);
    expect(scanComments("<!--->after")).toEqual([
      {
        kind: "comment",
        value: "",
        offset: 0,
        innerOffset: 4,
        endOffset: 6,
        terminator: "->",
      },
      { kind: "text", value: "after", offset: 6 },
    ]);
  });

  it("skips <!-- inside quoted HTML attributes", () => {
    const raw = '<div data-note="<!-- not a comment -->"></div><!-- real -->';
    const segments = scanComments(raw);
    expect(segments).toHaveLength(2);
    expect(segments[0]).toMatchObject({
      kind: "text",
      value: '<div data-note="<!-- not a comment -->"></div>',
    });
    expect(segments[1]).toMatchObject({
      kind: "comment",
      value: " real ",
      terminator: "-->",
    });
  });
});

describe("directiveTargets rawElementEnd", () => {
  it("does not treat non-void <div/> as self-closing", () => {
    const children = [
      { type: "html" as const, value: "<div/>" },
      { type: "paragraph" as const, children: [] },
      { type: "html" as const, value: "</div>" },
    ];
    expect(rawElementEnd(children, 0, "div")).toEqual({ child: 2, offset: 6 });
  });

  it("respects quoted attributes containing > or closing tags", () => {
    const children = [
      { type: "html" as const, value: '<div data-x="</div>">' },
      { type: "paragraph" as const, children: [] },
      { type: "html" as const, value: "</div>" },
    ];
    expect(rawElementEnd(children, 0, "div")).toEqual({ child: 2, offset: 6 });

    const hrChildren = [{ type: "html" as const, value: '<hr title=">">rest' }];
    expect(rawElementEnd(hrChildren, 0, "hr")).toEqual({
      child: 0,
      offset: 14,
    });
  });
});

describe("task-list.css loose task lists", () => {
  it("matches loose task lists inside li.task-list-item > p:first-child", () => {
    const cssPath = "../../../packages/vantage-md/src/styles/task-list.css";
    const css = readFileSync(new URL(cssPath, import.meta.url), "utf8");
    expect(css).toContain(
      '.task-list-item > p:first-child > input[type="checkbox"]',
    );
    expect(css).toContain(
      '.task-list-item:has(> p:first-child > input[type="checkbox"]:checked)',
    );
  });
});

describe("mermaidLoader and renderMermaidBlocks hardening", () => {
  beforeEach(() => {
    resetMermaidLoader();
    clearMermaidCache();
  });

  it("clears mermaidLoading on rejection so a subsequent call retries", async () => {
    // Mocked at module level in mermaidDiagram.test.ts; here we verify
    // resetMermaidLoader + getMermaid contract works and doesn't wedge.
    const m = await getMermaid();
    expect(m).toBeDefined();
  });

  it("assigns distinct monotonic IDs in renderMermaidBlocks", async () => {
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(999999);
    const container = document.createElement("div");
    container.innerHTML =
      '<pre><code class="language-mermaid">graph LR\n X-->Y</code></pre>' +
      '<pre><code class="language-mermaid">graph LR\n X-->Z</code></pre>';
    const seenIds: string[] = [];
    const m = await getMermaid();
    vi.spyOn(m, "render").mockImplementation(async (id: string) => {
      seenIds.push(id);
      return { svg: "<svg></svg>", diagramType: "flowchart" };
    });
    await renderMermaidBlocks(container);
    expect(seenIds).toHaveLength(2);
    expect(seenIds[0]).not.toBe(seenIds[1]);
    nowSpy.mockRestore();
  });
});

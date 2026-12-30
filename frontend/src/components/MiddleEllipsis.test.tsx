import { render } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { MiddleEllipsis } from "./MiddleEllipsis";

function mockWidths(
  container: HTMLElement,
  containerWidth: number,
  measureWidth: (text: string) => number,
) {
  Object.defineProperty(container, "clientWidth", {
    configurable: true,
    get: () => containerWidth,
  });
  const measure = container.querySelector('[aria-hidden="true"]')!;
  Object.defineProperty(measure, "scrollWidth", {
    configurable: true,
    get: () => measureWidth(measure.textContent ?? ""),
  });
}

describe("MiddleEllipsis", () => {
  it("leaves full text without title when container width is zero", () => {
    const { container } = render(
      <MiddleEllipsis text="very-long-filename.md" />,
    );
    const outer = container.firstElementChild as HTMLElement;
    mockWidths(outer, 0, (t) => t.length * 10);

    // Trigger resize/re-measure by re-rendering with same/new text
    const { container: c2 } = render(
      <MiddleEllipsis text="another-long-file.md" />,
    );
    const outer2 = c2.firstElementChild as HTMLElement;
    expect(outer2.textContent).toBe("another-long-file.md");
    expect(outer2.getAttribute("title")).toBeNull();
  });

  it("handles dotless strings without producing a result longer than the input", () => {
    const text = "abcdefghijklmno";
    // Set clientWidth=80 and scrollWidth=len*10 before mount via prototype
    const origClientWidth = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "clientWidth",
    );
    const origScrollWidth = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "scrollWidth",
    );
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get() {
        return 80;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "scrollWidth", {
      configurable: true,
      get() {
        return (this.textContent ?? "").length * 10;
      },
    });

    try {
      const { container } = render(<MiddleEllipsis text={text} />);
      const outer = container.firstElementChild as HTMLElement;
      const displayed = outer.firstElementChild!.textContent!;
      expect(displayed).toContain("…");
      expect(displayed.length).toBeLessThan(text.length);
      expect(outer.getAttribute("title")).toBe(text);
    } finally {
      if (origClientWidth) {
        Object.defineProperty(
          HTMLElement.prototype,
          "clientWidth",
          origClientWidth,
        );
      }
      if (origScrollWidth) {
        Object.defineProperty(
          HTMLElement.prototype,
          "scrollWidth",
          origScrollWidth,
        );
      }
    }
  });

  it("does not mangle short strings (<= 5 chars) when overflowing", () => {
    const origClientWidth = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "clientWidth",
    );
    const origScrollWidth = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "scrollWidth",
    );
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get() {
        return 10;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "scrollWidth", {
      configurable: true,
      get() {
        return (this.textContent ?? "").length * 10;
      },
    });

    try {
      const { container } = render(<MiddleEllipsis text="ab" />);
      const outer = container.firstElementChild as HTMLElement;
      expect(outer.firstElementChild!.textContent).toBe("ab");
    } finally {
      if (origClientWidth) {
        Object.defineProperty(
          HTMLElement.prototype,
          "clientWidth",
          origClientWidth,
        );
      }
      if (origScrollWidth) {
        Object.defineProperty(
          HTMLElement.prototype,
          "scrollWidth",
          origScrollWidth,
        );
      }
    }
  });
});

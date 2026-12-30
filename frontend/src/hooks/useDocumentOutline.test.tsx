import { describe, it, expect, vi } from "vitest";
import { useRef } from "react";
import { render } from "@testing-library/react";
import { useDocumentOutline } from "./useDocumentOutline";

function OutlineHarness() {
  const ref = useRef<HTMLDivElement>(null);
  useDocumentOutline(ref, true);
  return (
    <div ref={ref} style={{ overflow: "auto" }}>
      <h1 id="a">Alpha</h1>
      <p>Body</p>
    </div>
  );
}

describe("useDocumentOutline", () => {
  it("cancels scheduled scroll/resize requestAnimationFrame on unmount", () => {
    const cancelSpy = vi.spyOn(window, "cancelAnimationFrame");
    const rafSpy = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation(() => 77);
    try {
      const { unmount } = render(<OutlineHarness />);
      rafSpy.mockClear();
      window.dispatchEvent(new Event("resize"));
      expect(rafSpy).toHaveBeenCalledWith(expect.any(Function));
      unmount();
      expect(cancelSpy).toHaveBeenCalledWith(77);
    } finally {
      rafSpy.mockRestore();
      cancelSpy.mockRestore();
    }
  });
});

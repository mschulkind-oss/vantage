import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render } from "@testing-library/react";
import { createRef } from "react";
import { ReviewStripe } from "./ReviewStripe";
import type { ReviewComment } from "../types";

const activeComment: ReviewComment = {
  id: "c1",
  selected_text: "hello",
  fallback_text: "hello",
  comment: "fix this",
  resolved: false,
  anchor: {
    block_text_hash: "h1",
    block_index: 0,
    context_before: "",
    context_after: "",
  },
  reactions: [],
  created_at: 1,
};

describe("ReviewStripe", () => {
  let rafQueue: FrameRequestCallback[] = [];
  let rafCalls = 0;
  let observeCalls = 0;

  beforeEach(() => {
    rafQueue = [];
    rafCalls = 0;
    observeCalls = 0;

    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((cb: FrameRequestCallback) => {
        rafCalls += 1;
        rafQueue.push(cb);
        return rafCalls;
      }),
    );
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {
          observeCalls += 1;
        }
        disconnect() {}
        unobserve() {}
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("does not re-enter requestAnimationFrame or ResizeObserver when active comments are present", () => {
    const container = document.createElement("div");
    Object.defineProperty(container, "scrollHeight", { value: 1000 });
    Object.defineProperty(container, "clientHeight", { value: 500 });
    const markerTarget = document.createElement("div");
    markerTarget.setAttribute("data-review-inline-comment", "c1");
    Object.defineProperty(markerTarget, "offsetTop", { value: 100 });
    Object.defineProperty(markerTarget, "offsetHeight", { value: 40 });
    container.appendChild(markerTarget);

    const scrollRef = createRef<HTMLElement | null>();
    (scrollRef as { current: HTMLElement | null }).current = container;

    const comments = [activeComment];
    render(<ReviewStripe scrollRef={scrollRef} comments={comments} />);

    // Flush up to 10 animation frames. With an unmemoized `active` array,
    // each measureMarkers() -> setMarkers() re-render schedules another RAF
    // and tears down/re-attaches the ResizeObserver indefinitely.
    for (let frame = 0; frame < 10 && rafQueue.length > 0; frame++) {
      const pending = rafQueue.splice(0);
      act(() => {
        for (const cb of pending) cb(performance.now());
      });
    }

    expect(rafCalls).toBe(1);
    expect(observeCalls).toBeLessThanOrEqual(2);
  });

  it("computes marker offsets from getBoundingClientRect instead of offsetTop", () => {
    const container = document.createElement("div");
    Object.defineProperty(container, "scrollHeight", { value: 1000 });
    Object.defineProperty(container, "clientHeight", { value: 500 });
    Object.defineProperty(container, "scrollTop", { value: 100 });
    container.getBoundingClientRect = () =>
      ({ top: 50, height: 500 }) as DOMRect;

    const markerTarget = document.createElement("div");
    markerTarget.setAttribute("data-review-inline-comment", "c1");
    // Deliberately bogus offsetTop that would be wrong if used.
    Object.defineProperty(markerTarget, "offsetTop", { value: 900 });
    Object.defineProperty(markerTarget, "offsetHeight", { value: 10 });
    markerTarget.getBoundingClientRect = () =>
      ({ top: 250, height: 40 }) as DOMRect;
    container.appendChild(markerTarget);

    const scrollRef = createRef<HTMLElement | null>();
    (scrollRef as { current: HTMLElement | null }).current = container;

    const { container: rendered } = render(
      <ReviewStripe scrollRef={scrollRef} comments={[activeComment]} />,
    );
    const pending = rafQueue.splice(0);
    act(() => {
      for (const cb of pending) cb(performance.now());
    });

    const marker = rendered.querySelector(
      ".review-stripe-marker",
    ) as HTMLElement;
    expect(marker).not.toBeNull();
    // top = (250 - 50) + 100 = 300 -> 30% of 1000
    expect(marker.style.top).toBe("30%");
    expect(marker.style.height).toBe("4%");
  });

  it("does not hijack Cmd+[ / Ctrl+[ / Alt+[ shortcuts", () => {
    const container = document.createElement("div");
    Object.defineProperty(container, "scrollHeight", { value: 1000 });
    Object.defineProperty(container, "clientHeight", { value: 500 });
    container.scrollTo = vi.fn();
    container.getBoundingClientRect = () =>
      ({ top: 0, height: 500 }) as DOMRect;

    const markerTarget = document.createElement("div");
    markerTarget.setAttribute("data-review-inline-comment", "c1");
    markerTarget.getBoundingClientRect = () =>
      ({ top: 200, height: 40 }) as DOMRect;
    container.appendChild(markerTarget);

    const scrollRef = createRef<HTMLElement | null>();
    (scrollRef as { current: HTMLElement | null }).current = container;

    render(<ReviewStripe scrollRef={scrollRef} comments={[activeComment]} />);
    const pending = rafQueue.splice(0);
    act(() => {
      for (const cb of pending) cb(performance.now());
    });

    for (const mod of [
      { metaKey: true },
      { ctrlKey: true },
      { altKey: true },
    ]) {
      const ev = new KeyboardEvent("keydown", {
        key: "[",
        cancelable: true,
        ...mod,
      });
      document.dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(false);
    }
    expect(container.scrollTo).not.toHaveBeenCalled();

    const plain = new KeyboardEvent("keydown", { key: "[", cancelable: true });
    document.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(true);
    expect(container.scrollTo).toHaveBeenCalledTimes(1);
  });

  it("cleans up drag listeners on unmount", () => {
    const container = document.createElement("div");
    Object.defineProperty(container, "scrollHeight", { value: 1000 });
    Object.defineProperty(container, "clientHeight", { value: 500 });
    let scrollTopVal = 0;
    Object.defineProperty(container, "scrollTop", {
      get: () => scrollTopVal,
      set: (v: number) => {
        scrollTopVal = v;
      },
    });

    const markerTarget = document.createElement("div");
    markerTarget.setAttribute("data-review-inline-comment", "c1");
    container.appendChild(markerTarget);

    const scrollRef = createRef<HTMLElement | null>();
    (scrollRef as { current: HTMLElement | null }).current = container;

    const { container: rendered, unmount } = render(
      <ReviewStripe scrollRef={scrollRef} comments={[activeComment]} />,
    );
    const viewport = rendered.querySelector(
      ".review-stripe-viewport",
    ) as HTMLElement;
    expect(viewport).not.toBeNull();

    act(() => {
      viewport.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, clientY: 10 }),
      );
    });

    unmount();

    act(() => {
      document.dispatchEvent(new MouseEvent("mousemove", { clientY: 100 }));
      document.dispatchEvent(new MouseEvent("mouseup"));
    });

    expect(scrollTopVal).toBe(0);
  });
});

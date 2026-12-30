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
});

/**
 * SPIKE (throwaway): following a link inside the document without losing the
 * question you were reading.
 *
 * - **Peek.** Hover a link to another part of this document for a moment and
 *   the section it points at shows in a card beside the link. Move into the
 *   card to scroll it; move away and it goes. A switch in the bottom corner
 *   turns it off, remembered in this browser.
 * - **Back pill.** Click such a link and the page jumps as it always has, and a
 *   pill, *↩ Back to OQ-GT2*, stays at the bottom of the pane until you use
 *   it, press Esc, or follow another link.
 *
 * Same-document links only: a link into another document would have to fetch
 * and render that document first.
 */
import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { readPreference, writePreference } from "../lib/preferences";

const PEEK_KEY = "vantage:spikePeek" as const;
const QUESTION = "[data-vantage-oq], [data-vantage-question]";
const HEADING = /^H([1-6])$/;
/** How many blocks a peek copies after a heading, at most. */
const PEEK_BLOCKS = 14;

interface Origin {
  scrollTop: number;
  label: string;
  /** The question or heading to flash on the way back. */
  element: HTMLElement | null;
}

interface Peek {
  html: string;
  title: string;
  target: HTMLElement;
  x: number;
  y: number;
  below: boolean;
}

/** The element this document's link points at, or null for any other link. */
function targetOf(a: HTMLAnchorElement, root: HTMLElement): HTMLElement | null {
  const raw = a.getAttribute("href");
  if (raw === null || a.classList.contains("heading-anchor")) return null;
  let url: URL;
  try {
    url = new URL(raw, window.location.href);
  } catch {
    return null;
  }
  if (url.hash.length < 2) return null;
  if (url.origin !== window.location.origin) return null;
  if (decodeURI(url.pathname) !== decodeURI(window.location.pathname))
    return null;
  const id = decodeURIComponent(url.hash.slice(1));
  const el = document.getElementById(id);
  return el !== null && root.contains(el) ? el : null;
}

/** What to call the place a link was followed from. */
function originOf(
  a: HTMLElement,
  root: HTMLElement,
): Omit<Origin, "scrollTop"> {
  const q =
    a.closest<HTMLElement>(QUESTION) ??
    a.closest<HTMLElement>("li")?.querySelector<HTMLElement>(QUESTION) ??
    null;
  if (q !== null && root.contains(q)) {
    const unit = q.closest<HTMLElement>("li") ?? q;
    const strong = unit.querySelector("strong")?.textContent ?? "";
    const id = /\b[A-Z][A-Z0-9]*-[A-Z0-9]+\b/.exec(strong)?.[0];
    return { label: id ?? "the question", element: unit };
  }
  // The nearest heading above the link.
  const headings = [...root.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6")];
  let last: HTMLElement | null = null;
  for (const h of headings) {
    if (h.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING)
      last = h;
    else break;
  }
  return {
    label:
      last?.textContent?.replace(/^#/, "").trim().slice(0, 40) ||
      "where you were",
    element: last,
  };
}

/** A copy of the section `target` starts, ids and viewer controls removed. */
function sectionHtml(target: HTMLElement): { html: string; title: string } {
  const box = document.createElement("div");
  const m = HEADING.exec(target.tagName);
  const bare = target.cloneNode(true) as HTMLElement;
  bare.querySelector(".heading-anchor")?.remove();
  let title = bare.textContent?.trim() ?? "";
  if (m !== null) {
    const level = Number(m[1]);
    box.appendChild(target.cloneNode(true));
    let n = target.nextElementSibling;
    for (let i = 0; n !== null && i < PEEK_BLOCKS; i += 1) {
      const hm = HEADING.exec(n.tagName);
      if (hm !== null && Number(hm[1]) <= level) break;
      box.appendChild(n.cloneNode(true));
      n = n.nextElementSibling;
    }
  } else {
    const unit =
      target.closest<HTMLElement>("li") ??
      target.closest<HTMLElement>("p, blockquote, table, pre, div") ??
      target;
    box.appendChild(unit.cloneNode(true));
    title = unit.querySelector("strong")?.textContent?.trim() ?? title;
  }
  for (const el of box.querySelectorAll("[id]")) el.removeAttribute("id");
  for (const el of box.querySelectorAll(
    "[data-vantage-oq-button], .heading-anchor, button",
  ))
    el.remove();
  return { html: box.innerHTML, title: title.replace(/#$/, "").trim() };
}

export const SpikeLinkAssist: React.FC<{
  containerRef: RefObject<HTMLElement | null>;
}> = ({ containerRef }) => {
  const [origin, setOrigin] = useState<Origin | null>(null);
  const [peek, setPeek] = useState<Peek | null>(null);
  const [peekOn, setPeekOn] = useState(
    () => readPreference(PEEK_KEY) !== "off",
  );
  const showTimer = useRef<number | undefined>(undefined);
  const hideTimer = useRef<number | undefined>(undefined);

  const scroller = useCallback((): HTMLElement | null => {
    // The pane that scrolls: the nearest ancestor that overflows.
    let el: HTMLElement | null = containerRef.current;
    while (el !== null) {
      const o = getComputedStyle(el).overflowY;
      if ((o === "auto" || o === "scroll") && el.scrollHeight > el.clientHeight)
        return el;
      el = el.parentElement;
    }
    return document.scrollingElement as HTMLElement | null;
  }, [containerRef]);

  // Clicks: remember where the reader was, then let the jump happen.
  useEffect(() => {
    const root = containerRef.current;
    if (root === null) return;
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a[href]");
      if (a === null || !root.contains(a)) return;
      if (targetOf(a, root) === null) return;
      const s = scroller();
      setPeek(null);
      setOrigin({ scrollTop: s?.scrollTop ?? 0, ...originOf(a, root) });
    };
    root.addEventListener("click", onClick, true);
    return () => root.removeEventListener("click", onClick, true);
  }, [containerRef, scroller]);

  // Hover: peek at the section a link points to.
  useEffect(() => {
    const root = containerRef.current;
    if (root === null || !peekOn) return;
    const over = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a[href]");
      if (a === null || !root.contains(a)) return;
      const target = targetOf(a, root);
      if (target === null) return;
      window.clearTimeout(hideTimer.current);
      window.clearTimeout(showTimer.current);
      showTimer.current = window.setTimeout(() => {
        const r = a.getBoundingClientRect();
        const below = r.top < window.innerHeight / 2;
        setPeek({
          ...sectionHtml(target),
          target,
          x: Math.min(r.left, window.innerWidth - 600),
          y: below ? r.bottom + 6 : r.top - 6,
          below,
        });
      }, 350);
    };
    const out = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest("a[href]");
      if (a === null) return;
      window.clearTimeout(showTimer.current);
      hideTimer.current = window.setTimeout(() => setPeek(null), 250);
    };
    root.addEventListener("mouseover", over);
    root.addEventListener("mouseout", out);
    return () => {
      root.removeEventListener("mouseover", over);
      root.removeEventListener("mouseout", out);
      window.clearTimeout(showTimer.current);
    };
  }, [containerRef, peekOn]);

  // Esc closes the peek, then the pill.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (peek !== null) setPeek(null);
      else if (origin !== null) setOrigin(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [peek, origin]);

  const back = () => {
    if (origin === null) return;
    scroller()?.scrollTo({ top: origin.scrollTop, behavior: "smooth" });
    const el = origin.element;
    if (el !== null) {
      el.classList.add("spike-oq-flash");
      window.setTimeout(() => el.classList.remove("spike-oq-flash"), 1200);
    }
    setOrigin(null);
  };

  const togglePeek = () => {
    const next = !peekOn;
    writePreference(PEEK_KEY, next ? "on" : "off");
    setPeekOn(next);
    setPeek(null);
  };

  return createPortal(
    <>
      {peek !== null && (
        <div
          role="dialog"
          aria-label={`Peek: ${peek.title}`}
          onMouseEnter={() => window.clearTimeout(hideTimer.current)}
          onMouseLeave={() => {
            hideTimer.current = window.setTimeout(() => setPeek(null), 250);
          }}
          style={{
            left: Math.max(8, peek.x),
            top: peek.below ? peek.y : undefined,
            bottom: peek.below ? undefined : window.innerHeight - peek.y,
          }}
          className="fixed z-50 w-[36rem] max-w-[calc(100vw-16px)] overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-800"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-[12px] text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
            <span className="truncate">Peek · {peek.title}</span>
            <button
              type="button"
              className="ml-auto shrink-0 text-blue-600 hover:underline dark:text-blue-400"
              onClick={() => {
                const s = scroller();
                setOrigin({
                  scrollTop: s?.scrollTop ?? 0,
                  label: "where you were",
                  element: null,
                });
                peek.target.scrollIntoView({
                  behavior: "smooth",
                  block: "start",
                });
                setPeek(null);
              }}
            >
              Go there
            </button>
          </div>
          <div
            className="prose prose-slate prose-sm dark:prose-invert max-h-[45vh] max-w-none overflow-y-auto px-4 py-2 prose-code:before:content-none prose-code:after:content-none prose-code:rounded prose-code:bg-slate-100 prose-code:px-1 prose-code:font-normal dark:prose-code:bg-slate-700"
            // A copy of this page's own rendered, already-sanitized markup.
            dangerouslySetInnerHTML={{ __html: peek.html }}
          />
        </div>
      )}
      <div className="spike-corner fixed right-6 bottom-6 z-40 flex items-center gap-2">
        {origin !== null && (
          <span className="flex items-center overflow-hidden rounded-full bg-slate-900 text-[13px] text-white shadow-lg dark:bg-slate-100 dark:text-slate-900">
            <button
              type="button"
              onClick={back}
              className="px-3 py-1.5 font-medium hover:bg-slate-700 dark:hover:bg-slate-300"
            >
              ↩ Back to {origin.label}
            </button>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => setOrigin(null)}
              className="border-l border-slate-700 px-2 py-1.5 hover:bg-slate-700 dark:border-slate-300 dark:hover:bg-slate-300"
            >
              ×
            </button>
          </span>
        )}
        <button
          type="button"
          onClick={togglePeek}
          title="Spike: show the section a link points to when you hover it"
          className="rounded-full border border-slate-200 bg-white/90 px-2 py-1 text-[11px] text-slate-500 shadow-sm hover:text-slate-800 dark:border-slate-700 dark:bg-slate-800/90 dark:text-slate-400"
        >
          Peek on hover: {peekOn ? "on" : "off"}
        </button>
      </div>
    </>,
    document.body,
  );
};

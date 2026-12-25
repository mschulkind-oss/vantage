import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { resolveOqPreview, type OqPreview } from "vantage-md/planning";
import {
  LINK_FRAGMENT_ATTR,
  LINK_TARGET_ATTR,
} from "../hooks/usePlanningLinkBadges";
import { anchoredMenuPosition } from "../lib/popoverPosition";
import { usePlanningRepo, usePlanningStore } from "../stores/usePlanningStore";

/**
 * The Open Question hover card (`docs/design/oq-hover-preview.md` §2): what a
 * link to an `OQ-…` reference previews, drawn beside the link. One layer owns
 * every card and its timers; no `MarkdownViewer` or question card keeps any
 * hover state of its own, so a link stays a plain link.
 *
 * Pointer and keyboard are different: a pointer dwells, then opens the card
 * after 300 ms and closes it 150 ms after it leaves the link and the card, so
 * the pointer can cross onto the card to scroll it. Keyboard focus opens it at
 * once. Tab is not intercepted: the card is portaled to the end of the page, so
 * Tab from the link leaves it and closes the card.
 */

/** The pointer's dwell on a link before its card opens. */
const OPEN_DELAY_MS = 300;
/** The grace after the pointer leaves the link and the card, before a close. */
const CLOSE_DELAY_MS = 150;
/** The card's width at most, and the gutter kept from the window. */
const CARD_WIDTH = 440;
const MARGIN = 8;

const LINK_SELECTOR = `a[${LINK_TARGET_ATTR}]`;

/** The card that is up: the link it belongs to, what it shows, and a key. */
interface Active {
  anchor: HTMLAnchorElement;
  preview: OqPreview;
  serial: number;
  /** The route the card was drawn on. A card from an earlier route is not shown. */
  routeKey: string;
}

/** The link a rendered Markdown link carrying a planning target is, if any. */
function linkOf(node: EventTarget | null): HTMLAnchorElement | null {
  if (!(node instanceof Element)) return null;
  // An `<a>` inside an `<svg>` is an SVGAElement, which is not an anchor here.
  const el = node.closest(LINK_SELECTOR);
  return el instanceof HTMLAnchorElement ? el : null;
}

/** Whether `node` is `root` or inside it. */
function within(root: Element | null, node: EventTarget | null): boolean {
  return root !== null && node instanceof Node && root.contains(node);
}

const PILL: Record<"open" | "blocked" | "answered" | "ruled", string> = {
  open: "bg-accent-wash text-accent",
  blocked: "bg-danger-wash text-danger",
  answered: "bg-success-wash text-success",
  ruled: "bg-surface-subtle text-body",
};

function pillOf(preview: OqPreview): { label: string; tone: string } | null {
  switch (preview.kind) {
    case "live-question":
      return {
        label: { open: "Open", blocked: "Blocked", answered: "Answered" }[
          preview.state
        ],
        tone: PILL[preview.state],
      };
    case "ledger-entry":
      return { label: "Ruled", tone: PILL.ruled };
    case "unstructured-mention":
      return null;
  }
}

export function OqPreviewLayer() {
  const [active, setActive] = useState<Active | null>(null);
  const activeRef = useRef<Active | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const panelId = useId();
  const repo = usePlanningRepo();
  const repoRef = useRef(repo);
  const location = useLocation();
  const live =
    active !== null && active.routeKey === location.key ? active : null;
  const openTimer = useRef<number | null>(null);
  const closeTimer = useRef<number | null>(null);
  /** Whether the last interaction was a pointer's, so its focus is ignored. */
  const pointerRef = useRef(false);
  /**
   * Whether a press is down inside the card. Pressing text that cannot take
   * focus blurs whatever held it, and that blur is not a reason to close.
   */
  const pressInCardRef = useRef(false);
  /** Set while this layer itself moves focus back to a link. */
  const restoringRef = useRef(false);
  const serial = useRef(0);
  /** The route the page is on, as the last effect saw it. */
  const keyRef = useRef(location.key);
  /** The anchor whose `aria-describedby` this layer put there. */
  const describedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    repoRef.current = repo;
  }, [repo]);

  const cancelOpen = useCallback(() => {
    if (openTimer.current !== null) {
      window.clearTimeout(openTimer.current);
      openTimer.current = null;
    }
  }, []);

  const cancelClose = useCallback(() => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);

  /** Take the card down now. Timers are the caller's to cancel. */
  const close = useCallback(() => {
    describedRef.current?.removeAttribute("aria-describedby");
    describedRef.current = null;
    activeRef.current = null;
    setActive(null);
  }, []);

  /** Take the card down now, and drop every pending open or close with it. */
  const dismiss = useCallback(() => {
    cancelOpen();
    cancelClose();
    close();
  }, [cancelOpen, cancelClose, close]);

  /** Draw the card for `anchor`, or nothing when it names no preview. */
  const show = useCallback(
    (anchor: HTMLAnchorElement) => {
      cancelClose();
      const current = repoRef.current;
      const load =
        current === null
          ? undefined
          : usePlanningStore.getState().byRepo[current];
      if (load === undefined || load.status !== "ready") return;
      const preview = resolveOqPreview(
        load.index,
        anchor.getAttribute(LINK_TARGET_ATTR) ?? "",
        anchor.getAttribute(LINK_FRAGMENT_ATTR),
        anchor.textContent ?? "",
      );
      if (preview === null) return;
      describedRef.current?.removeAttribute("aria-describedby");
      anchor.setAttribute("aria-describedby", panelId);
      describedRef.current = anchor;
      serial.current += 1;
      const next = {
        anchor,
        preview,
        serial: serial.current,
        routeKey: keyRef.current,
      };
      activeRef.current = next;
      setActive(next);
    },
    [cancelClose, panelId],
  );

  /** The pointer dwelled on `anchor`: open its card after the delay. */
  const schedule = useCallback(
    (anchor: HTMLAnchorElement) => {
      cancelOpen();
      openTimer.current = window.setTimeout(() => {
        openTimer.current = null;
        show(anchor);
      }, OPEN_DELAY_MS);
    },
    [cancelOpen, show],
  );

  /** The pointer left the link and the card: close after the grace period. */
  const startClose = useCallback(() => {
    if (activeRef.current === null || closeTimer.current !== null) return;
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      close();
    }, CLOSE_DELAY_MS);
  }, [close]);

  // A route change takes the card down with the page it was drawn over. The
  // render below shows nothing for a card from an earlier route.
  useEffect(() => {
    keyRef.current = location.key;
    cancelOpen();
    cancelClose();
    describedRef.current?.removeAttribute("aria-describedby");
    describedRef.current = null;
    activeRef.current = null;
  }, [location.key, cancelOpen, cancelClose]);

  useEffect(() => {
    const inCard = (node: EventTarget | null) => within(cardRef.current, node);

    // A drag that starts in the page or the card is a selection, not a hover:
    // the pointer's buttons are down, so its moves decide nothing until up.
    const onOver = (e: PointerEvent) => {
      if (e.buttons) return;
      if (inCard(e.target)) {
        cancelClose();
        return;
      }
      const link = linkOf(e.target);
      if (link !== null) {
        if (activeRef.current?.anchor === link) {
          cancelClose();
          cancelOpen();
          return;
        }
        // Another link: the card that is up closes, and this one opens after
        // its own dwell.
        startClose();
        schedule(link);
        return;
      }
      cancelOpen();
      startClose();
    };

    const onOut = (e: PointerEvent) => {
      if (e.buttons) return;
      const to = e.relatedTarget;
      const from = linkOf(e.target);
      if (from !== null && !within(from, to)) cancelOpen();
      if (within(activeRef.current?.anchor ?? null, to) || inCard(to)) return;
      startClose();
    };

    const onUp = (e: PointerEvent) => {
      pressInCardRef.current = false;
      if (
        inCard(e.target) ||
        within(activeRef.current?.anchor ?? null, e.target)
      ) {
        cancelClose();
        return;
      }
      startClose();
    };

    const onDown = (e: PointerEvent) => {
      if (inCard(e.target)) {
        pressInCardRef.current = true;
        return;
      }
      pressInCardRef.current = false;
      pointerRef.current = true;
      dismiss();
    };

    const onFocusIn = (e: FocusEvent) => {
      if (restoringRef.current) return;
      if (pointerRef.current) {
        // The focus a click just made: a press opens nothing.
        pointerRef.current = false;
        return;
      }
      if (inCard(e.target)) {
        cancelClose();
        return;
      }
      const link = linkOf(e.target);
      if (link === null) return;
      cancelOpen();
      show(link);
    };

    const onFocusOut = (e: FocusEvent) => {
      const current = activeRef.current;
      if (current === null) return;
      // A press inside the card blurs the link (or the page) with no new focus.
      if (pressInCardRef.current) return;
      // Only focus leaving the link or the card matters; blur elsewhere on the
      // page says nothing about the card.
      if (!within(current.anchor, e.target) && !inCard(e.target)) return;
      if (within(current.anchor, e.relatedTarget) || inCard(e.relatedTarget))
        return;
      dismiss();
    };

    const onKey = (e: KeyboardEvent) => {
      // Whatever a pointer did last, this is the keyboard's turn now.
      pointerRef.current = false;
      if (e.key !== "Escape") return;
      const current = activeRef.current;
      if (current === null) return;
      const hadFocus = inCard(document.activeElement);
      dismiss();
      if (hadFocus) {
        // Focus goes back to the link without reopening the card it closed.
        restoringRef.current = true;
        current.anchor.focus();
        restoringRef.current = false;
      }
    };

    // Capture, so a scroll of any container counts. Scrolling inside the card's
    // own body is the reader reading, not a reason to close.
    const onScroll = (e: Event) => {
      if (inCard(e.target)) return;
      dismiss();
    };

    document.addEventListener("pointerover", onOver);
    document.addEventListener("pointerout", onOut);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("pointerout", onOut);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", dismiss);
      cancelOpen();
      cancelClose();
      describedRef.current?.removeAttribute("aria-describedby");
      describedRef.current = null;
    };
  }, [cancelOpen, cancelClose, dismiss, schedule, show, startClose]);

  // Placed where it is measured, not assumed: its height decides whether it
  // sits under the link or over it, and it is kept inside the window. It is
  // hidden until then, so it never shows at the top-left corner.
  useLayoutEffect(() => {
    const panel = cardRef.current;
    if (live === null || panel === null) return;
    if (!live.anchor.isConnected) {
      // A live reload removed the link. The card stays hidden until the pointer
      // next leaves for elsewhere, which closes it.
      panel.style.visibility = "hidden";
      return;
    }
    panel.style.maxHeight = "";
    const a = live.anchor.getBoundingClientRect();
    const at = anchoredMenuPosition(
      { left: a.left, right: a.right, top: a.top, bottom: a.bottom },
      CARD_WIDTH,
      panel.scrollHeight,
      window.innerWidth,
      window.innerHeight,
      "start",
      MARGIN,
    );
    panel.style.left = `${Math.round(at.left)}px`;
    panel.style.top = `${Math.round(at.top)}px`;
    panel.style.maxHeight = `${Math.round(at.maxHeight)}px`;
    panel.style.visibility = "visible";
  }, [live]);

  if (live === null) return null;
  const { anchor, preview } = live;
  const pill = pillOf(preview);
  return createPortal(
    <div
      key={live.serial}
      ref={cardRef}
      id={panelId}
      role="group"
      aria-label={`Preview of ${preview.id}`}
      style={{
        visibility: "hidden",
        width: `min(${CARD_WIDTH}px, calc(100vw - ${MARGIN * 2}px))`,
      }}
      className="fixed z-[190] flex flex-col overflow-hidden rounded-lg border border-default bg-surface text-sm text-body shadow-lg"
    >
      <div className="flex min-w-0 items-center gap-2 border-b border-subtle px-3 py-2">
        <span className="shrink-0 font-mono text-xs font-semibold text-primary">
          {preview.id}
        </span>
        {pill !== null ? (
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${pill.tone}`}
          >
            {pill.label}
          </span>
        ) : preview.kind === "unstructured-mention" ? (
          <span className="shrink-0 text-xs text-muted">
            {preview.status} · {preview.stage}
          </span>
        ) : null}
        <span className="min-w-0 flex-1 truncate text-xs text-muted">
          {preview.path}
        </span>
        <a
          href={anchor.href}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 text-xs text-accent hover:underline"
        >
          Open in new tab
        </a>
      </div>
      <div
        data-oq-preview-body
        className="min-h-0 flex-1 select-text overflow-y-auto overscroll-contain px-3 py-2.5"
      >
        <PreviewBody preview={preview} />
      </div>
    </div>,
    document.body,
  );
}

function PreviewBody({ preview }: { preview: OqPreview }) {
  switch (preview.kind) {
    case "live-question":
      return (
        <>
          <p className="mb-1.5 leading-snug font-semibold text-primary">
            {preview.title}
          </p>
          {preview.leaning !== null && (
            <div className="mb-2 border-l-2 border-warning bg-warning-wash px-2 py-1.5">
              <span className="font-semibold">Leaning: </span>
              {preview.leaning}
            </div>
          )}
          {preview.excerpt !== "" && (
            <p className="leading-relaxed whitespace-pre-line">
              {preview.excerpt}
            </p>
          )}
          {preview.blockedOn.length > 0 && (
            <p className="mt-2 text-xs text-muted">
              Waiting on{" "}
              {preview.blockedOn
                .map((b) => (b.kind === "target" ? b.raw : b.name))
                .join(", ")}
            </p>
          )}
        </>
      );
    case "ledger-entry":
      return (
        <dl className="grid gap-2">
          {preview.fields.map((field, i) => (
            <div key={i}>
              <dt className="text-xs font-medium text-muted">{field.label}</dt>
              <dd className="whitespace-pre-line">{field.value}</dd>
            </div>
          ))}
        </dl>
      );
    case "unstructured-mention":
      return (
        <p className="text-muted">
          Mentioned in this document, with no question or Decision Ledger row to
          show.
        </p>
      );
  }
}

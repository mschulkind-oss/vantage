// Architecture and invariants: docs/reference/contents-open-questions.md
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  VANTAGE_OQ_STATUS,
  VANTAGE_OQ_STATUS_LABEL,
  vantageOqStatus,
  type VantageOqStatus,
} from "vantage-md";

import { COLLAPSED_ATTR } from "../lib/collapseSections";
import { isStaticMode } from "../lib/staticMode";
import { documentQuestions, offersTake } from "./useOpenQuestionButtons";

/**
 * One entry in the table of contents: a heading, or an Open Question in any
 * state — open, blocked or answered.
 *
 * Both kinds live in one list because they are one outline. A reader opening a
 * design document asks two questions — what is in here, and is there anything
 * for me to do — and answering the second in a separate panel would mean
 * discovering it separately too.
 */
export interface OutlineEntry {
  /** Which kind of entry this is. `question` entries carry a `status`. */
  kind: "heading" | "question";
  /**
   * The `#slug` that addresses this entry, or `""` for a question whose
   * directive carried no `id=`.
   *
   * Empty is a real state rather than a defect: `id` is optional on an `oq`
   * directive, and a question nobody cross-references never needs one. Such an
   * entry still appears — see [collectOutline] on why dropping it would be
   * worse — it just renders without a link.
   */
  id: string;
  /** What the entry reads as: a heading's text, or a question's title. */
  text: string;
  /** The status emoji exactly as the document wrote it, e.g. `💬` or `💬 🤷`. */
  marker: string;
  /** The state that marker names, or `null` when the question carries none. */
  status: VantageOqStatus | null;
  /**
   * Whether review mode offers Take this leaning on it (`offersTake`): an open
   * question, or one with no marker, whichever name declared it. Always
   * `false` for a heading, and always `false` in a static export, which has no
   * review mode or button. It says what the question's state offers, before
   * any comment: the tally must not promise a button the page lacks, and
   * review mode's row is that button until a comment answers the question.
   */
  oneClick: boolean;
  /** 1–6 for a heading, as in h1–h6; one step deeper for a question. */
  level: number;
  /**
   * The element this entry *is*: what scrolling goes to, and what the active
   * highlight measures. For a heading that is the heading; for a question it is
   * the enclosing list item, **not** the element the directive stamped.
   *
   * One element for both jobs on purpose. The stamped element is the leaning
   * paragraph (see [questionLabel]), so measuring it while scrolling to the item
   * put the two ~90px apart: clicking a question scrolled it into view and then
   * highlighted the *previous* entry, because the leaning had not yet crossed
   * the active band.
   *
   * Held rather than re-resolved, because a question may have no id to
   * re-resolve by, and because the list is rebuilt on every mutation anyway — a
   * reference that has gone stale fails the `offsetParent` test in
   * [measureEntryOffsets] exactly as a missing id would.
   */
  element: HTMLElement;
}

/**
 * How far below the top of the scroll container a heading has to be before it
 * stops counting as "the section being read". Generous on purpose: a heading
 * scrolled just past the top edge is still the one the reader is inside.
 */
const ACTIVE_BAND = 96;

/**
 * The convention's declaration site for a question: a bold run whose text opens
 * with the stable id.
 *
 * Looser than `VANTAGE_OQ_ID`, deliberately. That grammar decides what becomes
 * an anchor; this one only has to *recognize a title in prose*, which a document
 * may have written with a lowercase prefix or a typo. Failing to recognize it
 * costs a readable label, so the loose form is the safer error.
 */
const OQ_TITLE = /^OQ-[A-Za-z0-9]*\d/;

/** Every heading and tagged question in `container`, in document order. */
export function collectOutline(container: HTMLElement): OutlineEntry[] {
  // One pass over one selector, because the DOM returns document order for free.
  // Two collectors merged afterwards would have to reconstruct that order, and
  // would reconstruct it from positions the browser had already computed.
  const questions = new Set<HTMLElement>();
  for (const { stamped } of documentQuestions(container)) {
    questions.add(stamped);
  }

  const out: OutlineEntry[] = [];
  let lastHeadingLevel = 0;
  for (const el of container.querySelectorAll<HTMLElement>(
    "h1, h2, h3, h4, h5, h6, [data-vantage-oq], [data-vantage-question]",
  )) {
    const depth = HEADING_LEVELS[el.tagName];
    // A heading a question directive stamped is a question first:
    // `documentQuestions` finds it, and it hosts the button while it is
    // open. Listed as a heading, the column fell one question short on any
    // document that writes one that way: short of the buttons, and of the
    // planning index, which counts it too.
    if (depth !== undefined && !questions.has(el)) {
      // Headings with no id are skipped — there is nothing to link to. A
      // question with no id is not, because unlike a heading it is *the thing
      // the reader is looking for*. The column lists every question
      // `documentQuestions` finds, in every state, and review mode's buttons
      // are that same set less its 🔒 and ✅ ones (Plan Q5) — so a
      // column dropping an id-less question would list fewer open questions
      // than there are buttons, the disagreement the shared walk prevents.
      if (!el.id) continue;
      lastHeadingLevel = depth;
      out.push({
        kind: "heading",
        id: el.id,
        text: headingText(el),
        marker: "",
        status: null,
        oneClick: false,
        level: depth,
        element: el,
      });
      continue;
    }

    // A stamped element `documentQuestions` does not return: a `pre` or
    // a `table`, which can host no button in any state and is no question to
    // the planning index either, or one of two directives resolving to a
    // single block, whose question the other already lists. The column's 🔒
    // and ✅ entries are different: they are questions, listed although they
    // offer no button (Plan Q5).
    if (!questions.has(el)) continue;

    const { marker, text } = questionLabel(el);
    out.push({
      kind: "question",
      id: el.id,
      text,
      marker,
      status: vantageOqStatus(marker) ?? vantageOqStatus(text),
      oneClick: !isStaticMode() && offersTake(el),
      // One step under the heading it falls beneath, so the outline stays
      // truthful about where in the document the question lives. A question
      // before any heading sits at the top level, because it is under nothing.
      level: lastHeadingLevel + 1,
      element: el.closest("li") ?? el,
    });
    // A question written as a heading still opens a section, so what follows
    // it nests beneath it as it would beneath any heading of that depth.
    if (depth !== undefined) lastHeadingLevel = depth;
  }
  return out;
}

/** Tag name → depth, so the collector's hot loop does no string arithmetic. */
const HEADING_LEVELS: Record<string, number | undefined> = {
  H1: 1,
  H2: 2,
  H3: 3,
  H4: 4,
  H5: 5,
  H6: 6,
};

/**
 * A question's status emoji and title, read from the *title* paragraph.
 *
 * Not from the element passed in, which is the one the directive stamped — and in
 * the layout the convention prescribes that is the **leaning**, because the
 * directive sits between the title and the leaning:
 *
 * ```html
 * <li>
 *   <p>💬 <strong>OQ-B1: What is the generator's command surface?</strong></p>
 *   <p>…</p>
 *   <p data-vantage-question="true" id="OQ-B1"><em>Leaning:</em> …</p>
 * </li>
 * ```
 *
 * Reading the label off `stamped` yields "Leaning: back of the queue" for every
 * entry in the column — plausible-looking and uniformly useless. So the search
 * is scoped to the enclosing list item and looks for the bold run that opens
 * with the id, which is the definition site `ref/unlinked-oq` recognizes
 * (docs/reference/linked-references.md).
 *
 * A question written as a bare paragraph has no title to find; it falls back to
 * its own text, which the column clamps.
 */
export function questionLabel(stamped: HTMLElement): {
  marker: string;
  text: string;
} {
  const scope = stamped.closest("li") ?? stamped;
  for (const strong of scope.querySelectorAll("strong")) {
    const text = flatten(documentText(strong));
    if (!OQ_TITLE.test(text)) continue;
    return { marker: markerBefore(strong), text };
  }
  // A heading's own text, not its hover anchor: read raw, a question written
  // as a heading is "#🔒 …" and its marker carries the `#`.
  const text = flatten(
    HEADING_LEVELS[scope.tagName] === undefined
      ? documentText(scope)
      : headingText(scope),
  );
  return { marker: leadingMarker(text), text };
}

/**
 * One line of text from something the author wrapped across several.
 *
 * A title written over two source lines keeps the newline in `textContent`, and
 * that newline reaches the `title` tooltip and the accessible name — both of
 * which are single-line surfaces, so it renders as a stray break or a literal
 * gap depending on the platform.
 */
function flatten(text: string | null): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

/**
 * The text between the start of the title's line and the bold run — which is
 * where the convention puts the emoji, and may be more than one of them: a
 * deferred question is written `💬 🤷`.
 */
function markerBefore(strong: Element): string {
  let out = "";
  for (const node of strong.parentElement?.childNodes ?? []) {
    if (node === strong) break;
    // A heading's hover anchor is the viewer's, not the author's marker.
    if (node instanceof Element && node.matches(".heading-anchor")) continue;
    out +=
      node instanceof Element ? documentText(node) : (node.textContent ?? "");
  }
  return out.trim();
}

/**
 * The marker from a question with no bold title: whatever the text opens with,
 * up to the first word character. Lets the bare-paragraph case still show a
 * status rather than silently dropping one the author wrote.
 */
function leadingMarker(text: string): string {
  return /^[^\p{L}\p{N}]*/u.exec(text)?.[0].trim() ?? "";
}

/**
 * Text the viewer adds beside what the document wrote: a planning badge after
 * a link (`docs/reference/planning-index.md` §5.3). An entry's label is the
 * document's own words, and a badge's text is another document's state.
 */
const VIEWER_TEXT = "[data-vantage-planning-badge]";

/** `el`'s text without anything matching `drop`, or `VIEWER_TEXT` by default. */
function documentText(el: Element, drop: string = VIEWER_TEXT): string {
  if (el.querySelector(drop) === null) return el.textContent ?? "";
  const clone = el.cloneNode(true) as Element;
  for (const node of clone.querySelectorAll(drop)) node.remove();
  return clone.textContent ?? "";
}

/**
 * A heading's text without its hover anchor. `MarkdownViewer` renders a literal
 * `#` link inside every heading, so plain `textContent` yields "#Overview".
 */
function headingText(el: HTMLElement): string {
  return documentText(el, `.heading-anchor, ${VIEWER_TEXT}`).trim();
}

/** One state, and how many of the document's questions are in it. */
export interface QuestionTally {
  /** `null` for questions carrying no marker at all. */
  status: VantageOqStatus | null;
  /** The glyph to show, or `"•"` when the document wrote none. */
  glyph: string;
  count: number;
  /** How many of them review mode offers Take this leaning on. */
  oneClick: number;
}

/**
 * How many questions are in each state, in the convention's own order.
 *
 * A single total over one 💬 would be a claim the document does not make. A
 * document may have *answered* a question and kept its directive, or be blocked
 * on one, and heading a count of three with the open marker says all three are
 * awaiting a ruling. The breakdown is also the more useful answer to the
 * question a reader is actually asking: one open and two settled is a different
 * document from three open.
 *
 * States with no questions are omitted, so the common case — every question
 * open — renders as one group and looks like the simple count it is.
 */
export function tallyQuestions(entries: OutlineEntry[]): QuestionTally[] {
  const order: (VantageOqStatus | null)[] = [
    "open",
    "settled",
    "blocked",
    null,
  ];
  const counts = new Map<VantageOqStatus | null, number>();
  const oneClick = new Map<VantageOqStatus | null, number>();
  for (const entry of entries) {
    if (entry.kind !== "question") continue;
    counts.set(entry.status, (counts.get(entry.status) ?? 0) + 1);
    if (entry.oneClick) {
      oneClick.set(entry.status, (oneClick.get(entry.status) ?? 0) + 1);
    }
  }
  return order
    .filter((status) => (counts.get(status) ?? 0) > 0)
    .map((status) => ({
      status,
      glyph: status === null ? "•" : VANTAGE_OQ_STATUS[status],
      count: counts.get(status) ?? 0,
      oneClick: oneClick.get(status) ?? 0,
    }));
}

/**
 * The tally in words, for the header's tooltip and its accessible name.
 *
 * It says how many of the questions can be answered in one click, because that
 * is the part a reader cannot see. Only the open `oq` ones can: review mode
 * offers Take this leaning on an open or unmarked question an `oq` declared,
 * and never on a 🔒 or ✅ one or on a `question` (Plan Q5), and the column,
 * which lists every state, must not promise a button the document does not
 * have — the same number the Review toggle's tooltip gives.
 */
export function tallySentence(tallies: QuestionTally[]): string {
  const total = tallies.reduce((sum, t) => sum + t.count, 0);
  const oneClick = tallies.reduce((sum, t) => sum + t.oneClick, 0);
  const plural = (n: number) => (n === 1 ? "" : "s");
  const stateWord = (status: VantageOqStatus | null) =>
    status === null
      ? "unmarked"
      : VANTAGE_OQ_STATUS_LABEL[status].replace(" question", "").toLowerCase();

  const parts = tallies.map((t) => `${t.count} ${stateWord(t.status)}`);
  if (oneClick === total) {
    const head = `${total} question${plural(total)} here can be answered in one click`;
    // A single group already says its own state in the glyph beside the number.
    return tallies.length > 1 ? `${head} — ${parts.join(", ")}` : head;
  }
  // One group that is not all answerable in one click names its state in
  // words.
  const head =
    tallies.length === 1
      ? `${total} ${stateWord(tallies[0].status)} question${plural(total)} here`
      : `${total} questions here — ${parts.join(", ")}`;
  return oneClick > 0
    ? `${head}; ${oneClick} can be answered in one click`
    : head;
}

/**
 * What an entry is called out loud, for a control whose visible label may be a
 * single emoji. A screen reader announcing "speech bubble, OQ-B1" is worse than
 * one announcing nothing.
 */
export function entryAccessibleName(entry: OutlineEntry): string {
  if (entry.kind === "heading" || entry.status === null) return entry.text;
  return `${VANTAGE_OQ_STATUS_LABEL[entry.status]}: ${entry.text}`;
}

/**
 * Which entry the reader is currently under, given each one's position in the
 * scroll container. Returns the id of the last entry at or above the active
 * band, or the first entry when the reader is above all of them.
 *
 * Exported for the tests: the real thing measures a live layout, which jsdom
 * does not have, so the arithmetic is separated from the measuring.
 */
export function activeEntryId(
  offsets: { id: string; top: number }[],
): string | null {
  if (offsets.length === 0) return null;
  let active = offsets[0].id;
  for (const { id, top } of offsets) {
    if (top > ACTIVE_BAND) break;
    active = id;
  }
  return active;
}

/**
 * Each entry's vertical offset from the top of `container`, for the entries that
 * are actually rendered right now.
 *
 * It skips an entry whose `offsetParent` is null — the standard "is this actually
 * rendered" check — and that is load-bearing rather than defensive. An entry
 * inside a `<!-- vantage: section collapsed=true -->` block is `display: none`
 * while closed, and `getBoundingClientRect()` on a display:none element reports
 * an all-zero rect: a `top` that always satisfies "at or above the active band".
 * Left in, a single collapsed section anywhere in the document would permanently
 * win every later comparison in [activeEntryId] and the active entry would never
 * update past it again.
 *
 * Entries with no id are skipped too — the caller tracks the active entry by id,
 * so an entry that has none cannot be it.
 *
 * Exported for the tests: real visibility and layout are not something jsdom
 * computes, so this is the seam a test can stand in for both by overriding
 * `offsetParent` and `getBoundingClientRect` on plain DOM nodes.
 */
export function measureEntryOffsets(
  container: HTMLElement,
  entries: OutlineEntry[],
): { id: string; top: number }[] {
  const containerTop = container.getBoundingClientRect().top;
  const offsets: { id: string; top: number }[] = [];
  for (const entry of entries) {
    if (!entry.id) continue;
    if (entry.element.offsetParent === null) continue;
    offsets.push({
      id: entry.id,
      top: entry.element.getBoundingClientRect().top - containerTop,
    });
  }
  return offsets;
}

/**
 * The outline of the document inside `containerRef`, and which entry is in view.
 *
 * `enabled` gates the DOM work: when the panel is closed there is nothing to
 * keep in sync, and neither the observer nor the scroll listener is installed.
 *
 * Re-scans on a `MutationObserver`, not just when the document changes. Half of
 * what ends up in the container arrives after the first paint — Mermaid
 * diagrams swap in asynchronously, and live reload replaces the body under a
 * reader who never navigated — so a list built once is a list that goes stale
 * while it is being looked at.
 */
export function useDocumentOutline(
  containerRef: RefObject<HTMLElement | null>,
  enabled: boolean,
): { entries: OutlineEntry[]; activeId: string | null } {
  const [entries, setEntries] = useState<OutlineEntry[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const frameRef = useRef<number | null>(null);

  const rescan = useCallback(() => {
    const el = containerRef.current;
    setEntries(el ? collectOutline(el) : []);
  }, [containerRef]);

  useEffect(() => {
    if (!enabled) return;
    const el = containerRef.current;
    if (!el) return;

    rescan();

    // Coalesced through a frame: a single Mermaid render or a live-reload swap
    // fires many mutations, and re-querying the document for each one is work
    // nobody asked for.
    const observer = new MutationObserver(() => {
      if (frameRef.current !== null) return;
      frameRef.current = requestAnimationFrame(() => {
        frameRef.current = null;
        rescan();
      });
    });
    // Not just childList. `class` and the collapse flag are what make a
    // rescan run after something reflows the text without touching the DOM
    // tree — the full-width toggle, whose only effect inside this subtree
    // is a `class` change on the content band, and opening or closing a
    // `<!-- vantage: section collapsed=true -->` block, which flips
    // `data-vantage-collapsed` without inserting or removing anything.
    //
    // `id` and `characterData` are what make a rescan run when live reload
    // patches a heading's text in place. React reconciles a heading whose
    // position and tag are unchanged by mutating the existing node rather
    // than replacing it: editing a heading's words changes its rehypeSlug
    // id too, and measured against real React output that update is an
    // `attributes` record on `id` plus a `characterData` record on the text
    // node — neither a childList mutation, so without these two a stale
    // label pointing at a slug the document no longer has would sit in the
    // list until something else happened to trigger a rescan.
    //
    // `data-vantage-oq` and `data-vantage-question` are the same case one step
    // further on: adding a directive above a paragraph that is already there
    // stamps the attribute onto the existing element, so a question would not
    // appear in the column until something unrelated happened to trigger a
    // rescan.
    observer.observe(el, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        "class",
        COLLAPSED_ATTR,
        "id",
        "data-vantage-oq",
        "data-vantage-question",
      ],
      characterData: true,
    });

    return () => {
      observer.disconnect();
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
  }, [containerRef, enabled, rescan]);

  useEffect(() => {
    const el = containerRef.current;
    if (!enabled || !el || entries.length === 0) return;

    let rafId: number | null = null;
    const measure = () => {
      rafId = null;
      setActiveId(activeEntryId(measureEntryOffsets(el, entries)));
    };
    const onScroll = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(measure);
    };

    measure();
    el.addEventListener("scroll", onScroll, { passive: true });
    // A window resize reflows the same text without any DOM mutation for the
    // observer above to see — nothing is inserted, removed, or reattributed,
    // just laid out differently. It shares the scroll handler's own
    // debounce, since a resize event fires in the same rapid bursts.
    window.addEventListener("resize", onScroll);
    return () => {
      el.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [containerRef, enabled, entries]);

  // Gated on the way out rather than reset on the way in: a disabled hook that
  // cleared its state in an effect would render one frame of the old list
  // first, and the effects above would then have to race to undo it. Nothing is
  // stale here because nothing is trusted — the active id has to still name an
  // entry that is in the current list.
  if (!enabled) return { entries: [], activeId: null };
  return {
    entries,
    activeId: entries.some((e) => e.id === activeId) ? activeId : null,
  };
}

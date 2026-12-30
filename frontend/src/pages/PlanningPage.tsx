/**
 * The planning page (`docs/reference/planning-index.md` §6): every section the
 * planning index derives for one repository, top to bottom, with each question
 * rendered as its document renders it and answerable where it stands.
 *
 * Built entirely from the index and the review comments Vantage already keeps,
 * and storing nothing of its own — no snooze, no assignment, no read state.
 * The order is `derivePlanningSections`' alone, so filing an answer never
 * reorders the page.
 *
 * A to-do list (`docs/reference/planning-index.md` §6.4): *Needs you* shows the
 * questions you have answered as one-line rows, then the page size of those
 * that need you as cards, then a count of the rest; *Blocked* and
 * *Maintenance* are folded groups of one-line rows. There are no pages.
 *
 * The movement rule (§6.4): the page lays out the load it last
 * made a layout from, never the newest one, and only the reader's own
 * actions make a layout — opening the page, a filter, a roadmap, a page size,
 * Refresh. Everything that arrives after a layout marks and counts what it
 * concerns (`lib/planningLayout.ts`), and the header's *N updates · Refresh*
 * applies it. What the reader does in place — answering a card, Show on a
 * row, Undo — changes only the item they acted on.
 *
 * Every section says under its heading what its entries are and who acts on
 * them, in the shared planning module's words (`vantage-md/planning`'s guide),
 * which `vantage-check index` prints too. A kind of *Maintenance* that is an
 * agent's work has Copy agent request, and the header has Copy answers +
 * maintenance (`components/PlanningCopyPanel.tsx`): Copy answers' text, then
 * the request for the kinds its panel checks, generated from the data in hand
 * when it is pressed (planning-index.md §6.7).
 *
 * Filtered (`docs/reference/planning-index.md` §6.11): a filter line at the
 * top of the column holds the Filter box, whose text is the URL's `filter=`,
 * read and applied by the shared planning module to the sections derived
 * from the whole index (F1, F2). The page follows the box as the reader
 * types, and the URL follows it in one replace navigation after an idle
 * pause, or at once on Enter, a paste or the focus leaving the box (§6.16);
 * ✕ and *hidden* clear it as a new history entry, so Back brings it back
 * (planning-index.md §6.16). The filter line's *N match · M hidden* says
 * what it keeps and hides. A typed text that keeps no entry at all waits for the URL to take
 * it, so a half-typed word does not empty the page between two keystrokes
 * that come within the idle pause of each other. An applied filter that
 * keeps no entry says *Nothing matches* in place of the sections, with the
 * one reason that applies and a Clear the filter that does
 * what the box's ✕ does, rather than leave the page blank under its notice
 * (§6.18); where all it keeps is on other roadmaps, *Nothing on this roadmap
 * matches*, with a button choosing each first. A filter this release does
 * not understand is applied not at all: typed, it leaves the page as it
 * was, and entered, the notice names its term (F3).
 *
 * Several roadmaps (`planning-index.md` §6.8): when two or more route, a
 * picker at the head of the contents column, or on *Needs you*'s heading line
 * where the column is not drawn, offers each, and *Needs you* follows the
 * chosen one. The choice is in the URL as `?roadmap=`, and a pick is
 * remembered for the repository in this browser; picking makes a new layout.
 *
 * Frame first (§6.3, §6.5): the route's first render is the header, the
 * filter line and the notices, with no card in it; there is no section bar
 * (planning-index.md §6.3). The sections fill the
 * region below in one later commit, from a complete set of page inputs —
 * blocks, reviews and diagrams (`hooks/usePlanningPageInputs.ts`) — and a set
 * stays on screen until the next one is complete. Nothing that arrives after
 * that moves what is painted: late comments go into each card's reserved
 * count, a late diagram into a fixed frame, the pending count into a slot
 * kept for four digits (§12.2), and the held updates into the header's slot.
 *
 * Its URL is `/.vantage/planning`, and `/.vantage/planning/<repo>` in daemon
 * mode. Viewer URLs are `/<path>` and `/<repo>/<path>`, and the server never
 * serves a `.vantage` path as a document, so this URL hides nothing (Plan Q13).
 *
 * It mounts the socket as a page that is not the viewer: the planning index
 * and the review epochs follow every push, and nothing reloads a document
 * that is not on screen.
 */
import React, {
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  useLocation,
  useNavigate,
  useNavigationType,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  AlertCircle,
  Check,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardCopy,
  Loader2,
  RefreshCw,
} from "lucide-react";
import {
  PLANNING_NOTICES,
  PLANNING_SPACE_PARAM,
  activeRoadmapTargets,
  badgeFor,
  deriveRoadmapBoard,
  routeQuestions,
  documentFilter,
  filterKeepsQuestion,
  isPlanningSpaceId,
  parsePlanningFilter,
  planningAgentRequest,
  readyAuditRequest,
  sectionExplanation,
  type CardBlock,
  type NotUnderstoodPlanningFilter,
  type PlanningBadge,
  type PlanningConfig,
  type PlanningFilterSummary,
  type PlanningIndex,
  type PlanningNoticeLine,
  type PlanningQuestion,
  type PlanningRequestId,
  type PlanningSections,
  type QuestionRef,
} from "vantage-md/planning";
import { AppLink } from "../components/AppLink";
import { ViewToggles, ViewTogglesPanel } from "../components/AppShell";
import { HeaderOverflow } from "../components/HeaderOverflow";
import { PlanningViewsHeader } from "../components/PlanningViewsHeader";
import {
  PlanningFilterLine,
  type FilterCounts,
} from "../components/PlanningFilterLine";
import { PlanningOutline } from "../components/PlanningOutline";
import { RoadmapPicker } from "../components/RoadmapPicker";
import { PlanningPendingAnswers } from "../components/PlanningPendingAnswers";
import { PlanningUnresolved } from "../components/PlanningUnresolved";
import { LastCoherent } from "../lib/coherentReadings";
import { useLingering } from "../hooks/useLingering";
import { useLegacyAutoBind } from "../hooks/useLegacyAutoBind";
import {
  carriesDuplicateId,
  lifecycleFor,
  ownershipMap,
  questionQuote,
  unresolvedGroups,
  type CommentOwnership,
  type OwnershipMap,
} from "../lib/questionOwnership";

/** How long a card's reading may be stale before its band says _checking_. */
const CHECKING_AFTER_MS = 1000;
/**
 * How long a comment that just transitioned from active to _compacted_ mid-session
 * waits before appearing under Comments without a question, so an agent's normal
 * save-document → run-checker → deliver-inbox sequence never flashes a false alarm.
 */
const COMPACTED_GRACE_MS = 15_000;
const NO_HASHES: Readonly<Record<string, string>> = {};
const NO_PATHS: ReadonlySet<string> = new Set();

const EMPTY_OWNERSHIP: OwnershipMap = {
  entries: [],
  boundPending: new Map(),
  boundBy: new Map(),
  unpaired: new Set(),
  unresolved: {
    unassigned: [],
    note: [],
    ambiguous: [],
    removed: [],
    unknown: [],
    compacted: [],
  },
};
import {
  AnsweredRow,
  LiveCount,
  PlanningNeedsYou,
} from "../components/PlanningNeedsYou";
import { PlanningGroups, type GroupId } from "../components/PlanningGroups";
import { PlanningUpdates, UPDATE_BLOCKED } from "../components/PlanningUpdates";
import { PlanningCopyPanel } from "../components/PlanningCopyPanel";
import { maintenancePayload } from "../lib/planningCopy";
import {
  PlanningQuestionCard,
  type CardFolds,
  type ScopedReport,
} from "../components/PlanningQuestionCard";
import { RESERVED_ICON_SIZE, ReservedLabel } from "../components/ReservedLabel";
import { useWebSocket } from "../hooks/useWebSocket";
import { useShellPage } from "../hooks/useShellPage";
import { useHeaderFit } from "../hooks/useHeaderFit";
import {
  usePlanningOutlineActive,
  type OutlineTarget,
} from "../hooks/usePlanningOutlineActive";
import { CONTENTS_COLUMN_QUERY, useMediaQuery } from "../hooks/useMediaQuery";
import { usePersistentFlag } from "../hooks/usePersistentFlag";
import {
  fetchPlanningReviews,
  reconcilePlanningReviews,
  retryPlanningReviews,
  useFreshnessOf,
  usePlanningReviews,
} from "../hooks/usePlanningReviews";
import { repoLabel, useRepoRoot } from "../hooks/useRepoRoot";
import { scrollToAnchorElement } from "../lib/anchorScroll";
import { copyTextOrWarn } from "../lib/clipboard";
import { planningCardId } from "../lib/planningCardId";
import { afterClampMeasures } from "../lib/planningCardParts";
import {
  planningMilestoneId,
  planningOutline,
  planningRowId,
  type OutlineDocument,
  type OutlineLine,
} from "../lib/planningOutline";
import { buildRepoPath, cn } from "../lib/utils";
import {
  blockKey as pageBlockKey,
  predrawDiagrams,
  usePlanningPageInputs,
} from "../hooks/usePlanningPageInputs";
import {
  chooseRoadmap,
  filterSummaryOf,
  filterValue,
  layoutPlanningPage,
  listedDocuments,
  listedQuestions as listedQuestionsOf,
  planningQuery,
  planningSearch,
  readFilterRequest,
  readPageSize,
  readRememberedRoadmap,
  readRoadmapRequest,
  rememberRoadmap,
  rememberPageSize,
  routingRoadmaps,
  sectionsOf,
  understoodFilter,
  withFilter,
  withRoadmap,
  allQuestionsByPath,
  clampRoadmapScope,
  isSpecialRoadmapScope,
  MAINTENANCE_KIND_IDS,
  PLANNING_ROADMAP_ALL,
  PLANNING_ROADMAP_UNROUTED,
  roadmapDisplayTitle,
  type MaintenanceKindId,
  type QuestionEntry,
  type PlanningLayout,
} from "../lib/planningPages";
import { planningPath } from "../lib/planningRoute";
import {
  PLANNING_SPACE_MESSAGES,
  readSpaceRequest,
  usePlanningSpace,
  usePlanningSpaceHold,
  withoutSpace,
} from "../lib/planningSpace";
import { isStaticMode } from "../lib/staticMode";
import {
  planningScanner,
  type QuoteWant,
  type Quotes,
} from "../planningScan/client";
import { planningLimits } from "../planningScan/limits";
import type { OnSaved } from "../lib/reviewBoxes";
import {
  boxesVersion,
  liveBoxes,
  subscribeBoxes,
} from "../lib/commentAutosave";
import { useRepoStore } from "../stores/useRepoStore";
import {
  usePlanningIndex,
  usePlanningRepo,
  usePlanningStore,
} from "../stores/usePlanningStore";
import {
  answersPayload,
  bindCommentQuestion,
  bindRefusal,
  commandErrorMessage,
  deleteCommentFrom,
  isPendingForAgent,
  isUnrecordedRulingThread,
  postCommentTo,
  resolveCommentIn,
  reviewTarget,
  typedComments,
  type LineLookup,
} from "../stores/useReviewStore";
import { VIEWER_RELEASE } from "../lib/viewerRelease";
import {
  needYou,
  pendingAnswers,
  questionKey,
  type KeepsQuestion,
} from "../lib/planningAnswers";
import type { ReviewComment } from "../types";
import {
  NOTHING_IN_PLACE,
  agentReplies,
  blockKeyOf,
  blockSizes,
  commentsByQuestion,
  filterItemCounts,
  groupKeys,
  heldUpdates,
  hiddenText,
  itemKey,
  layoutNeedsYou,
  maintenanceKeys,
  matchText,
  marksOf,
  openRow,
  rowAnswers,
  shrinkCard,
  updatesTitle,
  updatesTotal,
  viewNeedsYou,
  type HeldUpdates,
  type InPlace,
  type Mark,
  type NeedsYouItem,
  type NeedsYouLayout,
  type QuestionFacts,
} from "../lib/planningLayout";
import { readPreference, writePreference } from "../lib/preferences";
import { OQ_DEFAULT_LEANING } from "../hooks/useOpenQuestionButtons";

/** No marks: one object, so a card's props stay equal render to render. */
const NO_MARKS: readonly Mark[] = Object.freeze([]);
/** No comments: one array, so a card painted with zero comments keeps it. */
const NO_COMMENTS: readonly ReviewComment[] = Object.freeze([]);

/** A card painted again from the live scan when the reader opened it. */
interface RefreshedCard {
  question: PlanningQuestion;
  block: CardBlock;
  hash: string;
}
const NO_REFRESHED: ReadonlyMap<string, RefreshedCard> = new Map();

/**
 * The line under *To fold into the ledger*: the ✅ questions the `compact`
 * request lists (planning-index.md §6.2).
 */
const COMPACT_EXPLANATION =
  "Ruled, and waiting to be folded into the body they govern. An agent compacts each.";

/** *Duplicate or stray id*'s line (`planning-index.md` §6.2). */
const FIX_IDS_EXPLANATION =
  "No question holds these ids, so no answer filed under one is credited. An agent makes each declared once, by its own question.";

/**
 * Each visit's scroll position, by history entry. Module state, so it outlives
 * the page's own unmount: going Back from a document the page opened returns
 * to the same entry, with the same key, and the page restores it (§6.6). The
 * router keeps no scroll position of its own.
 */
const scrollPositions = new Map<string, number>();

/** How long after a restore the page keeps re-applying it while it grows. */
const RESTORE_SETTLE_MS = 2000;

/**
 * Save this visit's scroll position as the reader scrolls, and put it back
 * when the page is returned to. The position is the pane's, `scroller`,
 * which is what scrolls in the app shell (`components/AppShell.tsx`), and
 * which is not there until the shell is.
 *
 * Restored once the sections render, and again while the page grows for a
 * short while after — the comments load after the cards, and a Mermaid
 * diagram or KaTeX changes a card's height after it paints — until the
 * reader scrolls for themselves. While it restores, nothing it causes is
 * saved: a restore clamped by a page that is still short would otherwise
 * overwrite the position it is restoring.
 *
 * Once per visit: a flip replaces the history entry, and a replaced entry has
 * a key of its own, so the position carries over to the new key rather than
 * being restored there (`docs/reference/planning-index.md` §6.4). Back
 * from a document opened after the flip then finds it.
 */
function useScrollRestore(
  key: string,
  ready: boolean,
  rootRef: React.RefObject<HTMLElement | null>,
  scroller: HTMLElement | null,
): () => void {
  const restoringRef = useRef(false);
  /** This visit has restored its position, or had none to restore. */
  const restoredRef = useRef(false);
  const keyRef = useRef(key);

  useLayoutEffect(() => {
    const previous = keyRef.current;
    keyRef.current = key;
    if (previous === key) return;
    // Before the restore, what is carried is the position it will restore;
    // after it, where the reader is.
    const carried =
      restoredRef.current && !restoringRef.current
        ? scroller?.scrollTop
        : scrollPositions.get(previous);
    if (carried !== undefined) scrollPositions.set(key, carried);
    // Only a new key carries a position; the scroller is read as it stands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Under the entry the page has committed, read when it is called: the
  // same function for every key, so the cards it is handed to do not render
  // again each time a replace gives the entry a key of its own.
  const save = useCallback(() => {
    if (!restoringRef.current && scroller !== null) {
      scrollPositions.set(keyRef.current, scroller.scrollTop);
    }
  }, [scroller]);

  useEffect(() => {
    if (scroller === null) return;
    let frame: number | null = null;
    const onScroll = () => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        save();
      });
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [save, scroller]);

  useLayoutEffect(() => {
    // Not before the pane is there to be scrolled: it arrives with the
    // shell, in a commit of its own before the first paint.
    if (!ready || scroller === null || restoredRef.current) return;
    restoredRef.current = true;
    const target = scrollPositions.get(keyRef.current);
    if (target === undefined) return;
    restoringRef.current = true;
    const restore = () => {
      if (scroller !== null) scrollPaneTo(scroller, target);
    };
    restore();

    const stop = () => {
      restoringRef.current = false;
      observer?.disconnect();
      clearTimeout(timer);
      for (const type of USER_SCROLL_EVENTS) {
        window.removeEventListener(type, stop, true);
      }
    };
    const observer =
      typeof ResizeObserver === "undefined" || !rootRef.current
        ? null
        : new ResizeObserver(restore);
    if (observer && rootRef.current) observer.observe(rootRef.current);
    const timer = setTimeout(stop, RESTORE_SETTLE_MS);
    for (const type of USER_SCROLL_EVENTS) {
      window.addEventListener(type, stop, true);
    }
    return stop;
  }, [ready, rootRef, scroller]);

  return save;
}

/**
 * Scroll the pane to `top`, by its `scrollTop`: what every browser has, and
 * what a test environment without layout keeps.
 */
function scrollPaneTo(pane: HTMLElement, top: number): void {
  pane.scrollTop = top;
}

/** What says the reader has taken the scrolling over. */
const USER_SCROLL_EVENTS = [
  "wheel",
  "touchstart",
  "keydown",
  "mousedown",
] as const;

/** An extra block's key: its document's content hash, and its place. */
const extraBlockKey = (hash: string | undefined, at: string): string =>
  `${hash ?? ""}\n${at}`;

/** A key for one question, stable across index versions. */
const refKey = (ref: QuestionRef): string => `${ref.path}\n${ref.line}`;

/**
 * The lines Copy answers quotes, for each pending group: each anchor line and
 * the context either side, from the scanner client, which drops the rest of
 * the document (`docs/reference/planning-index.md` §6.7). A group's
 * payload is what its document's whole text would give.
 *
 * Asked for when the pending set changes, so a click copies at once; while
 * the lines are on their way, `loading` says so.
 */
function useQuotedText(
  repo: string | null,
  hashes: Readonly<Record<string, string>> | null,
  groups: readonly { path: string; comments: readonly ReviewComment[] }[],
): { linesOf(path: string): LineLookup | null; loading: boolean } {
  const asked = useMemo((): QuoteWant[] => {
    const context = planningLimits.quoteContextLines;
    return groups.flatMap(({ path, comments }) => {
      const lines = new Set<number>();
      for (const c of comments) {
        const line = c.anchor?.source_line;
        if (!line) continue;
        for (let n = line - context; n <= line + context; n++) {
          if (n >= 1) lines.add(n);
        }
      }
      if (lines.size === 0) return [];
      return [
        {
          path,
          hash: hashes?.[path] ?? "",
          lines: [...lines].sort((a, b) => a - b),
        },
      ];
    });
  }, [groups, hashes]);
  // By value, so a new list of the same lines (the reviews answering again)
  // asks nothing more.
  const wantKey = repo === null ? "" : JSON.stringify([repo, asked]);
  const want = useMemo(
    () => (wantKey === "" ? [] : (JSON.parse(wantKey)[1] as QuoteWant[])),
    [wantKey],
  );
  const [answered, setAnswered] = useState<{
    key: string;
    quotes: Quotes;
  } | null>(null);

  useEffect(() => {
    if (repo === null || want.length === 0) return;
    let live = true;
    const take = (quotes: Quotes) => {
      if (live) setAnswered({ key: wantKey, quotes });
    };
    planningScanner()
      .quotes(repo, want)
      .then(take, () => take({}));
    return () => {
      live = false;
    };
  }, [repo, want, wantKey]);

  const quotes = answered?.key === wantKey ? answered.quotes : null;
  const linesOf = useCallback(
    (path: string): LineLookup | null => {
      const lines = quotes?.[path];
      return lines === undefined ? null : (n) => lines[n];
    },
    [quotes],
  );
  return { linesOf, loading: want.length > 0 && quotes === null };
}

/**
 * A document's badge, drawn once per index version: the same object every
 * render, so a memoized card that shows it renders again only when its index
 * does (§6.6).
 */
const badges = new WeakMap<PlanningIndex, Map<string, PlanningBadge | null>>();
function badgeOf(index: PlanningIndex, path: string): PlanningBadge | null {
  let byPath = badges.get(index);
  if (byPath === undefined) {
    byPath = new Map();
    badges.set(index, byPath);
  }
  let badge = byPath.get(path);
  if (badge === undefined) {
    badge = badgeFor(index, "", { path, fragment: null });
    byPath.set(path, badge);
  }
  return badge;
}

/**
 * The agent request for the agent sections `ids` names, every one when it is
 * absent, generated from the index on screen at the moment it is asked for;
 * `null` when none of them holds an entry.
 */
type AgentRequestOf = (ids?: readonly PlanningRequestId[]) => string | null;

/**
 * Expand all, or Collapse all: every question card on the page unfolded or
 * folded, and every card rendered after it opened the same way — on the next
 * visit too — until it is pressed again (§6.6). One of the header's view
 * toggles (`docs/reference/planning-index.md` §6.3), beside the contents
 * column's and full width's, so it is in view wherever the reader has
 * scrolled; unlike them it is drawn at every width, and it folds into the
 * "⋯" with them, where `CardsTogglePanel` draws it.
 *
 * `expanded` is what the last press here, or the page's opening, brought the
 * cards on screen to, so the label names what a press does to them. A screen
 * reader is told what a press did, since a button's new name is not read out.
 */
const cardsToggleTitle = (expanded: boolean) =>
  expanded
    ? "Fold every question to its first lines, and open the cards shown later folded"
    : "Show every question in full, and open the cards shown later unfolded";

const CardsToggle: React.FC<{
  expanded: boolean;
  pressed: boolean;
  onToggle: () => void;
}> = ({ expanded, pressed, onToggle }) => (
  <>
    <button
      type="button"
      data-planning-cards-toggle
      onClick={onToggle}
      aria-label={expanded ? "Collapse all" : "Expand all"}
      data-tip={cardsToggleTitle(expanded)}
      className="hdr-view block shrink-0 cursor-pointer rounded-md p-1.5 text-muted transition-colors hover:bg-surface-hover print:hidden"
    >
      {expanded ? (
        <ChevronsDownUp size={18} aria-hidden="true" />
      ) : (
        <ChevronsUpDown size={18} aria-hidden="true" />
      )}
    </button>
    <span
      data-planning-cards-status
      className="sr-only"
      aria-live="polite"
      aria-atomic="true"
    >
      {pressed &&
        (expanded
          ? "Every question is shown in full."
          : "Every question is folded to its first lines.")}
    </span>
  </>
);

/** The same toggle in the header's "⋯" panel, once the toggles fold in. */
const CardsTogglePanel: React.FC<{
  expanded: boolean;
  onToggle: () => void;
}> = ({ expanded, onToggle }) => (
  <button
    type="button"
    onClick={onToggle}
    title={cardsToggleTitle(expanded)}
    className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-muted transition-colors hover:bg-surface-hover-subtle"
  >
    {expanded ? <ChevronsDownUp size={14} /> : <ChevronsUpDown size={14} />}
    <span>{expanded ? "Collapse all" : "Expand all"}</span>
  </button>
);

/** Scroll to a section's heading, and give the heading the focus. */
function bringSectionIntoView(id: string): void {
  const heading = document.getElementById(id);
  heading?.scrollIntoView?.({ block: "start" });
  heading?.focus({ preventScroll: true });
}

/**
 * Bring an outline document's card or row into view the way the contents
 * column brings a heading (`lib/anchorScroll.ts`), and give it the focus —
 * or its first control, when it takes none itself — so Tab goes on from
 * there, as it does from a group heading the outline jumps to.
 */
function bringTargetIntoView(id: string, scroller: HTMLElement | null): void {
  const el = document.getElementById(id);
  if (el === null) return;
  landOn(el, scroller);
  const focusable = el.hasAttribute("tabindex")
    ? el
    : el.querySelector<HTMLElement>("a[href], button:not([disabled])");
  focusable?.focus({ preventScroll: true });
}

/**
 * Scroll `el` to the top of the pane, as the contents column brings a heading
 * (`scrollToAnchorElement`), and again once the cards committed with it have
 * measured their folds (`afterClampMeasures`), still before the paint: until
 * then each card above it that hides anything lacks the control at its cut,
 * and Show less, so `el` would land lower than they leave it.
 */
function landOn(el: HTMLElement, scroller: HTMLElement | null): void {
  scrollToAnchorElement(el, scroller);
  afterClampMeasures(() => {
    if (el.isConnected) scrollToAnchorElement(el, scroller);
  });
}

/**
 * The element a URL's fragment names: by the fragment as written, else as
 * percent-decoded, which is how a browser looks for it.
 */
function elementForFragment(fragment: string): HTMLElement | null {
  if (fragment === "") return null;
  const found = document.getElementById(fragment);
  if (found !== null) return found;
  try {
    return document.getElementById(decodeURIComponent(fragment));
  } catch {
    return null;
  }
}

const Notice: React.FC<{ children: React.ReactNode; testId?: string }> = ({
  children,
  testId,
}) => (
  <p data-testid={testId} className="mb-3 text-sm text-muted">
    {children}
  </p>
);

/** The line that stands where the sections will be, while the index builds. */
const ProgressLine: React.FC<{
  progress: { done: number; total: number } | null;
}> = ({ progress }) => (
  <p role="status" className="text-sm text-muted">
    {progress === null
      ? "Reading planning documents…"
      : `Scanning planning documents: ${progress.done.toLocaleString("en-US")} of ${progress.total.toLocaleString("en-US")}`}
  </p>
);

/** A notice line's parts, its code parts drawn as code (§6.18). */
const NoticeLine: React.FC<{ line: PlanningNoticeLine }> = ({ line }) => (
  <>
    {line.map((part, i) =>
      typeof part === "string" ? (
        <React.Fragment key={i}>{part}</React.Fragment>
      ) : (
        <code key={i}>{part.code}</code>
      ),
    )}
  </>
);

/** A notice line as a screen reader is told it: its code parts as text. */
const spokenLine = (line: PlanningNoticeLine): string =>
  line.map((part) => (typeof part === "string" ? part : part.code)).join("");

/** What the filter's live region says after a clear, when there is no notice. */
const FILTER_CLEARED = "The filter is cleared. Every entry is shown.";

/**
 * The filter notice (§6.18), the first of the frame's
 * notices: what an applied filter shows of the unfiltered total and the
 * clauses that apply, or, for a filter this release does not understand,
 * that nothing is filtered and why. It prints, so a printout always says it
 * is filtered and by how much. Its id is the Filter box's description.
 */
const FilterNotice: React.FC<{
  id: string;
  lines: readonly PlanningNoticeLine[];
  notUnderstood: boolean;
}> = ({ id, lines, notUnderstood }) => (
  <div
    id={id}
    data-testid="filter-notice"
    className={cn(
      // A path in it breaks anywhere rather than push the pane sideways at a
      // phone's width, as the roadmap picker's and the outline's do.
      "mb-3 space-y-0.5 text-sm [overflow-wrap:anywhere]",
      notUnderstood ? "text-warning" : "text-secondary",
    )}
  >
    {lines.map((line, i) => (
      <p key={i}>
        <NoticeLine line={line} />
      </p>
    ))}
  </div>
);

/**
 * The filter notice's lines for the frame's filter, or `null` for none: only
 * *Not filtered* now (planning-index.md §6.18). An applied filter's
 * counts are the filter line's, *N match · M hidden*, and *Nothing matches*
 * stands in place of the sections.
 */
function filterNoticeLines(
  notUnderstood: NotUnderstoodPlanningFilter | null,
): PlanningNoticeLine[] | null {
  return notUnderstood === null
    ? null
    : [PLANNING_NOTICES.notFiltered(notUnderstood)];
}

/**
 * What else an applied filter's summary says that its counts cannot, as the
 * notice's own sentences (§6.18): its unmatched terms, unknown keys, other
 * roadmaps, blocked questions left out, and the targets a kept document waits
 * on outside it. Not its first line, which the counts replace; nor its last,
 * which *hidden* does.
 */
function summaryClauses(summary: PlanningFilterSummary): string[] {
  return PLANNING_NOTICES.filtered(summary, "page")
    .slice(1)
    .map(spokenLine)
    .filter(
      (line) =>
        !line.startsWith("Clear the filter to see") &&
        line !== "It hides no entry.",
    );
}

/**
 * The notices under the filter line (§6.2): each only when it applies. The
 * Not filtered notice comes first (§6.18). The roadmap notice
 * names what the page looked for when no roadmap routes, or a listed roadmap
 * it could not read while another routes (§6.8).
 */
const Notices: React.FC<{
  sections: PlanningSections;
  config: PlanningConfig;
  /** The Not filtered notice, drawn first, for a filter not understood. */
  filterNotice: React.ReactNode;
  /** A filter is applied: *Nothing needs you* takes filtered words (§6.15). */
  filtered: boolean;
  /**
   * The filter keeps no entry, and *Nothing matches* stands in place of the
   * sections: *Nothing needs you* is not said, since under a filter it reads
   * as though something were kept.
   */
  nothingMatches?: boolean;
  /**
   * The filtered *Nothing needs you*'s id, which describes the Filter box
   * with the filter notice (§6.18).
   */
  nothingId?: string;
  /**
   * Single-project mode, and the link's space id is not this checkout's
   * (§13.6): one line after the filter notice says which checkout the page
   * shows.
   */
  otherCheckout?: boolean;
}> = ({
  sections,
  config,
  filterNotice,
  filtered,
  nothingMatches = false,
  nothingId,
  otherCheckout = false,
}) => {
  const roadmapNotice = PLANNING_NOTICES.roadmapNotice(
    config,
    sections.roadmaps,
  );
  return (
    <>
      {filterNotice}
      {otherCheckout && (
        <Notice testId="other-checkout">
          {PLANNING_SPACE_MESSAGES.otherCheckout}
        </Notice>
      )}
      {sections.nothingNeedsYou && !nothingMatches && (
        <p
          id={filtered ? nothingId : undefined}
          data-testid="nothing-needs-you"
          className="mb-6 text-base font-medium text-body"
        >
          {filtered
            ? PLANNING_NOTICES.nothingFilteredNeedsYou
            : PLANNING_NOTICES.nothingNeedsYou}
        </p>
      )}
      {roadmapNotice !== null && (
        <Notice testId="roadmap-notice">{roadmapNotice}</Notice>
      )}
      {!sections.stagesDeclared && <Notice>{PLANNING_NOTICES.noStages}</Notice>}
    </>
  );
};

/**
 * What stands in place of the sections when an applied filter keeps no entry
 * in any of them (§6.18): the headline, *Nothing matches* and the
 * filter as code, in the page's own text size and not a warning's color; the
 * one reason line that applies; and the way on. Where all it keeps is on
 * other roadmaps, that is a button for each, which chooses it with the
 * filter kept, before Clear the filter, which cannot show what it keeps;
 * otherwise Clear the filter alone, which does what the box's ✕ does. Drawn
 * in the sections' box, in the commit that would have drawn them, so it
 * moves nothing painted. It prints, but for its buttons. Its headline's and
 * its reason line's ids describe the Filter box with the filter notice.
 */
const NothingMatches: React.FC<{
  id: string;
  /** Its reason line's id. */
  reasonId: string;
  /** `PLANNING_NOTICES.nothingMatches`' lines: the headline, then the reason. */
  lines: readonly PlanningNoticeLine[];
  /** The other roadmaps that hold what it keeps, in roadmap order. */
  roadmaps: readonly string[];
  onChoose: (roadmap: string) => void;
  onClear: () => void;
}> = ({ id, reasonId, lines, roadmaps, onChoose, onClear }) => {
  const [headline, ...reasons] = lines;
  const button =
    "inline-flex max-w-full items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors [overflow-wrap:anywhere] print:hidden";
  // As the box's ✕ does: the focus is not taken from the box on the way, so
  // pressing one is not leaving the box, which would write what it is about
  // to replace. The press puts the focus in the box.
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();
  return (
    <section
      aria-labelledby={id}
      data-testid="nothing-matches"
      className="mb-10 [overflow-wrap:anywhere]"
    >
      <h2 id={id} className="text-base font-medium text-body">
        {headline !== undefined && <NoticeLine line={headline} />}
      </h2>
      {reasons.map((line, i) => (
        <p
          key={i}
          id={i === 0 ? reasonId : undefined}
          data-testid="nothing-matches-reason"
          className="mt-1 text-sm text-secondary"
        >
          <NoticeLine line={line} />
        </p>
      ))}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {roadmaps.map((roadmap) => (
          <button
            key={roadmap}
            type="button"
            onMouseDown={keepFocus}
            onClick={() => onChoose(roadmap)}
            className={cn(
              button,
              "bg-accent-solid text-on-accent hover:bg-accent-solid-hover",
            )}
          >
            Choose {roadmap}
          </button>
        ))}
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={onClear}
          className={cn(
            button,
            "border border-strong text-body hover:bg-surface-hover",
          )}
        >
          Clear the filter
        </button>
      </div>
    </section>
  );
};

/** `1 question`, `3 questions`: outstanding answered questions hidden by a filter. */
const leftOutQuestionCount = (n: number): string =>
  `${n.toLocaleString("en-US")} ${n === 1 ? "question" : "questions"}`;
const leftOutQuestionDescription = (n: number): string =>
  `${leftOutQuestionCount(n)} ${n === 1 ? "with an outstanding answer" : "with outstanding answers"}`;

/**
 * *Needs you* on screen (planning-index.md §6.4): the layout a set of
 * inputs was laid out into when it came on screen, or at a Refresh, and
 * what the reader has done to it in place since.
 */
interface Screen {
  /** The set of inputs it was laid out from, and the Refresh it was for. */
  inputsKey: string;
  generation: number;
  needsYou: NeedsYouLayout;
  /** The items a pending comment answered when it was made, by `itemKey`. */
  answeredThen: ReadonlySet<string>;
  /** The agent's replies on each item it painted, or since opened, by key. */
  repliesSeen: ReadonlyMap<string, number>;
  /** The reviews it painted: what each card's comment list shows. */
  painted: Readonly<Record<string, readonly ReviewComment[]>>;
  /**
   * Those reviews placed on each question it laid out, by `questionKey`: the
   * answers an answered row shows, so late data cannot change its lines.
   */
  paintedByQuestion: ReadonlyMap<string, readonly ReviewComment[]>;
  inPlace: InPlace;
}

/** Every question of `index`, by `itemKey`. */
function questionsByItem(
  index: PlanningIndex | null,
): ReadonlyMap<string, PlanningQuestion> {
  const out = new Map<string, PlanningQuestion>();
  if (index === null) return out;
  for (const document of index.documents) {
    for (const question of document.questions) {
      out.set(itemKey(question), question);
    }
  }
  return out;
}

/**
 * The first item of the page at least partly in the pane, and how far below
 * the pane's top it starts: the place Refresh keeps (§6.4).
 */
function firstOnScreen(pane: HTMLElement | null): {
  key: string | null;
  top: number;
} {
  if (pane === null) return { key: null, top: 0 };
  const paneTop = pane.getBoundingClientRect().top;
  for (const el of pane.querySelectorAll<HTMLElement>("[data-planning-item]")) {
    const rect = el.getBoundingClientRect();
    if (rect.bottom > paneTop) {
      return { key: el.dataset.planningItem ?? null, top: rect.top - paneTop };
    }
  }
  return { key: null, top: 0 };
}

/**
 * Scroll the pane so the item `place` names starts as far below its top as
 * it did; with that item gone, so *Needs you*'s heading is at its top.
 */
function keepPlace(
  pane: HTMLElement | null,
  place: { key: string | null; top: number },
): void {
  if (pane === null) return;
  const paneTop = pane.getBoundingClientRect().top;
  const item = [
    ...pane.querySelectorAll<HTMLElement>("[data-planning-item]"),
  ].find((el) => el.dataset.planningItem === place.key);
  if (place.key !== null && item !== undefined) {
    const now = item.getBoundingClientRect().top - paneTop;
    scrollPaneTo(pane, pane.scrollTop + now - place.top);
    return;
  }
  const heading = document.getElementById("needs-you");
  scrollPaneTo(
    pane,
    heading === null
      ? 0
      : Math.max(
          0,
          pane.scrollTop + heading.getBoundingClientRect().top - paneTop,
        ),
  );
}

/**
 * Where the focus goes after the reader's own action changes the layout:
 * `row`, the row's Show; `card`, the card's heading; `kept`, the item
 * Refresh kept in place, else *Needs you*'s heading. `onlyIfLost`: only when
 * the action left the focus nowhere.
 */
interface FocusAfter {
  key: string | null;
  on: "row" | "card" | "kept";
  onlyIfLost: boolean;
}

/** Give the focus to item `key`'s own place for it (`FocusAfter`). */
function focusItem(key: string | null, on: FocusAfter["on"]): void {
  const item =
    key === null
      ? undefined
      : [
          ...document.querySelectorAll<HTMLElement>("[data-planning-item]"),
        ].find((el) => el.dataset.planningItem === key);
  if (item === undefined) {
    if (on === "kept") {
      document.getElementById("needs-you")?.focus({ preventScroll: true });
    }
    return;
  }
  if (item.hasAttribute("data-planning-row")) {
    item
      .querySelector<HTMLElement>("[data-planning-row-show]")
      ?.focus({ preventScroll: true });
    return;
  }
  const headline = () =>
    item.querySelector<HTMLElement>("[data-planning-card-headline]");
  const now = headline();
  if (now !== null) {
    now.focus({ preventScroll: true });
    return;
  }
  // A card takes its title out of its rendered question a frame or two
  // after it commits: the focus waits on its first control until then.
  const first = item.querySelector<HTMLElement>(
    "a[href], button:not([disabled])",
  );
  first?.focus({ preventScroll: true });
  let frames = HEADLINE_FRAMES;
  const wait = () => {
    const found = headline();
    if (found !== null) {
      if (document.activeElement === first || first === null) {
        found.focus({ preventScroll: true });
      }
      return;
    }
    if (--frames > 0 && item.isConnected) requestAnimationFrame(wait);
  };
  requestAnimationFrame(wait);
}

/** How many frames the focus waits for an opened card's heading. */
const HEADLINE_FRAMES = 10;

/** Which folded group a heading's or a row's id is in, if any. */
function groupOf(
  target: string,
  layout: PlanningLayout | null,
): GroupId | null {
  if (target === "waiting") return "blocked";
  if (target === "maintenance") return "maintenance";
  if ((MAINTENANCE_KIND_IDS as readonly string[]).includes(target)) {
    return "maintenance";
  }
  if (layout === null) return null;
  const ids = (entries: readonly QuestionEntry[]) =>
    entries.map((entry) =>
      planningCardId(
        entry.question.path,
        entry.question.id,
        entry.question.unitLine,
      ),
    );
  if (ids(layout.blocked).includes(target)) return "blocked";
  for (const kind of layout.maintenance) {
    const rows =
      kind.kind === "questions"
        ? ids(kind.items)
        : kind.kind === "documents"
          ? kind.items.map((path) => planningRowId(kind.id, path))
          : [];
    if (rows.includes(target)) return "maintenance";
  }
  return null;
}

/** The served projects' names, in the order the server lists them. */
const repoNames = (repos: readonly { name: string }[]): string[] =>
  repos.map((r) => r.name);

export const PlanningPage: React.FC = () => {
  const { "*": pathParam } = useParams();
  const location = useLocation();
  /**
   * The pane, which is what scrolls in the app shell: a ref for the shell's
   * scrolling keys, and the element itself for what follows its scroll,
   * since it arrives with the shell, after the page's first render.
   */
  const contentRef = useRef<HTMLDivElement>(null);
  const [pane, setPane] = useState<HTMLDivElement | null>(null);
  const paneRef = useCallback((el: HTMLDivElement | null) => {
    contentRef.current = el;
    setPane(el);
  }, []);
  const { isMultiRepo, currentRepo, setCurrentRepo, repos, reposLoaded } =
    useRepoStore();
  const [search] = useSearchParams();

  // The repository the URL names, in daemon mode.
  const urlRepo = isMultiRepo
    ? (pathParam?.split("/").filter(Boolean)[0] ?? "")
    : "";
  // The checkout the link was made in, by its space id (§13.6). In daemon
  // mode a URL that names no project but names a space is a link an agent
  // made: the page asks the server which project holds the id and opens
  // that project's page, rather than ask the reader for one. With a project
  // segment the URL has said which, and `space=` is ignored. In
  // single-project mode the page asks only to say so when the link was made
  // in another checkout. A static export has no server to ask.
  const spaceAsked = readSpaceRequest(search);
  const findsProject = isMultiRepo && urlRepo === "" && spaceAsked !== null;
  const spaceId =
    spaceAsked !== null &&
    isPlanningSpaceId(spaceAsked) &&
    !isStaticMode() &&
    (findsProject || !isMultiRepo)
      ? spaceAsked
      : null;
  const space = usePlanningSpace(spaceId);
  // The project holding it, which the page is from its first render on, as
  // though the URL named it, until the URL does (below).
  const spaceRepo =
    findsProject && space?.kind === "found" && space.repo !== ""
      ? space.repo
      : null;
  // The answer is still on its way: the frame and the filter line alone,
  // and never *Choose a project*, which the answer will most often skip.
  const spacePending = findsProject && spaceId !== null && space === null;
  // What stands where *Choose a project* would, once no project can be
  // opened for the space: why, before the projects' pages as the way on,
  // which are every project's, or only those holding the id when several do.
  const spaceMissed: { message: string; names: readonly string[] } | null =
    !findsProject || spaceRepo !== null || (spaceId !== null && space === null)
      ? null
      : spaceId === null
        ? { message: PLANNING_SPACE_MESSAGES.notAnId, names: repoNames(repos) }
        : space?.kind === "several"
          ? {
              message: PLANNING_SPACE_MESSAGES.several(space.repos.length),
              names: space.repos,
            }
          : {
              message:
                space?.kind === "failed"
                  ? PLANNING_SPACE_MESSAGES.failed
                  : PLANNING_SPACE_MESSAGES.notServed,
              names: repoNames(repos),
            };
  const repoName = isMultiRepo ? urlRepo || (spaceRepo ?? "") : "";
  // Whether the in-place rewrite drops `space=` (§13.6): wherever a project
  // segment says which project the page is, and in single-project mode once
  // the server says the id is this checkout's. One naming another checkout
  // stays, as its notice does (below).
  const dropSpace = isMultiRepo ? urlRepo !== "" : space?.kind === "found";
  const repoExists = !isMultiRepo || repos.some((r) => r.name === repoName);
  // The sidebar is the repository's, so it is drawn wherever the URL names
  // one that is served, as the viewer draws it, and not over a page asking
  // for a project or naming one that is not there. A link naming a space
  // keeps its column through the wait and after every answer (§13.6): the
  // answer most often opens a project, whose sidebar then fills the column,
  // and one that opens none leaves the column as it was, the shell's
  // project's or none's, so an answer that comes after the frame painted
  // moves nothing painted.
  const showSidebar =
    findsProject || !isMultiRepo || (repoName !== "" && repoExists);

  // The viewer's own two reading preferences, and the same ones: a reader who
  // keeps the contents column open, or reads at full width, does so here too,
  // and nothing about them is the planning page's to store.
  const [contentsOpen, setContentsOpen] = usePersistentFlag("vantage:tocOpen");
  const [fullWidth, setFullWidth] = usePersistentFlag("vantage:fullWidth");
  const toggleContents = useCallback(
    () => setContentsOpen((open) => !open),
    [setContentsOpen],
  );
  const toggleFullWidth = useCallback(
    () => setFullWidth((on) => !on),
    [setFullWidth],
  );
  // Whether question cards open unfolded: a display preference of the page's
  // own, kept like the two above. Each press brings every card on screen to
  // it and forgets the folds the reader set card by card, which until then
  // outlive a card's page being flipped away and back.
  const [cardsExpanded, setCardsExpanded] = usePersistentFlag(
    "vantage:planningCardsExpanded",
  );
  const [folds, setFolds] = useState<CardFolds>(() => new Map());
  // What this tab last brought its cards on screen to: the preference as the
  // page opened, then each press here. Another tab's press changes the
  // preference, which the cards rendered later open with, and moves none on
  // screen here, so the toggle goes on naming what a press does to them.
  const [cardsBrought, setCardsBrought] = useState(cardsExpanded);
  const [cardsPressed, setCardsPressed] = useState(false);
  const toggleCards = useCallback(() => {
    const next = !cardsBrought;
    setCardsPressed(true);
    setCardsBrought(next);
    setCardsExpanded(next);
    setFolds(new Map());
  }, [cardsBrought, setCardsExpanded]);
  // The column is drawn only where there is room for it, as the table of
  // contents is; where it is not, the roadmap picker stays above the section
  // bar, so there is always exactly one.
  const wide = useMediaQuery(CONTENTS_COLUMN_QUERY, true);
  const outlineShown = contentsOpen && wide && showSidebar;

  useEffect(() => {
    if (isMultiRepo && repoName && repoExists && repoName !== currentRepo) {
      setCurrentRepo(repoName);
    }
  }, [isMultiRepo, repoName, repoExists, currentRepo, setCurrentRepo]);

  useWebSocket({ viewer: false });

  useEffect(() => {
    document.title = "Vantage: Planning questions";
    return () => {
      document.title = "Vantage";
    };
  }, []);

  const repo = usePlanningRepo();
  const planning = usePlanningIndex();
  const rescan = usePlanningStore((s) => s.rescan);
  // In daemon mode the store's current repository must be the URL's before
  // anything it holds is shown as this page's.
  const onThisRepo =
    reposLoaded && (!isMultiRepo || (repoName !== "" && repo === repoName));
  const load = onThisRepo ? planning : ({ status: "idle" } as const);

  const buildPath = useCallback(
    (path: string): string => buildRepoPath(isMultiRepo, currentRepo, path),
    [isMultiRepo, currentRepo],
  );

  const ready = load.status === "ready" ? load : null;
  const index = ready?.index ?? null;

  // The roadmap this browser remembers for the repository, read once per
  // visit (§6.8): another tab's pick never changes a page already on screen.
  // Read again only when the page's repository changes, and set by a pick.
  const pageRepo = onThisRepo ? repo : null;
  const [remembered, setRemembered] = useState(() => ({
    repo: pageRepo,
    path: pageRepo === null ? null : readRememberedRoadmap(pageRepo),
  }));
  if (remembered.repo !== pageRepo) {
    setRemembered({
      repo: pageRepo,
      path: pageRepo === null ? null : readRememberedRoadmap(pageRepo),
    });
  }
  const rememberedRoadmap =
    remembered.repo === pageRepo ? remembered.path : null;

  // The chosen roadmap: the URL's, else the remembered one, else the
  // default, each only while it routes. A roadmap that stops routing under
  // an index update falls back the same way.
  const askedRoadmap = useMemo(() => readRoadmapRequest(search), [search]);
  const chosenRoadmap =
    index === null || index.refused
      ? null
      : chooseRoadmap(
          sectionsOf(index).roadmaps,
          askedRoadmap,
          rememberedRoadmap,
          { allowSpecial: true },
        );
  // The filter, from the URL (§6.16): every `filter` value
  // joined with a space, applied only when it is understood (F3). Its
  // canonical text names what the page shows, as the roadmap does (§6.16); a
  // filter that is not understood shows what none does.
  const filterText = useMemo(() => readFilterRequest(search), [search]);
  const urlFilter = useMemo(
    () => parsePlanningFilter(filterText),
    [filterText],
  );
  // What the URL holds as the page writes a filter: its canonical text, `""`
  // for none, or a text that is not understood as written (`filterValue`).
  const urlValue =
    urlFilter.kind === "understood"
      ? urlFilter.canonical
      : urlFilter.kind === "none"
        ? ""
        : filterText;
  // The box's newest understood text, as its canonical text, set as the
  // reader types it (§6.16). It leads the URL until the URL has taken it,
  // which the idle pause's write, an Enter, ✕ or a paste, or a flip or a
  // pick carrying it all do; a push or a pop drops it, since a navigation
  // the box did not cause wins over the box. Set in a transition, so the
  // layout it brings never runs in a keystroke's own task (F7).
  const navigationType = useNavigationType();
  const [lead, setLead] = useState<string | null>(null);
  const [leadAt, setLeadAt] = useState(location.key);
  const urlApplied = urlFilter.kind === "understood" ? urlFilter.canonical : "";
  // The filter the page last applied, which a typed text held back (below)
  // leaves on screen.
  const [lastApplied, setLastApplied] = useState(urlApplied);
  let typed = lead;
  if (leadAt !== location.key) {
    setLeadAt(location.key);
    if (navigationType !== "REPLACE" && lead !== null) {
      typed = null;
      setLead(null);
    }
  }
  const boxLeads = typed !== null && typed !== urlValue;
  // The applied filter (§2): the box's while it leads, else the URL's. A
  // typed text that keeps no entry at all is held back until the URL takes
  // it, on the idle pause, or at once on an Enter, ✕, paste or the focus
  // leaving the box (§6.16): until then the page goes on showing the filter
  // it last applied, so a half-typed word or a lone `-m` does not empty the
  // page between two keystrokes within the pause of each other, and the
  // notice still counts 0 entries as soon as typing stops. The rest of the
  // box's texts apply at once. Judged in the render, in the transition the
  // keystroke set its text in, so the keystroke's own echo never waits on it
  // (F7).
  const wouldApply = boxLeads ? typed! : urlApplied;
  const keepsNothing = useMemo(
    () =>
      boxLeads &&
      index !== null &&
      !index.refused &&
      filterSummaryOf(index, chosenRoadmap, wouldApply)?.entries.shown === 0,
    [boxLeads, index, chosenRoadmap, wouldApply],
  );
  const held = keepsNothing && wouldApply !== lastApplied;
  const appliedFilter = held ? lastApplied : wouldApply;
  if (appliedFilter !== lastApplied) setLastApplied(appliedFilter);
  // Whether the page is laid out for a text the URL has not taken: the box
  // leads, and what it applies is not the URL's own filter, as it is while
  // a held text keeps the URL's page on screen. Its pages are then each
  // section's first, as the URL will hold them once it takes the text.
  const layoutLeads = boxLeads && appliedFilter !== urlApplied;
  const appliedSearch = useMemo(
    () => (layoutLeads ? withFilter(search, appliedFilter) : search),
    [layoutLeads, search, appliedFilter],
  );
  // The applied filter as the frame reads it, for the Not filtered notice.
  const appliedParsed = useMemo(
    () => (layoutLeads ? parsePlanningFilter(appliedFilter) : urlFilter),
    [layoutLeads, appliedFilter, urlFilter],
  );
  // The whole index's sections under the chosen roadmap (F2), from the data
  // in hand: what Copy answers and the live counts read.
  const unfilteredSections = useMemo(
    () =>
      index === null || index.refused ? null : sectionsOf(index, chosenRoadmap),
    [index, chosenRoadmap],
  );

  // The page size: the one this browser remembers, read again at each
  // layout the reader makes, and set by a choice on the end line (§6.4).
  const [pageSize, setPageSize] = useState(readPageSize);
  // Refresh's count: each press is a new layout from the data in hand (§6.4).
  const [generation, setGeneration] = useState(0);

  // The movement rule (planning-index.md §6.4): the page lays out the
  // load it last made a layout from, its *basis* (a term this page coins),
  // never the newest one. A new layout takes the load in hand: opening the
  // page, a filter applied, a roadmap picked, a page size chosen, Refresh.
  // Every other load that arrives is late data, which the page marks and
  // counts (`lib/planningLayout.ts`) but does not lay out. Until a layout is
  // on screen, and while one the reader asked for is on its way, there is
  // nothing painted to protect, so the basis follows the load.
  const layoutAsked = `${pageRepo ?? ""}\n${askedRoadmap ?? ""}\n${rememberedRoadmap ?? ""}\n${appliedFilter}\n${pageSize}\n${generation}`;
  const [basis, setBasis] = useState(() => ({
    load: ready,
    asked: layoutAsked,
  }));
  // Whether the layout asked for is on screen, as the last render saw it.
  const [layoutSettled, setLayoutSettled] = useState(false);
  const holds = layoutSettled && basis.asked === layoutAsked;
  if (!holds && (basis.load !== ready || basis.asked !== layoutAsked)) {
    setBasis({ load: ready, asked: layoutAsked });
  }
  const layoutLoad = holds ? basis.load : ready;
  const layoutIndex = layoutLoad?.index ?? null;
  const layoutRoadmap =
    layoutIndex === null || layoutIndex.refused
      ? null
      : chooseRoadmap(
          sectionsOf(layoutIndex).roadmaps,
          askedRoadmap,
          rememberedRoadmap,
          { allowSpecial: true },
        );
  const queryLayoutRoadmap = isSpecialRoadmapScope(layoutRoadmap)
    ? null
    : layoutRoadmap;
  const sections = useMemo(
    () =>
      layoutIndex === null || layoutIndex.refused
        ? null
        : sectionsOf(layoutIndex, queryLayoutRoadmap, appliedFilter),
    [layoutIndex, queryLayoutRoadmap, appliedFilter],
  );
  const layout = useMemo(
    () =>
      layoutIndex === null || sections === null
        ? null
        : layoutPlanningPage(
            layoutIndex,
            sections,
            pageSize,
            appliedFilter,
            layoutRoadmap,
          ),
    [layoutIndex, sections, pageSize, appliedFilter, layoutRoadmap],
  );
  // The roadmap, the filter and an understood filter's canonical text are
  // rewritten in place: the roadmap named when two or more route, gone when
  // fewer do; the filter in the link encoding (§6.16); and every old page
  // parameter dropped (planning-index.md §6.4). The fragment stays: a link
  // to a card or a section that needs its query rewritten still goes where
  // it points, once the sections are in (below). Setting the query alone
  // would drop it.
  const navigate = useNavigate();
  const { hash } = location;
  // A space the server says a project holds (§13.6): the URL becomes that
  // project's page, in one replace navigation, so it adds no history entry,
  // with `space=` dropped and every other parameter and the fragment kept,
  // the query written as the page writes its own. Nothing is stored.
  useEffect(() => {
    if (spaceRepo === null) return;
    const query = planningQuery(withoutSpace(search));
    navigate(
      {
        pathname: planningPath(true, spaceRepo),
        search: query === "" ? "" : `?${query}`,
        hash,
      },
      { replace: true, state: location.state },
    );
  }, [spaceRepo, search, hash, navigate, location.state]);
  useEffect(() => {
    // Not while the box leads: the URL takes its text on the idle pause.
    // Nor while the URL has a project still to find, which the navigation
    // above writes.
    if (boxLeads || findsProject || layout === null || sections === null) {
      return;
    }
    const canonical = planningSearch(search, layout, sections, dropSpace);
    if (canonical === null) return;
    const query = planningQuery(canonical);
    navigate(
      { search: query === "" ? "" : `?${query}`, hash },
      { replace: true, state: location.state },
    );
  }, [
    boxLeads,
    findsProject,
    layout,
    sections,
    search,
    navigate,
    hash,
    dropSpace,
    location.state,
  ]);

  /**
   * What a jump into a folded group brings into view once the group it opened
   * has rendered: a heading's or a row's id, and whether it is a heading,
   * which takes the focus itself.
   */
  const jumpRef = useRef<{ target: string; heading: boolean } | null>(null);
  // The idle pause's write still owed (§6.16), and the
  // newest understood text typed, as its canonical text: set at once, as
  // the reader types, ahead of the render that applies it, so a write made
  // in the same event writes it. `null` once nothing typed is owed.
  const idleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typedRef = useRef<string | null>(null);
  const cancelIdle = useCallback(() => {
    if (idleRef.current === null) return;
    clearTimeout(idleRef.current);
    idleRef.current = null;
  }, []);
  // What the idle pause's write goes on from: the URL as last committed.
  const latestRef = useRef({ search, urlValue, key: location.key });
  useLayoutEffect(() => {
    latestRef.current = { search, urlValue, key: location.key };
  });
  // What the URL took of the reader's filter, on the idle pause, an Enter, ✕,
  // a paste or the focus leaving the box: the filter it holds for it, and
  // the location it was written from. Held until the page it asks for is on
  // screen under a URL as the page writes it, when the live region speaks
  // its notice: once per write, and never as the page opens (§6.17). Matched
  // by its filter, not its query, since the in-place rewrite and an index
  // still building may change the rest.
  const [announceFor, setAnnounceFor] = useState<{
    filter: string;
    from: string;
  } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  // The filter a reader's Enter, ✕ or paste is bringing in, as the layout
  // names it, until its page is on screen or the reader types past it: the
  // filter line's spinner is drawn in the commit of the reader's own change,
  // and the browser shows it once `spinnerMs` have passed. The router
  // commits the URL, and the page its new inputs, in transitions, and an
  // update a timer makes while one renders commits only with it, so a
  // spinner a timer asked for showed only once it was no longer needed
  // (§6.16).
  const [applying, setApplying] = useState<string | null>(null);
  // The notice of what the idle pause last wrote, still to be said, and the
  // timer saying it (§6.17). The pause is short, so a slow typist's every key
  // is followed by a write; the region speaks only once the box has been
  // still for `filterSpeechMs`, so never per keystroke, and at once when
  // the focus leaves the box or a paste writes.
  const speechRef = useRef<{ filter: string; from: string } | null>(null);
  const speechTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdSpeech = useCallback(() => {
    if (speechTimerRef.current === null) return;
    clearTimeout(speechTimerRef.current);
    speechTimerRef.current = null;
  }, []);
  const dropSpeech = useCallback(() => {
    holdSpeech();
    speechRef.current = null;
  }, [holdSpeech]);
  const speak = useCallback(() => {
    const owed = speechRef.current;
    dropSpeech();
    if (owed === null) return;
    setAnnounceFor(owed);
    // Emptied first, so that a notice the same as the last one said is
    // still a change, and is said.
    setAnnouncement("");
  }, [dropSpeech]);
  // A push or a pop wins over the box (§6.16): it drops a write the idle
  // pause still owes, which would otherwise write the old text onto the
  // entry the reader went to, and the text it was owed for. Back and
  // Forward are heard as they happen, before the router renders them; a
  // push the page sees when it commits, and nothing the reader does in the
  // box makes one.
  useEffect(() => {
    const onPop = () => {
      cancelIdle();
      dropSpeech();
      typedRef.current = null;
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      cancelIdle();
      dropSpeech();
    };
  }, [cancelIdle, dropSpeech]);
  useLayoutEffect(() => {
    if (navigationType === "REPLACE") return;
    cancelIdle();
    dropSpeech();
    typedRef.current = null;
  }, [location.key, navigationType, cancelIdle, dropSpeech]);
  // The URL takes the filter typed (§6.16): one replace navigation, as Enter
  // writes it, made on the idle pause, on a paste and when the focus leaves
  // the box. Nothing is written when the URL already holds it. Its notice
  // is owed until `speak`.
  const writeTyped = useCallback(() => {
    cancelIdle();
    const text = typedRef.current;
    const { search, urlValue, key } = latestRef.current;
    if (text === null || text === urlValue) return;
    const next = withFilter(search, text);
    const query = planningQuery(next);
    jumpRef.current = null;
    speechRef.current = { filter: readFilterRequest(next), from: key };
    startTransition(() => {
      navigate({ search: query === "" ? "" : `?${query}` }, { replace: true });
    });
  }, [cancelIdle, navigate]);
  // The idle pause: the write, and its notice once the box has been still
  // for `filterSpeechMs` in all, counted from the same keystroke.
  const writeOnPause = useCallback(() => {
    writeTyped();
    holdSpeech();
    if (speechRef.current === null) return;
    speechTimerRef.current = setTimeout(
      speak,
      Math.max(0, planningLimits.filterSpeechMs - planningLimits.filterIdleMs),
    );
  }, [writeTyped, holdSpeech, speak]);
  // A write owed made now, and its notice said: a paste, and a press that
  // lands before a keystroke's render (`typedPast`).
  const writeNow = useCallback(() => {
    writeTyped();
    speak();
  }, [writeTyped, speak]);
  // The focus left the box: a write still owed is made now, so an address
  // copied right after typing holds the filter on screen, and what the URL
  // took is said (§6.17).
  const flushFilter = useCallback(() => {
    if (idleRef.current !== null) writeTyped();
    speak();
  }, [writeTyped, speak]);
  // The page's own replace navigations, a flip, a pick and an outline jump,
  // write the query as Enter does, `filter` in a planning link's encoding,
  // so the address bar shows what an agent's link shows and a copy of it
  // pasted into the box reads back whole (§6.17, §13.5).
  // Each goes on from the applied filter's query, so a filter the idle
  // pause still owes is written in the same replace, and none is owed after.
  const replaceSearch = useCallback(
    (next: URLSearchParams) => {
      cancelIdle();
      const query = planningQuery(next);
      navigate({ search: query === "" ? "" : `?${query}` }, { replace: true });
    },
    [navigate, cancelIdle],
  );
  // The text typed last, when the render a handler belongs to has not yet
  // applied it: a press that lands while a keystroke's layout renders. The
  // handler then goes on from that text, not from the render's, so the URL
  // never takes an older filter than the one the page goes on to show
  // (§6.16).
  const typedPast = useCallback(
    (): string | null =>
      typedRef.current !== null && typedRef.current !== appliedFilter
        ? typedRef.current
        : null,
    [appliedFilter],
  );
  // Picking a roadmap is a new layout (§6.8): the URL's roadmap replaced
  // with no history entry, and the pick remembered for the repository.
  const pickRoadmap = useCallback(
    (path: string) => {
      if (pageRepo !== null) rememberRoadmap(pageRepo, path);
      setRemembered({ repo: pageRepo, path });
      jumpRef.current = null;
      const past = typedPast();
      replaceSearch(
        withRoadmap(
          past === null
            ? appliedSearch
            : withFilter(latestRef.current.search, past),
          path,
        ),
      );
    },
    [pageRepo, replaceSearch, appliedSearch, typedPast],
  );

  // The inputs of the layout (§6.5): the full cards' blocks, the reviews and
  // the diagrams. The sections render only from a complete set, and keep the
  // last one on screen until the next is complete. A layout the box leads
  // with is laid out for a text the reader may type past at once, so its
  // inputs never take a place Back relies on (§6.16).
  const inputs = usePlanningPageInputs(
    onThisRepo ? repo : null,
    layoutLoad,
    layout,
    layoutLeads,
  );
  const shown =
    inputs.shown !== null && ready !== null && inputs.shown.inputs.repo === repo
      ? inputs.shown
      : null;
  // The layout asked for is on screen: from the next render on, a load that
  // arrives is late data and the basis holds (above).
  const settledNow = shown !== null && !inputs.waiting;
  if (settledNow !== layoutSettled) setLayoutSettled(settledNow);
  // Told the filter each change of the reader's asks for, as they make it,
  // so a set laid out for a text they have typed past is never shown
  // (§6.16); and, once a push or a pop has committed, that
  // the URL's filter is the one that counts again.
  const followFilter = inputs.follow;
  useEffect(() => {
    if (navigationType !== "REPLACE") followFilter(null);
  }, [location.key, navigationType, followFilter]);
  // A held text asks for no page of its own: the keystroke that typed it
  // told the inputs it was the newest, before its render could know it
  // keeps nothing, so the page the box goes on applying is the one asked
  // for again, and a set of it turned down meanwhile is offered once more.
  useLayoutEffect(() => {
    if (held) followFilter(appliedFilter);
  }, [held, typed, appliedFilter, followFilter]);
  // The layout asked for is under the filter on screen. Another filter's
  // keeps the old page up whole until its inputs are in, and only the filter
  // line's own slot says it is on its way (§6.16, §6.17).
  const askedIsFlip =
    shown === null ||
    layout === null ||
    shown.inputs.layout.filter === layout.filter;
  // The filter the page on screen is laid out under: the shown set's, until
  // the next one is in, as the frame is (below), so what Copy answers and the
  // need-you numbers count is what is on screen (§6.7).
  const frameIndex = shown?.inputs.index ?? index;
  const frameLayout = shown?.inputs.layout ?? layout;
  const frameFilter = frameLayout?.filter ?? "";
  const frameRoadmap = frameLayout?.roadmap ?? null;
  const frameKeeps = useMemo((): KeepsQuestion | undefined => {
    const filter = understoodFilter(frameFilter);
    if (filter === null) return undefined;
    const headings =
      frameIndex !== null && frameRoadmap !== null
        ? new Map(
            routeQuestions(frameIndex, frameRoadmap).map((r) => [
              `${r.path}\n${r.line}`,
              r.heading,
            ]),
          )
        : null;
    return (question) =>
      filterKeepsQuestion(filter, {
        ...question,
        heading: headings?.get(`${question.path}\n${question.line}`) ?? null,
      });
  }, [frameFilter, frameIndex, frameRoadmap]);

  // Opened while the index was still building: the progress line stays until
  // the sections replace it in one commit (§6.10).
  const [openedBuilding, setOpenedBuilding] = useState(false);
  if (
    !openedBuilding &&
    onThisRepo &&
    (load.status === "loading" || load.status === "idle")
  ) {
    setOpenedBuilding(true);
  }
  // In single-project mode, the frame's first paint waits for the server's
  // answer about the link's space, at most the hold's deadline (§12.3), so
  // a notice that the link was made in another checkout paints with it
  // rather than move it. An answer that comes later says nothing.
  const spaceHeld = usePlanningSpaceHold(isMultiRepo ? null : spaceId);
  const frameReady =
    index !== null &&
    !index.refused &&
    (!openedBuilding || shown !== null) &&
    !spaceHeld;
  const [spaceLate, setSpaceLate] = useState<string | null>(null);
  if (
    frameReady &&
    spaceId !== null &&
    space === null &&
    spaceLate !== spaceId
  ) {
    setSpaceLate(spaceId);
  }
  const otherCheckout =
    !isMultiRepo && space?.kind === "none" && spaceLate !== spaceId;

  // Every question with a card, on any page, unfiltered: what Copy answers
  // places comments over, before it narrows them to what the filter keeps
  // (§6.7).
  const listedQuestions = useMemo(
    () =>
      index === null || unfilteredSections === null
        ? []
        : listedQuestionsOf(index, unfilteredSections),
    [index, unfilteredSections],
  );
  // Every document the unfiltered sections list, their rows' too, so that no
  // filter change, nor a flip to a later page of rows, asks for a third
  // request (§6.7).
  const listedPaths = useMemo(
    () =>
      index === null || unfilteredSections === null
        ? []
        : listedDocuments(index, unfilteredSections),
    [index, unfilteredSections],
  );
  // The shown pages' documents come with their inputs, and every other
  // listed document in one more request once the sections have painted. Each
  // visit reads them afresh; what an earlier visit read is shown meanwhile.
  const [visitStart] = useState(() => performance.now());
  const reviews = usePlanningReviews(onThisRepo ? repo : null, listedPaths, {
    readRest: shown !== null,
    since: visitStart,
  });
  const hashes = ready?.hashes ?? null;

  // Which comments sit on a listed question. A card rendered this visit
  // reads it from its rendered question and reports it, by question, and its
  // report outlives the card: flipped off the page, it still holds for as
  // long as the question and its document's comments are the ones it read.
  // Every other question places its document's comments by line (§6.7).
  const [scoped, setScoped] = useState<Readonly<Record<string, ScopedReport>>>(
    {},
  );
  const reportScoped = useCallback(
    (key: string, report: ScopedReport | null) =>
      setScoped((prev) => {
        const had = prev[key];
        if (report === null) {
          if (had === undefined) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        }
        if (
          had !== undefined &&
          had.question === report.question &&
          had.comments === report.comments &&
          had.ids.length === report.ids.length &&
          had.ids.every((id, i) => report.ids[i] === id)
        ) {
          return prev;
        }
        return { ...prev, [key]: report };
      }),
    [],
  );

  // What ownership, the counts and the card statuses read: each document's
  // reviews and scan as one reading. Between an agent's edit and the
  // reconcile after it the live pair disagrees, and the page shows the
  // reading it last held whole instead, so cards keep the status they last
  // read and counts keep their last values (planning-ownership.md §5).
  const lastCoherent = useMemo(() => new LastCoherent(repo), [repo]);
  const readings = useMemo(
    () =>
      lastCoherent.take(
        index,
        reviews.byPath,
        reviews.evidence,
        hashes ?? NO_HASHES,
      ),
    [lastCoherent, index, reviews.byPath, reviews.evidence, hashes],
  );
  // Keyed on the evidence each document's reviews were read with, so a pair
  // read at different moments is never classified as one.
  const ownership = useMemo(
    () =>
      readings.index === null
        ? EMPTY_OWNERSHIP
        : ownershipMap(readings.index, readings.byPath, {
            evidence: readings.evidence,
            hashes: readings.hashes,
          }),
    [readings],
  );
  // The reviews Copy answers and the counts may read: a document whose reviews
  // and scan were never one reading holds no answer yet.
  const answerable = useMemo(() => {
    if (ownership.unpaired.size === 0) return readings.byPath;
    return Object.fromEntries(
      Object.entries(readings.byPath).filter(
        ([path]) => !ownership.unpaired.has(path),
      ),
    );
  }, [readings.byPath, ownership.unpaired]);
  // Copy answers (§6.7): every comment still
  // pending for the agent on a question listed on any page, grouped by
  // document — built from the reviews, never from the cards, so a comment
  // two cards could both see appears once. A card's own report decides for
  // it; placement decides for a question with none, never both.
  // Under a filter, the comments are placed over every listed question and
  // then narrowed to those it keeps. The hidden count is distinct questions,
  // visible beside Copy answers, with the clear-filter control to reveal them.
  const { groups: pendingGroups, leftOutQuestions: pendingLeftOutQuestions } =
    useMemo(
      () =>
        pendingAnswers(
          listedQuestions,
          answerable,
          scoped,
          frameKeeps,
          readings.index === null
            ? undefined
            : allQuestionsByPath(readings.index),
        ),
      [scoped, listedQuestions, answerable, frameKeeps, readings.index],
    );

  // The documents whose reviews the page's need-you numbers read (§6.7, §12):
  // those held when the page opened, then every one held when a set of
  // sections commits — the first, a flip, a roadmap picked, an index update —
  // and the document of an answer filed here. A document whose reviews first
  // arrive after its sections painted waits for the next such commit, so
  // what it answers moves nothing on screen (L1); a counted document's
  // reviews changing is a change of data, which applies at once (L2).
  // Kept per repository: another one's documents count for nothing here.
  const shownInputs = shown?.inputs ?? null;
  const [counted, setCounted] = useState<{
    repo: string | null;
    inputs: typeof shownInputs;
    paths: ReadonlySet<string>;
  }>(() => ({
    repo,
    inputs: shownInputs,
    paths: new Set(Object.keys(reviews.byPath)),
  }));
  if (counted.repo !== repo || counted.inputs !== shownInputs) {
    setCounted({
      repo,
      inputs: shownInputs,
      paths: new Set([
        ...(counted.repo === repo ? counted.paths : []),
        ...Object.keys(reviews.byPath),
      ]),
    });
  }
  const countedReviews = useMemo(() => {
    const out: Record<string, readonly ReviewComment[]> = {};
    for (const path of counted.paths) {
      const comments = readings.byPath[path];
      // Comments never read as a pair with the scan are not answers to any
      // question yet.
      if (comments !== undefined && !ownership.unpaired.has(path)) {
        out[path] = comments;
      }
    }
    return out;
  }, [counted.paths, readings.byPath, ownership.unpaired]);
  // One ownership map over every scanned question, not the filtered listing:
  // the comments Copy answers does not carry sit in its unresolved groups.
  // A stale document's entries are its last coherent reading's: binding from
  // them would be refused as out of date, so they wait for the reconcile.
  const bindable = useMemo(
    () =>
      readings.stale.size === 0
        ? ownership.entries
        : ownership.entries.filter((e) => !readings.stale.has(e.path)),
    [ownership.entries, readings.stale],
  );
  // While the page is offline the header says so once, and no card is
  // marked: it would be every card, saying the same thing (§4.6).
  const freshness = useFreshnessOf(onThisRepo ? repo : null);
  const staleLong = useLingering(readings.stale, CHECKING_AFTER_MS);
  const checkingPaths = freshness.offline ? NO_PATHS : staleLong;
  const { refusals: bindRefusals } = useLegacyAutoBind(bindable, {
    enabled: onThisRepo && index !== null,
    adopt: reviews.adopt,
  });
  const questionsOf = useCallback(
    (path: string): readonly PlanningQuestion[] =>
      index?.documents
        .find((d) => d.path === path)
        ?.questions.filter((q) => q.id !== null) ?? [],
    [index],
  );
  const attachComment = useCallback(
    async (
      entry: CommentOwnership,
      question: PlanningQuestion,
    ): Promise<string | null> => {
      if (!entry.reading || !question.id) return "Not attached: no reading.";
      try {
        const data = await bindCommentQuestion(
          entry.path,
          entry.comment.id,
          {
            questionId: question.id,
            unitFingerprint: question.unitFingerprint,
            selectedQuote: questionQuote(question),
          },
          entry.reading,
          Boolean(entry.comment.question_id),
        );
        reviews.adopt(entry.path, data);
        return null;
      } catch (e) {
        return bindRefusal(e) ?? commandErrorMessage(e, "Could not attach");
      }
    },
    [reviews],
  );
  const dismissComment = useCallback(
    async (entry: CommentOwnership): Promise<string | null> => {
      try {
        const data = await resolveCommentIn(entry.path, entry.comment.id);
        reviews.adopt(entry.path, data);
        return null;
      } catch (e) {
        return commandErrorMessage(e, "Could not mark resolved");
      }
    },
    [reviews],
  );
  // Comments that were active in this session before moving to the Decision
  // Ledger wait briefly before surfacing under Comments without a question,
  // because an agent saves the compacted Markdown before delivering its inbox
  // reply. Comments already compacted on load appear at once.
  const [seenActiveIds, setSeenActiveIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const newActiveIds = pendingGroups.flatMap((g) =>
    g.comments.map((c) => c.id).filter((id) => !seenActiveIds.has(id)),
  );
  if (newActiveIds.length > 0) {
    setSeenActiveIds(new Set([...seenActiveIds, ...newActiveIds]));
  }
  const rawUnresolved = useMemo(() => {
    const placed = new Set(
      pendingGroups.flatMap((g) => g.comments.map((c) => c.id)),
    );
    return unresolvedGroups(ownership, placed);
  }, [ownership, pendingGroups]);
  const freshlyCompactedKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const entry of rawUnresolved.compacted) {
      if (seenActiveIds.has(entry.comment.id)) {
        keys.add(`${entry.path}\n${entry.comment.id}`);
      }
    }
    return keys;
  }, [rawUnresolved.compacted, seenActiveIds]);
  const lingeringCompacted = useLingering(
    freshlyCompactedKeys,
    COMPACTED_GRACE_MS,
  );
  const unresolved = useMemo(() => {
    if (freshlyCompactedKeys.size === 0) return rawUnresolved;
    const kept = rawUnresolved.compacted.filter((entry) => {
      const key = `${entry.path}\n${entry.comment.id}`;
      return !freshlyCompactedKeys.has(key) || lingeringCompacted.has(key);
    });
    if (kept.length === rawUnresolved.compacted.length) return rawUnresolved;
    return { ...rawUnresolved, compacted: kept };
  }, [rawUnresolved, freshlyCompactedKeys, lingeringCompacted]);
  const { linesOf, loading: quotesLoading } = useQuotedText(
    onThisRepo ? repo : null,
    hashes,
    pendingGroups,
  );
  const pending = useMemo(
    () =>
      pendingGroups.map((group) => ({
        ...group,
        lines: linesOf(group.path),
      })),
    [pendingGroups, linesOf],
  );
  const pendingCount = pending.reduce((n, g) => n + g.comments.length, 0);
  // Exact only once the reviews of every listed question's document are in
  // (§6.7). The rows' documents, which the second request reads too, hold
  // no listed question, so no answer, and the count never waits on them
  // (§6.7).
  const countKnown = useMemo(
    () =>
      index !== null &&
      // A document held as an older reading is not read yet either: its
      // answers are in neither Copy answers nor a group until it is.
      listedQuestions.every(
        (q) =>
          readings.byPath[q.path] !== undefined &&
          !ownership.unpaired.has(q.path),
      ),
    [index, listedQuestions, readings.byPath, ownership.unpaired],
  );
  // The request for the listed documents no shown page holds failed after
  // the sections painted, and the count is unknown for it. A line above them
  // would move them, so it is said where nothing moves: the button's own
  // icon and tooltip, and once to a screen reader. A failure before they
  // painted has its line (§15).
  const reviewsFailed = reviews.failed && !countKnown;
  const restFailed = reviewsFailed && shown?.inputs.reviewsFailed !== true;
  const [copied, setCopied] = useState(false);
  // Copy answers' text: what this tab's boxes hold, as last typed
  // (comment-autosave.md §7). Copy answers + maintenance starts with
  // it, byte for byte (§6.7).
  const answersText = useCallback(
    (): string | null =>
      answersPayload(
        pending.map((group) => ({
          ...group,
          comments: typedComments(group.path, group.comments).filter(
            (c) => isPendingForAgent(c) || isUnrecordedRulingThread(c),
          ),
        })),
      ),
    [pending],
  );
  const copyAnswers = useCallback(() => {
    if (quotesLoading || !countKnown) return;
    const payload = answersText();
    if (payload === null) return;
    void copyTextOrWarn(payload).then((ok) => {
      if (!ok) return;
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }, [answersText, quotesLoading, countKnown]);

  const { adopt } = reviews;
  const fileComment = useCallback(
    async (path: string, comment: ReviewComment) => {
      adopt(path, await postCommentTo(path, comment));
      // Filed here, so the reader caused it: what it answers counts at once.
      setCounted((prev) =>
        prev.paths.has(path)
          ? prev
          : { ...prev, paths: new Set([...prev.paths, path]) },
      );
    },
    [adopt],
  );
  // Every save of a card's Answer… box, which saves to the repository and
  // document it opened on: its answer is this page's only while that is still
  // the repository on screen. Filed here, so what it answers counts at once,
  // as a take does.
  const boxSaved = useCallback<OnSaved>(
    (target, data) => {
      if (reviewTarget(target.path)?.base !== target.base) return;
      adopt(target.path, data);
      setCounted((prev) =>
        prev.paths.has(target.path)
          ? prev
          : { ...prev, paths: new Set([...prev.paths, target.path]) },
      );
    },
    [adopt],
  );
  // Undo on a card's take: the same request the in-page Undo sends.
  const undoComment = useCallback(
    async (path: string, id: string) => {
      adopt(path, await deleteCommentFrom(path, id));
    },
    [adopt],
  );

  const rootRef = useRef<HTMLElement>(null);
  const saveScroll = useScrollRestore(
    location.key,
    shown !== null,
    rootRef,
    pane,
  );

  // The frame follows the sections on screen once there are any: an index
  // update, or a filter applied, changes the notices and the counts in
  // the commit that changes the sections, not before it (§6.5,
  // §6.16). Before, it is the index's.
  const frameQueryRoadmap =
    shown !== null
      ? isSpecialRoadmapScope(shown.inputs.layout.roadmap)
        ? null
        : shown.inputs.layout.roadmap
      : queryLayoutRoadmap;
  const frameSections =
    shown !== null
      ? sectionsOf(
          shown.inputs.index,
          frameQueryRoadmap,
          shown.inputs.layout.filter,
        )
      : sections;
  // The same, unfiltered: what Copy answers places comments over, and what
  // an agent request reads every blocked-on fact from (§6.15).
  const frameUnfiltered =
    shown !== null
      ? sectionsOf(shown.inputs.index, frameQueryRoadmap)
      : unfilteredSections;
  const frameSummary =
    shown !== null
      ? filterSummaryOf(
          shown.inputs.index,
          frameQueryRoadmap,
          shown.inputs.layout.filter,
        )
      : index === null || index.refused
        ? null
        : filterSummaryOf(
            index,
            isSpecialRoadmapScope(chosenRoadmap) ? null : chosenRoadmap,
            appliedFilter,
          );
  // The applied filter as the frame reads it, for the Not filtered notice:
  // the applied one once the page on screen is the one it asks for, and
  // until then the one the page on screen was laid out under, so the notice
  // changes in the commit that changes the sections.
  const [frameUrlFilter, setFrameUrlFilter] = useState(appliedParsed);
  if ((shown === null || !inputs.waiting) && frameUrlFilter !== appliedParsed) {
    setFrameUrlFilter(appliedParsed);
  }
  const frameNotUnderstood =
    frameFilter === "" && frameUrlFilter.kind === "not-understood"
      ? frameUrlFilter
      : null;
  // What names the frame's filter and its notice: the outline and
  // the notices are drawn anew when it changes, and the sections' box is put
  // back where it stands (below), so a filter applied removes and inserts
  // them rather than moving them (§6.16). A canonical text
  // holds no line break.
  const frameFilterKey =
    frameNotUnderstood === null ? frameFilter : `\n${frameNotUnderstood.text}`;
  const frameConfig = (shown?.inputs.index ?? index)?.config ?? null;
  // The roadmap line's options, from the frame; its value, the roadmap asked
  // for, as soon as it is asked for (§6.8).
  const frameRoutes = useMemo(
    () =>
      frameSections === null ? [] : routingRoadmaps(frameSections.roadmaps),
    [frameSections],
  );
  // The room the roadmap line draws its counts in is no longer needed with
  // the custom RoadmapPicker popover.
  const pickerOpenRef = useRef<(() => void) | null>(null);
  const roadmapTitles = useMemo(() => {
    const map = new Map<string, string>();
    const idx = shown?.inputs.index ?? index;
    if (idx === null || idx.refused) return map;
    for (const doc of idx.documents) {
      map.set(doc.path, doc.title);
    }
    return map;
  }, [shown, index]);
  const pickerValue =
    layoutRoadmap !== null &&
    (isSpecialRoadmapScope(layoutRoadmap) ||
      frameRoutes.some((r) => r.path === layoutRoadmap))
      ? layoutRoadmap
      : (frameSections?.chosenRoadmap ?? null);
  const roadmapSwapSlow =
    inputs.slow &&
    shown !== null &&
    layout !== null &&
    shown.inputs.layout.roadmap !== layout.roadmap;
  // The same for a filter applied: its spinner is the filter line's own.
  const filterSwapSlow =
    inputs.slow &&
    shown !== null &&
    layout !== null &&
    shown.inputs.layout.filter !== layout.filter;

  // *Needs you* as the layout on screen made it, and what the reader has
  // done to it since (planning-index.md §6.4). Made when a set of inputs
  // the reader asked for comes on screen, and on each Refresh, from the
  // reviews in hand then; never from late data, which only marks it.
  const shownLayout = shown?.inputs.layout ?? null;
  const shownIndex = shown?.inputs.index ?? null;
  const shownQuestions = useMemo(
    () => questionsByItem(shownIndex),
    [shownIndex],
  );
  const liveQuestions = useMemo(() => questionsByItem(index), [index]);
  // Each block's questions, counted once per index (§6.4).
  const shownBlocks = useMemo(
    () => blockSizes(shownQuestions.values()),
    [shownQuestions],
  );
  const liveBlocks = useMemo(
    () => blockSizes(liveQuestions.values()),
    [liveQuestions],
  );
  const liveComments = useMemo(
    () =>
      commentsByQuestion(
        listedQuestions,
        reviews.byPath,
        index === null ? undefined : allQuestionsByPath(index),
        scoped,
      ),
    [listedQuestions, reviews.byPath, index, scoped],
  );
  const liveAnswered = useMemo(
    () =>
      pendingAnswers(
        listedQuestions,
        reviews.byPath,
        scoped,
        undefined,
        index === null ? undefined : allQuestionsByPath(index),
      ).answered,
    [listedQuestions, reviews.byPath, scoped, index],
  );
  const [screen, setScreen] = useState<Screen | null>(null);
  let current = screen;
  if (
    settledNow &&
    shown !== null &&
    (current === null ||
      current.inputsKey !== shown.inputs.key ||
      current.generation !== generation)
  ) {
    const then = shown.inputs.index;
    const listedThen = listedQuestionsOf(
      then,
      sectionsOf(then, shown.inputs.layout.roadmap),
    );
    const answered = pendingAnswers(
      listedThen,
      reviews.byPath,
      scoped,
      undefined,
      allQuestionsByPath(then),
    ).answered;
    const commentsThen = commentsByQuestion(
      listedThen,
      reviews.byPath,
      allQuestionsByPath(then),
      scoped,
    );
    const repliesSeen = new Map<string, number>();
    const answeredThen = new Set<string>();
    for (const question of listedThen) {
      const key = itemKey(question);
      const n = agentReplies(commentsThen.get(questionKey(question)));
      if (n > 0) repliesSeen.set(key, n);
      if (answered.has(questionKey(question))) answeredThen.add(key);
    }
    current = {
      inputsKey: shown.inputs.key,
      generation,
      needsYou: layoutNeedsYou(
        shown.inputs.layout.needsYou,
        answered,
        shown.inputs.layout.pageSize,
      ),
      answeredThen,
      repliesSeen,
      painted: reviews.byPath,
      paintedByQuestion: commentsThen,
      inPlace: NOTHING_IN_PLACE,
    };
    setScreen(current);
  }
  const needsYouView = useMemo(
    () =>
      current === null
        ? null
        : viewNeedsYou(
            current.needsYou,
            current.inPlace,
            planningLimits.answeredRowsShown,
          ),
    [current],
  );

  // Roadmap context for *Needs you* (docs/reference/work-overview.md):
  // each routed question's `##` heading, and per heading the questions and
  // documents that remain, counted from the applied snapshot and the cards
  // answered here, so an answer advances a count and moves no card (P5).
  const milestones = useMemo(() => {
    if (shown === null || current === null) return null;
    const { index: snapshot, layout } = shown.inputs;
    if (layout.roadmap === null || isSpecialRoadmapScope(layout.roadmap)) {
      return null;
    }
    const board = deriveRoadmapBoard(snapshot, layout.roadmap);
    if (!board.available) return null;
    const headings = new Map<string, string | null>(
      routeQuestions(snapshot, layout.roadmap).map(
        (r) => [questionKey(r), r.heading] as const,
      ),
    );
    const { needsYou, inPlace } = current;
    const answeredKeys = new Set(
      needsYou.answered.map((e) => itemKey(e.question)),
    );
    const counts = new Map<
      string,
      { total: number; remaining: number; docs: Set<string>; need: Set<string> }
    >();
    for (const entry of [
      ...needsYou.answered,
      ...needsYou.cards,
      ...needsYou.more,
    ]) {
      const heading = headings.get(questionKey(entry.question)) ?? null;
      if (heading === null) continue;
      const key = itemKey(entry.question);
      const done = inPlace.opened.has(key)
        ? false
        : answeredKeys.has(key) || inPlace.shrunk.has(key);
      const c = counts.get(heading) ?? {
        total: 0,
        remaining: 0,
        docs: new Set<string>(),
        need: new Set<string>(),
      };
      c.total++;
      c.docs.add(entry.question.path);
      if (!done) {
        c.remaining++;
        c.need.add(entry.question.path);
      }
      counts.set(heading, c);
    }
    const sections = board.sections.flatMap((section) => {
      const c =
        section.heading === null ? undefined : counts.get(section.heading);
      return section.heading === null || c === undefined
        ? []
        : [
            {
              heading: section.heading,
              scope: section.scope,
              total: c.total,
              remaining: c.remaining,
              docs: c.docs.size,
              needing: c.need.size,
            },
          ];
    });
    return { headings, sections };
  }, [shown, current]);

  // The reader's own answers this visit, by `itemKey`: each question whose
  // Answer… box is open here, or closed here holding text. Its box saves as
  // they type, and what it files is never late data (P2): no Answered
  // elsewhere mark, and no held update.
  const [own, setOwn] = useState<ReadonlySet<string>>(() => new Set());

  // Cards the reader opened since the layout, each painted again from the
  // live scan, by `itemKey` (planning-ownership.md §5): only that card's
  // body and chip, never another's. A new layout (Apply updates) empties it.
  const [refreshed, setRefreshed] = useState<{
    layout: string;
    cards: ReadonlyMap<string, RefreshedCard>;
  }>(() => ({ layout: "", cards: NO_REFRESHED }));
  // A layout is its generation and its inputs (filter, roadmap, page size):
  // either changing paints every card again, so a refreshed card is only
  // valid under the layout it was refreshed for.
  const layoutId =
    current === null ? "" : `${current.generation}\n${current.inputsKey}`;
  const refreshedCards =
    current !== null && refreshed.layout === layoutId
      ? refreshed.cards
      : NO_REFRESHED;
  const refreshInputs = useRef<{
    liveQuestions: ReadonlyMap<string, PlanningQuestion>;
    hashes: typeof hashes;
    layout: string;
    factsOf: (key: string) => QuestionFacts | undefined;
  }>({
    liveQuestions,
    hashes,
    layout: layoutId,
    factsOf: () => undefined,
  });
  // Opening one card: when the card carries the Newer than shown chip (the
  // unit's fingerprint differs, or the size heuristic says the text did), ask
  // the scan store for that one block (the held scan and its cache, no parse
  // of its own) and paint the card from it. Resolves whether the card was
  // refreshed; on any failure the card and its chip stay as they were, and an
  // answer that arrives after the layout moved on is dropped.
  const refreshCard = useCallback(
    async (key: string): Promise<boolean> => {
      const input = refreshInputs.current;
      const live = input.liveQuestions.get(key);
      const facts = input.factsOf(key);
      const hash = live === undefined ? undefined : input.hashes?.[live.path];
      if (
        repo === null ||
        live === undefined ||
        facts === undefined ||
        hash === undefined ||
        !marksOf(facts, "card").marks.includes("changed")
      ) {
        return false;
      }
      try {
        const [answer] = await planningScanner().cards(repo, [
          { path: live.path, hash, startLine: live.block.startLine },
        ]);
        if (answer === undefined || !("block" in answer)) return false;
        await predrawDiagrams([answer.block.markdown]);
        // Dropped too when the live scan moved on while this was asked: a
        // newer refresh of the card may already be painted, and this older
        // block would paint over it.
        if (
          refreshInputs.current.layout !== input.layout ||
          refreshInputs.current.liveQuestions.get(key) !== live
        ) {
          return false;
        }
        setRefreshed((prev) => ({
          layout: input.layout,
          cards: new Map(prev.layout === input.layout ? prev.cards : []).set(
            key,
            { question: live, block: answer.block, hash },
          ),
        }));
        return true;
      } catch {
        return false;
      }
    },
    [repo],
  );
  // The item each card key (`refKey`) stands for, so a card's own expand
  // finds its item without the card's props changing.
  const itemOfCard = useRef(new Map<string, string>());
  const expandCard = useCallback(
    (cardKey: string) => {
      const key = itemOfCard.current.get(cardKey);
      if (key !== undefined) void refreshCard(key);
    },
    [refreshCard],
  );

  // What the page knows of an item at its layout and now (§6.4).
  const factsOf = useCallback(
    (key: string): QuestionFacts | undefined => {
      // A card the reader opened is painted from the live scan again: its
      // refreshed question, and no other card's.
      const painted =
        refreshedCards.get(key)?.question ??
        shownQuestions.get(key) ??
        liveQuestions.get(key);
      if (painted === undefined || current === null) return undefined;
      const now = liveQuestions.get(key);
      return {
        painted,
        now,
        answeredThen: current.answeredThen.has(key) || own.has(key),
        answeredNow: now !== undefined && liveAnswered.has(questionKey(now)),
        repliesSeen: current.repliesSeen.get(key) ?? 0,
        repliesNow:
          now === undefined
            ? 0
            : agentReplies(liveComments.get(questionKey(now))),
        siblingsThen: shownBlocks.get(blockKeyOf(painted)) ?? 0,
        siblingsNow:
          now === undefined ? undefined : liveBlocks.get(blockKeyOf(now)),
      };
    },
    [
      shownQuestions,
      refreshedCards,
      liveQuestions,
      shownBlocks,
      liveBlocks,
      own,
      current,
      liveAnswered,
      liveComments,
    ],
  );

  useLayoutEffect(() => {
    refreshInputs.current = {
      liveQuestions,
      hashes,
      layout: layoutId,
      factsOf,
    };
  });

  // The data in hand, laid out under the layout's own roadmap, filter and
  // page size: what a new layout would show, which the live counts and the
  // held updates read.
  const liveLayout = useMemo(
    () =>
      index === null || index.refused || shownLayout === null
        ? null
        : layoutPlanningPage(
            index,
            sectionsOf(
              index,
              isSpecialRoadmapScope(shownLayout.roadmap)
                ? null
                : shownLayout.roadmap,
              shownLayout.filter,
            ),
            shownLayout.pageSize,
            shownLayout.filter,
            shownLayout.roadmap,
          ),
    [index, shownLayout],
  );
  const freshNeedsYou = useMemo(
    () =>
      liveLayout === null
        ? null
        : layoutNeedsYou(
            liveLayout.needsYou,
            liveAnswered,
            liveLayout.pageSize,
          ),
    [liveLayout, liveAnswered],
  );
  const updates = useMemo(
    () =>
      liveLayout === null ||
      freshNeedsYou === null ||
      shownLayout === null ||
      current === null
        ? (new Map() as HeldUpdates)
        : heldUpdates({
            layout: shownLayout,
            needsYou: current.needsYou,
            inPlace: current.inPlace,
            fresh: freshNeedsYou,
            freshOrder: liveLayout.needsYou,
            freshBlocked: liveLayout.blocked,
            freshMaintenance: liveLayout.maintenance,
            facts: factsOf,
            own,
          }),
    [liveLayout, freshNeedsYou, shownLayout, current, factsOf, own],
  );
  const updateCount = updatesTotal(updates);
  // The groups' items in hand, by the keys their rows are drawn with: a row
  // whose item is gone is marked Done (§6.4).
  const liveGroupKeys = useMemo(
    () =>
      liveLayout === null
        ? null
        : new Set([
            ...groupKeys(liveLayout.blocked),
            ...maintenanceKeys(liveLayout.maintenance),
          ]),
    [liveLayout],
  );
  const groupGone = useCallback(
    (key: string) => liveGroupKeys !== null && !liveGroupKeys.has(key),
    [liveGroupKeys],
  );
  const groupCounts = useMemo(
    () => ({
      blocked: liveLayout?.blocked.length ?? 0,
      kinds: new Map(
        (liveLayout?.maintenance ?? []).map(
          (kind) => [kind.id, kind.items.length] as const,
        ),
      ),
    }),
    [liveLayout],
  );

  // What the reader does in place (§6.4). Each reads the screen as it is
  // when it lands, so two quick presses both count.
  const changeInPlace = useCallback(
    (change: (screen: Screen) => InPlace) =>
      setScreen((prev) =>
        prev === null ? prev : { ...prev, inPlace: change(prev) },
      ),
    [],
  );
  // A card's key is its question's `questionKey` on the shown index.
  const shownByRef = useMemo(() => {
    const out = new Map<string, string>();
    for (const [key, question] of shownQuestions) {
      out.set(questionKey(question), key);
    }
    return out;
  }, [shownQuestions]);
  // Where the focus goes once the reader's own action has changed the
  // layout under it, after the commit that does (§6.4): an action that took
  // away the control it was pressed with leaves the focus nowhere.
  const focusRef = useRef<FocusAfter | null>(null);
  // Keep the painted card until its row's height effect finishes, then release it.
  const [shrinking, setShrinking] = useState<
    ReadonlyMap<string, { height: number; paintedCard: HTMLElement | null }>
  >(() => new Map());
  const [growing, setGrowing] = useState<ReadonlySet<string>>(() => new Set());
  const [shrinkingFrame, setShrinkingFrame] = useState(current?.needsYou);
  if (shrinkingFrame !== current?.needsYou) {
    // An explicit layout replaces this frame. Its rows must not inherit old
    // departures, even when they have the same keys or are mounted anew.
    setShrinkingFrame(current?.needsYou);
    setShrinking(new Map());
    setGrowing(new Set());
  }
  const shrunk = useCallback((key: string) => {
    setShrinking((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Map(prev);
      next.delete(key);
      return next;
    });
  }, []);
  // The questions that joined the end of the cards when the reader answered
  // one, by item key, each read by the card it names as that card mounts
  // (`PlanningQuestionCard`), which then has it dropped. An arrival is shown
  // the way a departure is: the card grows from no height at all, so what is
  // below the shrink moves once and not in a jump
  // (docs/reference/planning-index.md §6.4).
  const [expandedScopes, setExpandedScopes] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [activeRepo, setActiveRepo] = useState(repo);
  if (activeRepo !== repo) {
    setActiveRepo(repo);
    setFolds(new Map());
    setOpenedBuilding(false);
    setOwn(new Set());
    setExpandedScopes(new Set());
  }
  const grown = useCallback((key: string) => {
    setGrowing((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
  }, []);
  // Which question the next answer brings in: the layout's `more` at the count
  // joined so far. A ref, because the answer's callback is not rebuilt on every
  // layout (`shownByRef`'s bargain), and read when pressed, so it is the layout
  // on screen that answers.
  const joiningRef = useRef<{
    joining: QuestionEntry | undefined;
    opened: ReadonlySet<string>;
    shrunk: ReadonlySet<string>;
  } | null>(null);
  useEffect(() => {
    joiningRef.current =
      current === null
        ? null
        : {
            joining: current.needsYou.more[current.inPlace.joined],
            opened: current.inPlace.opened,
            shrunk: current.inPlace.shrunk,
          };
  }, [current]);
  const answeredHere = useCallback(
    (cardKey: string, height: number, paintedCard: HTMLElement | null) => {
      const key = shownByRef.get(cardKey);
      if (key !== undefined) {
        const info = joiningRef.current;
        if (
          info !== null &&
          info.joining !== undefined &&
          !info.opened.has(key) &&
          !info.shrunk.has(key)
        ) {
          const joined = itemKey(info.joining.question);
          setGrowing((prev) => new Set(prev).add(joined));
        }
        setShrinking((prev) => new Map(prev).set(key, { height, paintedCard }));
        focusRef.current = { key, on: "row", onlyIfLost: true };
        changeInPlace((s) => shrinkCard(s.inPlace, s.needsYou, key));
        // The reader's own answer, take or comment alike: its row shows the
        // live reviews, not the ones the layout painted, at once.
        setOwn((prev) => (prev.has(key) ? prev : new Set(prev).add(key)));
      }
    },
    [shownByRef, changeInPlace],
  );
  const answering = useCallback(
    (cardKey: string, on: boolean) => {
      const key = shownByRef.get(cardKey);
      if (key === undefined) return;
      setOwn((prev) => {
        if (prev.has(key) === on) return prev;
        const next = new Set(prev);
        if (on) next.add(key);
        else next.delete(key);
        return next;
      });
    },
    [shownByRef],
  );
  // A New reply pressed: what it marks is open now, so the mark goes.
  // Read when pressed, so the callback is the same every render and no card
  // renders again because a review elsewhere changed the facts (§6.6).
  const factsRef = useRef(factsOf);
  useLayoutEffect(() => {
    factsRef.current = factsOf;
  });
  const seeReply = useCallback((key: string) => {
    const facts = factsRef.current(key);
    if (facts === undefined) return;
    setScreen((prev) =>
      prev === null
        ? prev
        : {
            ...prev,
            repliesSeen: new Map(prev.repliesSeen).set(key, facts.repliesNow),
          },
    );
  }, []);
  const seeCardReply = useCallback(
    (cardKey: string) => {
      const key = shownByRef.get(cardKey);
      if (key !== undefined) seeReply(key);
    },
    [shownByRef, seeReply],
  );
  // Blocks fetched for rows opened into cards, which no set of inputs holds,
  // by the content hash of the document they were cut from as well as their
  // place in it: after an edit, a layout's row opens onto its document as
  // it is, never onto a block cut from the text before.
  const [extraBlocks, setExtraBlocks] = useState<
    ReadonlyMap<string, CardBlock | null>
  >(() => new Map());
  const [opening, setOpening] = useState<ReadonlySet<string>>(() => new Set());
  const blocksRef = useRef({ shown, extraBlocks });
  useLayoutEffect(() => {
    blocksRef.current = { shown, extraBlocks };
  });
  // Show on an answered row, Undo on its take, or its New reply: the row
  // opens into its card where it stands, once the card's block is in hand,
  // so the card paints whole (§6.4).
  const openItem = useCallback(
    async (key: string, entry: QuestionEntry) => {
      const { question } = entry;
      const at = pageBlockKey(question.path, question.block.startLine);
      const { shown: on, extraBlocks: extra } = blocksRef.current;
      const hash = on?.inputs.hashes[question.path];
      const extraKey = extraBlockKey(hash, at);
      const layoutBefore = refreshInputs.current.layout;
      const fresh = await refreshCard(key);
      if (
        !fresh &&
        !entry.preview &&
        on !== null &&
        !on.inputs.blocks.has(at) &&
        !extra.has(extraKey) &&
        repo !== null
      ) {
        setOpening((prev) => new Set(prev).add(key));
        let block: CardBlock | null = null;
        if (hash !== undefined) {
          try {
            const [answer] = await planningScanner().cards(repo, [
              {
                path: question.path,
                hash,
                startLine: question.block.startLine,
              },
            ]);
            if (answer !== undefined && "block" in answer) {
              block = answer.block;
              await predrawDiagrams([block.markdown]);
            }
          } catch {
            block = null;
          }
        }
        setExtraBlocks((prev) => new Map(prev).set(extraKey, block));
        setOpening((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      }
      if (refreshInputs.current.layout !== layoutBefore) return;
      focusRef.current = { key, on: "card", onlyIfLost: false };
      changeInPlace((s) => openRow(s.inPlace, key));
    },
    [repo, changeInPlace, refreshCard],
  );

  // Update (§6.4, planning-ownership.md §8): a new layout from the
  // data in hand, with the first item on screen kept at the same height, or
  // Needs you's top when it is gone; then, in the same press, a verification
  // read of every listed document, which the layout does not wait for
  // (OQ-FS1). Should it find anything newer, the page is behind again.
  const placeRef = useRef<{
    generation: number;
    key: string | null;
    top: number;
  } | null>(null);
  // Update waits while any answer box is open, and never closes one itself:
  // what the box holds is saved as it is typed, and closing it is the
  // reader's (OQ-FS4).
  useSyncExternalStore(subscribeBoxes, boxesVersion);
  const updateBlocked = liveBoxes().some((box) => box.isOpen);
  const retryNow = useCallback(() => {
    if (repo !== null) void retryPlanningReviews(repo);
  }, [repo]);
  const refresh = useCallback(() => {
    if (liveBoxes().some((box) => box.isOpen)) return;
    const pane = contentRef.current;
    const place = firstOnScreen(pane);
    placeRef.current = { generation: generation + 1, ...place };
    // The button goes once there is nothing to apply: its focus goes to
    // the item Refresh keeps in place, else to Needs you's heading.
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active.closest("[data-planning-updates]") !== null
    ) {
      focusRef.current = { key: place.key, on: "kept", onlyIfLost: false };
    }
    setPageSize(readPageSize());
    setGeneration((g) => g + 1);
    if (repo !== null) void reconcilePlanningReviews(repo, listedPaths);
  }, [generation, repo, listedPaths]);
  useLayoutEffect(() => {
    const place = placeRef.current;
    if (place === null || current === null) return;
    if (current.generation < place.generation) return;
    placeRef.current = null;
    keepPlace(contentRef.current, place);
  }, [current]);
  // A page size chosen on the end line: the setting and its effect (§6.4).
  const choosePageSize = useCallback((size: number) => {
    rememberPageSize(size);
    setPageSize(size);
  }, []);
  // *… N more answered · Show*.
  const showAnswered = useCallback(() => {
    const first = needsYouView?.top.length ?? 0;
    const key = current?.needsYou.answered[first];
    if (key !== undefined) {
      focusRef.current = {
        key: itemKey(key.question),
        on: "row",
        onlyIfLost: false,
      };
    }
    changeInPlace((s) => ({ ...s.inPlace, allAnswered: true }));
  }, [changeInPlace, needsYouView, current]);
  useLayoutEffect(() => {
    const after = focusRef.current;
    if (after === null || current === null) return;
    // Refresh's waits for its own layout.
    if (after.on === "kept" && placeRef.current !== null) return;
    if (after.on === "row" && after.key !== null && shrinking.has(after.key))
      return;
    focusRef.current = null;
    const active = document.activeElement;
    const lost =
      active === null || active === document.body || !active.isConnected;
    if (after.onlyIfLost && !lost) return;
    focusItem(after.key, after.on);
  }, [current, shrinking]);

  // The folded groups' open state, remembered per group and read once per
  // visit (§6.2).
  const [groupsOpen, setGroupsOpen] = useState(() => ({
    blocked: readPreference("vantage:planningBlockedOpen") === "true",
    maintenance: readPreference("vantage:planningMaintenanceOpen") === "true",
  }));
  const toggleGroup = useCallback((group: GroupId) => {
    setGroupsOpen((prev) => {
      const next = { ...prev, [group]: !prev[group] };
      writePreference(
        group === "blocked"
          ? "vantage:planningBlockedOpen"
          : "vantage:planningMaintenanceOpen",
        String(next[group]),
      );
      return next;
    });
  }, []);
  // Comments without a question (`planning-ownership.md` §4.3): drawn after
  // the other groups once the comments are read and any is there, and kept,
  // at 0, until the next layout, so its going moves nothing either. Open
  // unless the reader closed it.
  const [unattachedOpen, setUnattachedOpen] = useState(
    () => readPreference("vantage:planningUnattachedOpen") !== "false",
  );
  const toggleUnattached = useCallback(() => {
    setUnattachedOpen((prev) => {
      writePreference("vantage:planningUnattachedOpen", String(!prev));
      return !prev;
    });
  }, []);
  const unattachedNow =
    countKnown &&
    (Object.values(unresolved).some((g) => g.length > 0) ||
      Object.keys(bindRefusals).length > 0);
  const shownLayoutObject = shown?.inputs.layout ?? null;
  const [unattachedHeld, setUnattachedHeld] = useState<{
    layout: typeof shownLayoutObject;
    drawn: boolean;
  }>({ layout: null, drawn: false });
  if (
    unattachedHeld.layout !== shownLayoutObject ||
    (unattachedNow && !unattachedHeld.drawn)
  ) {
    setUnattachedHeld({
      layout: shownLayoutObject,
      drawn:
        unattachedNow ||
        (unattachedHeld.layout === shownLayoutObject && unattachedHeld.drawn),
    });
  }
  const unattachedDrawn = unattachedNow || unattachedHeld.drawn;
  // A heading or a row in a group: the group opened first, then brought into
  // view once it has rendered.
  const goTo = useCallback(
    (target: string, heading: boolean) => {
      const group = groupOf(target, shownLayout);
      if (group !== null && !groupsOpen[group]) {
        jumpRef.current = { target, heading };
        toggleGroup(group);
        return;
      }
      if (heading) bringSectionIntoView(target);
      else bringTargetIntoView(target, contentRef.current);
    },
    [shownLayout, groupsOpen, toggleGroup],
  );
  useLayoutEffect(() => {
    const jump = jumpRef.current;
    if (jump === null || document.getElementById(jump.target) === null) return;
    jumpRef.current = null;
    if (jump.heading) bringSectionIntoView(jump.target);
    else bringTargetIntoView(jump.target, contentRef.current);
  }, [groupsOpen]);

  // A link to a section (`#graduate`), or to a
  // card or a row (an outline entry's), opened in a new tab or pasted: the
  // browser looked for it before it was rendered, so the page scrolls to it
  // once the sections are in. Once a visit, and not over a position the
  // visit is restoring.
  const sectionsIn = shown !== null && frameReady;
  const sectionsRef = useRef<HTMLDivElement>(null);
  const hashTriedRef = useRef(false);
  const hashTriedRepoRef = useRef(repo);
  useLayoutEffect(() => {
    if (hashTriedRepoRef.current !== repo) {
      hashTriedRepoRef.current = repo;
      hashTriedRef.current = false;
    }
  }, [repo]);
  useLayoutEffect(() => {
    if (!sectionsIn || hashTriedRef.current) return;
    hashTriedRef.current = true;
    if (scrollPositions.has(location.key)) return;
    const target = elementForFragment(location.hash.slice(1));
    if (target !== null && sectionsRef.current?.contains(target)) {
      // Where the outline's own jump to it would land (`outlineHref`).
      landOn(target, contentRef.current);
    }
  }, [sectionsIn, location.hash, location.key]);

  // A filter applied, or a new layout, puts the sections' box back where it
  // stands, in the commit that changes the sections and before the browser
  // paints them (§6.16, and T4 of §18). Re-inserted, every box in it is a
  // new one to the browser, as a box drawn anew is, so the cards a layout
  // keeps move into the room of those it drops as an insertion, which scores
  // no layout shift, rather than as a move, which would. Unlike drawing them
  // anew, it keeps every card the new layout still shows mounted, so a
  // keystroke renders only the cards it brings in (§6.16). The focus, were it
  // in the box, is put back where it was.
  const placedKey = `${frameFilterKey}\n\n${current?.generation ?? 0}`;
  const placedFor = useRef(placedKey);
  useLayoutEffect(() => {
    if (placedFor.current === placedKey) return;
    placedFor.current = placedKey;
    const box = sectionsRef.current;
    const parent = box?.parentNode ?? null;
    if (box == null || parent === null) return;
    const active = document.activeElement;
    const focused =
      active instanceof HTMLElement && box.contains(active) ? active : null;
    parent.insertBefore(box, box.nextSibling);
    focused?.focus({ preventScroll: true });
  }, [placedKey]);

  // The planning outline (§6.9): drawn from the frame's index, so it paints
  // with the sections and changes when they do.
  const frameAnswered = useMemo(() => {
    if (frameIndex === null || frameUnfiltered === null)
      return new Set<string>();
    return pendingAnswers(
      listedQuestionsOf(frameIndex, frameUnfiltered),
      reviews.byPath,
      scoped,
      undefined,
      allQuestionsByPath(frameIndex),
    ).answered;
  }, [frameIndex, frameUnfiltered, reviews.byPath, scoped]);

  // What still needs the human, on the frame's index: the counts the index
  // gives, less every question a pending comment answers (§6.7). The
  // picker's counts and the other-roadmaps line keep the room of the index's
  // count, which an answer only lowers, so they read every review held, the
  // moment it arrives; *Nothing needs you*, which adds a line, reads the
  // counted documents' reviews alone, so it changes only with the sections.
  //
  // Under a filter they count kept questions alone, from the filtered
  // sections, with the comments placed over the unfiltered listed questions
  // first (§6.15, §6.7).
  const frameNeedYou = useMemo(() => {
    if (
      frameIndex === null ||
      frameSections === null ||
      frameUnfiltered === null
    ) {
      return null;
    }
    const held = needYou(frameIndex, frameSections, frameAnswered, frameKeeps);
    const counted = needYou(
      frameIndex,
      frameSections,
      pendingAnswers(
        listedQuestionsOf(frameIndex, frameUnfiltered),
        countedReviews,
        scoped,
        frameKeeps,
        allQuestionsByPath(frameIndex),
      ).answered,
      frameKeeps,
    );
    return { ...held, nothing: counted.nothing };
  }, [
    frameIndex,
    frameSections,
    frameUnfiltered,
    frameKeeps,
    frameAnswered,
    countedReviews,
    scoped,
  ]);

  // The agent requests, generated when a Copy agent request button is
  // pressed, from the frame's index and sections, which are the ones on
  // screen. They name the repository by its root, which `/info` reports.
  useRepoRoot(onThisRepo ? repo : null, isMultiRepo);
  // Under a filter, a request lists the kept entries, says so in its
  // `Filter:` line, whose text leaves out the unmatched terms, and reads every
  // blocked-on fact from the unfiltered sections; with every `path:` term
  // unmatched nothing is kept, and there is no request (§6.2, §6.15).
  //
  // From the data in hand, under the layout's roadmap and filter: what the
  // groups' and the copy panel's counts read, live, so a request copies what
  // its count says (planning-index.md §6.4, §6.7).
  const requestRoadmap = (shownLayout ?? frameLayout)?.roadmap ?? null;
  const requestOf = useCallback<AgentRequestOf>(
    (ids) => {
      if (index === null || index.refused || repo === null) return null;
      const filter = frameFilter;
      const sections = sectionsOf(index, requestRoadmap, filter);
      const summary =
        filter === "" ? null : filterSummaryOf(index, requestRoadmap, filter);
      if (summary !== null && summary.requestText === null) return null;
      return planningAgentRequest(index, sections, {
        repository: repoLabel(repo),
        ids,
        viewer: VIEWER_RELEASE,
        ...(summary !== null && summary.requestText !== null
          ? {
              filter: {
                text: summary.requestText,
                // `compact` lists ✅ questions from the whole index.
                ...(frameKeeps === undefined ? {} : { keeps: frameKeeps }),
              },
            }
          : {}),
      });
    },
    [index, requestRoadmap, frameFilter, frameKeeps, repo],
  );
  const readyAuditOf = useCallback(() => {
    if (index === null || index.refused || repo === null) return null;
    const filter = frameFilter;
    const sections = sectionsOf(index, requestRoadmap, filter);
    const summary =
      filter === "" ? null : filterSummaryOf(index, requestRoadmap, filter);
    if (summary !== null && summary.requestText === null) return null;
    return readyAuditRequest(index, sections, {
      repository: repoLabel(repo),
      viewer: VIEWER_RELEASE,
      ...(summary !== null && summary.requestText !== null
        ? {
            filter: {
              text: summary.requestText,
              ...(frameKeeps === undefined ? {} : { keeps: frameKeeps }),
            },
          }
        : {}),
    });
  }, [index, requestRoadmap, frameFilter, frameKeeps, repo]);
  const roadmapTargets = useMemo(
    () =>
      frameIndex === null || frameSections === null
        ? null
        : activeRoadmapTargets(frameIndex, frameSections),
    [frameIndex, frameSections],
  );
  // Copy answers + maintenance (§6.7): Copy answers' text, then the request
  // for the kinds its panel checks.
  const copyWithMaintenance = useCallback(
    async (kinds: readonly PlanningRequestId[]): Promise<boolean> => {
      if (quotesLoading || !countKnown) return false;
      const text = maintenancePayload(
        answersText(),
        kinds.length === 0 ? null : requestOf(kinds),
      );
      if (text === null) return false;
      return copyTextOrWarn(text);
    },
    [quotesLoading, countKnown, answersText, requestOf],
  );
  // *On this page* (planning-index.md §6.9): the full cards' documents,
  // then the answered rows, *Blocked* and *Maintenance*, from the layout on
  // screen, with the groups' counts in hand.
  const maintenanceTotal = useMemo(
    () => [...groupCounts.kinds.values()].reduce((n, k) => n + k, 0),
    [groupCounts],
  );
  const outline = useMemo(() => {
    if (
      !outlineShown ||
      !frameReady ||
      current === null ||
      needsYouView === null ||
      shownLayout === null
    ) {
      return null;
    }
    const firstRow =
      needsYouView.top.find((i) => i.as === "row") ??
      needsYouView.list.find((i) => i.as === "row");
    // Counts match the roadmap picker immediately; card placement remains the
    // current layout snapshot until Refresh.
    const needingNow = layoutNeedsYou(
      shownLayout.needsYou,
      frameAnswered,
      shownLayout.pageSize,
    );
    return planningOutline({
      cards: needsYouView.list
        .filter((i) => i.as === "card")
        .map((i) => i.entry.question),
      needing: [...needingNow.cards, ...needingNow.more].map((e) => e.question),
      milestoneHeadings: milestones?.headings,
      answered: {
        total: needsYouView.rows,
        first: firstRow?.entry.question ?? null,
      },
      blocked: shownLayout.blocked.length > 0 ? groupCounts.blocked : undefined,
      blockedExplanation:
        frameSections === null
          ? undefined
          : sectionExplanation("waiting", frameSections),
      maintenance:
        shownLayout.maintenance.length > 0 ? maintenanceTotal : undefined,
    });
  }, [
    outlineShown,
    frameReady,
    current,
    needsYouView,
    frameAnswered,
    shownLayout,
    groupCounts,
    maintenanceTotal,
    frameSections,
    milestones,
  ]);
  // What the outline follows as the page scrolls, in page order: the
  // answered rows, then *Needs you*'s cards by document, then each group's
  // heading.
  const outlineTargets = useMemo((): OutlineTarget[] => {
    if (!outlineShown || shownLayout === null || needsYouView === null) {
      return [];
    }
    const out: OutlineTarget[] = [];
    for (const item of [...needsYouView.top, ...needsYouView.list]) {
      const q = item.entry.question;
      out.push(
        item.as === "row"
          ? {
              section: "answered",
              path: null,
              id: planningCardId(q.path, q.id, q.unitLine),
            }
          : {
              section: "needs-you",
              path: q.path,
              id: planningCardId(q.path, q.id, q.unitLine),
            },
      );
    }
    if (shownLayout.blocked.length > 0) {
      out.push({ section: "waiting", path: null, id: "waiting" });
    }
    if (shownLayout.maintenance.length > 0) {
      out.push({ section: "maintenance", path: null, id: "maintenance" });
    }
    return out;
  }, [outlineShown, shownLayout, needsYouView]);
  const outlineActive = usePlanningOutlineActive(
    pane,
    outlineTargets,
    outlineShown && sectionsIn,
  );
  // An entry of the outline: what it names brought into view, its group
  // opened first if it is folded.
  const jumpTo = useCallback(
    (target: string, heading: boolean) => {
      // The outline is the old filter's while another's page is on its way,
      // and goes nowhere until it is in; so is it when a keystroke this
      // render has not applied is.
      if (!askedIsFlip) return;
      if (typedPast() !== null) {
        writeNow();
        return;
      }
      goTo(target, heading);
    },
    [askedIsFlip, typedPast, writeNow, goTo],
  );
  const jumpToLine = useCallback(
    (line: OutlineLine) => jumpTo(line.target, line.id !== "answered"),
    [jumpTo],
  );
  // Its link, for a modified click and a new tab: the entry as the fragment.
  const outlineHref = useCallback(
    (target: string): string => {
      const query = planningQuery(appliedSearch);
      return `${location.pathname}${query === "" ? "" : `?${query}`}#${target}`;
    },
    [appliedSearch, location.pathname],
  );
  // A document's link: the page scoped to it, as its own planning-page link
  // is, at its first card.
  const outlineDocumentHref = useCallback(
    (document: OutlineDocument): string => {
      const filter = documentFilter(document.path);
      const search =
        filter === null ? appliedSearch : withFilter(appliedSearch, filter);
      const query = planningQuery(search);
      return `${location.pathname}${query === "" ? "" : `?${query}`}#${document.target}`;
    },
    [appliedSearch, location.pathname],
  );

  // Show question on a preview card: the whole block, which only a request
  // naming it in full is answered with (§6.6), with its diagrams drawn.
  const shownHashes = shown?.inputs.hashes ?? null;
  const showQuestion = useCallback(
    async (question: PlanningQuestion): Promise<CardBlock | null> => {
      const hash = shownHashes?.[question.path];
      if (repo === null || hash === undefined) return null;
      const [answer] = await planningScanner().cards(
        repo,
        [{ path: question.path, hash, startLine: question.block.startLine }],
        { full: true },
      );
      if (answer === undefined || !("block" in answer)) return null;
      await predrawDiagrams([answer.block.markdown]);
      return answer.block;
    },
    [repo, shownHashes],
  );

  // One item of *Needs you*: a full card, or an answered row (§6.4), with the
  // marks late data put on it (§6.4).
  const needsYouItem = (item: NeedsYouItem) => {
    const body = needsYouItemBody(item);
    const heading = milestones?.headings.get(questionKey(item.entry.question));
    const list = needsYouView?.list ?? [];
    const at = list.findIndex((i) => i.key === item.key);
    const before =
      at > 0
        ? (milestones?.headings.get(questionKey(list[at - 1].entry.question)) ??
          null)
        : null;
    const section =
      heading == null || at < 0 || heading === before
        ? undefined
        : milestones?.sections.find((s) => s.heading === heading);
    if (section === undefined) return body;
    const focused = sectionTerms.some(
      (t) =>
        t.key === "section" &&
        t.value.toLowerCase() === section.heading.toLowerCase(),
    );
    return (
      <React.Fragment>
        <div
          id={planningMilestoneId(section.heading)}
          tabIndex={-1}
          data-testid="milestone-header"
          data-milestone={section.heading}
          className="scroll-mt-4 mt-6 border-t border-default pt-5 first:mt-0 first:border-t-0 first:pt-0"
        >
          <div className="flex flex-wrap items-center gap-x-3">
            <h3 className="text-sm font-semibold text-body">
              {section.heading}
            </h3>
            <button
              type="button"
              aria-pressed={focused}
              data-testid="focus-section"
              onClick={() => focusSection(section.heading)}
              className="text-xs text-accent hover:underline"
            >
              Focus section
            </button>
          </div>
          {section.scope !== null &&
            (() => {
              const clamped = clampRoadmapScope(section.scope);
              const isExpanded = expandedScopes.has(section.heading);
              return (
                <p className="text-[13px] text-muted">
                  {clamped !== null && !isExpanded ? (
                    <>
                      {clamped}{" "}
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedScopes((prev) => {
                            const next = new Set(prev);
                            next.add(section.heading);
                            return next;
                          })
                        }
                        className="font-medium text-accent hover:underline"
                      >
                        Show more
                      </button>
                    </>
                  ) : (
                    <>
                      {section.scope}
                      {clamped !== null && (
                        <>
                          {" "}
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedScopes((prev) => {
                                const next = new Set(prev);
                                next.delete(section.heading);
                                return next;
                              })
                            }
                            className="font-medium text-accent hover:underline"
                          >
                            Show less
                          </button>
                        </>
                      )}
                    </>
                  )}
                </p>
              );
            })()}
          <p data-testid="milestone-progress" className="text-xs text-muted">
            <LiveCount n={section.remaining} room={1} /> of{" "}
            <LiveCount n={section.total} room={1} /> open questions remaining
            {" · "}
            <LiveCount n={section.needing} room={1} /> of{" "}
            <LiveCount n={section.docs} room={1} /> items need you
          </p>
        </div>
        {body}
      </React.Fragment>
    );
  };
  const needsYouItemBody = (item: NeedsYouItem) => {
    const { question } = item.entry;
    const facts = factsOf(item.key);
    const { marks: layoutMarks, newReply } =
      facts === undefined
        ? { marks: NO_MARKS, newReply: false }
        : marksOf(facts, item.as);
    const duplicateId = carriesDuplicateId(readings.index, question);
    const marks: readonly Mark[] = duplicateId
      ? [...layoutMarks, "duplicate-id"]
      : layoutMarks;
    if (item.as === "row") {
      const now = liveQuestions.get(item.key);
      // The answers it shows: live for a question the reader answered here
      // this visit, else the reviews the layout painted, so a reply or an
      // answer made elsewhere never changes the row's lines (§12.1).
      // Include this tab's typed text before a save lands, so collapsing
      // does not draw an empty row and add the answer on a later response.
      const savedComments =
        now === undefined ? undefined : liveComments.get(questionKey(now));
      const documentComments = reviews.byPath[question.path] ?? [];
      const typed = own.has(item.key)
        ? typedComments(question.path, documentComments)
        : [];
      // Preserve the card's exact scoping for existing comments. Only newly
      // typed comments need placement before their save has been reported.
      const newComments =
        commentsByQuestion(
          [now ?? question],
          {
            [question.path]: typed.filter(
              (c) => !documentComments.some((saved) => saved.id === c.id),
            ),
          },
          index === null ? undefined : allQuestionsByPath(index),
        ).get(questionKey(now ?? question)) ?? [];
      const ownedIds = new Set(
        [...(savedComments ?? []), ...newComments].map((c) => c.id),
      );
      const answers = rowAnswers(
        own.has(item.key)
          ? typed.filter((c) => ownedIds.has(c.id))
          : current?.paintedByQuestion.get(questionKey(question)),
        question.leaning ?? OQ_DEFAULT_LEANING,
      );
      return (
        <AnsweredRow
          key={item.key}
          question={question}
          itemKey={item.key}
          href={`${buildPath(question.path)}${question.id === null ? "" : `#${question.id}`}`}
          answers={answers}
          marks={marks}
          newReply={newReply}
          opening={opening.has(item.key)}
          onShow={() => void openItem(item.key, item.entry)}
          onUndo={(comment) => {
            void undoComment(question.path, comment.id).then(() =>
              openItem(item.key, item.entry),
            );
          }}
          onEdit={() =>
            setOwn((prev) =>
              prev.has(item.key) ? prev : new Set(prev).add(item.key),
            )
          }
          onSaved={boxSaved}
          onNewReply={() => {
            seeReply(item.key);
            void openItem(item.key, item.entry);
          }}
          onOpenHere={saveScroll}
          shrinkFrom={shrinking.get(item.key)?.height}
          cardBeforeShrink={shrinking.get(item.key)?.paintedCard}
          onShrunk={() => shrunk(item.key)}
        />
      );
    }
    const key = refKey(question);
    itemOfCard.current.set(key, item.key);
    const again = refreshedCards.get(item.key);
    const at = pageBlockKey(question.path, question.block.startLine);
    // `null` is a block the scanner could not give, which the card says;
    // `undefined`, one no set asked for.
    const block =
      again !== undefined
        ? again.block
        : shown?.inputs.blocks.has(at) === true
          ? shown.inputs.blocks.get(at)
          : extraBlocks.get(
              extraBlockKey(shown?.inputs.hashes[question.path], at),
            );
    // A card whose block no set holds, such as one that joined past the
    // blocks asked for ahead, is drawn as a preview card: whole once asked.
    const asPreview =
      again === undefined &&
      (item.entry.preview ||
        shown?.inputs.previews.has(at) === true ||
        block === undefined);
    const cardLifecycle = lifecycleFor(
      ownership,
      readings.index,
      question,
      readings.byPath[question.path] !== undefined,
      reviews.sessions?.[question.path],
    );
    // The card's status band says what became of the question exactly, so the
    // generic *Ruling recorded* / *Question removed from document* mark is not
    // drawn beside it saying less.
    const cardMarks =
      cardLifecycle === null ||
      !(marks.includes("ruled") || marks.includes("gone"))
        ? marks.length === 0
          ? NO_MARKS
          : marks
        : marks.filter((m) => m !== "ruled" && m !== "gone");
    const paintedHash =
      again !== undefined ? again.hash : shown?.inputs.hashes[question.path];
    const paintedRevision =
      paintedHash !== undefined && paintedHash !== ""
        ? paintedHash.slice(0, 8)
        : undefined;
    return (
      <PlanningQuestionCard
        key={key}
        question={again?.question ?? question}
        card={asPreview ? null : (block ?? null)}
        onExpand={expandCard}
        preview={asPreview}
        onShowQuestion={showQuestion}
        badge={shownIndex === null ? null : badgeOf(shownIndex, question.path)}
        notOnRoadmap={item.entry.notOnRoadmap === true}
        comments={reviews.byPath[question.path]}
        sessions={reviews.sessions?.[question.path]}
        lifecycle={cardLifecycle}
        checking={checkingPaths.has(question.path)}
        paintedRevision={paintedRevision}
        listComments={
          current?.inPlace.opened.has(item.key) || refreshedCards.has(item.key)
            ? undefined
            : shown?.reviewed.has(question.path) === true
              ? (current?.painted[question.path] ?? NO_COMMENTS)
              : current?.painted[question.path]
        }
        commentsLate={shown?.reviewed.has(question.path) !== true}
        href={buildPath(question.path)}
        onOpenHere={saveScroll}
        onFile={fileComment}
        onBoxSaved={boxSaved}
        onUndo={undoComment}
        cardKey={key}
        onScoped={reportScoped}
        unfoldedByDefault={cardsExpanded}
        folds={folds}
        marks={cardMarks}
        newReply={newReply}
        onNewReply={seeCardReply}
        onAnswered={answeredHere}
        onCollapse={
          current?.inPlace.opened.has(item.key) &&
          (liveComments.get(questionKey(question))?.length ?? 0) > 0
            ? () => {
                focusRef.current = {
                  key: item.key,
                  on: "row",
                  onlyIfLost: false,
                };
                changeInPlace((s) =>
                  shrinkCard(s.inPlace, s.needsYou, item.key),
                );
              }
            : undefined
        }
        onAnswering={answering}
        growing={growing.has(item.key)}
        onGrown={grown}
      />
    );
  };

  // The page treats ready-stage documents as recorded metadata, not a
  // request to build. Other section explanations read the shared CLI guide.
  const explanationOf = useCallback(
    (id: MaintenanceKindId | "waiting") =>
      id === "ready"
        ? "Decided, with no open questions, but not marked built. Vantage reads the document’s stage; it does not verify whether the work is built."
        : id === "compact"
          ? COMPACT_EXPLANATION
          : id === "fix-ids"
            ? FIX_IDS_EXPLANATION
            : frameSections === null
              ? ""
              : sectionExplanation(id, frameSections),
    [frameSections],
  );

  const headerRef = useHeaderFit();

  // The filter line (§6.17), drawn in every state but a
  // static export, which has no planning page to filter.
  const filterLineShown = !isStaticMode();
  const filterInputRef = useRef<HTMLInputElement>(null);
  // The box's own ✕, which Clear the filter under *Nothing matches* presses:
  // set by the filter line while it is drawn.
  const filterClearRef = useRef<(() => void) | null>(null);
  // `/` focuses the box and selects its text, so a paste replaces it.
  const focusFilter = useCallback(() => {
    const input = filterInputRef.current;
    if (input === null) return;
    input.focus();
    input.select();
  }, []);
  const leaveFilter = useCallback(() => {
    contentRef.current?.focus({ preventScroll: true });
  }, []);
  // Enter on a text the page reads, or none (§6.17, OQ-PF9): the focus to
  // the pane, scrolled to the top, so the box shows it is done with and the
  // scrolling keys and the page's shortcuts go through the results from
  // their start. The box's blur then says what the idle pause wrote.
  const enterFilter = useCallback(() => {
    const pane = contentRef.current;
    if (pane === null) return;
    scrollPaneTo(pane, 0);
    pane.focus({ preventScroll: true });
  }, []);
  // The visit's second review request goes once the reader changes the
  // filter, if the sections have not painted yet, and before the typed
  // text's inputs ask for anything: they then wait for its answer rather
  // than make a third (§6.7).
  const restAskedRef = useRef(false);
  const restAskedRepoRef = useRef(repo);
  useLayoutEffect(() => {
    if (restAskedRepoRef.current !== repo) {
      restAskedRepoRef.current = repo;
      restAskedRef.current = false;
    }
  }, [repo]);
  // The box's text changed (§6.16): an understood text whose canonical text
  // is not the applied filter's becomes it, in a transition, so the box's
  // own echo never waits on the layout; a text that is not understood
  // changes nothing on the page. Either way the idle pause starts again.
  const typeFilter = useCallback(
    (text: string, now: boolean) => {
      const parsed = parsePlanningFilter(text);
      if (parsed.kind !== "not-understood") {
        const canonical = parsed.kind === "understood" ? parsed.canonical : "";
        // A key that leaves the canonical text as it was, such as a space,
        // types nothing newer, so the inputs are not told of it: while a
        // text is held back, they wait for the page it leaves on screen, and
        // its own text would turn that page down (§6.16).
        if (canonical !== (typedRef.current ?? latestRef.current.urlValue)) {
          followFilter(canonical);
          typedRef.current = canonical;
          // Typed past an Enter, ✕ or paste whose page is still on its way:
          // the spinner waits for the typed text's page instead.
          startTransition(() => {
            setLead(canonical);
            setApplying(null);
          });
        }
        if (
          !restAskedRef.current &&
          onThisRepo &&
          repo !== null &&
          listedPaths.length > 0
        ) {
          restAskedRef.current = true;
          void fetchPlanningReviews(repo, listedPaths, visitStart);
        }
      }
      cancelIdle();
      holdSpeech();
      if (now) writeNow();
      else {
        idleRef.current = setTimeout(writeOnPause, planningLimits.filterIdleMs);
      }
    },
    [
      cancelIdle,
      holdSpeech,
      writeNow,
      writeOnPause,
      onThisRepo,
      repo,
      listedPaths,
      visitStart,
      followFilter,
    ],
  );
  // Enter, ✕ or a pasted link (§6.16): one replace navigation, written with
  // the link encoding for `filter`, every section back on its first page,
  // `roadmap` and every unknown parameter kept, the fragment dropped. A
  // text that is not understood is applied as written. The text already
  // applied and written, under the roadmap already shown, does nothing. The
  // URL is the filter's writer after it, so nothing typed is owed.
  const applyFilter = useCallback(
    (
      text: string,
      roadmap: string | null,
      push = false,
      documentScope = false,
    ) => {
      cancelIdle();
      // A clear inside the idle pause: the text typed is the filter on
      // screen, though the URL does not hold it yet, so it is written first
      // and the clear pushed after it, for Back to bring it back.
      const owed = typedRef.current;
      const showing =
        push && owed !== null && owed !== latestRef.current.urlValue
          ? owed
          : null;
      typedRef.current = null;
      let next = withFilter(search, text, roadmap);
      // A pasted link's roadmap, written as the in-place rewrite would leave
      // it, so that a paste is one replace as Enter is: when two or more
      // route, the roadmap the page chooses for it, read without a leading
      // `./` (planning-index.md §6.8); when fewer do, none, and the URL's
      // stays. Before the index is in, as written.
      if (roadmap !== null && index !== null && !index.refused) {
        const { roadmaps } = sectionsOf(index);
        const chosen =
          routingRoadmaps(roadmaps).length >= 2 ||
          isSpecialRoadmapScope(readRoadmapRequest(next))
            ? chooseRoadmap(
                roadmaps,
                readRoadmapRequest(next),
                rememberedRoadmap,
                { allowSpecial: true },
              )
            : null;
        next = withFilter(search, text, chosen);
      }
      const parsed = parsePlanningFilter(readFilterRequest(next));
      const filter = parsed.kind === "understood" ? parsed.canonical : "";
      followFilter(filter);
      const sameRoadmap =
        readRoadmapRequest(next) === readRoadmapRequest(search);
      // A notice the idle pause's write still owes is kept: it is this
      // filter's, and the box's blur says it at once.
      if (
        showing === null &&
        readFilterRequest(next) === filterValue(filterText) &&
        sameRoadmap
      ) {
        startTransition(() => setLead(null));
        return;
      }
      dropSpeech();
      const query = planningQuery(next);
      setApplying(filter);
      setAnnounceFor({ filter: readFilterRequest(next), from: location.key });
      // Emptied first, so that a notice the same as the last one said is
      // still a change, and is said.
      setAnnouncement("");
      jumpRef.current = null;
      // ✕ and *hidden* add a history entry, so Back brings the filter
      // back (planning-index.md §6.16, OQ-TD6, OQ-TD13); Enter and a
      // paste replace it.
      // With the URL, in one render, so the page never shows the URL's old
      // filter between the box's and the new one.
      startTransition(() => {
        setLead(null);
        if (showing !== null) {
          const shown = planningQuery(withFilter(search, showing));
          navigate(
            { search: shown === "" ? "" : `?${shown}` },
            { replace: true },
          );
        }
        navigate(
          { search: query === "" ? "" : `?${query}` },
          {
            replace: !push,
            state: documentScope ? { planningDocumentReturn: true } : null,
          },
        );
      });
    },
    [
      search,
      filterText,
      navigate,
      index,
      rememberedRoadmap,
      location.key,
      cancelIdle,
      dropSpeech,
      followFilter,
    ],
  );
  // The positive `section:` terms of the URL's filter, for Focus section and
  // the focus line.
  const sectionTerms =
    urlFilter.kind === "understood"
      ? urlFilter.terms.filter((t) => t.key === "section" && !t.exclude)
      : [];
  const focusSection = useCallback(
    (heading: string) => {
      const terms = urlFilter.kind === "understood" ? urlFilter.terms : [];
      const lower = heading.toLowerCase();
      const focused = terms.some(
        (t) =>
          t.key === "section" && !t.exclude && t.value.toLowerCase() === lower,
      );
      const rest = terms
        .filter((t) => !(t.key === "section" && !t.exclude))
        .map((t) => t.text);
      if (!focused)
        rest.push(`section:"${heading.replace(/[\\"]/g, (c) => `\\${c}`)}"`);
      applyFilter(rest.join(" "), null, true);
    },
    [urlFilter, applyFilter],
  );

  // Clear the filter under *Nothing matches*: what the box's ✕ does, the box
  // emptied and the focus put in it; without the box, the clear alone.
  const clearFilter = useCallback(() => {
    if (filterClearRef.current !== null) filterClearRef.current();
    else applyFilter("", null, true);
  }, [applyFilter]);
  // A document's outline entry scopes the page to it (§6.9): the click applies
  // `path:/<its path>` and adds a history entry, so Back or the visible return
  // action restores the reader's previous filter and query. Its first card is
  // brought into view once the filtered layout is on screen. A path no filter
  // can name, or the filter already applied, is the page's own jump.
  const documentJumpRef = useRef<{ target: string; filter: string } | null>(
    null,
  );
  const jumpToDocument = useCallback(
    (document: OutlineDocument) => {
      const filter = documentFilter(document.path);
      if (filter === null || frameFilter === filter) {
        jumpTo(document.target, false);
        return;
      }
      documentJumpRef.current = { target: document.target, filter };
      applyFilter(filter, null, true, true);
    },
    [frameFilter, jumpTo, applyFilter],
  );
  useLayoutEffect(() => {
    const jump = documentJumpRef.current;
    if (
      jump === null ||
      shownLayout === null ||
      shownLayout.filter !== jump.filter ||
      document.getElementById(jump.target) === null
    ) {
      return;
    }
    documentJumpRef.current = null;
    bringTargetIntoView(jump.target, contentRef.current);
  }, [shownLayout]);
  // A roadmap's button under *Nothing on this roadmap matches*: what the
  // Roadmap menu does, the filter kept, and the focus put in the box, as
  // Clear the filter puts it, since the button is gone once it is chosen.
  const chooseFrom = useCallback(
    (roadmap: string) => {
      pickRoadmap(roadmap);
      filterInputRef.current?.focus();
    },
    [pickRoadmap],
  );
  // The filter notice's lines, for the frame: what the page on screen shows.
  const filterNotice = useMemo(
    () => filterNoticeLines(frameNotUnderstood),
    [frameNotUnderstood],
  );
  // The filter line's counts (planning-index.md §6.18): the items the
  // layout's filter keeps of the data in hand, and those it hides of the
  // same page unfiltered, live as every count is (§6.4).
  const liveUnfiltered = useMemo(
    () =>
      index === null ||
      index.refused ||
      shownLayout === null ||
      shownLayout.filter === ""
        ? null
        : layoutPlanningPage(
            index,
            sectionsOf(
              index,
              isSpecialRoadmapScope(shownLayout.roadmap)
                ? null
                : shownLayout.roadmap,
            ),
            shownLayout.pageSize,
            "",
            shownLayout.roadmap,
          ),
    [index, shownLayout],
  );
  const filterCounts = useMemo((): FilterCounts | null => {
    if (
      frameFilter === "" ||
      liveLayout === null ||
      liveUnfiltered === null ||
      frameSummary === null
    ) {
      return null;
    }
    return {
      ...filterItemCounts(liveLayout, liveUnfiltered),
      more: summaryClauses(frameSummary),
    };
  }, [frameFilter, liveLayout, liveUnfiltered, frameSummary]);
  const filterNoticeId = React.useId();
  const noticeShown = frameReady && filterNotice !== null;
  // An applied filter that keeps no entry: *Nothing matches* in place of the
  // sections, after the notice, with its reason line. The box is described
  // by the notice and its headline, and the region says both.
  const nothingMatches = useMemo(
    () =>
      frameSummary === null
        ? null
        : PLANNING_NOTICES.nothingMatches(frameSummary, "page"),
    [frameSummary],
  );
  const nothingMatchesId = React.useId();
  const nothingReasonId = React.useId();
  // The other roadmaps the empty state offers a button for: those that hold
  // all it keeps.
  const nothingRoadmaps = useMemo(
    () =>
      frameSummary?.nothingMatches?.kind === "other-roadmaps"
        ? frameSummary.nothingMatches.otherRoadmaps.map((r) => r.path)
        : [],
    [frameSummary],
  );
  // Any other applied filter whose sections hold nothing that needs the
  // human: the notice, then the filtered *Nothing needs you*, which the frame
  // draws after it as a notice of its own (§6.18). The box is described by
  // both, and the region says both.
  const nothingFiltered =
    frameFilter !== "" &&
    frameSections?.nothingNeedsYou === true &&
    nothingMatches === null;
  const nothingId = React.useId();
  // The box's description: the Not filtered notice, and *Nothing matches*'
  // headline and reason line or the filtered *Nothing needs you*, while one
  // shows; the filter line adds its counts.
  const filterDescribedBy =
    [
      noticeShown ? filterNoticeId : null,
      sectionsIn && nothingMatches !== null
        ? `${nothingMatchesId} ${nothingReasonId}`
        : null,
      sectionsIn && nothingFiltered ? nothingId : null,
    ]
      .filter(Boolean)
      .join(" ") || undefined;
  // What the live region says once the URL takes the reader's filter: the
  // counts where it said the notice (§6.18), then what else the summary says,
  // or the Not filtered notice.
  const spoken =
    filterNotice !== null
      ? filterNotice.map(spokenLine).join(" ")
      : frameFilter === ""
        ? FILTER_CLEARED
        : [
            ...(filterCounts === null
              ? []
              : [
                  `${matchText(filterCounts.match)}, ${hiddenText(filterCounts.hidden)}.`,
                  ...filterCounts.more,
                ]),
            ...(nothingFiltered
              ? [PLANNING_NOTICES.nothingFilteredNeedsYou]
              : []),
            // *Nothing matches*' headline and its reason line.
            ...(nothingMatches ?? []).map(spokenLine),
          ].join(" ");
  // A push or a pop (`g p`, the sidebar's entry, Back, Forward) is no
  // reader's Enter: it forgets what the region said, so the same notice
  // applied again is a change and is said, and what it was still to say.
  // The page's own replaces (its rewrite, a clamp, a flip, a pick) keep the
  // filter, and leave both alone.
  const [announceKey, setAnnounceKey] = useState(location.key);
  let toSay = announceFor;
  if (announceKey !== location.key) {
    setAnnounceKey(location.key);
    // The page's own push, ✕ or *hidden* clearing the filter, is the
    // reader's: what it brings in is said as an Enter's is. It is the push
    // from the location its announcement was asked on, to the filter asked.
    const ownPush =
      navigationType === "PUSH" &&
      announceFor !== null &&
      announceFor.from === announceKey &&
      announceFor.filter === filterText;
    if (navigationType !== "REPLACE" && !ownPush) {
      toSay = null;
      if (announceFor !== null) setAnnounceFor(null);
      if (announcement !== "") setAnnouncement("");
      if (applying !== null) setApplying(null);
    }
  }
  // Another filter's page is on its way: the reader's, from their own
  // change, or the URL's, from its commit. Once the reader's is on screen,
  // or there is no page to bring it to, it is forgotten.
  const readerPending =
    applying !== null &&
    shown !== null &&
    layout !== null &&
    frameFilter !== applying;
  if (applying !== null && !readerPending) setApplying(null);
  const filterPending = readerPending || !askedIsFlip;
  if (toSay !== null) {
    if (!onThisRepo || load.status === "error" || index?.refused === true) {
      // No frame is coming, so no notice: nothing to say.
      setAnnounceFor(null);
    } else if (
      // The page asked for is on screen, its frame settled, and its URL as
      // the page writes it; an index still building waits for its frame.
      location.key !== toSay.from &&
      filterText === toSay.filter &&
      frameReady &&
      (shown === null || !inputs.waiting) &&
      frameUrlFilter === urlFilter &&
      layout !== null &&
      sections !== null &&
      planningSearch(search, layout, sections, dropSpace) === null
    ) {
      setAnnounceFor(null);
      setAnnouncement(spoken);
    }
  }

  // Whether *Needs you* is drawn: with an item in it.
  const needsYouDrawn =
    nothingMatches === null &&
    needsYouView !== null &&
    (needsYouView.top.length > 0 || needsYouView.list.length > 0);
  // Open-question counts outside the current scope for the picker and
  // end-of-roadmap handoff.
  const unroutedLeft = useMemo(() => {
    if (frameSections === null) return 0;
    const refs = frameSections.unrouted ?? [];
    let count = 0;
    for (const ref of refs) {
      if (!frameAnswered.has(`${ref.path}\n${ref.line}`)) count++;
    }
    return count;
  }, [frameSections, frameAnswered]);
  const othersLeft =
    frameNeedYou?.others ?? frameSections?.onOtherRoadmaps.length ?? 0;
  const allLeft = useMemo(() => {
    if (frameSections === null) return 0;
    const seen = new Set<string>();
    let count = 0;
    const add = (ref: QuestionRef) => {
      const key = `${ref.path}\n${ref.line}`;
      if (seen.has(key)) return;
      seen.add(key);
      if (!frameAnswered.has(key)) count++;
    };
    for (const r of frameSections.needsYou) add(r);
    for (const r of frameSections.onOtherRoadmaps) add(r);
    for (const r of frameSections.unrouted ?? []) add(r);
    return count;
  }, [frameSections, frameAnswered]);
  // Highest-need other roadmap for a one-click "Next roadmap" handoff.
  const nextOtherRoadmap = useMemo(() => {
    if (pickerValue === null || isSpecialRoadmapScope(pickerValue)) return null;
    let best: { path: string; title: string; count: number } | null = null;
    for (const r of frameRoutes) {
      if (r.path === pickerValue) continue;
      const count = frameNeedYou?.roadmaps.get(r.path) ?? r.needsYouCount;
      if (count <= 0) continue;
      if (
        best === null ||
        count > best.count ||
        (count === best.count && r.path.localeCompare(best.path) < 0)
      ) {
        best = {
          path: r.path,
          title: roadmapDisplayTitle(r.path, roadmapTitles.get(r.path)),
          count,
        };
      }
    }
    return best;
  }, [pickerValue, frameRoutes, frameNeedYou, roadmapTitles]);

  const pickerShown =
    frameReady &&
    frameSections !== null &&
    pickerValue !== null &&
    (frameRoutes.length >= 2 || isSpecialRoadmapScope(pickerValue));
  const picker = pickerShown
    ? (stacked: boolean, inline = false) => (
        <RoadmapPicker
          inline={inline}
          roadmaps={frameRoutes}
          titles={roadmapTitles}
          needYou={frameNeedYou?.roadmaps}
          value={pickerValue}
          othersLeft={othersLeft}
          unroutedLeft={unroutedLeft}
          allLeft={allLeft}
          busy={roadmapSwapSlow}
          onPick={pickRoadmap}
          stacked={stacked}
          openRef={stacked ? pickerOpenRef : undefined}
        />
      )
    : null;

  // End-of-roadmap / end-of-scope handoff shown below *Needs you* when
  // scoped to a single roadmap (or off-roadmap) and more open questions
  // wait elsewhere, or when a filter is narrowing the list.
  const currentScopeRemaining =
    freshNeedsYou === null
      ? 0
      : freshNeedsYou.cards.length + freshNeedsYou.more.length;
  const endHandoff = useMemo(() => {
    if (!frameReady || pickerValue === null) return null;
    const isAll = pickerValue === PLANNING_ROADMAP_ALL;
    const isUnrouted = pickerValue === PLANNING_ROADMAP_UNROUTED;
    const hasFilter = frameFilter !== "";
    const hasElsewhere = isAll
      ? false
      : isUnrouted
        ? allLeft > unroutedLeft
        : othersLeft > 0 || unroutedLeft > 0;
    if (!hasElsewhere && !hasFilter) return null;

    const scopeLabel = isAll
      ? "All open questions"
      : isUnrouted
        ? "Not on a roadmap"
        : roadmapDisplayTitle(pickerValue, roadmapTitles.get(pickerValue));
    const headline =
      currentScopeRemaining === 0
        ? `All caught up on ${scopeLabel}`
        : `End of ${scopeLabel}`;
    const summaryParts: string[] = [];
    if (!isAll && !isUnrouted) {
      if (othersLeft > 0) {
        summaryParts.push(
          `${othersLeft.toLocaleString("en-US")} more ${othersLeft === 1 ? "question needs" : "questions need"} you on other roadmaps`,
        );
      }
      if (unroutedLeft > 0) {
        summaryParts.push(
          `${unroutedLeft.toLocaleString("en-US")} not on any roadmap`,
        );
      }
    } else if (isUnrouted && allLeft > unroutedLeft) {
      const onRoadmaps = allLeft - unroutedLeft;
      summaryParts.push(
        `${onRoadmaps.toLocaleString("en-US")} open ${onRoadmaps === 1 ? "question" : "questions"} on roadmaps`,
      );
    }
    if (hasFilter) {
      summaryParts.push("Active filter is hiding other questions");
    }

    return (
      <div
        data-testid="needs-you-handoff"
        className="mt-5 rounded-xl border border-default bg-surface-chrome dark:bg-surface-chrome/70 px-4 py-3.5 text-sm print:hidden"
      >
        <p className="font-medium text-primary">{headline}</p>
        {summaryParts.length > 0 && (
          <p className="mt-0.5 text-[13px] text-muted">
            {summaryParts.join(" · ")}.
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {nextOtherRoadmap !== null && (
            <button
              type="button"
              data-testid="handoff-next-roadmap"
              onClick={() => pickRoadmap(nextOtherRoadmap.path)}
              className="rounded-md bg-accent-solid px-3 py-1.5 text-xs font-medium text-on-accent transition-colors hover:bg-accent-solid-hover"
            >
              Next: {nextOtherRoadmap.title} (
              {nextOtherRoadmap.count.toLocaleString("en-US")})
            </button>
          )}
          {!isAll && frameRoutes.length >= 2 && (
            <button
              type="button"
              data-testid="handoff-switch-roadmap"
              onClick={() => pickerOpenRef.current?.()}
              className="rounded-md border border-strong bg-surface-chrome px-3 py-1.5 text-xs font-medium text-body transition-colors hover:bg-surface-hover"
            >
              Switch roadmap…
            </button>
          )}
          {!isUnrouted && !isAll && unroutedLeft > 0 && (
            <button
              type="button"
              data-testid="handoff-unrouted"
              onClick={() => pickRoadmap(PLANNING_ROADMAP_UNROUTED)}
              className="rounded-md border border-strong bg-surface-chrome px-3 py-1.5 text-xs font-medium text-body transition-colors hover:bg-surface-hover"
            >
              Off-roadmap ({unroutedLeft.toLocaleString("en-US")})
            </button>
          )}
          {!isAll && allLeft > 0 && (
            <button
              type="button"
              data-testid="handoff-all"
              onClick={() => pickRoadmap(PLANNING_ROADMAP_ALL)}
              className="rounded-md border border-strong bg-surface-chrome px-3 py-1.5 text-xs font-medium text-body transition-colors hover:bg-surface-hover"
            >
              Show all open questions ({allLeft.toLocaleString("en-US")})
            </button>
          )}
          {hasFilter && (
            <button
              type="button"
              data-testid="handoff-clear-filter"
              onClick={clearFilter}
              className="rounded-md border border-accent bg-accent-wash px-3 py-1.5 text-xs font-medium text-accent-strong transition-colors hover:bg-accent-wash-hover"
            >
              Clear filter
            </button>
          )}
        </div>
      </div>
    );
  }, [
    frameReady,
    pickerValue,
    frameFilter,
    allLeft,
    unroutedLeft,
    othersLeft,
    roadmapTitles,
    currentScopeRemaining,
    nextOtherRoadmap,
    frameRoutes.length,
    pickRoadmap,
    clearFilter,
  ]);

  // The query each project's planning page is listed with, where the page
  // offers them: the URL's, but for a `space=`, which a project segment
  // makes mean nothing.
  const projectsSearch = useMemo(() => {
    if (!search.has(PLANNING_SPACE_PARAM)) return location.search;
    const query = planningQuery(withoutSpace(search));
    return query === "" ? "" : `?${query}`;
  }, [search, location.search]);

  const contentsToggle = showSidebar
    ? { on: contentsOpen, onToggle: toggleContents }
    : null;
  const fullWidthToggle = { on: fullWidth, onToggle: toggleFullWidth };
  const shell = useShellPage({
    contentRef,
    showSidebar,
    routeKey: `planning\n${pathParam ?? ""}`,
    currentPath: null,
    onFocusFilter: filterLineShown ? focusFilter : undefined,
  });

  const header = (
    <PlanningViewsHeader
      activeView="questions"
      isMultiRepo={isMultiRepo}
      repoName={repoName}
      showSidebar={showSidebar}
      shell={shell}
      title="Planning questions"
      headerRef={headerRef}
      testId="planning-header"
      pending={spacePending}
      leadingControls={
        <>
          <ViewToggles contents={contentsToggle} fullWidth={fullWidthToggle} />
          <CardsToggle
            expanded={cardsBrought}
            pressed={cardsPressed}
            onToggle={toggleCards}
          />
        </>
      }
      tools={
        <>
          <PlanningUpdates
            count={updateCount}
            title={updatesTitle(updates)}
            onRefresh={refresh}
            blockedReason={updateBlocked ? UPDATE_BLOCKED : null}
            offlineSince={freshness.offline ? freshness.failingSince : null}
            onRetry={retryNow}
          />
          <HeaderOverflow
            extra={
              <>
                <ViewTogglesPanel
                  contents={contentsToggle}
                  fullWidth={fullWidthToggle}
                />
                <CardsTogglePanel
                  expanded={cardsBrought}
                  onToggle={toggleCards}
                />
              </>
            }
          >
            <PlanningPendingAnswers
              key={repo}
              groups={pendingGroups}
              known={countKnown}
              leftOutQuestions={pendingLeftOutQuestions}
              hrefOf={buildPath}
              onOpenDocument={saveScroll}
            />
            <button
              type="button"
              onClick={copyAnswers}
              disabled={!countKnown || pendingCount === 0 || quotesLoading}
              // Under a filter, the visible count and accessible name identify
              // outstanding answered questions it leaves out.
              aria-label={
                countKnown && pendingLeftOutQuestions > 0
                  ? `${copied ? "Copied" : "Copy answers"} ${pendingCount}, not counting ${leftOutQuestionDescription(pendingLeftOutQuestions)} hidden by the filter`
                  : undefined
              }
              data-tip={
                reviewsFailed
                  ? "Comments could not be loaded, so the answers waiting on the agent cannot be counted"
                  : !countKnown
                    ? "The answers waiting on the agent are still being counted"
                    : pendingLeftOutQuestions > 0
                      ? pendingCount === 0
                        ? `No answers the filter keeps are waiting on the agent. It leaves out ${leftOutQuestionDescription(pendingLeftOutQuestions)}: clear the filter to copy it`
                        : `Copy every answer waiting on the agent that the filter keeps, grouped by document, for one trip. It leaves out ${leftOutQuestionDescription(pendingLeftOutQuestions)}: clear the filter to copy them too`
                      : pendingCount === 0
                        ? "No answers are waiting on the agent"
                        : "Copy every answer waiting on the agent, grouped by document, for one trip"
              }
              className="inline-flex items-center gap-1.5 rounded-md border border-strong px-3 py-1.5 text-xs font-medium text-body transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              {/* As wide as its longer label, so Copied moves nothing, and the
                count inside that room, so it centers with the icon and the
                label: room for four digits, so the count arriving moves
                nothing either. */}
              <ReservedLabel
                icon={
                  copied ? (
                    <Check size={RESERVED_ICON_SIZE} aria-hidden="true" />
                  ) : reviewsFailed ? (
                    <AlertCircle
                      size={RESERVED_ICON_SIZE}
                      aria-hidden="true"
                      data-testid="reviews-failed"
                      className="text-warning"
                    />
                  ) : (
                    <ClipboardCopy
                      size={RESERVED_ICON_SIZE}
                      aria-hidden="true"
                    />
                  )
                }
                label={copied ? "Copied" : "Copy answers"}
                reserve={["Copy answers", "Copied"]}
                labelClassName="hdr-label"
                trailing={{
                  text: countKnown ? String(pendingCount) : "–",
                  testId: "pending-answers",
                  className: "inline-block text-right tabular-nums text-muted",
                  style: { minWidth: `${planningLimits.pendingCountDigits}ch` },
                }}
              />
            </button>
            {countKnown && pendingLeftOutQuestions > 0 && (
              <span
                data-testid="pending-hidden-questions"
                title="Clear the filter to copy answers on these questions too"
                className="self-center whitespace-nowrap px-1 text-xs tabular-nums text-secondary"
              >
                {leftOutQuestionDescription(pendingLeftOutQuestions)} hidden
              </span>
            )}
            <PlanningCopyPanel
              answers={pendingCount}
              known={countKnown}
              ready={!quotesLoading}
              counts={groupCounts.kinds}
              onCopy={copyWithMaintenance}
            />
          </HeaderOverflow>
        </>
      }
    />
  );

  return (
    <>
      {header}
      {restFailed && (
        <p role="alert" className="sr-only">
          Comments could not be loaded.
        </p>
      )}
      <div className="flex-1 flex min-h-0 relative">
        {/* Focusable, not in the tab order: the shell gives it the focus
                as the page opens (useShellPage), so the browser's scrolling
                keys scroll it. */}
        <div
          ref={paneRef}
          data-content-scroll
          tabIndex={-1}
          className="flex-1 overflow-y-auto bg-surface-backdrop outline-none"
        >
          {/* The viewer's band: the contents column, then the page's
                  column, glued to the pane's left. The cards keep a reading
                  measure until the reader asks for the full width. */}
          <div className="flex gap-12 py-4 px-4 sm:py-6 sm:px-8">
            {outlineShown && (
              <PlanningOutline
                // Replaced, not moved, by a filter applied, as the sections
                // are (below).
                key={frameFilterKey}
                outline={outline}
                active={outlineActive}
                picker={picker?.(true) ?? null}
                hrefOf={outlineHref}
                hrefOfDocument={outlineDocumentHref}
                onLine={jumpToLine}
                onDocument={jumpToDocument}
                onMilestone={bringSectionIntoView}
              />
            )}
            <main
              ref={rootRef}
              className={cn(
                "relative min-w-0 flex-1",
                fullWidth ? "max-w-none" : "max-w-4xl",
              )}
            >
              {/* The filter line (§6.17): first, above every
                  state of the route, and the same height in each, so
                  nothing is ever inserted above it. */}
              {filterLineShown && (
                <PlanningFilterLine
                  urlText={filterText}
                  appliedText={boxLeads ? typed! : filterText}
                  leads={boxLeads}
                  invalid={!boxLeads && urlFilter.kind === "not-understood"}
                  busyAfter={
                    filterSwapSlow
                      ? 0
                      : filterPending
                        ? planningLimits.spinnerMs
                        : null
                  }
                  onReturn={
                    location.state?.planningDocumentReturn === true
                      ? () => {
                          navigate(-1);
                          focusFilter();
                        }
                      : undefined
                  }
                  onType={typeFilter}
                  onApply={applyFilter}
                  onEnter={enterFilter}
                  onFlush={flushFilter}
                  onLeave={leaveFilter}
                  inputRef={filterInputRef}
                  clearRef={filterClearRef}
                  describedBy={filterDescribedBy}
                  announcement={announcement}
                  printText={frameFilter}
                  counts={frameReady ? filterCounts : null}
                />
              )}
              {sectionTerms.length > 0 && milestones !== null && (
                <p
                  data-testid="section-focus"
                  className="mb-3 flex flex-wrap items-center gap-x-2 text-[13px] text-secondary"
                >
                  <span>
                    Focused on{" "}
                    <strong className="font-semibold">
                      {sectionTerms[0].key === "section"
                        ? sectionTerms[0].value
                        : ""}
                    </strong>{" "}
                    ·{" "}
                    <LiveCount
                      n={milestones.sections.reduce(
                        (sum, section) => sum + section.remaining,
                        0,
                      )}
                      room={1}
                    />{" "}
                    remaining
                  </span>
                  <button
                    type="button"
                    data-testid="section-focus-clear"
                    onClick={() =>
                      focusSection(
                        sectionTerms[0].key === "section"
                          ? sectionTerms[0].value
                          : "",
                      )
                    }
                    className="text-accent hover:underline"
                  >
                    Show full roadmap
                  </button>
                </p>
              )}
              {ready?.rescanning && (
                <div className="absolute top-0 right-0 left-0 h-0.5 overflow-hidden rounded-full bg-surface-subtle">
                  <div className="h-full w-full animate-pulse bg-blue-500" />
                </div>
              )}
              {spacePending ? null : spaceMissed !== null ? (
                <>
                  <Notice testId="space-not-found">
                    {spaceMissed.message}
                  </Notice>
                  <ProjectPlanningLinks
                    names={spaceMissed.names}
                    search={projectsSearch}
                  />
                </>
              ) : isMultiRepo && reposLoaded && repoName === "" ? (
                <>
                  <Notice>
                    Choose a project to see its planning page.{" "}
                    <AppLink to="/" className="text-accent">
                      Projects
                    </AppLink>
                  </Notice>
                  <ProjectPlanningLinks
                    names={repoNames(repos)}
                    search={projectsSearch}
                  />
                </>
              ) : isMultiRepo && reposLoaded && !repoExists ? (
                <>
                  <Notice>Repository not found: {repoName}</Notice>
                  <ProjectPlanningLinks
                    names={repoNames(repos)}
                    search={projectsSearch}
                  />
                </>
              ) : load.status === "error" ? (
                <div className="flex items-center gap-2 rounded-lg border border-warning bg-warning-wash px-4 py-3 text-sm text-warning-strong">
                  <AlertCircle size={16} className="shrink-0" />
                  <span className="flex-1">{load.message}</span>
                  <button
                    type="button"
                    onClick={() => {
                      // Without the scan cache: Retry is how a reader gets past a
                      // result it no longer trusts.
                      if (repo !== null) rescan(repo, { bypassCache: true });
                    }}
                    className="flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition-colors hover:bg-warning-wash-hover"
                  >
                    <RefreshCw size={12} />
                    Retry
                  </button>
                </div>
              ) : index?.refused ? (
                <Notice>
                  {PLANNING_NOTICES.refused(
                    index.candidateCount,
                    index.config.maxCandidates,
                  )}
                </Notice>
              ) : (
                <>
                  {/* The frame (§6.3): the progress line while the index
                      builds, then the notices. The section bar is gone
                      (planning-index.md §6.3): the page's top is the
                      filter line, Needs you's heading and its first card.
                      The sections fill the region below in one later
                      commit. */}
                  {!(frameReady && frameLayout !== null) && (
                    <div
                      key="progress"
                      className="mb-6 flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1"
                    >
                      <ProgressLine
                        progress={
                          load.status === "loading"
                            ? load.progress
                            : index !== null
                              ? {
                                  done: index.candidateCount,
                                  total: index.candidateCount,
                                }
                              : null
                        }
                      />
                    </div>
                  )}
                  {/* Keyed so too, the notices and the sections' box: the
                      spinner a cold open paints in that box sat under the
                      progress line, and the notice the frame lands with
                      above it moved it down (§18,
                      criterion 8). A filter applied draws the notices anew
                      and puts the sections' box back where it stands
                      (`placedFor`, above), so its cards are kept. */}
                  <React.Fragment
                    key={
                      frameReady && frameLayout !== null
                        ? "notices\nframe"
                        : "notices\nprogress"
                    }
                  >
                    {frameReady &&
                      frameSections !== null &&
                      frameConfig !== null && (
                        <Notices
                          key={frameFilterKey}
                          sections={frameSections}
                          config={frameConfig}
                          otherCheckout={otherCheckout}
                          filtered={frameFilter !== ""}
                          nothingMatches={nothingMatches !== null}
                          nothingId={nothingId}
                          filterNotice={
                            filterNotice !== null && (
                              <FilterNotice
                                id={filterNoticeId}
                                lines={filterNotice}
                                notUnderstood={frameNotUnderstood !== null}
                              />
                            )
                          }
                        />
                      )}
                    <div
                      ref={sectionsRef}
                      data-planning-sections
                      data-planning-filter={frameFilter}
                    >
                      {shown !== null && frameReady ? (
                        <>
                          {shown.inputs.reviewsFailed && (
                            <p
                              role="alert"
                              className="mb-6 flex items-center gap-2 text-sm text-warning"
                            >
                              <AlertCircle size={14} className="shrink-0" />
                              Comments could not be loaded.
                            </p>
                          )}
                          {/* The roadmap picker where the column is not
                              drawn: on Needs you's heading line, the list
                              the roadmap orders, else on a line of its own
                              (planning-index.md §6.8). */}
                          {!outlineShown && !needsYouDrawn && picker?.(false)}
                          {nothingMatches !== null ? (
                            <NothingMatches
                              id={nothingMatchesId}
                              reasonId={nothingReasonId}
                              lines={nothingMatches}
                              roadmaps={nothingRoadmaps}
                              onChoose={chooseFrom}
                              onClear={clearFilter}
                            />
                          ) : (
                            <>
                              {needsYouDrawn && needsYouView !== null && (
                                <PlanningNeedsYou
                                  explanation={
                                    shown.inputs.layout.needsYouExplanation
                                  }
                                  needYou={
                                    freshNeedsYou === null
                                      ? 0
                                      : freshNeedsYou.cards.length +
                                        freshNeedsYou.more.length
                                  }
                                  view={needsYouView}
                                  pageSize={shown.inputs.layout.pageSize}
                                  pageSizes={planningLimits.pageSizes}
                                  item={needsYouItem}
                                  onShowAnswered={showAnswered}
                                  onPageSize={choosePageSize}
                                  headingExtra={
                                    outlineShown
                                      ? undefined
                                      : (picker?.(false, true) ?? undefined)
                                  }
                                  endHandoff={endHandoff}
                                />
                              )}
                              {!needsYouDrawn && endHandoff !== null && (
                                <div className="mb-8">{endHandoff}</div>
                              )}
                              <PlanningGroups
                                layout={shown.inputs.layout}
                                index={shown.inputs.index}
                                href={buildPath}
                                open={groupsOpen}
                                onToggle={toggleGroup}
                                counts={groupCounts}
                                gone={groupGone}
                                explanationOf={explanationOf}
                                requestOf={requestOf}
                                roadmapTargets={roadmapTargets}
                                readyAuditOf={readyAuditOf}
                                onOpenHere={saveScroll}
                              />
                              {unattachedDrawn && (
                                <PlanningUnresolved
                                  groups={unresolved}
                                  questionsOf={questionsOf}
                                  onAttach={attachComment}
                                  onDismiss={dismissComment}
                                  refusals={bindRefusals}
                                  open={unattachedOpen}
                                  onToggle={toggleUnattached}
                                />
                              )}
                            </>
                          )}
                        </>
                      ) : inputs.slow ? (
                        <div className="flex items-center justify-center py-20">
                          <Loader2
                            size={32}
                            className="animate-spin text-accent"
                            aria-label="Loading this page's cards"
                          />
                        </div>
                      ) : null}
                    </div>
                  </React.Fragment>
                </>
              )}
            </main>
          </div>
          {/* Room below the page for the degradation banner, as the
                  viewer keeps it. */}
          {shell.bannerSpace > 0 && (
            <div aria-hidden="true" style={{ height: shell.bannerSpace }} />
          )}
        </div>
      </div>
    </>
  );
};

/**
 * Daemon mode's way on from *Choose a project* and *Repository not found*
 * (§13.5): each served project's planning page, with the
 * same query, so a root-relative link with an address in front keeps its
 * filter and costs one click.
 */
const ProjectPlanningLinks: React.FC<{
  names: readonly string[];
  /** The URL's query, `?` and all, or `""`. */
  search: string;
}> = ({ names, search }) =>
  names.length === 0 ? null : (
    <ul data-testid="planning-projects" className="mb-3 space-y-1 text-sm">
      {names.map((name) => (
        <li key={name}>
          <AppLink
            to={`${planningPath(true, name)}${search}`}
            className="text-accent no-underline hover:underline"
          >
            {name}
          </AppLink>
        </li>
      ))}
    </ul>
  );

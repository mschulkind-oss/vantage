/**
 * The planning page's page inputs (`docs/reference/planning-index.md`
 * §6.5): what *Needs you*'s cards need before they may paint
 * (`docs/reference/planning-index.md` §6.4): the blocks of the first
 * page size of the questions no pending comment answers, and `cardsAhead`
 * more, which join the cards as the reader answers.
 *
 * - **Their card blocks**, from the scanner client, which cut them in the scan
 *   and keeps them in the scan cache. A preview card's block is not asked for.
 * - **The reviews of the documents their cards and rows belong to**, in one
 *   `POST …/planning/reviews` (`usePlanningReviews.ts`), with those of every
 *   listed document holding a question that needs the human, on any page
 *   and under any roadmap, since a comment there answers it and takes it off
 *   the need-you numbers the sections paint with (`needYouDocuments`). The
 *   sections wait for them at most `reviewsDeadlineMs`; comments that come
 *   later go only into each card's reserved count.
 * - **Every Mermaid diagram in those blocks**, drawn into the viewer's SVG
 *   cache, so it is at its full size when its card mounts. The sections wait
 *   at most `mermaidDeadlineMs` after the blocks; a diagram drawn later draws
 *   into a fixed frame.
 *
 * The page renders its sections only from a complete set, in one commit
 * inside a transition, and keeps the set on screen until the next one is
 * complete: a flip, an index update and a stale block all change the page in
 * one commit, never card by card. The first set waits, besides, for the frame
 * to have painted, and on a page opened before its index was ready, for the
 * Markdown pipeline to have run once (`lib/warmMarkdown.ts`).
 *
 * Each set is cached by repository, index version, chosen roadmap, applied
 * planning filter and page size, the last `pageInputsKept` kept, outside any
 * component: a history entry returned to whose set is cached renders the
 * frame and the sections in one commit, and `prefetchPlanningPage` fills the
 * cache ahead of a visit, on the `g` of `g p` and from the viewer's planning
 * entry, for the roadmap the page would choose and no filter (§6.5,
 * §6.16).
 *
 * **Typing takes none of those places** (§6.16). A set
 * laid out for a filter the reader is typing, which the URL has not taken,
 * is held apart, in the typing slot, and the slot keeps two: the set on
 * screen and the newest. A set typed past before it was shown is dropped
 * there, so typing never evicts a set another history entry was shown
 * with. Once the URL takes the text, its set moves into the cache, where a
 * Back to the entry finds it, and the one the same visit's typing moved
 * there before leaves: the entry it was shown with now holds the newer
 * filter. So a visit's typing holds one place of the cache, as an Enter
 * does.
 */
import {
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import type { CardBlock, PlanningIndex } from "vantage-md/planning";
import { mermaidFences, prerenderMermaid } from "vantage-md/react";
import {
  chooseRoadmap,
  layoutPlanningPage,
  allQuestionsByPath,
  listedQuestions,
  readPageSize,
  readRememberedRoadmap,
  sectionsOf,
  type PlanningLayout,
  type QuestionEntry,
} from "../lib/planningPages";
import { pendingAnswers, questionKey } from "../lib/planningAnswers";
import { afterNextPaint } from "../lib/afterPaint";
import { isStaticMode } from "../lib/staticMode";
import { warmMarkdown } from "../lib/warmMarkdown";
import {
  planningScanner,
  type CardAnswer,
  type CardWant,
} from "../planningScan/client";
import { planningLimits } from "../planningScan/limits";
import {
  usePlanningStore,
  type PlanningLoad,
} from "../stores/usePlanningStore";
import { fetchPlanningReviews, planningReviewsOf } from "./usePlanningReviews";

type ReadyLoad = Extract<PlanningLoad, { status: "ready" }>;

/** A card's block, by its document and its first line. */
export const blockKey = (path: string, startLine: number): string =>
  `${path}\n${startLine}`;

export interface PageInputs {
  /**
   * Repository, index version, chosen roadmap, filter and pages: the cache's
   * key.
   */
  key: string;
  repo: string;
  /** The index these pages were laid out from, and its hashes. */
  index: PlanningIndex;
  version: number;
  hashes: Readonly<Record<string, string>>;
  layout: PlanningLayout;
  /**
   * Each shown card's block, by `blockKey`: `null` when its document no
   * longer has it, or it could not be had. A preview card's is absent.
   */
  blocks: ReadonlyMap<string, CardBlock | null>;
  /** Cards the scanner answered as previews, by `blockKey`. */
  previews: ReadonlySet<string>;
  /** The documents of the shown cards and rows, whose reviews they show. */
  documents: readonly string[];
  /** The reviews request failed before these inputs were complete. */
  reviewsFailed: boolean;
  /** The card blocks request failed before these inputs were complete. */
  cardsFailed: boolean;
}

/** A set of inputs on screen, and what it had when it was committed. */
export interface ShownInputs {
  inputs: PageInputs;
  /**
   * The documents whose reviews were in hand when the set was committed.
   * Another document's comments came late, so its cards show them only in
   * their reserved count until the reader asks (§12.2).
   */
  reviewed: ReadonlySet<string>;
}

interface Entry {
  promise: Promise<PageInputs | null>;
  /** Set once the promise settles: `null` for a set that was superseded. */
  result?: PageInputs | null;
  /**
   * The visit whose typing laid this set out and whose URL then took it
   * (`usePlanningPageInputs`), while it is in the cache for that reason.
   */
  typedBy?: symbol;
}

const cache = new Map<string, Entry>();

/** The typing slot: sets for a filter the URL has not taken (above). */
const typing = new Map<string, Entry>();

/** Paths refreshed for a stale block, by repository, path and hash. */
const refreshed = new Set<string>();

/** Forget every set of inputs, and every stale refresh. For tests. */
export function resetPlanningPageInputs(): void {
  cache.clear();
  typing.clear();
  refreshed.clear();
}

/** The keys of the sets held, the cache's and the typing slot's. For tests. */
export function heldPlanningPageInputs(): {
  cached: string[];
  typing: string[];
} {
  return { cached: [...cache.keys()], typing: [...typing.keys()] };
}

const inputsKey = (
  repo: string,
  version: number,
  layout: PlanningLayout,
): string =>
  // A roadmap's path is never empty, so `""` stands for none; nor is an
  // applied filter's canonical text, which holds no control character, so it
  // sits on a line of its own (§6.14).
  `${repo}\n${version}\n${layout.roadmap ?? ""}\n${layout.filter}\n${layout.pageSize}`;

/** `promise`, or nothing once `ms` have passed. */
function within(promise: Promise<unknown>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    void promise.finally(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/**
 * Draw every Mermaid diagram of `markdowns` into the viewer's SVG cache,
 * waiting for them at most `mermaidDeadlineMs`. A diagram that fails, or is
 * still drawing, is left for its card, which frames it.
 */
export function predrawDiagrams(markdowns: readonly string[]): Promise<void> {
  const codes = new Set<string>();
  for (const markdown of markdowns) {
    for (const code of mermaidFences(markdown)) codes.add(code);
  }
  if (codes.size === 0) return Promise.resolve();
  return within(
    Promise.allSettled([...codes].map((code) => prerenderMermaid(code))),
    planningLimits.mermaidDeadlineMs,
  );
}

/**
 * The listed documents holding a question that needs the human — open, or
 * answered and awaiting compaction — under the layout's roadmap: every
 * document whose comments can take a question off the page's need-you
 * numbers (`lib/planningAnswers.ts`), whichever page or roadmap lists it.
 */
export function needYouDocuments(
  index: PlanningIndex,
  roadmap: string | null,
): string[] {
  const paths = new Set<string>();
  for (const question of listedQuestions(index, sectionsOf(index, roadmap))) {
    if (question.state === "open" || question.state === "answered") {
      paths.add(question.path);
    }
  }
  return [...paths].sort();
}

/**
 * Whether the repository's index moves on from `version` within `ms`: the
 * refresh a stale block asked for has landed.
 */
function versionMoves(
  repo: string,
  version: number,
  ms: number,
): Promise<boolean> {
  const moved = () => {
    const load = usePlanningStore.getState().byRepo[repo];
    return load?.status !== "ready" || load.version !== version;
  };
  if (moved()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      unsubscribe();
      resolve(false);
    }, ms);
    const unsubscribe = usePlanningStore.subscribe(() => {
      if (!moved()) return;
      clearTimeout(timer);
      unsubscribe();
      resolve(true);
    });
  });
}

/** The block a cached set holds for `want`'s path, line and content hash. */
function heldBlock(repo: string, want: CardWant): CardBlock | undefined {
  const at = blockKey(want.path, want.startLine);
  for (const entry of [...cache.values(), ...typing.values()]) {
    const had = entry.result;
    if (had?.repo !== repo || had.hashes[want.path] !== want.hash) continue;
    const block = had.blocks.get(at);
    if (block) return block;
  }
  return undefined;
}

/**
 * Which questions of *Needs you* a set of inputs carries blocks for: the
 * first page size of those no pending comment answers, which the page draws
 * as full cards, and `cardsAhead` more, which join the cards as the reader
 * answers (`docs/reference/planning-index.md` §6.4). The answered
 * ones are rows, with no block, so the blocks asked for go on past them.
 */
async function gather(
  key: string,
  repo: string,
  ready: ReadyLoad,
  layout: PlanningLayout,
): Promise<PageInputs | null> {
  const entries = layout.needsYou;
  const want = layout.pageSize + planningLimits.cardsAhead;
  const documents = new Set<string>();
  const blocks = new Map<string, CardBlock | null>();
  const previews = new Set<string>();
  const stale: CardWant[] = [];

  // The reviews are asked for at once, and waited for at most their deadline:
  // the documents of the first cards, and every one whose comments the
  // need-you numbers read, so that a cold visit paints them right.
  for (const entry of entries.slice(0, want)) {
    documents.add(entry.question.path);
  }
  let reviewsFailed = false;
  let cardsFailed = false;
  const reviews = fetchPlanningReviews(repo, [
    ...[...documents].sort(),
    ...needYouDocuments(ready.index, layout.roadmap),
  ]).then(
    (ok) => {
      reviewsFailed = !ok;
    },
    () => {
      reviewsFailed = true;
    },
  );
  const reviewsWait = within(reviews, planningLimits.reviewsDeadlineMs);

  /** Ask for the blocks of `batch`, which hold no block asked for already. */
  const fetchBlocks = async (batch: readonly QuestionEntry[]) => {
    const wants: CardWant[] = [];
    for (const entry of batch) {
      const { question } = entry;
      documents.add(question.path);
      if (entry.preview) continue;
      const k = blockKey(question.path, question.block.startLine);
      if (
        blocks.has(k) ||
        wants.some((w) => blockKey(w.path, w.startLine) === k)
      ) {
        continue;
      }
      const hash = ready.hashes[question.path];
      if (hash === undefined) {
        blocks.set(k, null);
        continue;
      }
      // A block a cached set already holds for the same content is that
      // block: an index update that did not touch a shown document asks the
      // scanner nothing for it, and its card's props stay equal, so it does
      // not render.
      const want = {
        path: question.path,
        hash,
        startLine: question.block.startLine,
      };
      const held = heldBlock(repo, want);
      if (held !== undefined) blocks.set(k, held);
      else wants.push(want);
    }
    if (wants.length === 0) return;
    let answers: CardAnswer[] | null;
    try {
      answers = await planningScanner().cards(repo, wants);
    } catch {
      answers = null;
      cardsFailed = true;
    }
    wants.forEach((want, at) => {
      const k = blockKey(want.path, want.startLine);
      const answer = answers?.[at];
      if (answer === undefined) {
        blocks.set(k, null);
        cardsFailed = true;
      } else if ("block" in answer) blocks.set(k, answer.block);
      else if ("preview" in answer) previews.add(k);
      else stale.push(want);
    });
  };

  // The first cards' blocks, beside the reviews; then, once the reviews are
  // in, the blocks of as many more as the answered ones among them leave
  // short.
  let taken = Math.min(want, entries.length);
  await Promise.all([fetchBlocks(entries.slice(0, taken)), reviewsWait]);
  const answered = pendingAnswers(
    listedQuestions(ready.index, sectionsOf(ready.index, layout.roadmap)),
    planningReviewsOf(repo),
    {},
    undefined,
    allQuestionsByPath(ready.index),
  ).answered;
  for (;;) {
    const needing = entries
      .slice(0, taken)
      .filter((e) => !answered.has(questionKey(e.question))).length;
    if (needing >= want || taken >= entries.length) break;
    const next = entries.slice(taken, taken + (want - needing));
    if (next.length === 0) break;
    taken += next.length;
    await fetchBlocks(next);
  }

  if (stale.length > 0) {
    // The scanner holds another version of these files than the index read:
    // refresh them, and ask again under the index that follows. The page on
    // screen stays until then. A path already refreshed for this hash is not
    // asked twice, and a refresh that changes nothing in time leaves its
    // cards without a block.
    const paths = [
      ...new Set(
        stale
          .filter((want) => {
            const mark = `${repo}\n${want.path}\n${want.hash}`;
            if (refreshed.has(mark)) return false;
            refreshed.add(mark);
            return true;
          })
          .map((want) => want.path),
      ),
    ];
    if (paths.length > 0) {
      usePlanningStore.getState().noteFilesChanged(repo, paths, []);
      const moved = await versionMoves(
        repo,
        ready.version,
        planningLimits.reviewsDeadlineMs,
      );
      if (moved) return null;
    }
    for (const want of stale) {
      blocks.set(blockKey(want.path, want.startLine), null);
    }
  }

  // Every diagram of the blocks, drawn before the cards mount.
  await predrawDiagrams(
    [...blocks.values()].flatMap((block) =>
      block === null ? [] : [block.markdown],
    ),
  );

  return {
    key,
    repo,
    index: ready.index,
    version: ready.version,
    hashes: ready.hashes,
    layout,
    blocks,
    previews,
    documents: [...documents].sort(),
    reviewsFailed,
    cardsFailed,
  };
}

/** Put `entry` in the cache, most recently used, the oldest past the bound out. */
function keep(key: string, entry: Entry): void {
  cache.delete(key);
  cache.set(key, entry);
  while (cache.size > planningLimits.pageInputsKept) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

/** How a set is asked for: typed, or as the URL holds it. */
export interface LoadOptions {
  /**
   * Laid out for a filter the reader is typing, which the URL has not taken:
   * held in the typing slot, never the cache (§6.16).
   */
  typed?: boolean;
  /** The set on screen, which the typing slot keeps beside the newest. */
  shown?: string | null;
  /**
   * The visit asking, when the URL has just taken a typed set: the set the
   * same visit's typing moved into the cache before leaves it.
   */
  visit?: symbol;
}

/**
 * The inputs of `layout`'s pages, from the cache or asked for now. Asking
 * again for a set still on its way waits for the same one.
 */
export function loadPageInputs(
  repo: string,
  ready: ReadyLoad,
  layout: PlanningLayout,
  options: LoadOptions = {},
): Entry {
  const { typed = false, shown = null, visit } = options;
  const key = inputsKey(repo, ready.version, layout);
  const had = cache.get(key);
  if (had !== undefined) {
    // Most recently used, last out.
    keep(key, had);
    if (typed) dropTyped(key, shown);
    return had;
  }
  const held = typing.get(key);
  if (held !== undefined) {
    if (typed) {
      dropTyped(key, shown);
      return held;
    }
    // The URL has taken it: into the cache, for Back.
    typing.delete(key);
    if (visit !== undefined) {
      for (const [other, entry] of cache) {
        if (entry.typedBy === visit) cache.delete(other);
      }
      held.typedBy = visit;
    }
    keep(key, held);
    return held;
  }
  const entry: Entry = { promise: gather(key, repo, ready, layout) };
  void entry.promise.then(
    (result) => {
      entry.result = result;
      // A superseded set is never wanted again: its version has moved on.
      // A set whose card blocks failed is evicted so the next visit retries.
      if (result === null || result.cardsFailed) forget(key, entry);
    },
    () => forget(key, entry),
  );
  if (typed) {
    typing.set(key, entry);
    dropTyped(key, shown);
  } else {
    keep(key, entry);
  }
  return entry;
}

/** `key`'s entry out of wherever it is held, if it is still `entry`. */
function forget(key: string, entry: Entry): void {
  if (cache.get(key) === entry) cache.delete(key);
  if (typing.get(key) === entry) typing.delete(key);
}

/** Every typed set but the newest and the one on screen out of the slot. */
function dropTyped(newest: string, shown: string | null): void {
  for (const key of typing.keys()) {
    if (key !== newest && key !== shown) typing.delete(key);
  }
}

/**
 * Ask for the inputs of `repo`'s planning page ahead of a visit, at the page
 * size this browser remembers, once its index is ready. For the `g` of `g p`
 * and the viewer's planning entry.
 *
 * `roadmap` is the roadmap to lay out; without one, it is the roadmap a
 * visit would choose with no roadmap in its URL: the one this browser
 * remembers for `repo`, else the default (§6.5). `filter` is the filter, as
 * `PlanningLayout.filter` names it; `g p` and the sidebar entry open the
 * bare page, with none (§6.16).
 */
export function prefetchPlanningPage(
  repo: string,
  roadmap?: string | null,
  filter = "",
): void {
  if (isStaticMode()) return;
  const load = usePlanningStore.getState().byRepo[repo];
  if (load?.status !== "ready" || load.index.refused) return;
  const chosen = chooseRoadmap(
    sectionsOf(load.index).roadmaps,
    roadmap ?? null,
    roadmap === undefined ? readRememberedRoadmap(repo) : null,
    { allowSpecial: true },
  );
  const queryRoadmap =
    chosen === "all" || chosen === "unrouted" ? null : chosen;
  loadPageInputs(
    repo,
    load,
    layoutPlanningPage(
      load.index,
      sectionsOf(load.index, queryRoadmap, filter),
      readPageSize(),
      filter,
      chosen,
    ),
  );
}

function shownOf(inputs: PageInputs): ShownInputs {
  const held = planningReviewsOf(inputs.repo);
  return {
    inputs,
    reviewed: new Set(inputs.documents.filter((path) => path in held)),
  };
}

/**
 * The page inputs on screen for `repo`'s `layout`, laid out from `ready`, and
 * whether a newer set is still on its way (`waiting`) and has been for longer
 * than `spinnerMs` (`slow`).
 *
 * On the first render there is nothing to show, so the frame commits alone,
 * unless this is a return to a history entry whose set is cached.
 *
 * `follow` is told, as the reader makes it, the filter their newest change to
 * the Filter box asks for, as `PlanningLayout.filter` names it, and `null`
 * once a push or a pop has committed (§6.16). A set that
 * comes in for another filter than that one is not shown: the reader has
 * typed past it, though the layout of their newer text has not committed yet.
 * It is turned down, and offered again should they type its text again before
 * another set is asked for.
 */
export function usePlanningPageInputs(
  repo: string | null,
  ready: ReadyLoad | null,
  layout: PlanningLayout | null,
  typed = false,
): {
  shown: ShownInputs | null;
  waiting: boolean;
  slow: boolean;
  follow: (filter: string | null) => void;
} {
  const navigationType = useNavigationType();
  const { key: locationKey } = useLocation();
  const wanted =
    repo !== null && ready !== null && layout !== null && !isStaticMode()
      ? inputsKey(repo, ready.version, layout)
      : null;

  // The filter the reader's newest change asks for, set as they make it,
  // ahead of the render that lays it out; `null` while no change of theirs
  // is ahead of the layout committed.
  const newest = useRef<string | null>(null);
  // The set on screen. A set is offered once its inputs are in, and taken
  // or turned down as the render that would show it runs, never when it is
  // offered: a keystroke can land between the two, and the text it typed
  // past is then never shown (§6.16). It is taken only while it is the set
  // that render asks for, and the reader has typed nothing past it. So a
  // reducer, which React runs only in the render, with that render's
  // `wanted`, where `useState` may run an update as it is dispatched. The
  // newest text is read from a ref, since the keystroke that sets it renders
  // the box alone (F7): no state of the page's holds it
  // until its layout's transition commits, which is the moment that counts.
  const [shown, offer] = useReducer(
    // eslint-disable-next-line react-hooks/refs -- reads the newest keystroke's filter in the render it must judge, as above
    (prev: ShownInputs | null, inputs: PageInputs): ShownInputs | null => {
      if (prev?.inputs.key === inputs.key) return prev;
      if (inputs.key !== wanted) return prev;
      const ahead = newest.current;
      if (ahead !== null && ahead !== inputs.layout.filter) return prev;
      return shownOf(inputs);
    },
    null,
    (): ShownInputs | null => {
      if (navigationType !== "POP" || wanted === null) return null;
      const result = cache.get(wanted)?.result;
      return result ? shownOf(result) : null;
    },
  );

  // `wanted` names the set; the load and the layout only say how to build it.
  const latest = useRef({ ready, layout });
  const shownKey = useRef<string | null>(null);
  useLayoutEffect(() => {
    latest.current = { ready, layout };
    shownKey.current = shown?.inputs.key ?? null;
  });
  // This visit of the page's history entry: a new one on each push or pop,
  // which a replace, the URL taking a typed filter included, keeps.
  const [visit, setVisit] = useState(() => ({
    at: locationKey,
    id: Symbol("visit"),
  }));
  if (visit.at !== locationKey) {
    setVisit({
      at: locationKey,
      id: navigationType === "REPLACE" ? visit.id : Symbol("visit"),
    });
  }
  const visitId = visit.id;

  // No set renders before the frame this page first committed has painted
  // (§6.3): a set already in hand when the frame commits — a prefetch on the
  // `g` of `g p` — would otherwise start rendering its cards at once, and the
  // frame would paint only once they yield. A page opened before its index
  // was ready also runs the Markdown pipeline once first, while the index
  // builds, so its first card costs what every other one does (§6.10).
  const [warm] = useState(() => ready === null && !isStaticMode());
  const gate = useRef<Promise<void> | null>(null);
  useLayoutEffect(() => {
    let open: () => void = () => {};
    gate.current = new Promise((resolve) => {
      open = () => resolve();
    });
    return afterNextPaint(() => {
      if (warm) void warmMarkdown().then(open);
      else open();
    });
  }, [warm]);

  // The set the live effect below last offered, and the way to offer it
  // again: turned down for a text typed past, it is offered again should
  // the reader type its text again, since nothing else asks for it anew.
  const offered = useRef<{
    key: string;
    filter: string;
    offer: () => void;
  } | null>(null);
  const follow = useCallback((filter: string | null) => {
    // The filter already laid out and committed is nothing ahead of it.
    newest.current =
      filter !== null && filter === latest.current.layout?.filter
        ? null
        : filter;
    const last = offered.current;
    if (
      last !== null &&
      last.key !== shownKey.current &&
      (filter === null || filter === last.filter)
    ) {
      last.offer();
    }
  }, []);

  useEffect(() => {
    const { ready, layout } = latest.current;
    if (repo === null || ready === null || layout === null || wanted === null) {
      return;
    }
    const entry = loadPageInputs(repo, ready, layout, {
      typed,
      shown: shownKey.current,
      visit: visitId,
    });
    let live = true;
    let mine: typeof offered.current = null;
    void Promise.all([entry.promise, gate.current]).then(([inputs]) => {
      if (!live || inputs === null) return;
      mine = {
        key: inputs.key,
        filter: inputs.layout.filter,
        offer: () => {
          if (live) startTransition(() => offer(inputs));
        },
      };
      offered.current = mine;
      mine.offer();
    });
    return () => {
      live = false;
      if (mine !== null && offered.current === mine) offered.current = null;
    };
    // `visitId` only says whose typing it was; a new visit asks again only
    // with a new `wanted`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo, wanted, typed]);
  // The reader's newest filter laid out and committed: no change of theirs
  // is ahead of the page any more, so a later navigation of the URL's own
  // is not taken for a text typed past. After the effect above, whose last
  // set is no longer live by now.
  useEffect(() => {
    if (layout !== null && newest.current === layout.filter) {
      newest.current = null;
    }
  }, [layout]);

  const waiting = wanted !== null && shown?.inputs.key !== wanted;
  const [slowFor, setSlowFor] = useState<string | null>(null);
  // Forgotten once the wait is over: a later wait for the same set is slow
  // only once it too has passed `spinnerMs`.
  if (!waiting && slowFor !== null) setSlowFor(null);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(
      () => setSlowFor(wanted),
      planningLimits.spinnerMs,
    );
    return () => clearTimeout(timer);
  }, [waiting, wanted]);

  return { shown, waiting, slow: waiting && slowFor === wanted, follow };
}

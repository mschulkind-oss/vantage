/**
 * The planning page's section ids, titles, actors and explanation lines, plus
 * `codeSpan` (`docs/reference/planning-index.md` §6.2, §13.2).
 *
 * In a module of its own so `sections.ts` can read `PLANNING_SECTION_TITLES`
 * (for `PLANNING_NOTICES.noStages`) and `codeSpan` (for `noticeText`) without
 * importing `guide.ts`, which imports `sections.ts`: a cycle between them
 * would evaluate `PLANNING_NOTICES` before `PLANNING_SECTION_TITLES` is
 * initialized under Node ESM. `guide.ts` re-exports all of these names.
 */

/** Every section, by the id its URL parameter and heading carry, in page order. */
export const PLANNING_SECTION_IDS = [
  "needs-you",
  "unrouted",
  "waiting",
  "ready",
  "graduate",
  "disagrees",
  "skipped",
  "could-not-read",
] as const;
export type PlanningSectionId = (typeof PLANNING_SECTION_IDS)[number];

/** The field of `PlanningSections` that holds a section's entries. */
export type PlanningSectionKey =
  | "needsYou"
  | "unrouted"
  | "waiting"
  | "ready"
  | "graduate"
  | "disagrees"
  | "skipped"
  | "unreadable";

/**
 * Who acts next on a section's entries: `you`, the person reading the page;
 * `agent`, an agent given the section's request; or `nobody`, for entries
 * waiting on something else. Values of `vantage-check index --format json`,
 * so a name, once published, keeps its meaning.
 */
export type PlanningActor = "you" | "agent" | "nobody";

export interface PlanningSectionGuide {
  id: PlanningSectionId;
  key: PlanningSectionKey;
  /** Its heading, completing "these …". */
  title: string;
  /** One line under the heading: what its entries are, and what to do. */
  explanation: string;
  actor: PlanningActor;
}

const guide = (
  id: PlanningSectionId,
  key: PlanningSectionKey,
  title: string,
  actor: PlanningActor,
  explanation: string,
): PlanningSectionGuide =>
  Object.freeze({ id, key, title, explanation, actor });

/** Each section's guide, explained as it is when a roadmap is chosen. */
export const PLANNING_SECTION_GUIDE: Readonly<
  Record<PlanningSectionId, PlanningSectionGuide>
> = Object.freeze({
  "needs-you": guide(
    "needs-you",
    "needsYou",
    "Needs you",
    "you",
    "Open questions on this roadmap, in its order. Rule each one, then Copy answers.",
  ),
  unrouted: guide(
    "unrouted",
    "unrouted",
    "Not on a roadmap",
    "agent",
    "Open questions no roadmap links to. An agent proposes where each goes; you confirm.",
  ),
  waiting: guide(
    "waiting",
    "waiting",
    "Blocked",
    "nobody",
    "Waiting on a question, a document or an outside event. Nothing to do here.",
  ),
  ready: guide(
    "ready",
    "ready",
    "Ready to build",
    "agent",
    "Decided, with no open questions. An agent builds it.",
  ),
  graduate: guide(
    "graduate",
    "graduate",
    "Ready to graduate",
    "agent",
    "Built, with no questions left. An agent turns it into a reference doc.",
  ),
  disagrees: guide(
    "disagrees",
    "disagrees",
    "Stage conflict",
    "agent",
    "The stage says ready or built, but questions are open. An agent finds which is wrong.",
  ),
  skipped: guide(
    "skipped",
    "skipped",
    "Too large",
    "you",
    "Over max-file-bytes ([planning] in .vantage.toml), so not scanned. Raise the limit or exclude the file.",
  ),
  "could-not-read": guide(
    "could-not-read",
    "unreadable",
    "Unreadable",
    "you",
    "Could not be read. Fix or exclude the file.",
  ),
});

/** Each section's title. */
export const PLANNING_SECTION_TITLES: Readonly<
  Record<PlanningSectionId, string>
> = Object.freeze(
  Object.fromEntries(
    PLANNING_SECTION_IDS.map((id) => [id, PLANNING_SECTION_GUIDE[id].title]),
  ) as Record<PlanningSectionId, string>,
);

/**
 * A CommonMark code span holding `text` exactly: fenced with one more
 * backtick than the longest run of backticks inside it, and padded with a
 * space at both ends where it starts or ends with a backtick, or starts and
 * ends with a space, since CommonMark strips one space from each end of a
 * span that has one at both. So the punctuation after it can never be read
 * as part of it.
 */
export function codeSpan(text: string): string {
  const longest = Math.max(
    0,
    ...(text.match(/`+/g) ?? []).map((run) => run.length),
  );
  const fence = "`".repeat(longest + 1);
  const pad =
    text.startsWith("`") ||
    text.endsWith("`") ||
    (text.startsWith(" ") && text.endsWith(" ") && text.trim() !== "");
  return pad ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`;
}

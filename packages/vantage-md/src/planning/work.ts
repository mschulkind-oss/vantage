import { VANTAGE_OQ_ID } from "../vantageDirectives.js";
import { isRoadmapPath, type StageRole } from "./config.js";
import { findDocument, type PlanningIndex } from "./model.js";
import type {
  BlockedOn,
  PlanningDocument,
  PlanningInlineItem,
  PlanningQuestion,
} from "./scan.js";
import {
  isLive,
  questionNeedsYou,
  roleOf,
  waitingBlockedOn,
  waitingDependsOn,
  type PlanningSections,
} from "./sections.js";

export interface WorkStageGroup {
  stage: string;
  documents: PlanningDocument[];
}

export interface WorkRoleGroup {
  role: Exclude<StageRole, "done">;
  stages: WorkStageGroup[];
}

export interface WorkBoard {
  stagesDeclared: boolean;
  roles: WorkRoleGroup[];
  terminal: PlanningDocument[];
  missingStage: PlanningDocument[];
  unmapped: WorkStageGroup[];
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Group every indexed planning document without assigning a lifecycle order. */
export function deriveWorkBoard(index: PlanningIndex): WorkBoard {
  const roles = new Map<string, Map<string, PlanningDocument[]>>();
  const terminal: PlanningDocument[] = [];
  const missingStage: PlanningDocument[] = [];
  const unmapped = new Map<string, PlanningDocument[]>();
  const stages = index.config.stages;

  for (const document of index.documents) {
    if (document.stage === null) {
      missingStage.push(document);
      continue;
    }
    const role = stages?.[document.stage];
    if (role === "done") {
      terminal.push(document);
      continue;
    }
    if (
      role === "open" ||
      role === "ready" ||
      role === "built" ||
      role === "evergreen"
    ) {
      let byStage = roles.get(role);
      if (byStage === undefined) {
        byStage = new Map();
        roles.set(role, byStage);
      }
      const documents = byStage.get(document.stage) ?? [];
      documents.push(document);
      byStage.set(document.stage, documents);
      continue;
    }
    const documents = unmapped.get(document.stage) ?? [];
    documents.push(document);
    unmapped.set(document.stage, documents);
  }

  const groups = (byStage: Map<string, PlanningDocument[]>): WorkStageGroup[] =>
    [...byStage]
      .sort(([a], [b]) => compare(a, b))
      .map(([stage, documents]) => ({
        stage,
        documents: documents.sort((a, b) => compare(a.path, b.path)),
      }));

  const roleGroups: WorkRoleGroup[] = (
    ["open", "ready", "built", "evergreen"] as const
  )
    .filter((role) => roles.has(role))
    .map((role) => ({ role, stages: groups(roles.get(role)!) }));

  return {
    stagesDeclared: stages !== null,
    roles: roleGroups,
    terminal: terminal.sort((a, b) => compare(a.path, b.path)),
    missingStage: missingStage.sort((a, b) => compare(a.path, b.path)),
    unmapped: groups(unmapped),
  };
}

/** Match only the card facts the Work filter promises to search. */
export function filterWorkDocuments(
  documents: readonly PlanningDocument[],
  query: string,
): PlanningDocument[] {
  const needle = query.trim().toLocaleLowerCase();
  if (needle === "") return [...documents];
  return documents.filter((document) =>
    [
      document.title,
      document.path,
      document.stage ?? "",
      document.next ?? "",
    ].some((value) => value.toLocaleLowerCase().includes(needle)),
  );
}

/** One saved stage and how many documents sit at it. */
export interface RoadmapStageCount {
  /** The saved stage label; `null` for documents with no stage. */
  stage: string | null;
  /** The stage's role; `null` when missing or not mapped by the config. */
  role: StageRole | null;
  count: number;
}

/** Classification of a roadmap `##` section by plain-English heading convention. */
export type RoadmapSectionKind = "active" | "parked" | "excluded";

const EXCLUDED_HEADING_PREFIXES = [
  "ordering basis",
  "boundaries",
  "reference",
  "recently shipped",
  "what this page does not cover",
  "what this file does not cover",
];

const PARKED_HEADING_PREFIXES = [
  "icebox",
  "exploration",
  "parked",
  "waiting on",
  "external waits",
];

function matchesHeadingPrefix(
  normalized: string,
  prefixes: readonly string[],
): boolean {
  for (const prefix of prefixes) {
    if (normalized === prefix) return true;
    if (normalized.startsWith(prefix)) {
      const next = normalized[prefix.length];
      if (
        next === " " ||
        next === ":" ||
        next === "\u2014" ||
        next === "-" ||
        next === "(" ||
        next === ","
      ) {
        return true;
      }
    }
  }
  return false;
}

/** Classify a roadmap `##` heading into active, parked, or excluded. */
export function classifyRoadmapSection(
  heading: string | null,
): RoadmapSectionKind {
  if (heading === null) return "active";
  const normalized = heading.trim().toLowerCase();
  if (matchesHeadingPrefix(normalized, EXCLUDED_HEADING_PREFIXES)) {
    return "excluded";
  }
  if (matchesHeadingPrefix(normalized, PARKED_HEADING_PREFIXES)) {
    return "parked";
  }
  return "active";
}

/** A secondary link grouped under the same top-level Markdown list item. */
export interface RoadmapSecondaryLink {
  /** Repo-relative path. */
  target: string;
  /** `OQ-…` id, heading slug, or `null` for a bare link. */
  fragment: string | null;
  /** File line of the link. */
  line: number;
  document: PlanningDocument;
}

/** One link a roadmap section makes to an indexed document. */
export interface RoadmapItem {
  /** Repo-relative path. */
  target: string;
  /** `OQ-…` id, heading slug, or `null` for a bare link. */
  fragment: string | null;
  /** File line of the first such link in the section. */
  line: number;
  document: PlanningDocument;
  /** Nearest `###` heading above the item within the `##` section, if any. */
  subheading?: string | null;
  /** Additional links from the same top-level Markdown list item. */
  secondaryLinks?: RoadmapSecondaryLink[];
  /** Open questions this link routes; 0 for heading links and done documents. */
  openQuestions: number;
  /** Live waiting `depends-on` / `blocked-on` entries; 0 for done documents. */
  blockedCount: number;
}

/** One `##` section of the chosen roadmap, with its honest progress summary. */
export interface RoadmapMilestone {
  heading: string | null;
  line: number;
  scope: string | null;
  kind: RoadmapSectionKind;
  items: RoadmapItem[];
  /** Inline non-document list items under this milestone. */
  inlineItems: PlanningInlineItem[];
  /** Distinct linked documents. */
  documentCount: number;
  stageCounts: RoadmapStageCount[];
  /** Unique open questions routed, by `(path, line)`. */
  openQuestionCount: number;
  blockedItemCount: number;
}

export interface RoadmapBoardAvailable {
  available: true;
  roadmap: string;
  sections: RoadmapMilestone[];
  notOnRoadmap: {
    documents: PlanningDocument[];
    stageCounts: RoadmapStageCount[];
  };
}

export interface RoadmapBoardUnavailable {
  available: false;
}

export type RoadmapBoard = RoadmapBoardAvailable | RoadmapBoardUnavailable;

const ROLE_ORDER: readonly (StageRole | null)[] = [
  "built",
  "ready",
  "open",
  "evergreen",
  "done",
  null,
];

/**
 * Exact counts by saved stage, ordered by role, then config order. Exported
 * as `roadmapStageCounts` for consumers that count a chosen set of documents
 * (e.g. only the visible rows of a roadmap section).
 */
export function roadmapStageCounts(
  index: PlanningIndex,
  documents: readonly PlanningDocument[],
): RoadmapStageCount[] {
  return stageCountsOf(index, documents);
}

/**
 * A roadmap item is done, and hidden behind Show done, only when every linked
 * document (primary and `secondaryLinks`) has the `done` role.
 */
export function isDoneRoadmapItem(
  index: PlanningIndex,
  item: RoadmapItem,
): boolean {
  return (
    !isLive(index, item.document) &&
    (item.secondaryLinks ?? []).every((link) => !isLive(index, link.document))
  );
}

function stageCountsOf(
  index: PlanningIndex,
  documents: readonly PlanningDocument[],
): RoadmapStageCount[] {
  const counts = new Map<string, RoadmapStageCount>();
  for (const document of documents) {
    const role = roleOf(index, document);
    const key = document.stage ?? "";
    const entry = counts.get(key) ?? { stage: document.stage, role, count: 0 };
    entry.count++;
    counts.set(key, entry);
  }
  const declared = Object.keys(index.config.stages ?? {});
  const rank = (entry: RoadmapStageCount): number => {
    if (entry.stage === null) return ROLE_ORDER.length + 1;
    return ROLE_ORDER.indexOf(entry.role);
  };
  const position = (entry: RoadmapStageCount): number => {
    const at = declared.indexOf(entry.stage ?? "");
    return at === -1 ? declared.length : at;
  };
  return [...counts.values()].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      position(a) - position(b) ||
      compare(a.stage ?? "", b.stage ?? ""),
  );
}

/**
 * The roadmap Overview's board, derived from one chosen roadmap's flat `##`
 * sections (`docs/reference/work-overview.md`).
 * `available: false` when the roadmap is not a routing roadmap of the index.
 */
export function deriveRoadmapBoard(
  index: PlanningIndex,
  roadmapPath: string,
): RoadmapBoard {
  if (!isRoadmapPath(index.config, roadmapPath)) return { available: false };
  const roadmap = findDocument(index, roadmapPath);
  if (roadmap === undefined || !isLive(index, roadmap)) {
    return { available: false };
  }

  const sections = roadmap.sections.map((section) => ({
    section,
    links: [] as typeof roadmap.links,
  }));
  for (const link of roadmap.links) {
    let owner: (typeof sections)[number] | undefined;
    for (const entry of sections) {
      if (entry.section.line <= link.line) owner = entry;
    }
    owner?.links.push(link);
  }

  const linkedPaths = new Set<string>();
  const milestones: RoadmapMilestone[] = sections
    .map(({ section, links }) => {
      const items: RoadmapItem[] = [];
      const seen = new Set<string>();
      const questions = new Set<string>();
      const documents = new Map<string, PlanningDocument>();
      const byListItem = new Map<number, RoadmapItem>();
      const itemQuestions = new Map<RoadmapItem, Set<string>>();
      const itemBlockers = new Map<RoadmapItem, Set<string>>();

      for (const link of links) {
        if (link.target === roadmapPath) continue;
        const document = findDocument(index, link.target);
        if (document === undefined) continue;
        const key = `${link.target}\u0000${link.fragment ?? ""}`;
        if (seen.has(key)) continue;
        seen.add(key);
        linkedPaths.add(document.path);
        documents.set(document.path, document);

        const routedQuestionKeys: string[] = [];
        const blockerKeys: string[] = [];
        if (isLive(index, document)) {
          const byId =
            link.fragment !== null && VANTAGE_OQ_ID.test(link.fragment)
              ? document.questions.filter((q) => q.id === link.fragment)
              : null;
          const routed: PlanningQuestion[] =
            byId ?? (link.fragment === null ? document.questions : []);
          for (const question of routed) {
            if (questionNeedsYou(index, question)) {
              const qKey = `${question.path}\u0000${question.line}`;
              questions.add(qKey);
              routedQuestionKeys.push(qKey);
            }
          }
          const blockerKey = (q: PlanningQuestion, b: BlockedOn): string =>
            `q:${q.path}\u0000${q.id}\u0000${b.kind}\u0000${
              b.kind === "target"
                ? `${b.target ?? b.raw}\u0000${b.fragment ?? ""}`
                : b.name
            }`;
          if (byId !== null) {
            for (const q of byId) {
              for (const b of waitingBlockedOn(index, q)) {
                blockerKeys.push(blockerKey(q, b));
              }
            }
          } else {
            for (const d of waitingDependsOn(index, document)) {
              blockerKeys.push(
                `dep:${document.path}\u0000${d.target ?? d.raw}\u0000${d.fragment ?? ""}`,
              );
            }
            for (const q of document.questions) {
              for (const b of waitingBlockedOn(index, q)) {
                blockerKeys.push(blockerKey(q, b));
              }
            }
          }
        }

        const existing =
          link.listItemLine !== undefined
            ? byListItem.get(link.listItemLine)
            : undefined;
        if (existing !== undefined) {
          existing.secondaryLinks = [
            ...(existing.secondaryLinks ?? []),
            {
              target: link.target,
              fragment: link.fragment,
              line: link.line,
              document,
            },
          ];
          const qSet = itemQuestions.get(existing)!;
          for (const qKey of routedQuestionKeys) qSet.add(qKey);
          existing.openQuestions = qSet.size;
          const bSet = itemBlockers.get(existing)!;
          for (const bKey of blockerKeys) bSet.add(bKey);
          existing.blockedCount = bSet.size;
          continue;
        }

        const qSet = new Set(routedQuestionKeys);
        const bSet = new Set(blockerKeys);
        const item: RoadmapItem = {
          target: link.target,
          fragment: link.fragment,
          line: link.line,
          document,
          ...(link.subheading !== undefined
            ? { subheading: link.subheading }
            : {}),
          openQuestions: qSet.size,
          blockedCount: bSet.size,
        };
        itemQuestions.set(item, qSet);
        itemBlockers.set(item, bSet);
        items.push(item);
        if (link.listItemLine !== undefined) {
          byListItem.set(link.listItemLine, item);
        }
      }
      return {
        heading: section.heading,
        line: section.line,
        scope: section.scope,
        kind: classifyRoadmapSection(section.heading),
        items,
        inlineItems: (section.inlineItems ?? []).filter(
          (item) => !byListItem.has(item.line),
        ),
        documentCount: documents.size,
        stageCounts: stageCountsOf(index, [...documents.values()]),
        openQuestionCount: questions.size,
        blockedItemCount: items.filter((item) => item.blockedCount > 0).length,
      };
    })
    .filter(
      (milestone) =>
        !(milestone.heading === null && milestone.items.length === 0),
    );

  const unlinked = index.documents
    .filter(
      (document) =>
        document.path !== roadmapPath &&
        isLive(index, document) &&
        !linkedPaths.has(document.path),
    )
    .sort((a, b) => compare(a.path, b.path));

  return {
    available: true,
    roadmap: roadmapPath,
    sections: milestones,
    notOnRoadmap: {
      documents: unlinked,
      stageCounts: stageCountsOf(index, unlinked),
    },
  };
}

/**
 * Every document path linked from a non-excluded section of any routing
 * roadmap in `index`, or `null` when no roadmap routes.
 *
 * Used by both `vantage-check`'s `planning/orphaned-decided` rule and the
 * planning page's "Not marked built" rows so the gate and the page agree on
 * whether a decided document is still on a roadmap.
 */
export function activeRoadmapTargets(
  index: PlanningIndex,
  sections: PlanningSections,
): ReadonlySet<string> | null {
  const routing = sections.roadmaps.filter((r) => r.state === "routes");
  if (routing.length === 0) return null;
  const targets = new Set<string>();
  for (const entry of routing) {
    const roadmap = findDocument(index, entry.path);
    if (roadmap === undefined) continue;
    const roadmapSections =
      roadmap.sections.length > 0
        ? roadmap.sections
        : [{ heading: null, line: 1, scope: "top" as const }];
    for (const link of roadmap.links) {
      if (link.target === roadmap.path) continue;
      let owner = roadmapSections[0];
      for (const section of roadmapSections) {
        if (section.line <= link.line) owner = section;
        else break;
      }
      if (
        owner !== undefined &&
        classifyRoadmapSection(owner.heading) === "excluded"
      ) {
        continue;
      }
      targets.add(link.target);
    }
  }
  return targets;
}

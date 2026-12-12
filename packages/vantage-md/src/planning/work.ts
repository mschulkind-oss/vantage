import { VANTAGE_OQ_ID } from "../vantageDirectives.js";
import { isRoadmapPath, type StageRole } from "./config.js";
import { findDocument, type PlanningIndex } from "./model.js";
import type { PlanningDocument, PlanningQuestion } from "./scan.js";
import {
  isLive,
  questionNeedsYou,
  roleOf,
  waitingBlockedOn,
  waitingDependsOn,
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

/** One link a roadmap section makes to an indexed document. */
export interface RoadmapItem {
  /** Repo-relative path. */
  target: string;
  /** `OQ-…` id, heading slug, or `null` for a bare link. */
  fragment: string | null;
  /** File line of the first such link in the section. */
  line: number;
  document: PlanningDocument;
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
  items: RoadmapItem[];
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

/** Exact counts by saved stage, ordered by role, then config order. */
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
 * sections (`docs/design/roadmap-milestones-and-overview.md` §2.2–§2.3).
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
  const milestones: RoadmapMilestone[] = sections.map(({ section, links }) => {
    const items: RoadmapItem[] = [];
    const seen = new Set<string>();
    const questions = new Set<string>();
    const documents = new Map<string, PlanningDocument>();
    for (const link of links) {
      if (link.target === roadmapPath) continue;
      const document = findDocument(index, link.target);
      if (document === undefined) continue;
      const key = `${link.target}\u0000${link.fragment ?? ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      linkedPaths.add(document.path);
      documents.set(document.path, document);

      let openQuestions = 0;
      let blockedCount = 0;
      if (isLive(index, document)) {
        const byId =
          link.fragment !== null && VANTAGE_OQ_ID.test(link.fragment)
            ? document.questions.filter((q) => q.id === link.fragment)
            : null;
        const routed: PlanningQuestion[] =
          byId ?? (link.fragment === null ? document.questions : []);
        for (const question of routed) {
          if (questionNeedsYou(index, question)) {
            openQuestions++;
            questions.add(`${question.path}\u0000${question.line}`);
          }
        }
        blockedCount =
          byId !== null
            ? byId.reduce((n, q) => n + waitingBlockedOn(index, q).length, 0)
            : waitingDependsOn(index, document).length +
              document.questions.reduce(
                (n, q) => n + waitingBlockedOn(index, q).length,
                0,
              );
      }
      items.push({
        target: link.target,
        fragment: link.fragment,
        line: link.line,
        document,
        openQuestions,
        blockedCount,
      });
    }
    return {
      heading: section.heading,
      line: section.line,
      scope: section.scope,
      items,
      documentCount: documents.size,
      stageCounts: stageCountsOf(index, [...documents.values()]),
      openQuestionCount: questions.size,
      blockedItemCount: items.filter((item) => item.blockedCount > 0).length,
    };
  });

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

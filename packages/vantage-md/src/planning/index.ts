/**
 * The planning index — a model of a repository's planning documents, rebuilt
 * from the files on every load and never stored whole
 * (`docs/reference/planning-index.md`). What the viewer does keep is each file's
 * scan result, in the browser under the file's content hash, and it never uses
 * one without a matching hash (`docs/reference/planning-index.md` §11.1).
 *
 * Published as `vantage-md/planning` since 2026-11-13, and semver API from
 * here on (`docs/reference/vantage-md-consumer-surface.md`, OQ-VM1): the
 * planning model is the package's now, so a consumer can draw a question
 * card, a planning board, or a lint rule against the same documents the viewer
 * renders. The old "internal, and deliberately so" ruling (P4, Plan Q19) is
 * what this replaces. The viewer still reaches it through the frontend's
 * source alias, and `vantage-check` imports it by relative path, as both
 * already consume the rest of this package. One scan, and every surface — link
 * badges, the planning page, Referenced by, the file tree, `vantage-check
 * index` and its rules — is a view of it.
 *
 * Everything is a pure function of JSON-serializable data: no `Map`, no `Set`,
 * no class instance crosses this boundary, so a result can be posted between
 * threads or printed as JSON without a translation step.
 */

export {
  DEFAULT_PLANNING_CONFIG,
  ROADMAP_FILE_NAME,
  STAGE_ROLES,
  candidateMatcher,
  compareRoadmaps,
  hasRoadmapName,
  isRoadmapPath,
  isStageRole,
} from "./config.js";
export type { PlanningConfig, StageRole } from "./config.js";
export { compileIgnorePatterns } from "./patterns.js";
export { resolveRepoLink } from "./links.js";
export { idsOf, scanPlanningDocument } from "./scan.js";
export type { PlanningLedgerEntry } from "./evidence.js";
export { LEANING_MARKER, QUESTION_SHAPE } from "./leaning.js";
export { resolveOqPreview } from "./preview.js";
export type { OqPreview } from "./preview.js";
export type {
  CardBlock,
  DependsOn,
  HeaderProblem,
  PlanningDocument,
  PlanningInlineItem,
  PlanningSection,
  PlanningLink,
  PlanningQuestion,
  QuestionState,
  ScanResult,
} from "./scan.js";
export {
  VANTAGE_OQ_PREFERENCE,
  normalizeLeaning,
} from "../vantageDirectives.js";
export {
  applyScanned,
  applySource,
  buildPlanningIndex,
  findDocument,
  parseSourceEntry,
  parseStreamLine,
  planningIndexBuilder,
  scanCandidate,
  withoutDirectory,
} from "./model.js";
export type {
  PlanningIndex,
  PlanningIndexBuilder,
  PlanningSources,
  ScannedEntry,
  SourceEntry,
  StreamLine,
} from "./model.js";
export { badgeFor, badgeSpeech, badgeText } from "./badges.js";
export type { PlanningBadge } from "./badges.js";
export {
  PLANNING_NOTICES,
  ROADMAP_STATE_PHRASES,
  derivePlanningSections,
  noticeText,
  questionFor,
  questionNeedsYou,
  questionState,
  referenceSummary,
  referencedBy,
  roadmapsOf,
  routeQuestions,
  waitingBlockedOn,
  waitingDependsOn,
} from "./sections.js";
export type {
  OtherRoadmapQuestion,
  PlanningNoticeLine,
  PlanningNoticeReader,
  PlanningRoadmap,
  PlanningSections,
  QuestionRef,
  Reference,
  ReferenceSource,
  ReferenceSummary,
  RoadmapState,
  RoutedQuestion,
  WaitingEntry,
} from "./sections.js";
export {
  PLANNING_AGENT_SECTION_IDS,
  PLANNING_REQUEST_IDS,
  PLANNING_REQUEST_TITLES,
  PLANNING_SECTION_GUIDE,
  PLANNING_SECTION_IDS,
  PLANNING_SECTION_TITLES,
  agentSectionCount,
  answeredQuestions,
  agentSectionsWithEntries,
  blockedOnLabel,
  codeSpan,
  dependsOnLabel,
  idProblems,
  isPlanningAgentSectionId,
  isPlanningRequestId,
  planningAgentRequest,
  planningRequestCount,
  planningRequestsWithEntries,
  planningSectionGuide,
  readyAuditRequest,
  sectionExplanation,
} from "./guide.js";
export type {
  IdProblem,
  PlanningActor,
  PlanningAgentRequestOptions,
  PlanningAgentSectionId,
  PlanningQuestionKeeper,
  PlanningRequestId,
  PlanningSectionGuide,
  PlanningSectionId,
  PlanningSectionKey,
} from "./guide.js";
export { cardBlockFor } from "./cardSource.js";
export {
  activeRoadmapTargets,
  classifyRoadmapSection,
  deriveRoadmapBoard,
  deriveWorkBoard,
  filterWorkDocuments,
  isDoneRoadmapItem,
  roadmapStageCounts,
} from "./work.js";
export type {
  RoadmapBoard,
  RoadmapBoardAvailable,
  RoadmapBoardUnavailable,
  RoadmapItem,
  RoadmapMilestone,
  RoadmapSecondaryLink,
  RoadmapSectionKind,
  RoadmapStageCount,
  WorkBoard,
  WorkRoleGroup,
  WorkStageGroup,
} from "./work.js";
export {
  PLANNING_FILTER_KEYS,
  PLANNING_FILTER_LIMITS,
  PLANNING_FILTER_PARAM,
  PLANNING_PAGE_PATH,
  PLANNING_ROADMAP_PARAM,
  applyPlanningFilter,
  documentFilter,
  encodePlanningQueryValue,
  filterKeepsDocument,
  filterKeepsQuestion,
  parsePlanningFilter,
  planningLink,
  readPastedPlanningLink,
} from "./filter.js";
export {
  PLANNING_SPACE_FILE,
  PLANNING_SPACE_ID_LENGTH,
  PLANNING_SPACE_ID_PATTERN,
  PLANNING_SPACE_PARAM,
  isPlanningSpaceId,
  parsePlanningSpaceFile,
  planningSpaceFileText,
} from "./space.js";
export type {
  FilteredPlanningSections,
  NotUnderstoodPlanningFilter,
  PlanningFilter,
  PlanningFilterLimits,
  PlanningFilterQuestion,
  PlanningFilterReason,
  PlanningFilterSummary,
  PlanningFilterTerm,
  PlanningKeptCount,
  PlanningNothingMatches,
  UnderstoodPlanningFilter,
} from "./filter.js";

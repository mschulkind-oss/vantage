import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  AlertCircle,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleDot,
  Square,
} from "lucide-react";
import {
  deriveRoadmapBoard,
  deriveWorkBoard,
  documentFilter,
  filterWorkDocuments,
  isDoneRoadmapItem,
  parsePlanningFilter,
  planningLink,
  questionState,
  roadmapStageCounts,
  waitingDependsOn,
  type PlanningDocument,
  type PlanningIndex,
  type PlanningInlineItem,
  type RoadmapMilestone,
  type RoadmapStageCount,
  type StageRole,
} from "vantage-md/planning";
import { AppLink } from "../components/AppLink";
import { PlanningViewsHeader } from "../components/PlanningViewsHeader";
import { useShellPage } from "../hooks/useShellPage";
import { useHeaderFit } from "../hooks/useHeaderFit";
import { useWebSocket } from "../hooks/useWebSocket";
import { copyTextOrWarn } from "../lib/clipboard";
import { isStaticMode } from "../lib/staticMode";
import {
  chooseRoadmap,
  clampRoadmapScope,
  readRememberedRoadmap,
  routingRoadmaps,
  sectionsOf,
} from "../lib/planningPages";
import { planningPath } from "../lib/planningRoute";
import { workPath, workRepoFromPath } from "../lib/workRoute";
import { loadWorkHistory } from "../lib/workHistory";
import type { WorkHistory, WorkTransition } from "../lib/workTransitions";
import { PLANNING_IDLE, usePlanningStore } from "../stores/usePlanningStore";
import { useRepoStore } from "../stores/useRepoStore";

const INITIAL_EVENTS = 5;

/**
 * Active (non-`done`) indexed documents above which **By stage** opens with
 * every active stage collapsed (`docs/reference/work-overview.md`).
 */
export const SUMMARY_FIRST_THRESHOLD = 40;

type OverviewView = "roadmap" | "stage";

const stageCountLabel = (entry: RoadmapStageCount): string =>
  `${entry.stage ?? "Missing stage"} ${entry.count}`;

const STAGE_ROLE_TEXT: Record<StageRole, string> = {
  open: "open (needs decisions)",
  ready: "ready (decided, ready to build)",
  built: "built (awaiting graduation)",
  evergreen: "evergreen (living reference, never retires)",
  done: "done (no longer a live proposal)",
};

const stageBadgeClass = (role: StageRole | null | undefined): string => {
  switch (role) {
    case "open":
      return "bg-warning-wash text-warning-strong ring-1 ring-inset ring-warning-strong/20 dark:ring-warning-strong/25";
    case "ready":
      return "bg-accent-wash text-accent-strong ring-1 ring-inset ring-accent-strong/20 dark:ring-accent-strong/25";
    case "built":
      return "bg-success-wash text-success-strong ring-1 ring-inset ring-success-strong/20 dark:ring-success-strong/25";
    case "evergreen":
      return "bg-review-wash text-review-strong ring-1 ring-inset ring-review-strong/20 dark:ring-review-strong/25";
    case "done":
      return "bg-surface-subtle text-muted ring-1 ring-inset ring-slate-500/15 dark:ring-slate-500/25";
    default:
      return "border border-dashed border-strong bg-transparent text-muted";
  }
};

/**
 * Section identity for page-local state. Keyed by heading text and occurrence,
 * not line, so an automatic apply that shifts a heading keeps its expansion and
 * its rendered rows.
 */
function sectionKeysOf(
  sections: readonly RoadmapMilestone[],
): Map<RoadmapMilestone, string> {
  const seen = new Map<string, number>();
  const keys = new Map<RoadmapMilestone, string>();
  for (const section of sections) {
    const heading = section.heading ?? "";
    const occurrence = seen.get(heading) ?? 0;
    seen.set(heading, occurrence + 1);
    keys.set(section, JSON.stringify([heading, occurrence]));
  }
  return keys;
}

const stageTitle = (
  stage: string | null,
  role: StageRole | null | undefined,
): string => {
  if (stage === null) return "No saved stage";
  if (role !== null && role !== undefined) {
    return `${stage} — ${STAGE_ROLE_TEXT[role]}`;
  }
  return `${stage} — no configured role`;
};

const quotedSectionFilter = (heading: string): string => {
  const text = `section:"${heading.replace(/[\\"]/g, (c) => `\\${c}`)}"`;
  const parsed = parsePlanningFilter(text);
  return parsed.kind === "understood" ? parsed.canonical : text;
};

interface AppliedIndex {
  repo: string;
  version: number;
  index: PlanningIndex;
}

interface WorkPageUi {
  repoKey: string | null;
  filter: string;
  terminalOpen: boolean;
  stageOpen: ReadonlyMap<string, boolean>;
  view: OverviewView | null;
  roadmap: string | null;
  offRoadmapOpen: boolean;
  offRoadmapStages: ReadonlySet<string>;
  sectionOpen: ReadonlyMap<string, boolean>;
  expandedScopes: ReadonlySet<string>;
  expandedInline: ReadonlySet<string>;
  showDone: boolean;
  showMoreEvents: boolean;
  openDetails: ReadonlySet<string>;
}

function initialWorkPageUi(repoKey: string | null): WorkPageUi {
  return {
    repoKey,
    filter: "",
    terminalOpen: false,
    stageOpen: new Map(),
    view: null,
    roadmap: null,
    offRoadmapOpen: false,
    offRoadmapStages: new Set(),
    sectionOpen: new Map(),
    expandedScopes: new Set(),
    expandedInline: new Set(),
    showDone: false,
    showMoreEvents: false,
    openDetails: new Set(),
  };
}

const COVERAGE_DETAILS = "coverage";

// The reader's latest explicit open (true) or closed (false) choice per key.
// A key with no choice takes the current default, so a choice made in one
// layout or status still governs after the default changes.
function withOpenChoice(
  map: ReadonlyMap<string, boolean>,
  key: string,
  open: boolean,
): ReadonlyMap<string, boolean> {
  const next = new Map(map);
  next.set(key, open);
  return next;
}

const stageCollapsedBy = (
  ui: WorkPageUi,
  key: string,
  summaryFirst: boolean,
): boolean => {
  const open = ui.stageOpen.get(key);
  return open === undefined ? summaryFirst : !open;
};

const sectionCollapsedBy = (
  ui: WorkPageUi,
  key: string,
  defaultOpen: boolean,
): boolean => {
  const open = ui.sectionOpen.get(key);
  return open === undefined ? !defaultOpen : !open;
};

function evidenceDate(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "UTC",
      }).format(date) + " UTC"
    : value;
}

export const WorkPage: React.FC = () => {
  const location = useLocation();
  const routeRepo = workRepoFromPath(location.pathname);
  const { isMultiRepo, currentRepo, setCurrentRepo, repos, reposLoaded } =
    useRepoStore();
  const routeNamesRepo = isMultiRepo ? routeRepo : "";
  const repoExists =
    !isMultiRepo || repos.some((repo) => repo.name === routeNamesRepo);
  const canReadRepo =
    reposLoaded &&
    repoExists &&
    (!isMultiRepo || (routeNamesRepo !== null && routeNamesRepo !== ""));
  const repoKey = canReadRepo ? (routeNamesRepo ?? "") : null;
  const ensure = usePlanningStore((state) => state.ensure);
  const load = usePlanningStore((state) =>
    repoKey === null ? PLANNING_IDLE : (state.byRepo[repoKey] ?? PLANNING_IDLE),
  );
  const rescan = usePlanningStore((state) => state.rescan);
  const ready = load.status === "ready" ? load : null;
  const [applied, setApplied] = useState<AppliedIndex | null>(null);
  const [uiState, setUiState] = useState(() => initialWorkPageUi(repoKey));
  const ui = uiState.repoKey === repoKey ? uiState : initialWorkPageUi(repoKey);
  const updateUi = useCallback(
    (update: (current: WorkPageUi) => WorkPageUi) =>
      setUiState((current) =>
        update(
          current.repoKey === repoKey ? current : initialWorkPageUi(repoKey),
        ),
      ),
    [repoKey],
  );
  const setDetailsOpen = useCallback(
    (key: string, open: boolean) =>
      updateUi((current) => {
        if (current.openDetails.has(key) === open) return current;
        const next = new Set(current.openDetails);
        if (open) next.add(key);
        else next.delete(key);
        return { ...current, openDetails: next };
      }),
    [updateUi],
  );
  const [historyState, setHistoryState] = useState<{
    key: string;
    history: WorkHistory;
  }>();
  const filterRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const headerRef = useHeaderFit();

  useEffect(() => {
    if (repoKey !== null) ensure(repoKey);
  }, [ensure, repoKey]);
  useEffect(() => {
    if (
      isMultiRepo &&
      routeNamesRepo &&
      repoExists &&
      routeNamesRepo !== currentRepo
    ) {
      setCurrentRepo(routeNamesRepo);
    }
  }, [currentRepo, isMultiRepo, repoExists, routeNamesRepo, setCurrentRepo]);
  useWebSocket({ viewer: false });

  useEffect(() => {
    document.title = "Vantage: Work overview";
    return () => {
      document.title = "Vantage";
    };
  }, []);

  if (uiState.repoKey !== repoKey) {
    setUiState(initialWorkPageUi(repoKey));
  }
  if (
    ready !== null &&
    repoKey !== null &&
    (applied?.repo !== repoKey || applied?.version !== ready.version)
  ) {
    setApplied({ repo: repoKey, version: ready.version, index: ready.index });
  }

  const visibleIndex = applied?.repo === repoKey ? applied : null;
  const index = visibleIndex?.index ?? null;
  const board = useMemo(
    () => (index === null ? null : deriveWorkBoard(index)),
    [index],
  );
  const stageGroups = useMemo(() => {
    if (board === null) return [];
    const groups: {
      key: string;
      label: string;
      role: string;
      documents: readonly PlanningDocument[];
      terminal?: boolean;
    }[] = [];
    for (const roleGroup of board.roles) {
      for (const stageGroup of roleGroup.stages) {
        groups.push({
          key: JSON.stringify(["role", roleGroup.role, stageGroup.stage]),
          label: stageGroup.stage,
          role: roleGroup.role,
          documents: stageGroup.documents,
        });
      }
    }
    if (board.missingStage.length > 0) {
      groups.push({
        key: JSON.stringify(["missing"]),
        label: "Missing stage",
        role: "Needs classification",
        documents: board.missingStage,
      });
    }
    for (const stageGroup of board.unmapped) {
      groups.push({
        key: JSON.stringify(["unmapped", stageGroup.stage]),
        label: stageGroup.stage,
        role: board.stagesDeclared ? "Unknown stage" : "Unmapped saved stage",
        documents: stageGroup.documents,
      });
    }
    if (board.terminal.length > 0) {
      groups.push({
        key: JSON.stringify(["terminal"]),
        label: "Terminal/reference",
        role: "done",
        documents: board.terminal,
        terminal: true,
      });
    }
    return groups.map((group) => ({
      ...group,
      id: `work-stage-${encodeURIComponent(group.key)}`,
    }));
  }, [board]);
  const activeDocumentCount = stageGroups.reduce(
    (n, group) => (group.terminal ? n : n + group.documents.length),
    0,
  );
  const summaryFirst = activeDocumentCount > SUMMARY_FIRST_THRESHOLD;
  const isCollapsed = (key: string): boolean =>
    stageCollapsedBy(ui, key, summaryFirst);
  const roadmaps = useMemo(
    () => (index === null ? [] : routingRoadmaps(sectionsOf(index).roadmaps)),
    [index],
  );
  const chosenRoadmap = useMemo(
    () =>
      chooseRoadmap(
        roadmaps,
        ui.roadmap,
        index === null ? null : readRememberedRoadmap(repoKey ?? ""),
      ),
    [roadmaps, ui.roadmap, index, repoKey],
  );
  const roadmapBoard = useMemo(() => {
    if (index === null || chosenRoadmap === null) return null;
    const result = deriveRoadmapBoard(index, chosenRoadmap);
    return result.available ? result : null;
  }, [index, chosenRoadmap]);
  const roadmapDefault =
    roadmapBoard !== null &&
    roadmapBoard.sections.some((section) => section.items.length > 0);
  const view: OverviewView =
    roadmapBoard === null
      ? "stage"
      : (ui.view ?? (roadmapDefault ? "roadmap" : "stage"));
  const matchedPaths = useMemo(
    () =>
      new Set(
        index === null
          ? []
          : filterWorkDocuments(index.documents, ui.filter).map(
              (document) => document.path,
            ),
      ),
    [index, ui.filter],
  );
  const matchedCount = matchedPaths.size;
  const filterTerm = ui.filter.trim().toLowerCase();
  const inlineMatchesFilter = (item: PlanningInlineItem) => {
    if (filterTerm === "") return true;
    if (filterTerm.includes(":")) return false;
    return (
      item.title.toLowerCase().includes(filterTerm) ||
      (item.detail?.toLowerCase().includes(filterTerm) ?? false) ||
      (item.subheading?.toLowerCase().includes(filterTerm) ?? false)
    );
  };
  // Roadmap bullets the filter reaches, checked ones included: the filter
  // searches hidden rows too, so B counts them whether or not Show done is on.
  const roadmapBulletMatches =
    view === "roadmap" && roadmapBoard !== null && filterTerm !== ""
      ? roadmapBoard.sections
          .filter((s) => !(s.kind === "excluded" && s.items.length === 0))
          .reduce(
            (sum, s) => sum + s.inlineItems.filter(inlineMatchesFilter).length,
            0,
          )
      : 0;
  const inRoadmapView = view === "roadmap" && roadmapBoard !== null;
  const filteredDocuments = (documents: readonly PlanningDocument[]) =>
    documents.filter((document) => matchedPaths.has(document.path));
  const questionsPagePath = planningPath(isMultiRepo, routeNamesRepo);
  const showSidebar = !isMultiRepo || (routeNamesRepo !== null && repoExists);
  const focusFilter = useCallback(() => {
    filterRef.current?.focus();
    filterRef.current?.select();
  }, []);
  const shell = useShellPage({
    contentRef,
    showSidebar,
    routeKey: `${location.pathname}${location.search}`,
    currentPath: null,
    onFocusFilter: focusFilter,
  });

  const historyKey =
    visibleIndex === null
      ? null
      : `${visibleIndex.repo}:${visibleIndex.version}`;
  useEffect(() => {
    if (visibleIndex === null || historyKey === null) return;
    let active = true;
    void loadWorkHistory(
      visibleIndex.repo,
      isMultiRepo,
      visibleIndex.index,
    ).then((history) => {
      if (active) setHistoryState({ key: historyKey, history });
    });
    return () => {
      active = false;
    };
  }, [historyKey, isMultiRepo, visibleIndex]);

  const buildPath = (path: string): string =>
    isMultiRepo && routeNamesRepo
      ? `/${encodeURIComponent(routeNamesRepo)}/${path}`
      : `/${path}`;
  const documentQuestionsUrl = (path: string): string => {
    const scoped = documentFilter(path);
    return planningLink(scoped ?? "", { path: questionsPagePath });
  };
  const historyPath = (path: string): string =>
    isMultiRepo && routeNamesRepo
      ? `/history/${encodeURIComponent(routeNamesRepo)}/${path}`
      : `/history/${path}`;

  const renderCard = (
    document: PlanningDocument,
    indexForFacts: PlanningIndex,
  ) => {
    const openQuestions = document.questions.filter(
      (question) => questionState(indexForFacts, question) === "open",
    ).length;
    const blockedQuestions = document.questions.filter(
      (question) => questionState(indexForFacts, question) === "blocked",
    ).length;
    const answeredQuestions = document.questions.filter(
      (question) => questionState(indexForFacts, question) === "answered",
    ).length;
    const role =
      document.stage === null
        ? null
        : indexForFacts.config.stages?.[document.stage];
    const conflict =
      (role === "ready" || role === "built") && openQuestions > 0;
    const dependencies = waitingDependsOn(indexForFacts, document).filter(
      (entry) =>
        entry.target !== null &&
        indexForFacts.documents.some(
          (candidate) => candidate.path === entry.target,
        ),
    );
    const nextQuestion = document.next?.match(/\bOQ-[A-Za-z0-9]*\d\b/)?.[0];
    const nextHasQuestion =
      nextQuestion !== undefined &&
      document.questions.some((question) => question.id === nextQuestion);
    const proposal = [
      `Please review the saved planning claims in ${document.path} for the Work overview.`,
      "",
      "This is a request to update the document only if the intended saved stage or next step has changed. Do not infer implementation progress; Work reflects only the resulting Markdown.",
    ].join("\n");

    const disclosure = (
      <details
        className="text-xs"
        open={ui.openDetails.has(`card:${document.path}`)}
        onToggle={(event) =>
          setDetailsOpen(`card:${document.path}`, event.currentTarget.open)
        }
      >
        <summary
          aria-label={`Full details for ${document.title} — ${document.path}`}
          className="absolute right-2 top-2 cursor-pointer list-none rounded px-1 text-muted hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
        >
          <span aria-hidden="true">⋯</span>
          <span className="sr-only">Full details</span>
        </summary>
        <div className="mt-2 w-full min-w-0 rounded-lg border border-strong bg-surface-chrome p-3 text-sm">
          <p className="break-all font-mono text-xs text-muted">
            {document.path}
          </p>
          <p className="mt-2">
            <span className="font-medium">Stage:</span>{" "}
            {document.stage ?? "No saved stage"}
          </p>
          {document.planningActions === "none" && (
            <p className="mt-2 break-words">
              Planning actions: none — not offered as ready to build, ready to
              graduate or to fold into the ledger.
            </p>
          )}
          {document.next !== null && (
            <p className="mt-2 break-words">
              <span className="font-medium">Next:</span>{" "}
              {nextHasQuestion ? (
                <AppLink
                  to={documentQuestionsUrl(document.path)}
                  className="text-accent-strong hover:underline"
                >
                  {document.next}
                </AppLink>
              ) : (
                document.next
              )}
            </p>
          )}
          {document.questions.length > 0 && (
            <p className="mt-2">
              <AppLink
                to={documentQuestionsUrl(document.path)}
                className="text-accent-strong hover:underline"
              >
                {document.questions.length} question
                {document.questions.length === 1 ? "" : "s"} on Questions
              </AppLink>
              <span className="ml-2 text-muted">
                {openQuestions} open · {blockedQuestions} waiting ·{" "}
                {answeredQuestions} answered
              </span>
            </p>
          )}
          {conflict && (
            <p className="mt-2 font-medium text-warning">
              Stage conflict: a ready/built stage has an open question.
            </p>
          )}
          {dependencies.length > 0 && (
            <p className="mt-2 break-words">
              <span className="font-medium">Waiting on:</span>{" "}
              {dependencies.map((dependency, depIndex) => (
                <span key={`${dependency.target}:${dependency.fragment ?? ""}`}>
                  {depIndex > 0 && ", "}
                  <AppLink
                    to={buildPath(dependency.target!)}
                    className="text-accent-strong hover:underline"
                  >
                    {dependency.target}
                    {dependency.fragment ? `#${dependency.fragment}` : ""}
                  </AppLink>
                </span>
              ))}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm">
            <AppLink
              to={buildPath(document.path)}
              className="text-accent-strong hover:underline"
            >
              Open document to comment
            </AppLink>
            <button
              type="button"
              className="text-left text-accent-strong hover:underline"
              onClick={() => void copyTextOrWarn(proposal)}
            >
              Copy change request
            </button>
          </div>
        </div>
      </details>
    );

    return (
      <article
        key={document.path}
        className="relative min-w-0 rounded-lg border border-default bg-surface-chrome px-2.5 py-1.5 shadow-sm"
        data-work-document={document.path}
      >
        <div className="flex min-w-0 items-start gap-1.5">
          <h4 className="min-w-0 flex-1 pr-5 text-[12px] font-semibold leading-[14px] text-primary">
            <AppLink
              to={buildPath(document.path)}
              aria-label={`${document.title} — ${document.path}`}
              title={`${document.title} — ${document.path}`}
              className="line-clamp-2 break-words text-accent-strong hover:underline"
            >
              {document.title}
            </AppLink>
          </h4>
        </div>
        <p
          className="mt-0 truncate font-mono text-[10px] leading-3 text-muted"
          title={document.path}
        >
          {document.path}
        </p>
        <div className="mt-0.5 flex min-w-0 items-center gap-1 overflow-hidden text-[10px] leading-3">
          {(() => {
            const cardRole =
              document.stage === null
                ? null
                : (index?.config.stages?.[document.stage] ?? null);
            return (
              <span
                className={`max-w-20 shrink-0 truncate rounded px-1 py-0.5 font-medium ${stageBadgeClass(cardRole)}`}
                title={stageTitle(document.stage, cardRole)}
              >
                {document.stage ?? "No stage"}
              </span>
            );
          })()}
          {document.questions.length > 0 && (
            <AppLink
              to={documentQuestionsUrl(document.path)}
              aria-label={`${document.questions.length} questions on Questions`}
              className="shrink-0 rounded bg-accent-wash px-1 py-0.5 text-accent-strong hover:underline"
            >
              {document.questions.length}Q
            </AppLink>
          )}
          {conflict && (
            <span
              className="shrink-0 rounded bg-amber-50 px-1 py-0.5 font-medium text-amber-700 dark:bg-amber-950/50 dark:text-amber-100"
              title="A ready/built stage has an open question"
            >
              Conflict
            </span>
          )}
          {document.next !== null && (
            <span
              className="min-w-0 truncate text-secondary"
              title={`Next: ${document.next}`}
            >
              {document.next}
            </span>
          )}
        </div>
        {disclosure}
      </article>
    );
  };

  const roadmapRow = (
    item: RoadmapMilestone["items"][number],
    position: number,
    indexForFacts: PlanningIndex,
  ) => {
    const { document } = item;
    const rowKey = `${item.target}:${item.fragment ?? ""}`;
    const role =
      document.stage === null
        ? null
        : indexForFacts.config.stages?.[document.stage];
    const dependencies = waitingDependsOn(indexForFacts, document).filter(
      (entry) =>
        entry.target !== null &&
        indexForFacts.documents.some(
          (candidate) => candidate.path === entry.target,
        ),
    );
    const secondaryCount = item.secondaryLinks?.length ?? 0;
    const hasDetails =
      document.next !== null ||
      document.planningActions === "none" ||
      secondaryCount > 0;
    const hint = [
      document.next !== null ? "Next step" : null,
      secondaryCount > 0
        ? `${secondaryCount} linked doc${secondaryCount === 1 ? "" : "s"}`
        : null,
      document.planningActions === "none" ? "Maintenance" : null,
    ]
      .filter((part): part is string => part !== null)
      .join(" · ");
    return (
      <li
        key={rowKey}
        data-roadmap-item={item.target}
        className={`flex min-w-0 items-start gap-2 py-1.5 text-xs ${
          role === "done" ? "text-secondary" : ""
        }`}
      >
        <span className="w-7 shrink-0 pt-0.5 text-right tabular-nums text-muted">
          {position}.
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <AppLink
              to={buildPath(document.path)}
              className="min-w-0 break-words font-semibold text-accent-strong hover:underline"
            >
              {document.title}
            </AppLink>
            {item.blockedCount > 0 && (
              <span className="rounded bg-amber-50 px-1 py-0.5 text-[10px] text-amber-700 dark:bg-amber-950/50 dark:text-amber-100">
                Blocked {item.blockedCount}
                {dependencies.length > 0 && " · waiting on "}
                {dependencies.map((dependency, depIndex) => (
                  <span
                    key={`${dependency.target}:${dependency.fragment ?? ""}`}
                  >
                    {depIndex > 0 && ", "}
                    <AppLink
                      to={buildPath(dependency.target!)}
                      className="break-all underline"
                    >
                      {dependency.target}
                    </AppLink>
                  </span>
                ))}
              </span>
            )}
            {item.openQuestions > 0 && (
              <AppLink
                to={documentQuestionsUrl(document.path)}
                className="rounded bg-accent-wash px-1 py-0.5 text-[10px] text-accent-strong hover:underline"
              >
                💬 {item.openQuestions} Q{item.openQuestions === 1 ? "" : "s"} →
              </AppLink>
            )}
            <p
              className="order-2 mt-0.5 basis-full break-all font-mono text-[10px] leading-3 text-muted"
              title={document.path}
            >
              {document.path}
            </p>
            {hasDetails && (
              <details
                className={
                  ui.openDetails.has(rowKey) ? "order-3 basis-full" : "order-1"
                }
                open={ui.openDetails.has(rowKey)}
                onToggle={(event) =>
                  setDetailsOpen(rowKey, event.currentTarget.open)
                }
              >
                <summary
                  aria-label={`${hint} — ${document.title} — ${document.path}`}
                  className="w-fit cursor-pointer text-muted hover:underline"
                >
                  {hint}
                </summary>
                {document.next !== null && (
                  <p className="mt-1 break-words">
                    <span className="font-medium">
                      Saved next step (frontmatter)
                    </span>
                    : {document.next}
                  </p>
                )}
                {document.planningActions === "none" && (
                  <p className="mt-1">
                    <span className="font-medium">Maintenance</span>:
                    planning-actions: none
                  </p>
                )}
                {secondaryCount > 0 && (
                  <div className="mt-1">
                    <p className="font-medium">Related documents</p>
                    <ul className="mt-0.5 space-y-0.5 text-secondary">
                      {item.secondaryLinks!.map((sec) => (
                        <li
                          key={`${sec.target}:${sec.fragment ?? ""}:${sec.line}`}
                          className="flex flex-wrap items-center gap-1.5"
                        >
                          <AppLink
                            to={buildPath(sec.target)}
                            className="min-w-0 max-w-full break-all text-accent-strong hover:underline"
                          >
                            {sec.document.title}
                            {sec.fragment !== null ? `#${sec.fragment}` : ""}
                          </AppLink>
                          <span className="break-all font-mono text-[10px] text-muted">
                            {sec.target}
                          </span>
                          {sec.document.stage !== null &&
                            (() => {
                              const secRole =
                                indexForFacts.config.stages?.[
                                  sec.document.stage
                                ] ?? null;
                              return (
                                <span
                                  className={`rounded px-1 py-0.5 text-[10px] font-medium ${stageBadgeClass(secRole)}`}
                                  title={stageTitle(
                                    sec.document.stage,
                                    secRole,
                                  )}
                                >
                                  {sec.document.stage}
                                </span>
                              );
                            })()}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </details>
            )}
          </div>
        </div>
        <div className="flex w-24 shrink-0 justify-end pt-0.5">
          <span
            className={`max-w-full truncate rounded px-1 py-0.5 text-[10px] font-medium ${stageBadgeClass(role)}`}
            title={stageTitle(document.stage, role)}
          >
            {document.stage ?? "No stage"}
          </span>
        </div>
      </li>
    );
  };

  const inlineRow = (item: PlanningInlineItem, roadmap: string) => {
    const isChecked = item.checked === true;
    const isTask = typeof item.checked === "boolean";
    const expandKey = `${roadmap}#L${item.line}`;
    const clamped =
      item.detail !== null ? clampRoadmapScope(item.detail) : null;
    const expanded = ui.expandedInline.has(expandKey);
    return (
      <li
        key={`inline:${item.line}`}
        data-roadmap-inline-item={item.line}
        className={`flex min-w-0 items-start gap-1.5 py-1.5 text-xs ${
          isChecked ? "text-muted" : ""
        }`}
      >
        {isChecked ? (
          <CheckSquare
            size={13}
            aria-label="Done task"
            className="mt-0.5 shrink-0 text-success"
          />
        ) : isTask ? (
          <Square
            size={13}
            aria-label="Open task"
            className="mt-0.5 shrink-0 text-muted"
          />
        ) : (
          <CircleDot
            size={12}
            aria-hidden="true"
            className="mt-0.5 shrink-0 text-muted"
          />
        )}
        <div className="min-w-0 flex-1">
          <span
            className={`break-words font-medium ${isChecked ? "line-through" : "text-primary"}`}
          >
            {item.title}
          </span>
          {item.detail !== null && (
            <p className="mt-0.5 break-words text-[11px] text-secondary">
              {clamped !== null && !expanded
                ? `${clamped} `
                : `${item.detail} `}
              {clamped !== null && (
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() =>
                    updateUi((current) => {
                      const next = new Set(current.expandedInline);
                      if (next.has(expandKey)) next.delete(expandKey);
                      else next.add(expandKey);
                      return { ...current, expandedInline: next };
                    })
                  }
                  className="font-medium text-accent-strong hover:underline"
                >
                  {expanded ? "Show less" : "Show more"}
                </button>
              )}
            </p>
          )}
          {item.detail !== null && clamped !== null && (
            <AppLink
              to={`${buildPath(roadmap)}#L${item.line}`}
              className="text-[11px] text-accent-strong hover:underline"
            >
              Open in roadmap source
            </AppLink>
          )}
        </div>
      </li>
    );
  };

  const roadmapView = (board: NonNullable<typeof roadmapBoard>) => {
    if (index === null) return null;
    const filtering = ui.filter.trim() !== "";
    const offRoadmap = board.notOnRoadmap.documents.filter((document) =>
      matchedPaths.has(document.path),
    );
    const offByStage = new Map<string, PlanningDocument[]>();
    for (const document of offRoadmap) {
      const key = document.stage ?? "";
      offByStage.set(key, [...(offByStage.get(key) ?? []), document]);
    }
    const itemMatchesFilter = (item: RoadmapMilestone["items"][number]) =>
      matchedPaths.has(item.target) ||
      (item.secondaryLinks ?? []).some((s) => matchedPaths.has(s.target));
    const isDoneItem = (item: RoadmapMilestone["items"][number]) =>
      isDoneRoadmapItem(index, item);
    const sectionKeys = sectionKeysOf(board.sections);
    return (
      <div className="space-y-2" data-testid="roadmap-view">
        {board.sections.map((section) => {
          if (section.kind === "excluded" && section.items.length === 0) {
            return null;
          }
          const matchingItems = section.items.filter(itemMatchesFilter);
          const matchingInline =
            section.inlineItems.filter(inlineMatchesFilter);
          if (
            filtering &&
            matchingItems.length === 0 &&
            matchingInline.length === 0
          ) {
            return null;
          }
          const hiddenDoneCount =
            !filtering && !ui.showDone
              ? matchingItems.filter(isDoneItem).length +
                matchingInline.filter((item) => item.checked === true).length
              : 0;
          const items =
            !filtering && !ui.showDone
              ? matchingItems.filter((item) => !isDoneItem(item))
              : matchingItems;
          const visibleInline =
            !filtering && !ui.showDone
              ? matchingInline.filter((item) => item.checked !== true)
              : matchingInline;
          const totalVisible = items.length + visibleInline.length;
          const heading = section.heading;
          const sectionKey = sectionKeys.get(section) ?? String(section.line);
          const defaultOpen = section.kind === "active" && totalVisible > 0;
          const collapsed = filtering
            ? false
            : sectionCollapsedBy(ui, sectionKey, defaultOpen);
          const scopeText = section.scope;
          const clampedScope =
            scopeText !== null ? clampRoadmapScope(scopeText) : null;
          const scopeExpanded = ui.expandedScopes.has(sectionKey);
          const visibleStageCounts = roadmapStageCounts(
            index,
            items.map((item) => item.document),
          );
          const hasSubheadings = items.some(
            (item) => (item.subheading ?? null) !== null,
          );
          const subGroups: {
            subheading: string | null;
            entries: {
              item: RoadmapMilestone["items"][number];
              position: number;
            }[];
          }[] = [];
          items.forEach((item, at) => {
            const sub = item.subheading ?? null;
            const last = subGroups[subGroups.length - 1];
            if (last !== undefined && last.subheading === sub) {
              last.entries.push({ item, position: at + 1 });
            } else {
              subGroups.push({
                subheading: sub,
                entries: [{ item, position: at + 1 }],
              });
            }
          });
          return (
            <section
              key={sectionKey}
              aria-label={`Milestone: ${heading ?? "Before the first heading"}`}
              className={`rounded-lg border p-2 ${
                section.kind === "active" && totalVisible > 0
                  ? "border-default bg-surface-subtle/60"
                  : "border-default/80 bg-surface-backdrop"
              }`}
            >
              <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
                <h2 className="min-w-0 break-words text-base font-bold text-primary">
                  {!filtering ? (
                    <button
                      type="button"
                      aria-expanded={!collapsed}
                      onClick={() =>
                        updateUi((current) => ({
                          ...current,
                          sectionOpen: withOpenChoice(
                            current.sectionOpen,
                            sectionKey,
                            sectionCollapsedBy(
                              current,
                              sectionKey,
                              defaultOpen,
                            ),
                          ),
                        }))
                      }
                      className="inline-flex max-w-full min-w-0 items-center gap-1 text-left hover:underline"
                    >
                      <span>{collapsed ? "▸" : "▾"}</span>
                      <span className="min-w-0 break-all">
                        {heading ?? "Before the first heading"}
                      </span>
                      <span className="font-normal tabular-nums text-xs text-muted">
                        ({totalVisible})
                      </span>
                    </button>
                  ) : (
                    (heading ?? "Before the first heading")
                  )}
                </h2>
                <div
                  data-roadmap-section-chips
                  className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 text-[11px] text-secondary"
                >
                  {visibleStageCounts.map((entry) => (
                    <span
                      key={entry.stage ?? ""}
                      className={`max-w-full break-words rounded px-1 py-0.5 font-medium tabular-nums ${stageBadgeClass(entry.role)}`}
                      title={stageTitle(entry.stage, entry.role)}
                    >
                      {stageCountLabel(entry)}
                    </span>
                  ))}
                  {hiddenDoneCount > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        updateUi((current) => ({ ...current, showDone: true }))
                      }
                      className="rounded border border-default bg-surface-chrome px-1 py-0.5 text-[10px] tabular-nums text-muted hover:border-blue-400 hover:text-body"
                      title="Show done-stage items in Overview"
                    >
                      {hiddenDoneCount} hidden
                    </button>
                  )}
                  {section.blockedItemCount > 0 && (
                    <span className="rounded bg-warning-wash px-1 py-0.5 font-medium tabular-nums text-warning ring-1 ring-inset ring-warning/20">
                      {section.blockedItemCount} blocked
                    </span>
                  )}
                  {heading === null && section.openQuestionCount > 0 && (
                    <span className="tabular-nums">
                      {section.openQuestionCount} open question
                      {section.openQuestionCount === 1 ? "" : "s"}
                    </span>
                  )}
                  {heading !== null && section.openQuestionCount > 0 && (
                    <AppLink
                      to={planningLink(quotedSectionFilter(heading), {
                        path: questionsPagePath,
                        roadmap: roadmaps.length >= 2 ? board.roadmap : null,
                      })}
                      className="font-medium tabular-nums text-accent-strong hover:underline"
                    >
                      Answer {section.openQuestionCount} question
                      {section.openQuestionCount === 1 ? "" : "s"} →
                    </AppLink>
                  )}
                </div>
              </div>
              {!collapsed && scopeText !== null && (
                <p className="mt-0.5 text-xs text-secondary">
                  {clampedScope !== null && !scopeExpanded
                    ? `${clampedScope} `
                    : `${scopeText} `}
                  {clampedScope !== null && (
                    <button
                      type="button"
                      onClick={() =>
                        updateUi((current) => {
                          const next = new Set(current.expandedScopes);
                          if (next.has(sectionKey)) next.delete(sectionKey);
                          else next.add(sectionKey);
                          return { ...current, expandedScopes: next };
                        })
                      }
                      className="font-medium text-accent-strong hover:underline"
                    >
                      {scopeExpanded ? "Show less" : "Show more"}
                    </button>
                  )}
                </p>
              )}
              {!collapsed &&
                (totalVisible === 0 ? (
                  <p className="mt-1 text-xs text-muted">
                    {hiddenDoneCount > 0
                      ? `${hiddenDoneCount} done item${hiddenDoneCount === 1 ? "" : "s"} hidden`
                      : "0 linked documents"}
                  </p>
                ) : (
                  <>
                    {items.length > 0 &&
                      (hasSubheadings ? (
                        <div className="mt-1 space-y-2">
                          {subGroups.map((group, groupIndex) => (
                            <div
                              key={`${group.subheading ?? "top"}:${groupIndex}`}
                            >
                              {group.subheading !== null && (
                                <h3 className="mt-2 mb-1 text-xs font-semibold text-secondary">
                                  {group.subheading}
                                </h3>
                              )}
                              <ol className="divide-y divide-subtle">
                                {group.entries.map(({ item, position }) =>
                                  roadmapRow(item, position, index),
                                )}
                              </ol>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <ol className="mt-1 divide-y divide-subtle">
                          {items.map((item, at) =>
                            roadmapRow(item, at + 1, index),
                          )}
                        </ol>
                      ))}
                    {visibleInline.length > 0 && (
                      <ul className="mt-1 divide-y divide-subtle">
                        {visibleInline.map((item) =>
                          inlineRow(item, board.roadmap),
                        )}
                      </ul>
                    )}
                  </>
                ))}
            </section>
          );
        })}
        <section className="rounded-lg border border-default bg-surface-chrome">
          <button
            type="button"
            aria-expanded={ui.offRoadmapOpen}
            onClick={() =>
              updateUi((current) => ({
                ...current,
                offRoadmapOpen: !current.offRoadmapOpen,
              }))
            }
            className="flex w-full items-center gap-1 px-3 py-2 text-left text-sm font-semibold"
          >
            {ui.offRoadmapOpen ? "▾" : "▸"} Not on roadmap (
            {board.notOnRoadmap.documents.length} doc
            {board.notOnRoadmap.documents.length === 1 ? "" : "s"}
            {board.notOnRoadmap.stageCounts.length > 0 && " — "}
            {board.notOnRoadmap.stageCounts.map(stageCountLabel).join(" · ")})
          </button>
          {ui.offRoadmapOpen && (
            <div className="space-y-1 border-t border-default p-2">
              <button
                type="button"
                className="text-xs text-accent-strong hover:underline"
                onClick={() =>
                  updateUi((current) => ({ ...current, view: "stage" }))
                }
              >
                Switch to By stage
              </button>
              {board.notOnRoadmap.stageCounts.map((entry) => {
                const key = entry.stage ?? "";
                const documents = offByStage.get(key) ?? [];
                const open = ui.offRoadmapStages.has(key);
                return (
                  <div key={key}>
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() =>
                        updateUi((current) => {
                          const next = new Set(current.offRoadmapStages);
                          if (next.has(key)) next.delete(key);
                          else next.add(key);
                          return { ...current, offRoadmapStages: next };
                        })
                      }
                      className="text-xs font-medium"
                    >
                      {open ? "▾" : "▸"} {entry.stage ?? "Missing stage"} (
                      {documents.length}
                      {filtering ? ` of ${entry.count}` : ""})
                    </button>
                    {open && (
                      <div className="mt-1 grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
                        {documents.map((document) =>
                          renderCard(document, index),
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    );
  };

  const history =
    historyState?.key === historyKey ? historyState.history : null;
  const historyEvents = history?.events ?? [];
  const shownEvents = ui.showMoreEvents
    ? historyEvents
    : historyEvents.slice(0, INITIAL_EVENTS);
  const currentDocuments = new Set(
    index?.documents.map((document) => document.path) ?? [],
  );
  const eventLink = (event: WorkTransition) =>
    currentDocuments.has(event.path)
      ? buildPath(event.path)
      : historyPath(event.path);

  let unavailableMessage: string | null = null;
  if (!reposLoaded) unavailableMessage = "Loading repositories…";
  else if (isMultiRepo && routeNamesRepo === null)
    unavailableMessage = "Choose a repository to see its Work overview.";
  else if (isMultiRepo && !repoExists)
    unavailableMessage = `Repository “${routeNamesRepo}” is not available; no other repository's index is shown.`;

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface-backdrop text-primary">
      <PlanningViewsHeader
        activeView="overview"
        isMultiRepo={isMultiRepo}
        repoName={routeNamesRepo ?? ""}
        showSidebar={showSidebar}
        shell={shell}
        title="Work overview"
        headerRef={headerRef}
        testId="work-header"
      />
      <div
        ref={contentRef}
        tabIndex={-1}
        data-content-scroll
        className="min-h-0 flex-1 overflow-y-auto bg-surface-backdrop text-primary focus:outline-none"
      >
        <main className="mx-auto max-w-[90rem] px-4 py-2 sm:px-6 lg:px-8">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            {index !== null && (
              <div className="min-w-0 max-w-full">
                <p
                  data-testid="work-counts"
                  className="break-words text-xs text-secondary"
                >
                  {roadmapBulletMatches > 0 ? (
                    <>
                      {matchedCount + roadmapBulletMatches} matching (
                      {matchedCount}{" "}
                      {matchedCount === 1 ? "document" : "documents"},{" "}
                      {roadmapBulletMatches}{" "}
                      {roadmapBulletMatches === 1
                        ? "roadmap bullet"
                        : "roadmap bullets"}
                      ) · {index.documents.length} documents
                    </>
                  ) : (
                    <>
                      {matchedCount} matching · {index.documents.length}{" "}
                      documents
                    </>
                  )}
                </p>
                {ui.filter.trim() !== "" && (
                  <p role="status" className="text-[11px] text-muted">
                    {inRoadmapView
                      ? "Filter also searches hidden rows (done items and checked bullets)."
                      : "Filter also searches hidden rows (collapsed stages and terminal/reference)."}
                  </p>
                )}
              </div>
            )}
            {index !== null && (
              <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 text-xs">
                <div
                  role="group"
                  aria-label="Overview view"
                  className="inline-flex overflow-hidden rounded-md border border-strong"
                >
                  {(
                    [
                      ["roadmap", "By roadmap"],
                      ["stage", "By stage"],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={view === mode}
                      disabled={mode === "roadmap" && roadmapBoard === null}
                      onClick={() =>
                        updateUi((current) => ({ ...current, view: mode }))
                      }
                      className={
                        view === mode
                          ? "bg-accent-solid px-2 py-1.5 font-medium text-on-accent disabled:opacity-50"
                          : "bg-surface-chrome px-2 py-1.5 font-medium text-body disabled:opacity-50"
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {roadmapBoard === null && (
                  <span className="text-muted">
                    No roadmap with linked sections is available.
                  </span>
                )}
                {roadmaps.length >= 2 && chosenRoadmap !== null && (
                  <label className="flex min-w-0 max-w-full items-center gap-1">
                    <select
                      value={chosenRoadmap}
                      onChange={(event) =>
                        updateUi((current) => ({
                          ...current,
                          roadmap: event.target.value,
                        }))
                      }
                      className="max-w-full min-w-0 rounded-md border border-strong bg-surface-chrome px-1 py-1"
                    >
                      {roadmaps.map((roadmap) => (
                        <option key={roadmap.path} value={roadmap.path}>
                          {roadmap.path}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {(() => {
                  const filtering = ui.filter.trim() !== "";
                  if (
                    view === "roadmap" &&
                    roadmapBoard !== null &&
                    !filtering
                  ) {
                    const visibleSections = roadmapBoard.sections.filter(
                      (s) => !(s.kind === "excluded" && s.items.length === 0),
                    );
                    const sectionKeys = sectionKeysOf(roadmapBoard.sections);
                    const isDone = (
                      item: RoadmapMilestone["items"][number],
                    ): boolean =>
                      index !== null && isDoneRoadmapItem(index, item);
                    const doneTotal = visibleSections.reduce(
                      (sum, s) =>
                        sum +
                        s.items.filter(isDone).length +
                        s.inlineItems.filter((item) => item.checked === true)
                          .length,
                      0,
                    );
                    if (visibleSections.length === 0) return null;
                    const allExpanded = visibleSections.every((s) => {
                      const key = sectionKeys.get(s) ?? String(s.line);
                      const visibleCount = ui.showDone
                        ? s.items.length + s.inlineItems.length
                        : s.items.filter((item) => !isDone(item)).length +
                          s.inlineItems.filter((item) => item.checked !== true)
                            .length;
                      const def = s.kind === "active" && visibleCount > 0;
                      return !sectionCollapsedBy(ui, key, def);
                    });
                    return (
                      <>
                        {doneTotal > 0 && (
                          <button
                            type="button"
                            aria-pressed={ui.showDone}
                            onClick={() =>
                              updateUi((current) => ({
                                ...current,
                                showDone: !current.showDone,
                              }))
                            }
                            className={`rounded-md border px-2 py-1.5 font-medium tabular-nums ${
                              ui.showDone
                                ? "border-accent-strong bg-accent-wash text-accent-strong"
                                : "border-strong bg-surface-chrome text-body hover:border-blue-400"
                            }`}
                          >
                            {ui.showDone
                              ? `Hide done (${doneTotal})`
                              : `Show done (${doneTotal})`}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            updateUi((current) => {
                              let sectionOpen = current.sectionOpen;
                              for (const s of visibleSections) {
                                sectionOpen = withOpenChoice(
                                  sectionOpen,
                                  sectionKeys.get(s) ?? String(s.line),
                                  !allExpanded,
                                );
                              }
                              return { ...current, sectionOpen };
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-strong bg-surface-chrome px-2 py-1.5 font-medium text-body hover:border-blue-400"
                        >
                          {allExpanded ? (
                            <ChevronsDownUp size={14} aria-hidden="true" />
                          ) : (
                            <ChevronsUpDown size={14} aria-hidden="true" />
                          )}
                          <span>
                            {allExpanded
                              ? "Collapse sections"
                              : "Expand sections"}
                          </span>
                        </button>
                      </>
                    );
                  }
                  if (view === "stage") {
                    const activeStages = stageGroups.filter((g) => !g.terminal);
                    if (activeStages.length === 0) return null;
                    const allExpanded = activeStages.every(
                      (g) => !isCollapsed(g.key),
                    );
                    return (
                      <button
                        type="button"
                        onClick={() =>
                          updateUi((current) => {
                            let stageOpen = current.stageOpen;
                            for (const g of activeStages) {
                              stageOpen = withOpenChoice(
                                stageOpen,
                                g.key,
                                !allExpanded,
                              );
                            }
                            return { ...current, stageOpen };
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-strong bg-surface-chrome px-2 py-1.5 font-medium text-body hover:border-blue-400"
                      >
                        {allExpanded ? (
                          <ChevronsDownUp size={14} aria-hidden="true" />
                        ) : (
                          <ChevronsUpDown size={14} aria-hidden="true" />
                        )}
                        <span>
                          {allExpanded ? "Collapse all" : "Expand all"}
                        </span>
                      </button>
                    );
                  }
                  return null;
                })()}
              </div>
            )}
            <label className="flex min-w-0 max-w-full items-center gap-2 text-xs font-medium">
              <span>Filter Overview</span>
              <input
                ref={filterRef}
                value={ui.filter}
                onChange={(event) =>
                  updateUi((current) => ({
                    ...current,
                    filter: event.target.value,
                  }))
                }
                className="w-48 min-w-0 max-w-full rounded-md border border-strong bg-surface-chrome px-2 py-1.5 font-normal"
                type="search"
              />
            </label>
          </div>
          {unavailableMessage !== null && (
            <section
              className="rounded-xl border border-default bg-surface-chrome p-6"
              role="status"
            >
              <h2 className="font-semibold">{unavailableMessage}</h2>
              {isMultiRepo && routeNamesRepo === null && reposLoaded && (
                <ul className="mt-3 space-y-2">
                  {repos.map((repo) => (
                    <li key={repo.name}>
                      <AppLink
                        className="text-accent-strong hover:underline"
                        to={workPath(true, repo.name)}
                      >
                        {repo.name}
                      </AppLink>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          {unavailableMessage === null && load.status !== "ready" && (
            <section
              className="rounded-xl border border-default bg-surface-chrome p-6"
              role={load.status === "error" ? "alert" : "status"}
            >
              {load.status === "error" ? (
                <>
                  <h2 className="font-semibold">Planning index unavailable</h2>
                  <p className="mt-2 text-sm text-secondary">{load.message}</p>
                  {!isStaticMode() && (
                    <button
                      type="button"
                      onClick={() => rescan(repoKey ?? "")}
                      className="mt-3 rounded-lg border px-3 py-2 text-sm"
                    >
                      Retry index
                    </button>
                  )}
                </>
              ) : (
                <p>Loading the current planning index…</p>
              )}
            </section>
          )}
          {unavailableMessage === null &&
            load.status === "ready" &&
            index === null && (
              <section
                className="rounded-xl border border-default bg-surface-chrome p-6"
                role="status"
              >
                Applying the first complete planning index…
              </section>
            )}
          {unavailableMessage === null && index !== null && board !== null && (
            <>
              {view === "stage" && (
                <nav
                  aria-label="Stage count and jump summary"
                  className="mb-2 flex flex-wrap gap-1.5 text-[11px]"
                >
                  {stageGroups.map((group) => {
                    const count = filteredDocuments(group.documents).length;
                    const text = `${group.label} ${count}${ui.filter.trim() ? `/${group.documents.length}` : ""}`;
                    return group.terminal ? (
                      <button
                        key={group.key}
                        type="button"
                        onClick={() => {
                          updateUi((current) => ({
                            ...current,
                            terminalOpen: true,
                          }));
                          requestAnimationFrame(() =>
                            document.getElementById(group.id)?.scrollIntoView({
                              block: "start",
                            }),
                          );
                        }}
                        className="rounded border border-strong bg-surface-chrome px-1.5 py-1 text-body hover:border-blue-400"
                      >
                        {text}
                      </button>
                    ) : (
                      <a
                        key={group.key}
                        href={`#${group.id}`}
                        aria-label={`Jump to ${group.label}: ${count} matching of ${group.documents.length} applied documents`}
                        className="rounded border border-strong bg-surface-chrome px-1.5 py-1 text-body hover:border-blue-400"
                      >
                        {text}
                      </a>
                    );
                  })}
                  {stageGroups.some(
                    (group) => !group.terminal && isCollapsed(group.key),
                  ) && (
                    <button
                      type="button"
                      onClick={() =>
                        updateUi((current) => {
                          let stageOpen = current.stageOpen;
                          for (const group of stageGroups) {
                            if (!group.terminal)
                              stageOpen = withOpenChoice(
                                stageOpen,
                                group.key,
                                true,
                              );
                          }
                          return { ...current, stageOpen };
                        })
                      }
                      className="rounded border border-strong bg-surface-chrome px-1.5 py-1 text-body hover:border-blue-400"
                    >
                      Expand all active stages
                    </button>
                  )}
                </nav>
              )}
              {(index.refused ||
                index.skipped.length > 0 ||
                index.unreadable.length > 0) && (
                <section
                  className="mb-5 rounded-xl border border-warning bg-warning-wash p-4 text-sm"
                  aria-label="Planning index coverage"
                >
                  <h3 className="font-semibold">
                    Planning index coverage is incomplete
                  </h3>
                  {index.refused && (
                    <p>
                      The index refused this repository’s candidate count; no
                      smaller board is substituted.
                    </p>
                  )}
                  {index.skipped.length > 0 && (
                    <p>
                      {index.skipped.length} candidate file(s) were skipped by
                      the index.
                    </p>
                  )}
                  {index.unreadable.length > 0 && (
                    <p>
                      {index.unreadable.length} candidate file(s) were
                      unreadable.
                    </p>
                  )}
                </section>
              )}
              {index.documents.length === 0 && (
                <p className="mb-5 rounded-xl bg-surface-chrome p-5 text-sm">
                  No planning documents are currently indexed. This is a
                  statement about this index only; see coverage above for
                  omissions.
                </p>
              )}
              {view === "roadmap" &&
                roadmapBoard !== null &&
                roadmapView(roadmapBoard)}
              {view === "stage" && (
                <div className="space-y-1">
                  {stageGroups.map((group) => {
                    const filtered = filteredDocuments(group.documents);
                    if (group.terminal) {
                      return (
                        <section
                          key={group.key}
                          id={group.id}
                          aria-label="Terminal/reference stage group"
                          className="scroll-mt-2 rounded-lg border border-default bg-surface-chrome"
                        >
                          <button
                            type="button"
                            aria-expanded={ui.terminalOpen}
                            onClick={() =>
                              updateUi((current) => ({
                                ...current,
                                terminalOpen: !current.terminalOpen,
                              }))
                            }
                            className="flex w-full items-center justify-between px-3 py-2 text-left text-sm font-semibold"
                          >
                            Terminal/reference
                            <span className="text-xs font-normal text-muted">
                              {filtered.length} matching ·{" "}
                              {group.documents.length} applied ·{" "}
                              {ui.terminalOpen ? "Hide" : "Show"}
                            </span>
                          </button>
                          {ui.terminalOpen && (
                            <div className="border-t border-default p-2">
                              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
                                {filtered.map((document) =>
                                  renderCard(document, index),
                                )}
                              </div>
                            </div>
                          )}
                        </section>
                      );
                    }
                    const collapsed = isCollapsed(group.key);
                    return (
                      <section
                        key={group.key}
                        id={group.id}
                        aria-label={`${group.role}: ${group.label}`}
                        className="scroll-mt-2"
                      >
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1">
                            <button
                              type="button"
                              aria-label={`${collapsed ? "Expand" : "Collapse"} ${group.label} stage`}
                              aria-expanded={!collapsed}
                              aria-controls={`${group.id}-tiles`}
                              onClick={() =>
                                updateUi((current) => ({
                                  ...current,
                                  stageOpen: withOpenChoice(
                                    current.stageOpen,
                                    group.key,
                                    stageCollapsedBy(
                                      current,
                                      group.key,
                                      summaryFirst,
                                    ),
                                  ),
                                }))
                              }
                              className="shrink-0 rounded p-0.5 text-secondary hover:bg-surface-strong focus-visible:outline-2 focus-visible:outline-focus"
                            >
                              {collapsed ? (
                                <ChevronRight size={16} aria-hidden="true" />
                              ) : (
                                <ChevronDown size={16} aria-hidden="true" />
                              )}
                            </button>
                            <h2 className="min-w-0 break-words text-sm font-semibold">
                              {group.label}
                            </h2>
                          </div>
                          <span className="shrink-0 text-[10px] text-muted">
                            {group.role} · {filtered.length}
                            {ui.filter.trim()
                              ? ` of ${group.documents.length}`
                              : ""}
                          </span>
                        </div>
                        <div
                          id={`${group.id}-tiles`}
                          hidden={collapsed}
                          className={
                            collapsed
                              ? undefined
                              : "grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5"
                          }
                        >
                          {!collapsed &&
                            filtered.map((document) =>
                              renderCard(document, index),
                            )}
                        </div>
                      </section>
                    );
                  })}
                </div>
              )}
              {ui.filter.trim() !== "" &&
                (inRoadmapView
                  ? matchedCount + roadmapBulletMatches === 0
                  : matchedCount === 0) && (
                  <p
                    className="mt-3 rounded-lg border border-default bg-surface-chrome p-3 text-sm"
                    role="status"
                  >
                    {inRoadmapView
                      ? `No documents or roadmap bullets match “${ui.filter}”.`
                      : `No documents match “${ui.filter}”.`}{" "}
                    <button
                      type="button"
                      className="text-accent-strong underline"
                      onClick={() =>
                        updateUi((current) => ({ ...current, filter: "" }))
                      }
                    >
                      Clear filter
                    </button>
                  </p>
                )}
              <section
                className="mt-10 border-t border-default pt-6"
                aria-labelledby="work-history-heading"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2
                    id="work-history-heading"
                    className="text-xl font-semibold"
                  >
                    Recent stage transitions
                  </h2>
                  <span className="text-xs text-muted">
                    Rolling 168-hour window · evidence dates, not implementation
                    dates
                  </span>
                </div>
                {history === null ? (
                  <p className="mt-3 text-sm text-muted" role="status">
                    Loading bounded transition evidence…
                  </p>
                ) : (
                  <>
                    {history.status !== "complete" && (
                      <div className="mt-3 text-xs text-secondary">
                        <p className="flex items-center gap-1.5" role="status">
                          <AlertCircle size={14} className="shrink-0" />
                          {history.status === "partial"
                            ? "Recent Git evidence is limited"
                            : "Recent Git evidence is unavailable"}
                        </p>
                        <details
                          className="mt-1"
                          open={ui.openDetails.has(COVERAGE_DETAILS)}
                          onToggle={(event) =>
                            setDetailsOpen(
                              COVERAGE_DETAILS,
                              event.currentTarget.open,
                            )
                          }
                        >
                          <summary className="w-fit cursor-pointer hover:underline">
                            Coverage details
                          </summary>
                          <div className="mt-1 space-y-1">
                            <p>
                              {history.reason ??
                                (history.status === "partial"
                                  ? "Local Git evidence is partial."
                                  : "Local Git evidence is unavailable.")}
                            </p>
                            <p>
                              This limits automatic transition evidence only;
                              saved stage counts are unaffected.
                            </p>
                            <p>
                              Metadata evidence, if present, is still shown
                              separately.
                            </p>
                          </div>
                        </details>
                      </div>
                    )}
                    {historyEvents.length === 0 && (
                      <p className="mt-3 text-sm text-secondary">
                        {history.status === "complete"
                          ? "No recent stage transitions were found in the inspected window."
                          : "No transitions can be confirmed from the available evidence."}
                      </p>
                    )}
                    {shownEvents.length > 0 && (
                      <ol className="mt-3 space-y-2">
                        {shownEvents.map((event) => (
                          <li
                            key={event.key}
                            className="rounded-lg border border-default bg-surface-chrome p-3 text-sm"
                          >
                            <AppLink
                              to={eventLink(event)}
                              className="font-medium text-accent-strong hover:underline"
                            >
                              {event.path}
                            </AppLink>
                            <p className="mt-1">
                              {event.source === "document-metadata"
                                ? `Document metadata evidence: stage entered ${event.to}`
                                : `${event.from} → ${event.to}${event.conflict ? " · conflicts with current document metadata" : ""}`}
                            </p>
                            <p className="mt-1 text-xs text-muted">
                              {event.source === "document-metadata"
                                ? "Document metadata evidence"
                                : `Git commit evidence${event.commit ? ` · ${event.commit.slice(0, 8)}` : ""}`}{" "}
                              ·{" "}
                              <time dateTime={event.evidenceAt}>
                                {evidenceDate(event.evidenceAt)}
                              </time>
                            </p>
                            {event.source === "git" && (
                              <AppLink
                                to={historyPath(event.path)}
                                className="mt-1 inline-block text-xs text-accent-strong hover:underline"
                              >
                                View file history
                              </AppLink>
                            )}
                          </li>
                        ))}
                      </ol>
                    )}
                    {!ui.showMoreEvents &&
                      historyEvents.length > INITIAL_EVENTS && (
                        <button
                          type="button"
                          onClick={() =>
                            updateUi((current) => ({
                              ...current,
                              showMoreEvents: true,
                            }))
                          }
                          className="mt-3 rounded-lg border border-strong px-3 py-2 text-sm text-accent-strong"
                        >
                          Show more ({historyEvents.length - INITIAL_EVENTS}{" "}
                          remaining)
                        </button>
                      )}
                  </>
                )}
              </section>
            </>
          )}
          {isStaticMode() && (
            <p className="sr-only">
              Transition history is unavailable in a static export.
            </p>
          )}
        </main>
      </div>
    </div>
  );
};

import type { ReactNode, RefCallback } from "react";
import { ChevronRight } from "lucide-react";
import { AppLink } from "./AppLink";
import { CollapsedFolders } from "./CollapsedFolders";
import { OpenSidebarButton } from "./AppShell";
import type { ShellControls } from "../hooks/useShellPage";
import { planningPath } from "../lib/planningRoute";
import { workPath } from "../lib/workRoute";

type PlanningView = "overview" | "questions";

interface PlanningViewsHeaderProps {
  activeView: PlanningView;
  isMultiRepo: boolean;
  repoName: string;
  showSidebar: boolean;
  shell: ShellControls;
  title: string;
  headerRef?: RefCallback<HTMLElement>;
  testId?: string;
  pending?: boolean;
  leadingControls?: ReactNode;
  tools?: ReactNode;
}

const viewLinks: { id: PlanningView; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "questions", label: "Questions" },
];

export function PlanningViewsHeader({
  activeView,
  isMultiRepo,
  repoName,
  showSidebar,
  shell,
  title,
  headerRef,
  testId,
  pending = false,
  leadingControls,
  tools,
}: PlanningViewsHeaderProps) {
  const crumb = isMultiRepo
    ? repoName === ""
      ? { label: "Projects", href: "/" }
      : { label: repoName, href: `/${encodeURIComponent(repoName)}` }
    : { label: "root", href: "/" };

  return (
    <header
      ref={headerRef}
      data-testid={testId}
      className="viewer-header relative z-10 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-default bg-surface-chrome px-3 md:px-6"
    >
      <div className="hdr-lead flex min-w-0 items-center gap-2">
        {showSidebar && <OpenSidebarButton shell={shell} />}
        {leadingControls}
        {isMultiRepo && (
          <nav
            aria-label="Repository breadcrumb"
            aria-hidden={pending || undefined}
            className={`hdr-crumbs flex min-w-0 items-center gap-1 overflow-hidden text-sm ${pending ? "invisible" : ""}`}
          >
            <AppLink
              to={crumb.href}
              className="hdr-repo max-w-28 truncate font-medium text-muted no-underline transition-colors hover:text-accent"
              title={crumb.label}
            >
              {crumb.label}
            </AppLink>
            <ChevronRight
              size={14}
              aria-hidden="true"
              className="hdr-repo-separator shrink-0 text-muted"
            />
            <span className="hdr-dirs-collapsed hdr-no-dirs flex shrink-0 items-center gap-1">
              <CollapsedFolders
                root={crumb}
                dirs={[]}
                hrefFor={() => crumb.href}
              />
            </span>
          </nav>
        )}
        <h1 className="sr-only">{title}</h1>
        <nav
          aria-label="Planning views"
          aria-hidden={pending || undefined}
          className={`flex shrink-0 items-center gap-1 rounded-lg bg-surface-subtle p-1 text-xs ${pending ? "invisible" : ""}`}
        >
          {viewLinks.map(({ id, label }) => {
            const active = activeView === id;
            return (
              <AppLink
                key={id}
                to={
                  id === "overview"
                    ? workPath(isMultiRepo, repoName || null)
                    : planningPath(isMultiRepo, repoName || null)
                }
                aria-current={active ? "page" : undefined}
                className={`rounded-md px-2 py-1.5 font-medium no-underline transition-colors ${
                  active
                    ? "bg-surface-chrome text-primary shadow-sm"
                    : "text-secondary hover:text-accent-strong"
                }`}
              >
                {label}
              </AppLink>
            );
          })}
        </nav>
      </div>
      <div
        aria-hidden={pending || undefined}
        className={`hdr-tools flex shrink-0 items-center gap-2 ${pending ? "invisible" : ""}`}
      >
        {tools}
      </div>
    </header>
  );
}

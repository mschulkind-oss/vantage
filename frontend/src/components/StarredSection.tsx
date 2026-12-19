import React from "react";
import { Star, Folder, File, Pin } from "lucide-react";
import { useStarredStore } from "../stores/useStarredStore";
import { useRepoStore } from "../stores/useRepoStore";
import { isStaticMode } from "../lib/staticMode";
import { AppLink } from "./AppLink";
import { cn } from "../lib/utils";
import { starredHref } from "../lib/starredLinks";

/**
 * The "Starred" list at the top of the sidebar.
 *
 * It has no height cap and no scroller of its own, and that is deliberate: the
 * sidebar already nests one fixed-height scroll area (Recent) inside a
 * scrolling column, and a third makes the layout unusable on a short window.
 * This section flows with the file tree in the container it is rendered into.
 * The server caps the list, so it cannot grow without bound.
 *
 * Entries are never checked against the filesystem. A bookmark whose target is
 * gone stays listed and looks ordinary; opening it lands in the viewer's error
 * notice, which is where it offers to remove it. Checking here would mean one
 * stat per bookmark and a list that flickers during a git checkout.
 *
 * A row the reader did not star — promoted by the repository's `.vantage.toml` or
 * by their own config — is marked with a pin and says where it came from in its
 * tooltip. It is deliberately quiet: the section is a list of documents to open,
 * and which file named them matters only when the reader wonders why a row is
 * there and cannot remove it. Promoted rows are NOT sorted into a block of their
 * own, because the sidebar groups by repository and splitting them would put one
 * project's documents in two places.
 */
export const StarredSection: React.FC = () => {
  const entries = useStarredStore((s) => s.entries);
  const currentPath = useRepoStore((s) => s.currentPath);
  const currentRepo = useRepoStore((s) => s.currentRepo);

  if (isStaticMode() || entries.length === 0) return null;

  return (
    <div className="mb-2 pb-2 border-b border-subtle">
      <div className="px-2 py-1.5 text-xs font-semibold text-muted uppercase tracking-wider flex items-center space-x-1.5">
        <Star size={12} />
        <span>Starred</span>
      </div>
      {entries.map((entry) => {
        const parts = entry.path.split("/");
        const name = parts.pop() || entry.path;
        const parentDir = parts.join("/");
        const isActive =
          currentPath === entry.path && (currentRepo ?? "") === entry.repo;
        const Icon = entry.is_dir ? Folder : File;
        const promoted = entry.source !== "user";
        const promotedBy =
          entry.source === "repo"
            ? "Promoted by this project's .vantage.toml"
            : "Promoted by your Vantage config";

        return (
          <AppLink
            key={`${entry.repo}/${entry.path}`}
            to={starredHref(entry)}
            title={promoted ? `${entry.path} — ${promotedBy}` : entry.path}
            className={cn(
              "w-full flex items-start py-1.5 px-2 text-left rounded-md text-xs transition-all duration-150 no-underline",
              "hover:bg-surface-hover",
              isActive && "bg-accent-wash text-accent-strong",
            )}
          >
            <Icon size={13} className="mr-1.5 mt-0.5 shrink-0 text-muted" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-body font-medium">{name}</div>
              {parentDir && (
                <div className="truncate text-muted">{parentDir}/</div>
              )}
            </div>
            {promoted && (
              <Pin
                size={11}
                aria-label={promotedBy}
                data-testid="starred-promoted"
                className="ml-1 mt-0.5 shrink-0 text-muted"
              />
            )}
          </AppLink>
        );
      })}
    </div>
  );
};

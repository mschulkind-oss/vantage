export const WORK_ROUTE = "/.vantage/work";

export function workPath(isMultiRepo: boolean, repo: string | null): string {
  return isMultiRepo && repo
    ? `${WORK_ROUTE}/${encodeURIComponent(repo)}`
    : WORK_ROUTE;
}

const WORK_ROUTE_RE = new RegExp(
  `^${WORK_ROUTE.replace(/\./g, "\\.")}/([^/]+)(?:/|$)`,
);

export function workRepoFromPath(path: string): string | null {
  const match = WORK_ROUTE_RE.exec(path);
  if (match === null) return null;
  try {
    return decodeURIComponent(match[1] ?? "");
  } catch {
    return "";
  }
}

export function isWorkRouteHref(href: string): boolean {
  const path = href.split(/[?#]/, 1)[0] ?? "";
  return path === WORK_ROUTE || path.startsWith(`${WORK_ROUTE}/`);
}

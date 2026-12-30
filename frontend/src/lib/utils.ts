import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Parses a date value and returns `null` if missing or invalid so callers can
 * guard `date-fns` `format()` against `RangeError: Invalid time value`.
 */
export function parseValidDate(
  value: Date | string | null | undefined,
): Date | null {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Percent-encodes each `/` segment of a repo-relative path. */
export function encodePathSegments(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

/** Builds a viewer URL path with encoded repo and file path segments. */
export function buildRepoPath(
  isMultiRepo: boolean,
  currentRepo: string | null | undefined,
  filePath: string,
): string {
  const encodedPath = encodePathSegments(filePath);
  if (isMultiRepo && currentRepo) {
    const encodedRepo = encodeURIComponent(currentRepo);
    return encodedPath ? `/${encodedRepo}/${encodedPath}` : `/${encodedRepo}`;
  }
  return `/${encodedPath}`;
}

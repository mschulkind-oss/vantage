import { EXIT_OK } from "../exit.js";
import type { Io } from "../io.js";

export type InitFormat = "agents-md" | "skill";

export interface InitOptions {
  format: InitFormat;
}

const POINTER_BODY = [
  "When writing or editing Markdown documents viewed in Vantage:",
  "",
  "- Before writing, run `uvx vantage-check style-guide` for the conventions.",
  "- Before delivering, run `uvx vantage-check <file>` and fix what it reports.",
  "- If `uvx` or `vantage-check` is unavailable or exits `2`, carry on and leave `.vantage.toml` untouched.",
].join("\n");

/**
 * Pure template builder (`"agents-md" | "skill"` -> snippet text).
 *
 * Emits a thin pointer (P5): never embeds `STYLE_GUIDE`, and carries the R4
 * fallback so an unavailable binary or exit 2 never blocks delivery.
 */
export function buildInitTemplate(format: InitFormat): string {
  if (format === "agents-md") {
    return `## Vantage Markdown\n\n${POINTER_BODY}\n`;
  }

  return [
    "---",
    "name: vantage-markdown",
    "description: Write and check Markdown documents viewed in Vantage.",
    "---",
    "",
    "# Vantage Markdown",
    "",
    POINTER_BODY,
    "",
  ].join("\n");
}

/**
 * Print the requested pointer snippet to stdout and exit 0.
 *
 * Reads nothing from disk, writes nothing to disk, and requires no network or
 * running server.
 */
export function initCommand(options: InitOptions, io: Io): number {
  io.out(buildInitTemplate(options.format));
  return EXIT_OK;
}

import { randomBytes } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { EXIT_ENVIRONMENT, EXIT_OK, EXIT_USAGE } from "../exit.js";
import type { Io } from "../io.js";

export type InitFormat = "agents-md" | "skill";

export interface InitOptions {
  format: InitFormat;
  write?: boolean;
}

export interface InitFsOps {
  renameSync?: (oldPath: string, newPath: string) => void;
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

const SKILL_TARGET_PATH = ".agents/skills/vantage-markdown/SKILL.md";

function targetRelativePath(format: InitFormat): string {
  return format === "agents-md" ? "AGENTS.md" : SKILL_TARGET_PATH;
}

function hasVantageStanza(existing: string, format: InitFormat): boolean {
  if (existing.includes(POINTER_BODY)) return true;
  return format === "agents-md"
    ? /^## Vantage Markdown\b/m.test(existing)
    : /^# Vantage Markdown\b/m.test(existing);
}

function codeOf(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | undefined)?.code;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Print the requested pointer snippet to stdout and exit 0, or with `--write`
 * write it atomically to `AGENTS.md` or `.agents/skills/vantage-markdown/SKILL.md`.
 */
export function initCommand(
  options: InitOptions,
  io: Io,
  ops?: InitFsOps,
): number {
  const snippet = buildInitTemplate(options.format);
  if (!options.write) {
    io.out(snippet);
    return EXIT_OK;
  }

  const targetRel = targetRelativePath(options.format);
  const targetPath = resolve(io.cwd, targetRel);

  let existing: string | undefined;
  try {
    existing = readFileSync(targetPath, "utf8");
  } catch (error) {
    if (codeOf(error) !== "ENOENT") {
      io.err(`vantage-check: cannot read ${targetRel}: ${messageOf(error)}\n`);
      return EXIT_ENVIRONMENT;
    }
  }

  if (existing !== undefined && hasVantageStanza(existing, options.format)) {
    io.err(
      `vantage-check: ${targetRel} already contains the Vantage pointer stanza\n`,
    );
    return EXIT_USAGE;
  }

  const nextContent =
    existing === undefined || existing.length === 0
      ? snippet
      : existing.replace(/\n*$/, "\n\n") + snippet;

  const targetDir = dirname(targetPath);
  if (options.format === "skill") {
    try {
      mkdirSync(targetDir, { recursive: true });
    } catch (error) {
      io.err(
        `vantage-check: cannot create ${dirname(targetRel)}: ${messageOf(error)}\n`,
      );
      return EXIT_ENVIRONMENT;
    }
  }

  const tempPath = join(
    targetDir,
    `.${basename(targetPath)}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`,
  );
  const rename = ops?.renameSync ?? renameSync;

  try {
    writeFileSync(tempPath, nextContent, { encoding: "utf8", flag: "wx" });
    rename(tempPath, targetPath);
  } catch (error) {
    try {
      unlinkSync(tempPath);
    } catch {
      // Temp file may not exist if writeFileSync failed (e.g. unwritable dir).
    }
    io.err(`vantage-check: cannot write ${targetRel}: ${messageOf(error)}\n`);
    return EXIT_ENVIRONMENT;
  }

  io.out(`Wrote ${targetRel}\n`);
  return EXIT_OK;
}

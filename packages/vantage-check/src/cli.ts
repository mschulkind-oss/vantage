import { EXIT_OK, EXIT_USAGE } from "./exit.js";
import type { Io } from "./io.js";
import { REQUEST_SECTIONS, USAGE, versionLine } from "./help.js";
import { styleGuideCommand } from "./commands/styleGuide.js";
import {
  checkCommand,
  parseJobs,
  type CheckOptions,
} from "./commands/check.js";
import type { RunShard } from "./core/parallel.js";
import { indexCommand, type IndexOptions } from "./commands/index.js";
import { initCommand, type InitOptions } from "./commands/init.js";
import { isPlanningRequestId } from "../../vantage-md/src/planning/index.js";

export type Invocation =
  | { kind: "check"; options: CheckOptions }
  | { kind: "index"; options: IndexOptions }
  | { kind: "init"; options: InitOptions }
  | { kind: "style-guide" }
  | { kind: "version" }
  | { kind: "help" }
  | { kind: "usage-error"; message: string };

const COMMANDS = new Set([
  "check",
  "index",
  "init",
  "style-guide",
  "version",
  "help",
]);

/**
 * Turn argv (already stripped of node and the script path) into an invocation.
 *
 * Kept separate from `run` so the dispatch table is testable without touching a
 * filesystem or a process.
 *
 * A first argument that is neither a command nor a flag is taken as a path to
 * check, so `vantage-check docs/` does the obvious thing. That is the form the
 * review payload tells agents to run, and making them remember a subcommand
 * first would be a way to lose them. The cost is that a command's name is not
 * a path: `vantage-check index` runs `index`, and a file called `index` is
 * checked as `vantage-check ./index`.
 */
export function parseArgs(argv: string[]): Invocation {
  if (argv.length === 0) return { kind: "help" };

  const first = argv[0] as string;
  if (first === "-h" || first === "--help" || first === "help") {
    return { kind: "help" };
  }
  if (first === "-V" || first === "--version" || first === "version") {
    return { kind: "version" };
  }
  if (first === "style-guide") {
    const rest = argv.slice(1);
    if (rest.includes("-h") || rest.includes("--help")) {
      return { kind: "help" };
    }
    if (rest.length > 0) {
      return {
        kind: "usage-error",
        message: `style-guide takes no arguments (got ${rest.join(" ")})`,
      };
    }
    return { kind: "style-guide" };
  }
  if (first === "check") return parseCheck(argv.slice(1));
  if (first === "index") return parseIndex(argv.slice(1));
  if (first === "init") return parseInit(argv.slice(1));
  return parseCheck(argv);
}

function parseCheck(argv: string[]): Invocation {
  const options: CheckOptions = {
    paths: [],
    format: "text",
    strict: false,
    quiet: false,
  };

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index] as string;

    if (arg === "--") {
      options.paths.push(...argv.slice(index + 1));
      break;
    }

    if (!arg.startsWith("-")) {
      if (COMMANDS.has(arg) && options.paths.length === 0) {
        return {
          kind: "usage-error",
          message: `\`${arg}\` is a command, not a path — put it first`,
        };
      }
      options.paths.push(arg);
      continue;
    }

    const equals = arg.indexOf("=");
    const name = equals === -1 ? arg : arg.slice(0, equals);
    const inlineValue = equals === -1 ? undefined : arg.slice(equals + 1);
    const takeValue = (): string | undefined => {
      if (inlineValue !== undefined) return inlineValue;
      index++;
      return argv[index];
    };

    switch (name) {
      case "-h":
      case "--help":
        return { kind: "help" };
      case "--format": {
        const value = takeValue();
        if (value !== "text" && value !== "json") {
          return {
            kind: "usage-error",
            message: `--format takes text or json (got ${value ?? "nothing"})`,
          };
        }
        options.format = value;
        break;
      }
      case "--strict": {
        const parsed = parseBooleanFlag("--strict", inlineValue);
        if (!parsed.ok) return { kind: "usage-error", message: parsed.message };
        options.strict = parsed.value;
        break;
      }
      case "-q":
      case "--quiet": {
        const parsed = parseBooleanFlag(name, inlineValue);
        if (!parsed.ok) return { kind: "usage-error", message: parsed.message };
        options.quiet = parsed.value;
        break;
      }
      case "--color": {
        const parsed = parseBooleanFlag("--color", inlineValue);
        if (!parsed.ok) return { kind: "usage-error", message: parsed.message };
        options.color = parsed.value;
        break;
      }
      case "--no-color": {
        const parsed = parseBooleanFlag("--no-color", inlineValue);
        if (!parsed.ok) return { kind: "usage-error", message: parsed.message };
        options.color = !parsed.value;
        break;
      }
      case "--config": {
        const value = takeValue();
        if (value === undefined) {
          return { kind: "usage-error", message: "--config needs a path" };
        }
        options.configPath = value;
        break;
      }
      case "--no-config": {
        const parsed = parseBooleanFlag("--no-config", inlineValue);
        if (!parsed.ok) return { kind: "usage-error", message: parsed.message };
        options.noConfig = parsed.value;
        break;
      }
      case "--include-hidden": {
        const parsed = parseBooleanFlag("--include-hidden", inlineValue);
        if (!parsed.ok) return { kind: "usage-error", message: parsed.message };
        options.includeHidden = parsed.value;
        break;
      }
      case "-j":
      case "--jobs": {
        const value = takeValue();
        if (value === undefined) {
          return { kind: "usage-error", message: "--jobs needs a number" };
        }
        try {
          options.jobs = parseJobs(value, "--jobs");
        } catch (error) {
          return { kind: "usage-error", message: (error as Error).message };
        }
        break;
      }
      default:
        return { kind: "usage-error", message: `unknown option: ${name}` };
    }
  }

  return { kind: "check", options };
}

/**
 * `index [--format text|json] [--request [<section>...]] [--roadmap <path>]
 * [--filter <text>] [--document <path>] [--config <path> | --no-config]`. It takes no paths: it
 * scans the project the working directory belongs to, so a path would be a
 * second answer to a question the root already settles. `--roadmap` chooses
 * which roadmap Needs you follows, and given twice, the last wins, as
 * `--config` does.
 *
 * `--request` takes the words after it, up to the next option, as agent
 * request ids (the four agent sections, `compact` and `fix-ids`), none meaning all six; given twice, the ids add up. It prints
 * text, so it refuses `--format json`.
 *
 * `--document` narrows the output to one document's entry, for the server's
 * review commands; it is JSON only and refuses the options that shape the page
 * (`docs/reference/planning-index.md` §13.7). Given twice, the last wins.
 *
 * `--filter` takes the next argument whatever it is, so `--filter -path:x` is
 * a filter, an exclusion, rather than an unknown option.
 * Given twice, the values join with one space, in order, which is what typing
 * both into the planning page's Filter box gives
 * (`docs/reference/planning-index.md` §13.4). Whether the text is understood is
 * the command's to say, not the parser's: it exits 2 with its own message.
 */
function parseIndex(argv: string[]): Invocation {
  const options: IndexOptions = { format: "text" };
  let format: string | undefined;
  /** Whether a bare word is a section id: only straight after `--request`'s. */
  let requesting = false;
  /** Add one `--request` section, or say why it is not one. */
  const request = (word: string): Invocation | null => {
    if (!isPlanningRequestId(word)) {
      return {
        kind: "usage-error",
        message: `--request takes the requests an agent is given: ${REQUEST_SECTIONS} (got ${word})`,
      };
    }
    options.request ??= [];
    if (!options.request.includes(word)) options.request.push(word);
    return null;
  };

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index] as string;
    if (requesting && !arg.startsWith("-")) {
      const refused = request(arg);
      if (refused !== null) return refused;
      continue;
    }
    requesting = false;
    if (!arg.startsWith("-") || arg === "--") {
      return {
        kind: "usage-error",
        message: `index takes no paths (got ${argv.slice(index).join(" ")}); it scans the project the working directory is in`,
      };
    }

    const equals = arg.indexOf("=");
    const name = equals === -1 ? arg : arg.slice(0, equals);
    const inlineValue = equals === -1 ? undefined : arg.slice(equals + 1);
    const takeValue = (): string | undefined => {
      if (inlineValue !== undefined) return inlineValue;
      index++;
      return argv[index];
    };

    switch (name) {
      case "-h":
      case "--help":
        return { kind: "help" };
      case "--format": {
        const value = takeValue();
        if (value !== "text" && value !== "json") {
          return {
            kind: "usage-error",
            message: `--format takes text or json (got ${value ?? "nothing"})`,
          };
        }
        options.format = value;
        format = value;
        break;
      }
      case "--config": {
        const value = takeValue();
        if (value === undefined) {
          return { kind: "usage-error", message: "--config needs a path" };
        }
        options.configPath = value;
        break;
      }
      case "--no-config": {
        const parsed = parseBooleanFlag("--no-config", inlineValue);
        if (!parsed.ok) return { kind: "usage-error", message: parsed.message };
        options.noConfig = parsed.value;
        break;
      }
      case "--request": {
        options.request ??= [];
        requesting = true;
        // `--request=graduate` names its first section inline.
        const refused = inlineValue === undefined ? null : request(inlineValue);
        if (refused !== null) return refused;
        break;
      }
      case "--roadmap": {
        const value = takeValue();
        if (value === undefined) {
          return { kind: "usage-error", message: "--roadmap needs a path" };
        }
        options.roadmap = value;
        break;
      }
      case "--document": {
        const value = takeValue();
        if (value === undefined) {
          return { kind: "usage-error", message: "--document needs a path" };
        }
        options.document = value;
        break;
      }
      case "--filter": {
        const value = takeValue();
        if (value === undefined) {
          return {
            kind: "usage-error",
            message:
              "--filter needs a filter text, such as 'path:/docs/design/x.md is:open'",
          };
        }
        options.filter =
          options.filter === undefined ? value : `${options.filter} ${value}`;
        break;
      }
      default:
        return {
          kind: "usage-error",
          message: `unknown option for index: ${name}`,
        };
    }
  }

  // One document's entry cannot derive the page, so nothing that shapes the
  // page goes with it, and it has no text form (§13.7).
  if (options.document !== undefined) {
    const shaping =
      options.request !== undefined
        ? "--request"
        : options.roadmap !== undefined
          ? "--roadmap"
          : options.filter !== undefined
            ? "--filter"
            : null;
    if (shaping !== null) {
      return {
        kind: "usage-error",
        message: `--document prints one document's entry, which has no page to shape, so it takes no ${shaping}`,
      };
    }
    if (format !== "json") {
      return {
        kind: "usage-error",
        message: "--document prints JSON only: give --format json",
      };
    }
  }
  if (options.request !== undefined && format === "json") {
    return {
      kind: "usage-error",
      message: "--request prints text, so it takes no --format json",
    };
  }
  return { kind: "index", options };
}

function parseInit(argv: string[]): Invocation {
  const options: InitOptions = { format: "agents-md" };

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index] as string;

    if (!arg.startsWith("-") || arg === "--") {
      return {
        kind: "usage-error",
        message: `init takes no positional arguments (got ${argv.slice(index).join(" ")})`,
      };
    }

    const equals = arg.indexOf("=");
    const name = equals === -1 ? arg : arg.slice(0, equals);
    const inlineValue = equals === -1 ? undefined : arg.slice(equals + 1);
    const takeValue = (): string | undefined => {
      if (inlineValue !== undefined) return inlineValue;
      index++;
      return argv[index];
    };

    switch (name) {
      case "-h":
      case "--help":
        return { kind: "help" };
      case "--format": {
        const value = takeValue();
        if (value !== "agents-md" && value !== "skill") {
          return {
            kind: "usage-error",
            message: `--format takes agents-md or skill (got ${value ?? "nothing"})`,
          };
        }
        options.format = value;
        break;
      }
      case "--write":
        if (inlineValue !== undefined) {
          return {
            kind: "usage-error",
            message: "--write takes no value",
          };
        }
        options.write = true;
        break;
      default:
        return {
          kind: "usage-error",
          message: `unknown option for init: ${name}`,
        };
    }
  }

  return { kind: "init", options };
}

function parseBooleanFlag(
  name: string,
  inlineValue: string | undefined,
): { ok: true; value: boolean } | { ok: false; message: string } {
  if (inlineValue === undefined || inlineValue === "true") {
    return { ok: true, value: true };
  }
  if (inlineValue === "false") {
    return { ok: true, value: false };
  }
  return {
    ok: false,
    message: `${name} takes true or false (got ${inlineValue})`,
  };
}

/** Run one invocation and return the process exit code. */
export async function run(
  argv: string[],
  io: Io,
  /** How a check's shards are run. Tests substitute an in-process runner. */
  runShard?: RunShard,
): Promise<number> {
  const invocation = parseArgs(argv);

  switch (invocation.kind) {
    case "help":
      io.out(USAGE);
      return EXIT_OK;
    case "version":
      io.out(versionLine());
      return EXIT_OK;
    case "style-guide":
      return styleGuideCommand(io);
    case "index":
      return indexCommand(invocation.options, io);
    case "init":
      return initCommand(invocation.options, io);
    case "check":
      return runShard === undefined
        ? checkCommand(invocation.options, io)
        : checkCommand(invocation.options, io, runShard);
    case "usage-error":
      io.err(`vantage-check: ${invocation.message}\n\n`);
      io.err(USAGE);
      return EXIT_USAGE;
  }
}

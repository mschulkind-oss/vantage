import {
  PLANNING_REQUEST_IDS,
  PLANNING_REQUEST_TITLES,
} from "../../vantage-md/src/planning/index.js";
import { RULES } from "./rules/registry.js";
import { COMMIT, DEVELOPMENT_BUILD, RELEASE, knownCommit } from "./version.js";

/** The id column is as wide as the longest id, plus two spaces. */
const RULE_WIDTH = Math.max(...RULES.map((rule) => rule.id.length)) + 2;

/**
 * The sections `--request` takes, each id with the title the page shows it
 * under, since the two differ (*Stage conflict* is `disagrees`): one per
 * line of the index options' description column.
 */
const REQUEST_ID_WIDTH =
  Math.max(...PLANNING_REQUEST_IDS.map((id) => id.length)) + 2;
const REQUEST_SECTION_LIST = PLANNING_REQUEST_IDS.map(
  (id) =>
    `${" ".repeat(39)}${id.padEnd(REQUEST_ID_WIDTH)}${PLANNING_REQUEST_TITLES[id]}`,
).join("\n");

/** The same, in one line, for a usage error: `unrouted (Not on a roadmap), …`. */
export const REQUEST_SECTIONS = PLANNING_REQUEST_IDS.map(
  (id) => `${id} (${PLANNING_REQUEST_TITLES[id]})`,
).join(", ");

const RULE_LIST = RULES.map(
  (rule) => `  ${rule.id.padEnd(RULE_WIDTH)}${rule.summary}`,
).join("\n");

export const USAGE = `vantage-check — Vantage's Markdown conventions, and a check that a document really renders

Usage:
  vantage-check <path>...            check files and directories (the default command)
  vantage-check check <path>...      the same thing, said explicitly
  vantage-check index                print the project's planning index: each
                                     section, what it means and who acts on it,
                                     then the chosen roadmap with each link's
                                     badge
  vantage-check init                 print a thin-pointer snippet for AGENTS.md
                                     or SKILL.md
  vantage-check style-guide          print the Vantage Markdown style guide
  vantage-check version              print the version
  vantage-check help                 print this message

Options for check:
  --format text|json                 output format (default: text)
  --strict                           fail the run on warnings as well as errors
  -q, --quiet                        drop the summary line
  --color / --no-color               force color on or off
  --config <path>                    use this .vantage.toml
  --no-config                        ignore .vantage.toml entirely
  --include-hidden                   walk dot-prefixed subdirectories too
                                     (.git, .vantage and node_modules are
                                     still skipped)
  -j, --jobs <n>|auto                threads to check with (default: auto — one
                                     per 12 files, at most 6). --jobs 1 checks
                                     in this thread alone. VANTAGE_CHECK_JOBS
                                     sets the default for a machine.

Options for index:
  --format text|json                 output format (default: text)
  --request [<section>...]           print instead the request to give an agent
                                     for these sections, as the planning page's
                                     Copy agent request buttons copy it
                                     (default: all six):
${REQUEST_SECTION_LIST}
  --roadmap <path>                   the roadmap Needs you follows, relative to
                                     the project root (default: the one nearest
                                     the root that can be read and has no stage
                                     with the done role)
  --filter <text>                    show only the entries the text keeps, as
                                     the planning page's Filter box does, and
                                     print a link to that page. Its terms:
                                       word            text a question's id,
                                                       title, leaning or
                                                       path holds, or a
                                                       row's path, stage or
                                                       next; in any case
                                       "a phrase"      the same, for words
                                                       side by side
                                       path:<pattern>  a document whose path
                                                       holds the text, in any
                                                       case. A * matches
                                                       within a folder or
                                                       file name, ** across
                                                       folders, and a leading
                                                       / pins it to the
                                                       path's start. In
                                                       "quotes", every
                                                       character matches
                                                       itself, a space too
                                       section:<text>  a question under a
                                                       roadmap ## heading
                                                       holding the text, in
                                                       any case
                                       is:open         a question still open
                                       -<term>         leave out what the
                                                       term matches
                                     path: and section: terms keep any of
                                     their matches;
                                     every other term must match. Given
                                     twice, the texts join. Paste the link
                                     into the planning page's Filter box:
                                     press / there. The link ends with
                                     space=, this checkout's id, which the
                                     first --filter writes to .vantage/space
                                     (and .vantage/.gitignore, when it
                                     makes .vantage), so a Vantage serving
                                     several projects opens this one.
  --document <path>                  print instead one document's entry,
                                     reading no other file (needs --format
                                     json; takes no --request, --roadmap or
                                     --filter)
  --config <path>                    use this .vantage.toml
  --no-config                        ignore .vantage.toml entirely

Options for init:
  --format agents-md|skill           snippet format (default: agents-md)
  --write                            write the snippet to AGENTS.md or
                                     .agents/skills/vantage-markdown/SKILL.md
                                     instead of stdout (refuses if already
                                     present)

A command's name is not a path: to check a file or directory called index,
write ./index.

index scans the project root: the working directory, or the nearest directory
above it, that holds .git or .vantage.toml, and the working directory itself
when none does. --config chooses the config, never the project.

Exit codes:
  0  nothing to fix; for index, it ran
  1  findings that fail the run (never from index, which reports and does not
     judge)
  2  bad arguments, a bad .vantage.toml, a .vantage.toml whose target is
     newer than this checker, or a path that does not exist. For index, also
     a --filter it cannot read, checked before anything is scanned, or one
     with a path: or -path: term that matches no path
  3  a check could not run — the documents were not fully checked, so the
     result is unknown rather than clean. For index: the project has more
     candidate files than [planning] max-candidates, so nothing was scanned

Rules:
${RULE_LIST}

Configuration is optional. A .vantage.toml at the repository root can set rule
severities ("error", "warning", "off"), and check.strict / check.exit-code:

  [check]
  strict = false

  [check.rules]
  "link/dead-section-anchor" = "warning"

The same file's [planning] table says which files are planning documents and
what their stages mean, for index and the planning/* rules. With no roadmap
key, every roadmap.md the planning index reads is a roadmap (one in a hidden
directory, matched by .vantageignore, or ruled out by include or exclude is
not); roadmap names exactly the ones to read instead, as one path or a list:

  [planning]
  # roadmap = "plans/roadmap.md"
  # roadmap = ["roadmap.md", "docs/plans/roadmap.md"]
  exclude = ["docs/gallery/**"]

  [planning.stages]
  DESIGN = "open"
  DECIDED = "ready"
  BUILT = "built"
  SUPERSEDED = "done"

A top-level target, written above the first [table], names the oldest Vantage
release this repository's readers use. A checker older than it refuses to run
and names the release it needs; any other says on stderr that it read it. Under
a target before 0.8, check asks for oq, not question, on an open question
(vantage/oq-deprecated, vantage/oq-missing): a viewer before 0.8 answers only
an oq in one click.

  target = "0.8"

A key, rule id or rule option this checker does not know is ignored with a
warning on stderr, since a newer vantage-check may know it.

Everything works offline against files on disk: no server, no port, no network.
`;

/**
 * `vantage-check 0.8.0` for a release, and `vantage-check development build
 * (2a179b7)` for anything else — never the manifest's placeholder, which is no
 * release at all (`docs/reference/checker-version-skew.md` §4.2).
 */
export function versionLine(
  release: string | undefined = RELEASE,
  commit: string = COMMIT,
): string {
  if (release !== undefined) return `vantage-check ${release}\n`;
  const at = knownCommit(commit);
  return `vantage-check ${DEVELOPMENT_BUILD}${at === undefined ? "" : ` (${at})`}\n`;
}

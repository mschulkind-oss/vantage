/**
 * Regression guard for semantic color tokens (docs/reference/color-themes/contrast-and-guards.md
 * §3.2): every migrated component paints through a `--vantage-*` utility,
 * so a raw `slate-*` or `gray-*` class in `frontend/src/` is drift unless it is
 * on the allowlist below.
 *
 * Each allowlisted file lists the exact sites it may keep raw. Exact, not a
 * ceiling: a site that is migrated away goes stale and fails here, so the list
 * shrinks with the code, and a raw class swapped onto a listed line still fails.
 *
 * Scope: `.ts`, `.tsx` and `.css` sources, not tests. A stylesheet's `@apply
 * bg-slate-800` is a utility use and is flagged like a class name. The theme
 * stylesheets and `index.css` define the ramps (`--color-slate-500`), which are
 * not utilities and are excluded by the `color-` lookbehind; CSS comments are
 * stripped first, so prose naming a ramp step is not a use.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { describe, it, expect } from "vitest";

/**
 * `frontend/src/`, as a URL: vitest's `import.meta.url` is not a `file:` URL
 * under `fileURLToPath`, but `fs` takes this form (see `colorThemeCss.test.ts`).
 */
function at(path: string): URL {
  return new URL(path, import.meta.url);
}

/** A raw neutral utility or palette name, not a `--color-slate-500` variable. */
const RAW_NEUTRAL = /(?<!color-)\b(?:slate|gray)-\d{2,3}\b/g;

/**
 * Files allowed raw neutral names, by site. A site is the utility plus the trimmed
 * line it sits on, so swapping one raw class for another, or moving a raw class to
 * a new line, fails here: only the exact sites listed may stay raw. Each file
 * carries a reason; anything new belongs on a `--vantage-*` utility instead.
 */
const ALLOWLIST: Record<string, { why: string; sites: string[] }> = {
  "components/AppShell.tsx": {
    why: "skeleton placeholder blocks, not yet migrated",
    sites: [
      'slate-200: <div className="w-3 h-3 bg-slate-200 rounded shrink-0" />',
      'slate-200: <div className="h-3 bg-slate-200 rounded flex-1" />',
    ],
  },
  "components/DiffViewer.tsx": {
    why: "inset gutter and footer chrome on ramp steps (§4.1 Invariant 2)",
    sites: [
      'slate-50: <div className="flex items-center justify-between px-6 py-4 border-b border-default bg-slate-50 dark:bg-slate-800">',
      'slate-800: <div className="flex items-center justify-between px-6 py-4 border-b border-default bg-slate-50 dark:bg-slate-800">',
      'slate-50: <div className="px-6 py-3 border-t border-default bg-slate-50 dark:bg-slate-800 flex justify-end">',
      'slate-800: <div className="px-6 py-3 border-t border-default bg-slate-50 dark:bg-slate-800 flex justify-end">',
    ],
  },
  "components/MarkdownViewer.tsx": {
    why: "prose-* utilities stay untouched (design PR 3)",
    sites: [
      'slate-900: "prose-headings:font-semibold prose-headings:tracking-tight prose-headings:text-slate-900 dark:prose-headings:text-slate-100",',
      'slate-100: "prose-headings:font-semibold prose-headings:tracking-tight prose-headings:text-slate-900 dark:prose-headings:text-slate-100",',
      'slate-200: "prose-h1:text-[2em] prose-h1:mb-3 prose-h1:pb-[0.3em] prose-h1:border-b prose-h1:border-slate-200 dark:prose-h1:border-slate-700",',
      'slate-700: "prose-h1:text-[2em] prose-h1:mb-3 prose-h1:pb-[0.3em] prose-h1:border-b prose-h1:border-slate-200 dark:prose-h1:border-slate-700",',
      'slate-200: "prose-h2:text-[1.5em] prose-h2:mt-6 prose-h2:mb-3 prose-h2:pb-[0.3em] prose-h2:border-b prose-h2:border-slate-200 dark:prose-h2:border-slate-700",',
      'slate-700: "prose-h2:text-[1.5em] prose-h2:mt-6 prose-h2:mb-3 prose-h2:pb-[0.3em] prose-h2:border-b prose-h2:border-slate-200 dark:prose-h2:border-slate-700",',
      'slate-700: "prose-p:text-slate-700 dark:prose-p:text-slate-300 prose-p:leading-[1.5] prose-p:my-[16px]",',
      'slate-300: "prose-p:text-slate-700 dark:prose-p:text-slate-300 prose-p:leading-[1.5] prose-p:my-[16px]",',
      'slate-900: "prose-ul:my-[16px] prose-ul:list-disc prose-li:my-0.5 prose-li:marker:text-slate-900 dark:prose-li:marker:text-slate-300",',
      'slate-300: "prose-ul:my-[16px] prose-ul:list-disc prose-li:my-0.5 prose-li:marker:text-slate-900 dark:prose-li:marker:text-slate-300",',
      'slate-900: "prose-ol:my-[16px] prose-li:marker:text-slate-900 dark:prose-li:marker:text-slate-300",',
      'slate-300: "prose-ol:my-[16px] prose-li:marker:text-slate-900 dark:prose-li:marker:text-slate-300",',
      'slate-50: "prose-pre:bg-slate-50 dark:prose-pre:bg-slate-800 prose-pre:border prose-pre:border-slate-200 dark:prose-pre:border-slate-700 prose-pre:p-4 prose-pre:rounded-md prose-pre:text-[85%] prose-pre:leading-[1.45]",',
      'slate-800: "prose-pre:bg-slate-50 dark:prose-pre:bg-slate-800 prose-pre:border prose-pre:border-slate-200 dark:prose-pre:border-slate-700 prose-pre:p-4 prose-pre:rounded-md prose-pre:text-[85%] prose-pre:leading-[1.45]",',
      'slate-200: "prose-pre:bg-slate-50 dark:prose-pre:bg-slate-800 prose-pre:border prose-pre:border-slate-200 dark:prose-pre:border-slate-700 prose-pre:p-4 prose-pre:rounded-md prose-pre:text-[85%] prose-pre:leading-[1.45]",',
      'slate-700: "prose-pre:bg-slate-50 dark:prose-pre:bg-slate-800 prose-pre:border prose-pre:border-slate-200 dark:prose-pre:border-slate-700 prose-pre:p-4 prose-pre:rounded-md prose-pre:text-[85%] prose-pre:leading-[1.45]",',
      'slate-300: "prose-blockquote:border-l-[0.25em] prose-blockquote:border-slate-300 dark:prose-blockquote:border-slate-600 prose-blockquote:pl-4 prose-blockquote:text-slate-600 dark:prose-blockquote:text-slate-400 prose-blockquote:italic",',
      'slate-600: "prose-blockquote:border-l-[0.25em] prose-blockquote:border-slate-300 dark:prose-blockquote:border-slate-600 prose-blockquote:pl-4 prose-blockquote:text-slate-600 dark:prose-blockquote:text-slate-400 prose-blockquote:italic",',
      'slate-600: "prose-blockquote:border-l-[0.25em] prose-blockquote:border-slate-300 dark:prose-blockquote:border-slate-600 prose-blockquote:pl-4 prose-blockquote:text-slate-600 dark:prose-blockquote:text-slate-400 prose-blockquote:italic",',
      'slate-400: "prose-blockquote:border-l-[0.25em] prose-blockquote:border-slate-300 dark:prose-blockquote:border-slate-600 prose-blockquote:pl-4 prose-blockquote:text-slate-600 dark:prose-blockquote:text-slate-400 prose-blockquote:italic",',
      'slate-100: "prose-code:bg-slate-100 dark:prose-code:bg-slate-800 prose-code:px-[0.4em] prose-code:py-[0.2em] prose-code:rounded-md prose-code:text-slate-800 dark:prose-code:text-slate-200 prose-code:font-mono prose-code:text-[85%] prose-code:font-normal prose-code:border prose-code:border-slate-200/50 dark:prose-code:border-slate-700/50",',
      'slate-800: "prose-code:bg-slate-100 dark:prose-code:bg-slate-800 prose-code:px-[0.4em] prose-code:py-[0.2em] prose-code:rounded-md prose-code:text-slate-800 dark:prose-code:text-slate-200 prose-code:font-mono prose-code:text-[85%] prose-code:font-normal prose-code:border prose-code:border-slate-200/50 dark:prose-code:border-slate-700/50",',
      'slate-800: "prose-code:bg-slate-100 dark:prose-code:bg-slate-800 prose-code:px-[0.4em] prose-code:py-[0.2em] prose-code:rounded-md prose-code:text-slate-800 dark:prose-code:text-slate-200 prose-code:font-mono prose-code:text-[85%] prose-code:font-normal prose-code:border prose-code:border-slate-200/50 dark:prose-code:border-slate-700/50",',
      'slate-200: "prose-code:bg-slate-100 dark:prose-code:bg-slate-800 prose-code:px-[0.4em] prose-code:py-[0.2em] prose-code:rounded-md prose-code:text-slate-800 dark:prose-code:text-slate-200 prose-code:font-mono prose-code:text-[85%] prose-code:font-normal prose-code:border prose-code:border-slate-200/50 dark:prose-code:border-slate-700/50",',
      'slate-200: "prose-code:bg-slate-100 dark:prose-code:bg-slate-800 prose-code:px-[0.4em] prose-code:py-[0.2em] prose-code:rounded-md prose-code:text-slate-800 dark:prose-code:text-slate-200 prose-code:font-mono prose-code:text-[85%] prose-code:font-normal prose-code:border prose-code:border-slate-200/50 dark:prose-code:border-slate-700/50",',
      'slate-700: "prose-code:bg-slate-100 dark:prose-code:bg-slate-800 prose-code:px-[0.4em] prose-code:py-[0.2em] prose-code:rounded-md prose-code:text-slate-800 dark:prose-code:text-slate-200 prose-code:font-mono prose-code:text-[85%] prose-code:font-normal prose-code:border prose-code:border-slate-200/50 dark:prose-code:border-slate-700/50",',
      'slate-200: "prose-th:px-3 prose-th:py-1.5 prose-th:border prose-th:border-slate-200 dark:prose-th:border-slate-700",',
      'slate-700: "prose-th:px-3 prose-th:py-1.5 prose-th:border prose-th:border-slate-200 dark:prose-th:border-slate-700",',
      'slate-200: "prose-td:px-3 prose-td:py-1.5 prose-td:border prose-td:border-slate-200 dark:prose-td:border-slate-700",',
      'slate-700: "prose-td:px-3 prose-td:py-1.5 prose-td:border prose-td:border-slate-200 dark:prose-td:border-slate-700",',
    ],
  },
  "components/PlanningLifecycleBanner.tsx": {
    why: "dashed border on a ramp step (§4.1 Invariant 2)",
    sites: [
      'slate-500: tone: "border-2 border-dashed border-slate-500 dark:border-slate-400",',
      'slate-400: tone: "border-2 border-dashed border-slate-500 dark:border-slate-400",',
    ],
  },
  "components/ReviewPanel.tsx": {
    why: "inverted button ramp steps (§4.1 Invariant 2)",
    sites: [
      'slate-700: : "bg-slate-700 dark:bg-slate-600 text-white hover:bg-slate-800 dark:hover:bg-slate-500"',
      'slate-600: : "bg-slate-700 dark:bg-slate-600 text-white hover:bg-slate-800 dark:hover:bg-slate-500"',
      'slate-800: : "bg-slate-700 dark:bg-slate-600 text-white hover:bg-slate-800 dark:hover:bg-slate-500"',
      'slate-500: : "bg-slate-700 dark:bg-slate-600 text-white hover:bg-slate-800 dark:hover:bg-slate-500"',
    ],
  },
  "components/RoadmapPicker.tsx": {
    why: "hover border and ring on ramp steps (§4.1 Invariant 2)",
    sites: [
      'slate-400: "group flex min-w-0 items-start justify-between gap-2 rounded-lg border border-strong bg-surface-chrome px-2.5 py-1.5 text-left text-primary transition-colors hover:border-slate-400 hover:bg-surface-hover-subtle focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus dark:hover:border-slate-500",',
      'slate-500: "group flex min-w-0 items-start justify-between gap-2 rounded-lg border border-strong bg-surface-chrome px-2.5 py-1.5 text-left text-primary transition-colors hover:border-slate-400 hover:bg-surface-hover-subtle focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus dark:hover:border-slate-500",',
      'slate-900: className="z-50 flex flex-col overflow-hidden rounded-xl bg-surface-chrome shadow-xl ring-1 ring-slate-900/10 dark:ring-slate-100/15"',
      'slate-100: className="z-50 flex flex-col overflow-hidden rounded-xl bg-surface-chrome shadow-xl ring-1 ring-slate-900/10 dark:ring-slate-100/15"',
    ],
  },
  "components/SettingsDropdown.tsx": {
    why: "selected-row ink (§4.1 allowlisted sites)",
    sites: [
      'slate-100: ? "bg-slate-100 text-slate-900 dark:bg-slate-600 dark:text-white"',
      'slate-900: ? "bg-slate-100 text-slate-900 dark:bg-slate-600 dark:text-white"',
      'slate-600: ? "bg-slate-100 text-slate-900 dark:bg-slate-600 dark:text-white"',
      'slate-700: ? "bg-slate-700 text-white"',
    ],
  },
  "components/StyleGuideModal.tsx": {
    why: "copy-button hover on a ramp step (§4.1 allowlisted sites)",
    sites: [
      'slate-50: className="absolute top-2 right-2 flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-md bg-surface-chrome border border-default text-secondary hover:bg-slate-50 dark:hover:bg-slate-600 transition-colors z-10"',
      'slate-600: className="absolute top-2 right-2 flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-md bg-surface-chrome border border-default text-secondary hover:bg-slate-50 dark:hover:bg-slate-600 transition-colors z-10"',
    ],
  },
  "index.css": {
    why: "print reset selectors matching the raw classes components still paint; they must stay raw to match (§4.1 Invariant 2)",
    sites: [
      "slate-50: .bg-slate-50,",
      "slate-900: .bg-slate-900,",
      "slate-900: .dark .bg-slate-900,",
      "slate-800: .dark .bg-slate-800 {",
    ],
  },
  "lib/contrast.ts": {
    why: "the palette and the pair lists themselves, not painted classes",
    sites: [
      "slate-500: * A Tailwind color name — `slate-500`, `blue-50`, `white`. Every one of them is",
      "slate-100: * The hardest surface the app paints text on, per mode: `slate-100` for light",
      "slate-800: * `slate-800` for dark (the header, the sidebar and every menu; the content",
      "slate-900: * column is `slate-900` and scores better). The app's chrome, in short.",
      'slate-100: light: "slate-100",',
      'slate-800: dark: "slate-800",',
      'slate-100: ["blue-900", "slate-100"],',
      'slate-900: ["slate-900", "slate-100"],',
      'slate-100: ["slate-900", "slate-100"],',
      'slate-800: dark: [["blue-100", "slate-800"]],',
      'slate-50: "slate-50": "#f8fafc",',
      'slate-100: "slate-100": "#f1f5f9",',
      'slate-200: "slate-200": "#e2e8f0",',
      'slate-300: "slate-300": "#cad5e2",',
      'slate-400: "slate-400": "#90a1b9",',
      'slate-500: "slate-500": "#62748e",',
      'slate-600: "slate-600": "#45556c",',
      'slate-700: "slate-700": "#314158",',
      'slate-800: "slate-800": "#1d293d",',
      'slate-900: "slate-900": "#0f172b",',
      'slate-950: "slate-950": "#020618",',
    ],
  },
  "pages/WorkPage.tsx": {
    why: "neutral badge ring (§4.1 Invariant 2)",
    sites: [
      'slate-500: return "bg-surface-subtle text-muted ring-1 ring-inset ring-slate-500/15 dark:ring-slate-500/25";',
      'slate-500: return "bg-surface-subtle text-muted ring-1 ring-inset ring-slate-500/15 dark:ring-slate-500/25";',
    ],
  },
};

/**
 * `css` with every comment blanked to spaces, newlines kept, so a match's line
 * number still points at the source.
 */
function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, (comment) =>
    comment.replace(/[^\n]/g, " "),
  );
}

/** Every `.ts`/`.tsx`/`.js`/`.jsx`/`.css` source under `dir` (a directory URL), excluding tests. */
function sources(dir: URL, rel = ""): string[] {
  return readdirSync(dir).flatMap((name) => {
    const url = new URL(name, dir);
    if (statSync(url).isDirectory()) {
      return sources(new URL(`${name}/`, dir), `${rel}${name}/`);
    }
    if (
      !/\.(tsx?|jsx?|css)$/.test(name) ||
      /\.test\.[tj]sx?$|\.d\.ts$/.test(name)
    )
      return [];
    return [`${rel}${name}`];
  });
}

/** Raw matches per file: the line, the utility, and its allowlist site key. */
function rawMatches(): Map<
  string,
  { line: number; text: string; site: string }[]
> {
  const found = new Map<
    string,
    { line: number; text: string; site: string }[]
  >();
  for (const rel of sources(at("../"))) {
    const hits: { line: number; text: string; site: string }[] = [];
    const raw = readFileSync(at(`../${rel}`), "utf8");
    (rel.endsWith(".css") ? stripCssComments(raw) : raw)
      .split("\n")
      .forEach((text, i) => {
        for (const m of text.matchAll(RAW_NEUTRAL)) {
          hits.push({
            line: i + 1,
            text: `${m[0]} — ${text.trim().slice(0, 100)}`,
            site: `${m[0]}: ${text.trim()}`,
          });
        }
      });
    if (hits.length > 0) found.set(rel, hits);
  }
  return found;
}

describe("raw neutral utilities in frontend/src", () => {
  const found = rawMatches();

  it("allows no raw slate-* or gray-* outside the allowlist", () => {
    const unlisted: string[] = [];
    for (const [file, hits] of found) {
      const allowed = new Set(ALLOWLIST[file]?.sites ?? []);
      for (const hit of hits) {
        if (!allowed.has(hit.site))
          unlisted.push(`${file}:${hit.line} ${hit.text}`);
      }
    }
    expect(
      unlisted,
      "raw neutral utilities: use a --vantage-* utility (bg-surface, text-muted, border-default …)",
    ).toEqual([]);
  });

  it("keeps every allowlisted site present, so the list shrinks with the code", () => {
    const stale: string[] = [];
    for (const [file, { sites }] of Object.entries(ALLOWLIST)) {
      const present = (found.get(file) ?? []).map((hit) => hit.site);
      for (const site of sites) {
        const count = sites.filter((s) => s === site).length;
        const have = present.filter((p) => p === site).length;
        if (have !== count)
          stale.push(`${file}: allowed ${count} of "${site}", found ${have}`);
      }
    }
    expect(stale).toEqual([]);
  });

  it("names a reason for every allowlisted file", () => {
    for (const [file, { why }] of Object.entries(ALLOWLIST)) {
      expect(why.trim(), file).not.toBe("");
    }
  });
});

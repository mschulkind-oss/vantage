/**
 * Drift guards over the color-theme half of `frontend/src/index.css` and the
 * built-in themes in `frontend/src/themes/`.
 *
 * The promise these rules make is two-sided, and each side fails silently:
 *
 *   - **with no theme, nothing moves.** The typography restatement has to be
 *     the plugin's own `prose-slate` values, one for one, or body text changes
 *     color for every reader who never asked for a theme — and no test that
 *     renders in jsdom would notice, because jsdom does not resolve `var()`.
 *     So the expected values are *derived from the plugin's source* in
 *     `node_modules`, never typed out here: a plugin upgrade that moves a step
 *     fails this file instead of shifting the page.
 *   - **with a theme, everything the theme names is reached.** A code role
 *     scoped wrongly leaks into the built-in look (an unscoped rule would
 *     repaint GitHub's highlight palette for everyone); a role the built-in
 *     theme forgets falls back to a step of its palette, which renders — just
 *     not in the theme's colors.
 *
 * Text assertions, read with `fs`, for the reason `directiveTheme.test.ts`
 * gives: vitest stubs CSS imports to the empty string, `?raw` included, which
 * would make every assertion below pass vacuously.
 */

import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, it, expect } from "vitest";
import { SEMANTIC_TOKENS } from "./contrast";

/** See `directiveTheme.test.ts`: a literal URL here is rewritten by Vite. */
function read(path: string): string {
  return readFileSync(at(path), "utf8");
}

/** Same reason `read` takes its path as an argument: Vite rewrites a literal. */
function at(path: string): URL {
  return new URL(path, import.meta.url);
}

/** Comments name the selectors and variables they explain, so drop them. */
const stripComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "");

const indexCss = stripComments(read("../index.css"));
const catppuccinCss = stripComments(read("../themes/catppuccin.css"));
const lilaCss = stripComments(read("../themes/lila.css"));

/**
 * Every built-in stylesheet, read off the directory rather than listed here, so
 * a palette added to `frontend/src/themes/` is held to the rules below without
 * anyone remembering to add it. Registering it in `colorTheme.ts` is the edit
 * that makes it real; this is the one that cannot be forgotten.
 */
const builtInThemes: [string, string][] = readdirSync(at("../themes"))
  .filter((file) => file.endsWith(".css"))
  .sort()
  .map((file) => [
    file.replace(/\.css$/, ""),
    stripComments(read(`../themes/${file}`)),
  ]);

const require = createRequire(import.meta.url);

type CssMap = Record<string, string>;

/** The typography plugin's modifier table — the source the build inlines. */
const typography = require("@tailwindcss/typography/src/styles.js") as Record<
  string,
  { css: CssMap }
>;

/** Tailwind's palette, as the plugin itself imports it. */
const palette = require("tailwindcss/colors") as Record<
  string,
  string | Record<string, string>
>;

interface Rule {
  selectors: string[];
  body: string;
  /** Offset in the comment-stripped text, for order assertions. */
  at: number;
}

/**
 * Every flat `selectors { declarations }` rule. None of the rules under test
 * nest, and a nested at-rule's inner blocks still come out as flat rules —
 * with a junk selector that no assertion here looks for.
 */
function rules(css: string): Rule[] {
  return Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g), (m) => ({
    selectors: m[1]
      // Not inside parentheses: `:where(.dark, .dark *)` is one selector.
      .split(/,(?![^(]*\))/)
      .map((s) => s.trim().replace(/\s+/g, " "))
      .filter(Boolean),
    body: m[2],
    at: m.index,
  }));
}

/** Custom-property declarations in a rule body, in source order. */
function declarations(body: string): CssMap {
  const out: CssMap = {};
  for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    // Prettier breaks a long `color-mix(` over lines; compare it as one.
    out[m[1]] = m[2]
      .trim()
      .replace(/\s+/g, " ")
      .replace(/\( /g, "(")
      .replace(/ \)/g, ")");
  }
  return out;
}

/** The one rule whose selector list is exactly `selectors`. */
function ruleFor(css: string, ...selectors: string[]): Rule {
  const found = rules(css).filter(
    (r) => r.selectors.join(",") === selectors.join(","),
  );
  expect(found, `rules for \`${selectors.join(", ")}\``).toHaveLength(1);
  return found[0];
}

/**
 * The plugin's value with every Tailwind palette literal replaced by the theme
 * variable that holds it — `oklch(37.2% …)` → `var(--color-slate-700)`,
 * `#fff` → `var(--color-white)`. Anything that is not a palette literal (the
 * two `rgb(… / N%)` alphas) is expected verbatim.
 */
function asVariables(value: string): string {
  const byLiteral = new Map<string, string>();
  for (const [family, steps] of Object.entries(palette)) {
    if (typeof steps === "string") {
      byLiteral.set(steps, `var(--color-${family})`);
      continue;
    }
    for (const [step, literal] of Object.entries(steps)) {
      // Slate is the palette `prose-slate` reads, so it wins any tie.
      if (!byLiteral.has(literal) || family === "slate") {
        byLiteral.set(literal, `var(--color-${family}-${step})`);
      }
    }
  }
  return value.replace(
    /oklch\([^)]*\)|#[0-9a-fA-F]{3,8}\b/g,
    (literal) => byLiteral.get(literal) ?? literal,
  );
}

describe("the typography restatement (.prose-slate)", () => {
  const plugin = typography.slate.css;
  const restated = declarations(ruleFor(indexCss, ".prose-slate").body);

  it("restates exactly the variables the plugin's prose-slate sets", () => {
    expect(Object.keys(restated).sort()).toEqual(Object.keys(plugin).sort());
  });

  it.each(Object.keys(typography.slate.css))(
    "%s is the plugin's value, as the palette step it came from",
    (name) => {
      expect(restated[name]).toBe(asVariables(plugin[name]));
    },
  );

  it("reaches the palette through variables, not literals, wherever it can", () => {
    // The whole point of restating: 34 of the 36 values are a theme's to move.
    // The two that stay literal are the alpha-over-white/black the build
    // quantizes to hex (see the comment above the rule in index.css).
    const literal = Object.entries(restated).filter(
      ([, value]) => !value.includes("var(--color-"),
    );
    expect(Object.fromEntries(literal)).toEqual({
      "--tw-prose-invert-kbd-shadows": plugin["--tw-prose-invert-kbd-shadows"],
      "--tw-prose-invert-pre-bg": plugin["--tw-prose-invert-pre-bg"],
    });
  });
});

describe("the invert re-assertion", () => {
  const invert = rules(indexCss).find((r) =>
    r.selectors.includes(".prose-invert"),
  );

  it("exists", () => {
    expect(invert).toBeDefined();
  });

  it("maps every variable the plugin's invert maps, the way it maps them", () => {
    expect(declarations(invert!.body)).toEqual(typography.invert.css);
  });

  it("covers every non-invert variable the restatement sets", () => {
    // Anything restated above and not re-asserted here would outrank the
    // plugin's invert in dark mode: light ink on the dark page.
    const restated = Object.keys(
      declarations(ruleFor(indexCss, ".prose-slate").body),
    ).filter((name) => !name.startsWith("--tw-prose-invert-"));
    expect(Object.keys(declarations(invert!.body)).sort()).toEqual(
      restated.sort(),
    );
  });

  it("comes after the restatement, which it must beat on source order", () => {
    expect(invert!.at).toBeGreaterThan(ruleFor(indexCss, ".prose-slate").at);
  });

  it("matches what `dark:prose-invert` compiles to under the app's dark variant", () => {
    const variant = /@custom-variant dark \((&[^;]*)\);/.exec(indexCss);
    expect(variant, "no `@custom-variant dark` in index.css").not.toBeNull();
    const compiled = variant![1].replace("&", ".dark\\:prose-invert");
    expect(invert!.selectors).toEqual([".prose-invert", compiled]);
  });
});

/** Every `--vantage-code-<role>` index.css reads, from the rules themselves. */
const CODE_ROLES = [
  ...new Set(
    Array.from(indexCss.matchAll(/var\((--vantage-code-[\w-]+)/g), (m) => m[1]),
  ),
].sort();

const codeRules = rules(indexCss).filter(
  (r) =>
    r.body.includes("--vantage-code-") ||
    r.selectors.some((s) => s.startsWith(":root[data-vantage-theme]")),
);

describe("the code-color roles", () => {
  it("are the twelve the theme contract names", () => {
    expect(CODE_ROLES).toEqual(
      [
        "fg",
        "comment",
        "keyword",
        "string",
        "number",
        "title",
        "tag",
        "attr",
        "builtin",
        "meta",
        "addition",
        "deletion",
      ]
        .map((role) => `--vantage-code-${role}`)
        .sort(),
    );
  });

  it("apply only while a theme is active", () => {
    // Unscoped, one of these would repaint GitHub's palette for every reader.
    expect(codeRules.length).toBeGreaterThan(0);
    for (const rule of codeRules) {
      for (const selector of rule.selectors) {
        expect(selector).toMatch(/^:root\[data-vantage-theme\](\.dark)? /);
      }
    }
  });

  it("apply on screen only, so print keeps its own colors", () => {
    // Unscoped, `:root[data-vantage-theme] .hljs-keyword` outranked the print
    // block's `.prose * { color: … !important }`, and a theme's syntax
    // colors — Mocha's pastels in dark mode — printed on white.
    const open = indexCss.indexOf("@media screen {");
    expect(open, "no `@media screen` block in index.css").toBeGreaterThan(-1);
    let depth = 0;
    let close = open;
    for (let i = indexCss.indexOf("{", open); i < indexCss.length; i++) {
      if (indexCss[i] === "{") depth++;
      else if (indexCss[i] === "}" && --depth === 0) {
        close = i;
        break;
      }
    }
    for (const rule of codeRules) {
      expect(rule.at, rule.selectors[0]).toBeGreaterThan(open);
      expect(rule.at, rule.selectors[0]).toBeLessThan(close);
    }
  });

  it("give every light selector a dark twin reading the same role", () => {
    // The dark twin is one class more specific, which is what lets it beat the
    // light rule — also `!important`, and also matching — in dark mode.
    const roleOf = (selector: string) =>
      codeRules
        .filter((r) => r.selectors.includes(selector))
        .map((r) => /var\((--vantage-code-[\w-]+)/.exec(r.body)?.[1])
        .filter(Boolean);
    const light = codeRules
      .flatMap((r) => r.selectors)
      .filter((s) => !s.startsWith(":root[data-vantage-theme].dark"))
      .filter((s) => roleOf(s).length > 0);
    for (const selector of light) {
      const twin = selector.replace(
        ":root[data-vantage-theme]",
        ":root[data-vantage-theme].dark",
      );
      expect(roleOf(twin), twin).toEqual(roleOf(selector));
    }
  });

  it("color every token GitHub's highlight palette colors, in both modes", () => {
    // A token class the theme rules miss keeps GitHub's hex under every theme
    // — and in dark mode, the app's `.dark .hljs-*` override hex.
    const github = stripComments(
      readFileSync(require.resolve("highlight.js/styles/github.css"), "utf8"),
    );
    const darkOverride = rules(indexCss)
      .filter((r) => /\bcolor\s*:/.test(r.body))
      .flatMap((r) => r.selectors)
      .filter((s) => s.startsWith(".dark .hljs"));
    const colored = new Set<string>();
    for (const rule of rules(github)) {
      if (!/\bcolor\s*:/.test(rule.body)) continue;
      for (const s of rule.selectors) {
        for (const m of s.matchAll(/\.(hljs[\w-]*)/g)) colored.add(m[1]);
      }
    }
    for (const s of darkOverride) {
      for (const m of s.matchAll(/\.(hljs[\w-]*)/g)) colored.add(m[1]);
    }

    const themed = (dark: boolean) =>
      new Set(
        codeRules
          .filter((r) => /\bcolor\s*:/.test(r.body))
          .flatMap((r) => r.selectors)
          .filter(
            (s) => s.startsWith(":root[data-vantage-theme].dark") === dark,
          )
          .map((s) => /\.(hljs[\w-]*)$/.exec(s)?.[1]),
      );
    for (const dark of [false, true]) {
      const reached = themed(dark);
      const missing = [...colored].filter((c) => !reached.has(c));
      expect(missing, dark ? "dark" : "light").toEqual([]);
    }
  });
});

describe("the scrollbar", () => {
  // The hex these rules carried before themes existed. They are the fallback,
  // so they are what every reader without a theme still sees.
  it.each([
    ["::-webkit-scrollbar-thumb", "--vantage-scrollbar-thumb", "#d1d5db"],
    [
      "::-webkit-scrollbar-thumb:hover",
      "--vantage-scrollbar-thumb-hover",
      "#9ca3af",
    ],
    [".dark ::-webkit-scrollbar-thumb", "--vantage-scrollbar-thumb", "#4b5563"],
    [
      ".dark ::-webkit-scrollbar-thumb:hover",
      "--vantage-scrollbar-thumb-hover",
      "#6b7280",
    ],
  ])("%s falls back to its old hex", (selector, variable, hex) => {
    expect(ruleFor(indexCss, selector).body).toMatch(
      new RegExp(`background:\\s*var\\(${variable},\\s*${hex}\\);`),
    );
  });
});

describe("accent-button ink on the --color-white built-ins", () => {
  // These four used to take their accent-button ink from `--color-white`, which
  // is a page color in light mode and must not be reused for ink. Each now sets
  // `--vantage-text-on-accent` in both modes, and never as `var(--color-white)`.
  const WHITE_BUILT_INS = ["catppuccin", "gruvbox", "solarized", "tokyo-night"];
  const declaredIn = (css: string, selector: string) =>
    Object.assign(
      {},
      ...rules(css)
        .filter((r) => r.selectors.includes(selector))
        .map((r) => declarations(r.body)),
    ) as CssMap;

  it.each(WHITE_BUILT_INS)(
    "%s sets --vantage-text-on-accent in both modes",
    (id) => {
      const css = builtInThemes.find(([name]) => name === id)?.[1];
      expect(css, `${id}.css`).toBeTruthy();
      const light = declaredIn(css as string, ":root");
      const dark = declaredIn(css as string, ":root.dark");
      expect(light["--vantage-text-on-accent"]).toBeTruthy();
      expect(dark["--vantage-text-on-accent"]).toBeTruthy();
      expect(light["--vantage-text-on-accent"]).not.toBe("var(--color-white)");
      expect(dark["--vantage-text-on-accent"]).not.toBe("var(--color-white)");
    },
  );
});

describe("the built-ins' dark halves", () => {
  // `colorTheme.ts` hardcodes `hasDark: true` for every built-in: it links to
  // their stylesheets rather than reading them, and a theme that declares only
  // `:root` is one the picker marks "(light only)". Delete a `:root.dark` rule
  // and that promise would be silently false — dark mode would render the light
  // palette, which is the failure the flag exists to name.
  it("has a stylesheet for every palette to check", () => {
    // A directory read that returned nothing would make every case below vacuous.
    expect(builtInThemes.length).toBeGreaterThanOrEqual(6);
  });

  it.each(builtInThemes)("%s declares a :root.dark rule", (_id, css) => {
    const dark = rules(css).filter((r) => r.selectors.includes(":root.dark"));
    expect(dark.length).toBeGreaterThan(0);
    expect(dark.some((r) => Object.keys(declarations(r.body)).length > 0)).toBe(
      true,
    );
  });
});

describe("the built-in Catppuccin theme", () => {
  const lightRules = [
    ruleFor(catppuccinCss, ":root"),
    ruleFor(catppuccinCss, ":root", ":root.dark"),
  ];
  const darkRules = [
    ruleFor(catppuccinCss, ":root.dark"),
    ruleFor(catppuccinCss, ":root", ":root.dark"),
  ];
  const modes = {
    light: Object.assign({}, ...lightRules.map((r) => declarations(r.body))),
    dark: Object.assign({}, ...darkRules.map((r) => declarations(r.body))),
  } as Record<string, CssMap>;

  const RAMPS = ["slate", "blue", "purple", "red", "amber", "green"];
  const STEPS = Object.keys(palette.slate as Record<string, string>);

  it("has Tailwind's eleven steps to cover", () => {
    // Guards the loop below against a palette import that came back empty.
    expect(STEPS).toEqual([
      "50",
      "100",
      "200",
      "300",
      "400",
      "500",
      "600",
      "700",
      "800",
      "900",
      "950",
    ]);
  });

  describe.each(["light", "dark"])("in %s mode", (mode) => {
    it.each(RAMPS)("defines the full %s ramp", (family) => {
      const missing = STEPS.map((step) => `--color-${family}-${step}`).filter(
        (name) => !modes[mode][name],
      );
      expect(missing).toEqual([]);
    });

    it("names every code role", () => {
      expect(CODE_ROLES.filter((role) => !modes[mode][role])).toEqual([]);
    });

    it("names both scrollbar colors", () => {
      expect(modes[mode]["--vantage-scrollbar-thumb"]).toBeTruthy();
      expect(modes[mode]["--vantage-scrollbar-thumb-hover"]).toBeTruthy();
      expect(modes[mode]["--color-orange-400"]).toBeTruthy();
    });

    it("only reads swatches it defines", () => {
      // A `var(--ctp-typo)` is invalid at computed-value time, and whatever
      // reads it silently falls back to its inherited or initial color.
      const defined = new Set(Object.keys(modes[mode]));
      const read = Object.values(modes[mode]).flatMap((value) =>
        Array.from(value.matchAll(/var\((--ctp-[\w-]+)\)/g), (m) => m[1]),
      );
      expect([...new Set(read)].filter((name) => !defined.has(name))).toEqual(
        [],
      );
    });
  });
});

describe("the built-in Lila theme", () => {
  const light = declarations(ruleFor(lilaCss, ":root").body);
  const dark = declarations(ruleFor(lilaCss, ":root.dark").body);

  it("gives every color it sets in light mode a dark-mode value too", () => {
    // A step set in one mode only would carry its light value into dark mode
    // (the `:root` rule applies in both), or fall back to Tailwind's.
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
    expect(Object.keys(light).length).toBeGreaterThan(20);
  });

  it("keeps the dark ramp monotonic and recesses the chrome by override", () => {
    // Tailwind's order holds: 700 > 800 > 900 in lightness. The chrome sits
    // below the content through `--vantage-surface-chrome`, not a broken step.
    expect(dark["--color-slate-700"]).toBe("#313244");
    expect(dark["--color-slate-800"]).toBe("#272739");
    expect(dark["--color-slate-900"]).toBe("#1e1e2e");
    expect(dark["--vantage-surface"]).toBe("#1e1e2e");
    expect(dark["--vantage-surface-chrome"]).toBe("#181825");
    expect(light["--vantage-surface"]).toBe("var(--color-white)");
    expect(light["--vantage-surface-chrome"]).toBe("var(--color-white)");
  });

  it("uses mauve for the accent family in both modes", () => {
    expect(dark["--color-blue-500"]).toBe("#cba6f7");
    expect(light["--color-blue-500"]).toBe("#8839ef");
  });

  it("defines red, amber, green, gray, indigo, and yellow tokens", () => {
    for (const step of [
      "50",
      "100",
      "200",
      "300",
      "400",
      "500",
      "600",
      "700",
      "800",
      "900",
    ]) {
      expect(light[`--color-red-${step}`]).toBeTruthy();
      expect(light[`--color-amber-${step}`]).toBeTruthy();
      expect(light[`--color-green-${step}`]).toBeTruthy();
      expect(light[`--color-gray-${step}`]).toBeTruthy();
      expect(light[`--color-yellow-${step}`]).toBeTruthy();
    }
    expect(light["--color-indigo-500"]).toBeTruthy();
    expect(light["--color-indigo-600"]).toBeTruthy();
  });
});

describe("the review UI's colors", () => {
  // The review UI, the heading anchors, the #L42 highlight and the content
  // flashes are the literal colors that ignored every theme. Each must read a
  // ramp variable, so a theme that sets the ramps recolors them too.
  const raw = read("../index.css");
  const section = (start: string, end: string) =>
    stripComments(raw.slice(raw.indexOf(start), raw.indexOf(end)));

  it.each([
    ["the content flashes", "@keyframes flash-update {", "planning-reveal {"],
    [
      "the heading anchors",
      "Heading anchor links",
      "Maximized mermaid diagram",
    ],
    ["the review mode section", "   Review mode", "   Planning badges"],
  ])("%s has no rgb() or hex literal left", (_, start, end) => {
    const region = section(start, end);
    expect(region).not.toMatch(/rgba?\(/);
    expect(region).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it("reads the Tailwind ramps for the review colors", () => {
    expect(ruleFor(indexCss, ".heading-anchor").body).toContain(
      "var(--color-blue-500)",
    );
    expect(ruleFor(indexCss, ".line-anchor-highlight").body).toContain(
      "var(--color-blue-500)",
    );
    expect(ruleFor(indexCss, ".review-status-badge--declined").body).toContain(
      "var(--color-amber-700)",
    );
  });
});

/** The body of the `@layer theme { … }` block, by brace matching. */
function layerBody(css: string, name: string): string {
  const start = css.indexOf(`@layer ${name} {`);
  if (start >= 0) return blockAt(css, start, `@layer ${name}`);
  const theme = css.indexOf(`@${name} {`);
  expect(theme, `@${name}`).toBeGreaterThanOrEqual(0);
  return blockAt(css, theme, `@${name}`);
}

/** The text of the `{ … }` block whose header starts at `start`, by brace matching. */
function blockAt(css: string, start: number, what: string): string {
  let depth = 0;
  for (let i = css.indexOf("{", start); i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) return css.slice(start, i + 1);
  }
  throw new Error(`unclosed ${what}`);
}

describe("the semantic token layer (PR 0)", () => {
  const theme = layerBody(indexCss, "theme");
  const root = declarations(ruleFor(theme, ":root").body);
  const dark = declarations(ruleFor(theme, ".dark").body);
  const inline = layerBody(indexCss, "theme inline");

  it("declares exactly the fifty tokens the design names", () => {
    expect(SEMANTIC_TOKENS).toHaveLength(50);
  });

  it("declares every semantic token on :root and on .dark in @layer theme", () => {
    for (const token of SEMANTIC_TOKENS) {
      expect(root, `:root ${token}`).toHaveProperty(token);
      expect(dark, `.dark ${token}`).toHaveProperty(token);
    }
  });

  it("defaults the dark solid accent to blue-600 and its hover to blue-700", () => {
    expect(dark["--vantage-accent-solid"]).toBe("var(--color-blue-600)");
    expect(dark["--vantage-accent-solid-hover"]).toBe("var(--color-blue-700)");
  });

  it("binds through @theme inline by property, never through a --color-* namespace", () => {
    expect(inline).toContain(
      "--background-color-surface: var(--vantage-surface);",
    );
    expect(inline).toContain("--text-color-muted: var(--vantage-text-muted);");
    expect(inline).not.toMatch(
      /--color-(?:surface|text|border|ring|outline|accent|danger|warning|success|review|focus)/,
    );
  });

  it("declares .dark after :root, so equal specificity lets .dark win", () => {
    expect(theme.indexOf(".dark {")).toBeGreaterThan(theme.indexOf(":root {"));
  });

  it("keeps every var() reference acyclic, through the semantic layer", () => {
    const refs = (body: string) =>
      [...body.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]);
    // Each name maps to the names it reads. A reader cycle would be a
    // `var()` that never resolves, which no assertion above would notice.
    const graph = new Map<string, string[]>();
    for (const body of [root, dark]) {
      for (const [name, value] of Object.entries(body)) {
        graph.set(name, [...(graph.get(name) ?? []), ...refs(value)]);
      }
    }
    const visiting = new Set<string>();
    const done = new Set<string>();
    const cyclic: string[] = [];
    const visit = (name: string): void => {
      if (done.has(name)) return;
      if (visiting.has(name)) {
        cyclic.push(name);
        return;
      }
      visiting.add(name);
      for (const next of graph.get(name) ?? []) visit(next);
      visiting.delete(name);
      done.add(name);
    };
    for (const name of graph.keys()) visit(name);
    expect(cyclic).toEqual([]);
  });

  it("binds only property-scoped utilities in @theme inline, each to a declared token", () => {
    const bindings = [
      ...inline.matchAll(/^\s*(--[\w-]+):\s*var\((--[\w-]+)\);/gm),
    ].map((m) => ({ name: m[1], target: m[2] }));
    expect(bindings.length).toBeGreaterThan(0);
    const scoped = /^--(background|text|border|ring|outline)-color-[\w-]+$/;
    const unscoped = bindings.filter((b) => !scoped.test(b.name));
    expect(unscoped.map((b) => b.name)).toEqual([]);
    const declaredNames = new Set([...Object.keys(root), ...Object.keys(dark)]);
    const dangling = bindings.filter((b) => !declaredNames.has(b.target));
    expect(dangling.map((b) => `${b.name} -> ${b.target}`)).toEqual([]);
  });
});

/**
 * The property-scoped `@theme inline` bindings each semantic token must have,
 * one row per token, as the utilities of design §3 need them. A token whose
 * binding is deleted fails here by name, even if the raw `--vantage-*` value
 * still resolves in a browser.
 */
const REQUIRED_BINDINGS: Record<string, string[]> = {
  "--vantage-surface": ["--background-color-surface"],
  "--vantage-surface-backdrop": ["--background-color-surface-backdrop"],
  "--vantage-surface-chrome": ["--background-color-surface-chrome"],
  "--vantage-surface-subtle": ["--background-color-surface-subtle"],
  "--vantage-surface-hover": ["--background-color-surface-hover"],
  "--vantage-surface-hover-subtle": ["--background-color-surface-hover-subtle"],
  "--vantage-surface-strong": ["--background-color-surface-strong"],
  "--vantage-surface-inverted": ["--background-color-surface-inverted"],
  "--vantage-surface-scrim": ["--background-color-surface-scrim"],
  "--vantage-text-primary": ["--text-color-primary"],
  "--vantage-text-body": ["--text-color-body"],
  "--vantage-text-secondary": ["--text-color-secondary"],
  "--vantage-text-muted": ["--text-color-muted"],
  "--vantage-text-inverted": ["--text-color-inverted"],
  "--vantage-text-on-accent": ["--text-color-on-accent"],
  "--vantage-border-subtle": ["--border-color-subtle"],
  "--vantage-border": ["--border-color-default"],
  "--vantage-border-strong": ["--border-color-strong"],
  "--vantage-focus-ring": ["--ring-color-focus", "--outline-color-focus"],
  "--vantage-accent-solid": ["--background-color-accent-solid"],
  "--vantage-accent-solid-hover": ["--background-color-accent-solid-hover"],
  "--vantage-danger-solid": ["--background-color-danger-solid"],
  "--vantage-danger-solid-hover": ["--background-color-danger-solid-hover"],
  "--vantage-warning-solid": ["--background-color-warning-solid"],
  "--vantage-success-solid": ["--background-color-success-solid"],
};

for (const hue of ["accent", "review", "danger", "warning", "success"]) {
  Object.assign(REQUIRED_BINDINGS, {
    [`--vantage-${hue}-ink`]: [
      `--text-color-${hue}`,
      `--border-color-${hue}-strong`,
      `--ring-color-${hue}-strong`,
    ],
    [`--vantage-${hue}-ink-strong`]: [`--text-color-${hue}-strong`],
    [`--vantage-${hue}-wash`]: [`--background-color-${hue}-wash`],
    [`--vantage-${hue}-wash-hover`]: [`--background-color-${hue}-wash-hover`],
    [`--vantage-${hue}-border`]: [
      `--border-color-${hue}`,
      `--ring-color-${hue}`,
    ],
  });
}

describe("every semantic token has its property-scoped binding (PR 0)", () => {
  const inline = layerBody(indexCss, "theme inline");
  const bindings = new Map(
    [...inline.matchAll(/^\s*(--[\w-]+):\s*var\((--[\w-]+)\);/gm)].map((m) => [
      m[1],
      m[2],
    ]),
  );

  it("covers exactly the fifty semantic tokens", () => {
    expect(Object.keys(REQUIRED_BINDINGS).sort()).toEqual(
      [...SEMANTIC_TOKENS].sort(),
    );
  });

  it.each(SEMANTIC_TOKENS)(
    "binds %s through a property-scoped namespace",
    (token) => {
      const names = REQUIRED_BINDINGS[token] ?? [];
      expect(names.length).toBeGreaterThan(0);
      const missing = names.filter((name) => bindings.get(name) !== token);
      expect(missing, `${token} is missing these bindings`).toEqual([]);
    },
  );
});

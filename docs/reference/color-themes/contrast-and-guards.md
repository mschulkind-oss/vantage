---
title: "Color themes — contrast floor and regression guards"
status: accepted
stage: CURRENT
verified: 2026-12-19
verified_commit: 2d94d190
covers:
  - frontend/src/lib/contrast.ts
  - frontend/src/lib/textContrast.test.ts
  - frontend/src/lib/colorThemeCss.test.ts
  - frontend/src/lib/rawNeutralGuard.test.ts
  - frontend/e2e/color_theme_contrast.spec.ts
tags: [frontend, theming, contrast, testing]
summary: "Specifies the 3:1 minimum contrast floor (P4) and the four automated guards enforcing semantic token completeness, property-scoped @theme inline wiring, exact-site raw-neutral allowlisting, and real-browser WCAG contrast across Slate and all six built-in themes."
---

# Color themes — contrast floor and regression guards

**Status:** Verified 2026-12-19 against `2d94d190`. **Part of:**
[`color-themes.md`](../color-themes.md) · [constellation index](README.md) — see
the hub for governing principles `P1`–`P5` (especially `P4`).

**Sibling pages:** [`semantic-tokens.md`](semantic-tokens.md) (two-tier token
contract & 50 semantic roles) · [`literal-palettes.md`](literal-palettes.md)
(prose, code, scrollbars, Slate baseline) · [`delivery.md`](delivery.md) (theme
loading, first paint, precedence).

---

## 1. The 3:1 contrast floor (`P4`)

Every built-in theme and the default **Slate** look are held to a **3:1**
minimum WCAG contrast floor (`CONTRAST_FLOOR = 3` in
[`frontend/src/lib/contrast.ts`](../../../frontend/src/lib/contrast.ts)) across
both light and dark modes. Four test suites share `contrast.ts` and enforce the
two-tier contract at unit-test and browser-e2e time.

| Guard | Suite | What it catches |
| :--- | :--- | :--- |
| Static text-pair scanner | [`textContrast.test.ts`](../../../frontend/src/lib/textContrast.test.ts) | Unregistered semantic or legacy ink/surface combinations in `frontend/src/` |
| CSS wiring & theme completeness | [`colorThemeCss.test.ts`](../../../frontend/src/lib/colorThemeCss.test.ts) | Missing `:root`/`.dark` tokens, wrong cascade order, `--color-*` leaks, circular `var()`, prose drift |
| Exact-site raw-neutral guard | [`rawNeutralGuard.test.ts`](../../../frontend/src/lib/rawNeutralGuard.test.ts) | New raw `slate-*`/`gray-*` utilities outside `ALLOWLIST`, or stale allowlist entries |
| Real-browser WCAG contrast | [`color_theme_contrast.spec.ts`](../../../frontend/e2e/color_theme_contrast.spec.ts) | `oklch()` / `color-mix()` / `var()` contrast failures (< 3:1) or invisible theme swaps |

---

## 2. Static contrast-pair scanning (`textContrast.test.ts`)

[`textContrast.test.ts`](../../../frontend/src/lib/textContrast.test.ts) scans
component class names in `frontend/src/` across both the semantic vocabulary and
the remaining allowlisted legacy ramp utilities:

- **Semantic pairs (`SEMANTIC_TEXT_PAIRS`, 50 entries; length floor `>= 45`):**
  every semantic text utility (`text-primary`, `text-body`, `text-secondary`,
  `text-muted`, `text-inverted`, `text-on-accent`, `text-<h>`,
  `text-<h>-strong`) paired with its same-element semantic `bg-*` — or
  defaulting to `SEMANTIC_SURFACE` (`--vantage-surface-subtle` in light mode,
  `--vantage-surface-chrome` in dark mode) when no `bg-*` appears on that line —
  must be recorded in `SEMANTIC_TEXT_PAIRS`. The suite enforces a `>= 45`
  baseline length floor and verifies every pair currently in the list (50 at
  `2d94d190`).
  - Breakdown of the 50 pairs: 12 neutral text × `{ surface, surface-chrome,
    surface-subtle }`, 3 inverted/on-accent (`text-inverted` on
    `surface-inverted`; `text-on-accent` on `accent-solid` and `danger-solid`),
    4 neutral text on `surface-backdrop`/`surface-strong` (`text-primary`,
    `text-body`, `text-muted` on `surface-backdrop`; `text-body` on
    `surface-strong`), 1 `accent-ink-strong` on `accent-wash-hover` over
    `surface-chrome`, 10 hue inks on `SEMANTIC_SURFACE`, and 20 hue inks on
    translucent `-wash` backgrounds composited over `surface-chrome` and
    `surface`.
- **Legacy ramp pairs (`TEXT_PAIRS`, 5 entries):** remaining allowlisted ramp
  text utilities (4 light, 1 dark) measured against `SURFACE` (`slate-100`
  light, `slate-800` dark) or their explicit same-element background.
- **Emptied transitional lists:** `ACCENT_ON_CHROME` (`0` entries) and
  `BANNER_TEXT_PAIRS` (`0` entries) are empty now that per-mode accent glyphs
  and `ConnectionBanner.tsx` paint through semantic tokens.
- **Known scanning boundary:** scanning is line-scoped (checking same-element
  `text-*`/`bg-*` combinations and falling back to `SEMANTIC_SURFACE`) rather
  than reconstructing ancestor DOM trees across components.

---

## 3. CSS wiring and raw-neutral regression guards

### 3.1 `colorThemeCss.test.ts`

Asserts the structural invariants of
[`frontend/src/index.css`](../../../frontend/src/index.css) and
[`frontend/src/themes/*.css`](../../../frontend/src/themes/):

- All **50** tokens in `SEMANTIC_TOKENS` are declared on both `:root` and
  `.dark` inside `@layer theme`, with `.dark` appearing after `:root`.
- Every `@theme inline` binding is property-scoped (`P3`: `--background-color-*`,
  `--text-color-*`, `--border-color-*`, `--ring-color-*`, `--outline-color-*`),
  with zero `--color-*` leaks and zero circular `var()` chains.
- `.prose-slate` variable restatements match `@tailwindcss/typography`'s source.
- Every built-in theme stylesheet in `frontend/src/themes/` declares a non-empty
  `:root.dark` block (alongside dedicated ramp/code/scrollbar assertions for
  Catppuccin and light/dark identity assertions for Lila).

### 3.2 `rawNeutralGuard.test.ts`

[`rawNeutralGuard.test.ts`](../../../frontend/src/lib/rawNeutralGuard.test.ts)
scans all non-test `.ts`, `.tsx`, `.js`, `.jsx`, and `.css` files under
`frontend/src/` (excluding `*.test.*`, `*.spec.*`, `*.d.ts`, and `src/test/`,
after stripping CSS comments) with `/(?<!color-)\b(?:slate|gray)-\d{2,3}\b/g` —
matching raw neutral utility classes while excluding `--color-slate-*` ramp
variable declarations.

Its `ALLOWLIST` records **79 exact sites across 11 files** (prose/markdown
helpers, decorative gradients, print/canvas utilities, and documented
exceptions). The list is exact, not a ceiling: adding an unlisted raw neutral
utility fails the test, and migrating a listed site away without removing its
entry also fails so the allowlist can only shrink.

---

## 4. Real-browser contrast suite (`color_theme_contrast.spec.ts`)

[`frontend/e2e/color_theme_contrast.spec.ts`](../../../frontend/e2e/color_theme_contrast.spec.ts)
runs in a real Chromium browser because built-in themes and dark-mode semantic
washes rely on `oklch()`, `color-mix(in oklab, …)`, and nested `var()` chains
that jsdom cannot compute.

For **Slate** and each of the six built-in themes in both light and dark modes,
the spec:

1. Selects the theme through the **Colors** picker in the settings menu.
2. Resolves every one of the **50** `SEMANTIC_TOKENS` through a probe element
   and verifies a non-empty computed color with non-zero alpha.
3. For every pair in `SEMANTIC_TEXT_PAIRS` whose `surface` is translucent (a
   dark `-wash` token), paints the declared `backdrop` first and composites
   `surface` over it (`source-over`) on a 1×1 canvas before computing WCAG
   contrast.
4. Asserts `SEMANTIC_TEXT_PAIRS` meets its `>= 45` baseline length floor and
   that every entry in `SEMANTIC_TEXT_PAIRS` (50 at `2d94d190`) and every
   remaining entry in `TEXT_PAIRS` clears `CONTRAST_FLOOR` (`3:1`).
5. Asserts each non-default theme visibly recolors live chrome elements.

**User themes:** user stylesheets under `~/.config/vantage/themes/` are not
checked at runtime; [Color Themes](../../../userguide/guides/themes.md)
documents the 3:1 rule and the tested token and step lists for theme authors.

---

## Current values

Verified at `2d94d190`.

| Value | Setting | Defined in |
| :--- | :--- | :--- |
| Minimum contrast ratio | `3` (3:1) | `CONTRAST_FLOOR` in `frontend/src/lib/contrast.ts` |
| Reference color entries | `39` | `REFERENCE_COLORS` in `frontend/src/lib/contrast.ts` |
| Default contrast surfaces | `SURFACE`: `slate-100` / `slate-800`; `SEMANTIC_SURFACE`: `--vantage-surface-subtle` / `--vantage-surface-chrome` | `SURFACE`, `SEMANTIC_SURFACE` in `frontend/src/lib/contrast.ts` |
| Semantic role token list | `50` (`9` surface, `6` text, `4` border/focus, `25` hue, `6` solid) | `SEMANTIC_TOKENS` in `frontend/src/lib/contrast.ts` |
| Semantic text pairs | `50` | `SEMANTIC_TEXT_PAIRS` in `frontend/src/lib/contrast.ts` |
| Legacy ramp text pairs | `5` (`4` light, `1` dark) | `TEXT_PAIRS` in `frontend/src/lib/contrast.ts` |
| Emptied legacy lists | `0` (`ACCENT_ON_CHROME`), `0` (`BANNER_TEXT_PAIRS`) | `frontend/src/lib/contrast.ts` |
| Raw-neutral guard allowlist | `79` exact sites across `11` files | `ALLOWLIST` in `frontend/src/lib/rawNeutralGuard.test.ts` |

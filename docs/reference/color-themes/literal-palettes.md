---
title: "Color themes — literal palette routing and the Slate baseline"
status: accepted
stage: CURRENT
verified: 2026-12-19
verified_commit: 2d94d190
covers:
  - frontend/src/index.css
  - packages/vantage-md/src/mermaidTheme.ts
tags: [frontend, theming, design-system]
summary: "Documents how non-utility literal palettes — @tailwindcss/typography prose, highlight.js code highlighting, scrollbars, and Mermaid diagrams — route through CSS variables while keeping print unthemed and the Slate baseline self-contained."
---

# Color themes — literal palette routing and the Slate baseline

**Status:** Verified 2026-12-19 against `2d94d190`. **Part of:**
[`color-themes.md`](../color-themes.md) · [constellation index](README.md).

**Sibling pages:** [`semantic-tokens.md`](semantic-tokens.md) (Tier 1 ramps &
50 semantic role tokens) · [`delivery.md`](delivery.md) (theme loading, first
paint, precedence) · [`contrast-and-guards.md`](contrast-and-guards.md) (3:1
floor and regression guards).

---

## 1. Prose: restating the typography plugin's palette

`@tailwindcss/typography` inlines `prose-slate` as literal colors into
`--tw-prose-*`. [`frontend/src/index.css`](../../../frontend/src/index.css)
restates each `--tw-prose-*` and `--tw-prose-invert-*` value on `.prose-slate`
as its corresponding `var(--color-slate-*)`, `var(--color-white)`, or
`var(--color-black)`, unlayered so it outranks the plugin's copy in
`@layer utilities`. Two alpha values (dark `kbd` shadow and dark `pre` fill)
stay literal to avoid sub-LSB build drift between `rgb(… / 10%)` and
`color-mix()`. `colorThemeCss.test.ts` verifies the restatement against the
plugin's own source.

Because an unlayered `--tw-prose-*` declaration also outranks the plugin's
invert rules, the block immediately following it re-asserts
`--tw-prose-X: var(--tw-prose-invert-X)` for both `.prose-invert` and
`.dark\:prose-invert:where(.dark, .dark *)`.

---

## 2. Code: highlight.js role rules

The built-in look keeps `highlight.js/styles/github.css` and the existing
`.dark .hljs-*` overrides untouched. Role rules in
[`frontend/src/index.css`](../../../frontend/src/index.css) apply only under
`:root[data-vantage-theme]` (and `:root[data-vantage-theme].dark`), with
`!important` to match the dark overrides they replace. Each
`--vantage-code-<role>` falls back to a step of the theme's own ramps (for
example, keyword to `purple`, string to `green`, title to `blue`), so a theme
that sets only ramps still gets coherent code highlighting. The entire block is
wrapped in `@media screen` so themed pastel syntax colors do not outrank print's
near-white `pre` styles.

---

## 3. Scrollbars and Mermaid diagrams

### 3.1 Scrollbars

The four `::-webkit-scrollbar-thumb` rules in
[`frontend/src/index.css`](../../../frontend/src/index.css) read
`--vantage-scrollbar-thumb` and `--vantage-scrollbar-thumb-hover` with the
original hex colors as fallbacks (`#d1d5db` / `#9ca3af` in light; `#4b5563` /
`#6b7280` in dark). Themes that omit scrollbar variables therefore keep subtle
neutral thumbs without breaking either mode.

### 3.2 Mermaid structural ramp read-back

Mermaid diagrams participate without dedicated CSS variables of their own. In
[`packages/vantage-md/src/mermaidTheme.ts`](../../../packages/vantage-md/src/mermaidTheme.ts):

- Under **Slate** (`data-vantage-theme` absent), `currentMermaidPalette()`
  returns the bare mode key (`default` or `dark`) and passes the exact built-in
  hex palette with no DOM read or conversion.
- Under an active theme, Vantage reads back the seven structural colors Mermaid
  needs from the live `slate` ramp steps the built-in hex values were chosen
  from, and appends `" user"` to the palette cache key whenever
  `data-vantage-theme-source="user"` so a user theme overriding a built-in ID
  never reuses cached diagrams drawn in the built-in's colors.

---

## 4. The Slate baseline and zero-change guarantee

With the built-in look (**Slate**, id `default`) selected, no theme stylesheet
or `data-vantage-theme` attribute is present:

| Piece | Why Slate stays self-contained |
| :--- | :--- |
| Theme stylesheet | Under `default`, `#vantage-color-theme` is absent from `<head>` |
| `data-vantage-theme` | Absent under `default`, so rules gated on it (code roles) match nothing |
| Prose & invert rules | Each restated value matches `@tailwindcss/typography`'s exact `slate`/`white`/`black` step |
| Scrollbars | Variables are unset, so the hex fallbacks apply |
| Mermaid | `currentMermaidPalette()` returns the bare mode key (`default` or `dark`) with no DOM read |
| Semantic defaults | Every ramp-backed `--vantage-*` role resolves straight to Tailwind's default Slate ramps, while `--vantage-text-on-accent` resolves to literal `#ffffff` in both modes (`P1`), incorporating the bounded collapse shifts approved under [`OQ-ST1`](../color-themes.md#why-its-this-way) and the review-UI ramp migration approved under [`OQ-CT2`](../color-themes.md#why-its-this-way) |

---

## 5. Review-mode literals and print boundary

- **Review-mode CSS rules:** inline review highlights, comment cards, heading
  and line anchors, and content-changed flashes in `frontend/src/index.css`
  moved from Tailwind v3 `rgb()` literals onto `--color-*` theme ramps in
  `4d93f05f` ([`OQ-CT2`](../color-themes.md#why-its-this-way)); only the
  `.review-stripe*` rules still retain literal `rgb()` values.
- **Print styles:** `@media print` is intentionally unthemed so printed output
  matches Slate in the same mode and never inherits dark or pastel syntax roles.

---

## Current values

Verified at `2d94d190`.

| Value | Setting | Defined in |
| :--- | :--- | :--- |
| Prose restatement selectors | `.prose-slate`, `.prose-invert`, `.dark\:prose-invert:where(.dark, .dark *)` | `frontend/src/index.css` |
| Code role gate & media query | `:root[data-vantage-theme]` under `@media screen` | `frontend/src/index.css` |
| Scrollbar fallback hexes (light) | `#d1d5db` (thumb), `#9ca3af` (hover) | `frontend/src/index.css` |
| Scrollbar fallback hexes (dark) | `#4b5563` (thumb), `#6b7280` (hover) | `frontend/src/index.css` |
| Mermaid structural read-back | 7 structural colors derived from live `slate` ramp steps | `packages/vantage-md/src/mermaidTheme.ts` |

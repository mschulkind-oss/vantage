---
title: "Color themes — reference constellation index"
status: accepted
stage: CURRENT
verified: 2026-12-19
verified_commit: 2d94d190
covers:
  - frontend/src/index.css
  - frontend/src/lib/colorTheme.ts
  - frontend/src/lib/contrast.ts
  - internal/api/theme_handlers.go
tags: [frontend, theming, config, server]
summary: "Constellation index for Vantage's color theme system: end-to-end architecture diagram, shared vocabulary across pages, reading order, and mechanism ownership beneath docs/reference/color-themes.md."
---

# Color themes — reference constellation

**Status:** Verified 2026-12-19 against `2d94d190`. **Entry point:**
[`docs/reference/color-themes.md`](../color-themes.md) holds the system
overview, governing principles **`P1`–`P5`**, cross-cutting boundaries, and
decision history
([`OQ-CT1`](../color-themes.md#why-its-this-way)–[`OQ-CT6`](../color-themes.md#why-its-this-way),
[`OQ-ST1`](../color-themes.md#why-its-this-way),
[`OQ-ST2`](../color-themes.md#why-its-this-way)).

---

## 1. How the pieces fit together

Theme selection picks one stylesheet (or none for **Slate**), mounts it at the
end of `<head>` so unlayered custom properties outrank `@layer theme`, lets
Tailwind ramps flow into 50 semantic role tokens and four non-utility palettes,
and verifies every rendered ink/surface pair against the 3:1 contrast floor.

```mermaid
flowchart TB
  subgraph select["1. Selection & delivery (delivery.md)"]
    sources["localStorage → config.toml → .vantage.toml → Slate<br/>+ ~/.config/vantage/themes/*.css"]
    link["Single managed link#vantage-color-theme<br/>+ data-vantage-theme on html"]
    sources -->|"initColorTheme() / GET /api/themes"| link
  end

  subgraph tokens["2. Two-tier CSS contract (semantic-tokens.md)"]
    ramps["Tier 1 — --color-* ramps<br/>(monotonic 50..950) & non-utility vars"]
    roles["Tier 2 — 50 --vantage-* semantic roles<br/>(@layer theme :root / .dark;<br/>--vantage-text-on-accent: #ffffff)"]
    inline["66 property-scoped @theme inline bindings"]
    ramps -->|"var() defaults"| roles --> inline
  end

  subgraph literal["3. Literal palettes (literal-palettes.md)"]
    prose[".prose-slate restatement & invert"]
    code["highlight.js code roles (@media screen)"]
    other["Scrollbars & Mermaid slate read-back"]
  end

  subgraph render["4. Rendered UI & guards (contrast-and-guards.md)"]
    dom["Rendered colors in frontend/src/<br/>(+ ramp-only packages/vantage-md/src/)"]
    guards["Static pair & CSS wiring tests,<br/>79-site raw-neutral guard,<br/>real-browser 3:1 contrast e2e"]
    dom --> guards
  end

  link -->|"unlayered overrides"| ramps
  link -->|"optional direct overrides (OQ-ST2)"| roles
  link -->|"gates data-vantage-theme"| code
  ramps --> prose
  ramps --> other
  inline --> dom
  prose --> dom
  code --> dom
  other --> dom
```

---

## 2. Shared vocabulary

Every page in this constellation uses these terms with the same meaning:

- **Built-in look (Slate)** — theme id `"default"`. Mounts no `#vantage-color-theme`
  `<link>` and sets no `data-vantage-theme` attribute, so Tailwind's stock Slate
  ramps and literal fallbacks apply directly.
- **Ramp token (Tier 1)** — a Tailwind v4 color variable
  `--color-<family>-<step>` (such as `--color-slate-500`) plus `--color-white`
  and `--color-black`, ordered monotonically from `50` (lightest) to `950`
  (darkest) ([`semantic-tokens.md` §1](semantic-tokens.md#1-tier-1--color-ramps-and-non-utility-roles)).
- **Semantic role token (Tier 2)** — one of the 50 mode-switching `--vantage-*`
  custom properties declared on `:root` and `.dark` inside `@layer theme` in
  `frontend/src/index.css`. Every default reads a Tier 1 ramp (or `color-mix()`
  over one) except `--vantage-text-on-accent`, which defaults to literal
  `#ffffff` in both modes (`P1`).
- **Property-scoped `@theme inline` binding** — one of the 66 Tailwind v4
  mappings (`--background-color-*`, `--text-color-*`, `--border-color-*`,
  `--ring-color-*`, `--outline-color-*`) that expose semantic tokens as
  single-property utilities without `--color-*` cross-property leakage (`P3`).
- **Managed stylesheet element** — the single `<link id="vantage-color-theme">`
  element appended at the end of `<head>` and swapped on `load` before
  `data-vantage-theme` updates ([`delivery.md` §1](delivery.md#1-built-ins-user-files-and-the-managed-element)).
- **`has_dark` scan** — the server's comment-stripped textual check for
  `:root.dark` or `.dark:root` (up to 1 MiB) that drives the picker's
  `(light only)` label ([`delivery.md` §3](delivery.md#3-light-only-detection)).
- **Semantic surface & backdrop** — the default background (`SEMANTIC_SURFACE`:
  `--vantage-surface-subtle` light, `--vantage-surface-chrome` dark) and the
  opaque canvas painted beneath translucent dark `-wash` surfaces during 3:1
  contrast checks ([`contrast-and-guards.md` §2](contrast-and-guards.md#2-static-contrast-pair-scanning-textcontrasttestts)).
- **Raw-neutral allowlist** — the exact 79-site / 11-file list in
  `rawNeutralGuard.test.ts` that pins every permitted non-semantic `slate-*` or
  `gray-*` utility in `frontend/src/` ([`contrast-and-guards.md` §3.2](contrast-and-guards.md#32-rawneutralguardtestts)).

---

## 3. Reading order and ownership

| # | Page | Owns | Primary files |
| :--- | :--- | :--- | :--- |
| 1 | **[`semantic-tokens.md`](semantic-tokens.md)** | Tier 1 ramps, all 50 Tier 2 `--vantage-*` roles (`--vantage-text-on-accent: #ffffff` exception), 66 `@theme inline` bindings, built-in overrides, `vantage-md` npm boundary (`P1`–`P3`, `P5`) | `frontend/src/index.css`, `frontend/src/themes/*.css`, `packages/vantage-md/src/mermaidTheme.ts` |
| 2 | **[`literal-palettes.md`](literal-palettes.md)** | Non-utility literal palettes routed through variables (`.prose-slate`, highlight.js code roles, scrollbars, Mermaid read-back), review/print boundaries, and the Slate baseline | `frontend/src/index.css`, `packages/vantage-md/src/mermaidTheme.ts` |
| 3 | **[`delivery.md`](delivery.md)** | Built-in `?url` assets, user files and `/api/themes` routes, single managed `<link>` swap, cross-tab sync, first paint without flash, `has_dark` detection, `.vantage.toml` offers and precedence | `frontend/src/lib/colorTheme.ts`, `frontend/src/main.tsx`, `frontend/src/components/SettingsDropdown.tsx`, `internal/api/theme_handlers.go`, `internal/config/config.go`, `internal/server/server.go`, `internal/model/models.go` |
| 4 | **[`contrast-and-guards.md`](contrast-and-guards.md)** | 3:1 minimum contrast floor (`P4`), `SEMANTIC_TEXT_PAIRS` (50) and legacy `TEXT_PAIRS` (5), CSS wiring checks, exact-site raw-neutral guard, real-browser WCAG e2e suite | `frontend/src/lib/contrast.ts`, `frontend/src/lib/textContrast.test.ts`, `frontend/src/lib/colorThemeCss.test.ts`, `frontend/src/lib/rawNeutralGuard.test.ts`, `frontend/e2e/color_theme_contrast.spec.ts` |

## 4. Cross-cutting references

- **Author guide:** [Color Themes](../../../userguide/guides/themes.md)
- **Repository config contract:** [`repo-config.md`](../repo-config.md)
- **Published npm package boundary:** [`vantage-md-consumer-surface.md`](../vantage-md-consumer-surface.md)
- **Server global routes & user config loading:** [`technical_spec.md`](../../design/technical_spec.md)

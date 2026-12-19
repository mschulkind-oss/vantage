---
title: "Color themes — a runtime palette over the colors the app already uses"
status: accepted
stage: CURRENT
verified: 2026-12-19
verified_commit: 2d94d190
covers:
  - frontend/src/lib/colorTheme.ts
  - frontend/src/main.tsx
  - frontend/src/components/SettingsDropdown.tsx
  - frontend/src/index.css
  - frontend/src/lib/contrast.ts
  - frontend/src/lib/textContrast.test.ts
  - frontend/src/lib/colorThemeCss.test.ts
  - frontend/src/lib/rawNeutralGuard.test.ts
  - frontend/src/themes/catppuccin.css
  - frontend/src/themes/gruvbox.css
  - frontend/src/themes/lila.css
  - frontend/src/themes/nord.css
  - frontend/src/themes/solarized.css
  - frontend/src/themes/tokyo-night.css
  - frontend/e2e/color_theme_contrast.spec.ts
  - packages/vantage-md/src/mermaidTheme.ts
  - internal/api/theme_handlers.go
  - internal/api/api.go
  - internal/config/config.go
  - internal/server/server.go
  - internal/model/models.go
tags: [frontend, theming, config, server]
summary: "Entry point for Vantage's two-tier color theme system: Tailwind --color-* ramps underneath, 50 mode-switching --vantage-* semantic role tokens layered above them via @layer theme and @theme inline, runtime single-<link> delivery, and 3:1 contrast enforcement."
---

# Color themes — a runtime palette over the colors the app already uses

**Status:** Verified 2026-12-19 against `2d94d190`. Inside the `covers:`
perimeter, the semantic-token graduating commit updated only comments in
[`frontend/src/index.css`](../../frontend/src/index.css),
[`frontend/src/lib/contrast.ts`](../../frontend/src/lib/contrast.ts), and
[`frontend/src/lib/rawNeutralGuard.test.ts`](../../frontend/src/lib/rawNeutralGuard.test.ts)
to point at this reference constellation, so the behavior described is
`2d94d190`'s, unchanged. This constellation replaces both
`docs/design/color-themes.md` and `docs/design/semantic-color-tokens.md`, whose
histories are in git. MEASURED: the CSS wiring, contrast-pair, and raw-neutral
regression suites (`colorThemeCss.test.ts`, `textContrast.test.ts`,
`rawNeutralGuard.test.ts` — 168 tests) pass on this tree; the remaining frontend
DOM suites (`colorTheme.test.ts`, `SettingsDropdown.test.tsx`), the Go theme
suites in `internal/api` and `internal/config`, and the browser contrast guard
(`frontend/e2e/color_theme_contrast.spec.ts`) run in CI.

A color theme is a CSS stylesheet that sets custom properties on `:root` (light)
and `:root.dark` (dark — the class the app toggles for light/dark mode). Only
the active theme's stylesheet is in the page. The styling contract has two
public tiers ([OQ-CT1](#why-its-this-way), [OQ-ST2](#why-its-this-way)):
Tailwind v4's `--color-<family>-<step>` color ramps underneath, and 50
mode-switching `--vantage-*` semantic role tokens layered above them in
`@layer theme` and bound to property-scoped utilities via `@theme inline`.
Every semantic default reads `var(--color-*)` (or a `color-mix()` over one)
inside `@layer theme` **with one deliberate exception**:
`--vantage-text-on-accent` defaults to literal `#ffffff` in both modes so
changing `--color-white` does not change accent-button text. An unlayered
ramp-only theme therefore recolors every ramp-backed role automatically without
editing components, while themes that want non-white ink on solid accent/danger
buttons — or bespoke surface/accent overrides — set `--vantage-*` tokens
directly. With the built-in look (**Slate**) selected, no theme stylesheet or
attribute is present in the page.

```mermaid
flowchart TB
  ramps["Tier 1 — Color ramps<br/>--color-slate-*, --color-blue-*, --color-white, …"] -->|"var() defaults inside @layer theme<br/>(except --vantage-text-on-accent: #ffffff)"| sem["Tier 2 — 50 Semantic role tokens<br/>--vantage-surface-chrome, --vantage-text-muted, …"]
  themes["Active theme stylesheet<br/>unlayered :root / :root.dark"] -->|"override ramps"| ramps
  themes -->|"optional direct overrides (OQ-ST2)"| sem
  sem -->|"@theme inline (66 property-scoped bindings)"| jsx["App components in frontend/src/<br/>bg-surface-chrome, text-muted, border-default"]
```

---

## 1. Governing principles

Preserved verbatim from the retired design (`docs/design/semantic-color-tokens.md`,
verified against `2d94d190`) with links updated to this constellation:

- **P1. Ramps stay underneath, never replaced.** Every semantic token defaults
  to `var(--color-<family>-<step>)` (or a `color-mix()` over one) except
  `--vantage-text-on-accent` ([`semantic-tokens.md` §2.2](color-themes/semantic-tokens.md#22-neutral-text-6-tokens-and-borders--focus-4-tokens)). Any theme
  written against today's ramp contract keeps recoloring migrated components
  with zero edits.
- **P2. One semantic class carries both modes.** Migrated JSX writes
  `bg-surface-chrome text-muted border-default`, never `dark:` pairs for
  semantic roles. `.dark` flips the custom property once in
  [`frontend/src/index.css`](../../frontend/src/index.css).
- **P3. Property-scoped utilities prevent cross-role misuse.** Tailwind v4
  `@theme inline` binds every utility strictly through its property namespace
  (`--background-color-*`, `--text-color-*`, `--border-color-*`,
  `--ring-color-*`, `--outline-color-*`), never `--color-*`, so cross-property
  classes such as `bg-muted`, `text-surface`, or `bg-focus` are never generated.
- **P4. Contrast never regresses below 3:1.** Every foreground/background role
  pair in `SEMANTIC_TEXT_PAIRS` ([`contrast-and-guards.md` §2](color-themes/contrast-and-guards.md#2-static-contrast-pair-scanning-textcontrasttestts))
  — including translucent `-wash` surfaces composited over named neutral
  backdrops — clears `CONTRAST_FLOOR` (`3:1` in
  [`contrast.ts`](../../frontend/src/lib/contrast.ts)) in Slate and every
  built-in theme.
- **P5. Published `vantage-md` stays host-independent.** Components shipped in
  `packages/vantage-md` never rely on host-only `@theme inline` utilities that
  external npm consumers do not load
  ([`vantage-md-consumer-surface.md`](vantage-md-consumer-surface.md)).

---

## 2. Reference constellation

This reference is split into a directory constellation
([`color-themes/README.md`](color-themes/README.md)) so each mechanism can be
verified on its own:

| Page | Owns | Key files |
| :--- | :--- | :--- |
| **[`color-themes/README.md`](color-themes/README.md)** | Directory hub and reading order across the mechanism pages | Constellation index |
| **[`color-themes/semantic-tokens.md`](color-themes/semantic-tokens.md)** | Tier 1 ramps & non-utility roles, all 50 Tier 2 `--vantage-*` role tokens & 66 `@theme inline` bindings, `--vantage-text-on-accent` decoupling, built-in overrides, `vantage-md` npm boundary | `frontend/src/index.css`, `frontend/src/themes/*.css`, `packages/vantage-md/src/mermaidTheme.ts` |
| **[`color-themes/literal-palettes.md`](color-themes/literal-palettes.md)** | Routing non-utility literal palettes through variables (`.prose-slate`, highlight.js code roles, scrollbars) and the Slate baseline | `frontend/src/index.css`, `packages/vantage-md/src/mermaidTheme.ts` |
| **[`color-themes/delivery.md`](color-themes/delivery.md)** | Built-in `?url` assets, user theme directory & API routes, managed `<link>` swap, cross-tab sync, first paint without flash, `has_dark` light-only detection, `.vantage.toml` repository offers & precedence | `frontend/src/lib/colorTheme.ts`, `frontend/src/main.tsx`, `frontend/src/components/SettingsDropdown.tsx`, `internal/api/theme_handlers.go`, `internal/config/config.go`, `internal/server/server.go`, `internal/model/models.go` |
| **[`color-themes/contrast-and-guards.md`](color-themes/contrast-and-guards.md)** | 3:1 minimum contrast floor (`P4`), `SEMANTIC_TEXT_PAIRS` & legacy `TEXT_PAIRS`, CSS wiring invariants, exact-site raw-neutral regression guard, browser contrast e2e suite | `frontend/src/lib/contrast.ts`, `frontend/src/lib/textContrast.test.ts`, `frontend/src/lib/colorThemeCss.test.ts`, `frontend/src/lib/rawNeutralGuard.test.ts`, `frontend/e2e/color_theme_contrast.spec.ts` |

**Reads with:** [`repo-config.md`](repo-config.md) (`.vantage.toml`'s reader
contract and how top-level `theme` sits beside `[starred]`, `[check]`, and
`[planning]`), [`vantage-md-consumer-surface.md`](vantage-md-consumer-surface.md)
(published npm CSS boundary keeping `packages/vantage-md/src/` independent of
host `@theme inline` utilities),
[`technical_spec.md`](../design/technical_spec.md) (`ScopeGlobal` API routes and
user config loading), and for readers and theme authors:
[Color Themes](../../userguide/guides/themes.md).

---

## 3. Known gaps and boundaries

- **Review-stripe literals in `frontend/src/index.css`**: inline review
  highlights, comment cards, anchors, and content-changed flashes moved from
  Tailwind v3 `rgb()` literals onto `--color-*` theme ramps in `4d93f05f`
  ([OQ-CT2](#why-its-this-way)), so they recolor under every theme; the
  `.review-stripe*` rules in plain CSS still retain literal `rgb()` values.
- **Line-scoped static scanning**: `textContrast.test.ts` checks same-element
  ink/surface class lists (falling back to `SEMANTIC_SURFACE` when no `bg-*`
  appears on that line) rather than reconstructing ancestor DOM trees across
  components ([`contrast-and-guards.md`](color-themes/contrast-and-guards.md)).
- **`packages/vantage-md/src/` stays on standard Tailwind ramps** (`P5`).
- **Print** is intentionally unthemed: a themed page prints identically to the
  built-in look in the same mode.
- **Static exports** carry built-ins only ([`delivery.md`](color-themes/delivery.md)).
- **User theme display names**: `ThemeInfo.Name` equals `ThemeInfo.ID` (the file
  stem), carried as a separate field in the `/api/themes` wire format.
- **Tailwind variable-name coupling**: Tier 1 rests on Tailwind's `--color-*`
  variable names; a Tailwind major renaming them breaks ramp themes and is
  mitigated by documenting every family in the user guide.
- **New unthemed families**: a component adopting an unlisted family (such as
  `teal`) is unthemed until themes set it and the user guide's role table adds
  it.
- **Equal specificity on `:root`**: tone variables in the directive stylesheet
  also declare on `:root`, so a theme wins only because `#vantage-color-theme`
  is appended at the end of `<head>`. Any lazily-loaded `:root` stylesheet must
  preserve that order.
- **Remote CSS fetches**: user stylesheets are served to anyone who can reach
  the server and CSS can fetch remote fonts or images; because user themes come
  only from the reader's own config directory (never from repositories,
  [OQ-CT6](#why-its-this-way)), this is noted rather than mitigated.

---

## Current values

Summary index verified at `2d94d190` (detailed per-mechanism values live in each
constellation page):

| Value | Setting | Owned by |
| :--- | :--- | :--- |
| Built-in default id / label | `"default"` / `"Slate"` | [`delivery.md`](color-themes/delivery.md) |
| Shipped built-in theme ids | `catppuccin`, `gruvbox`, `lila`, `nord`, `solarized`, `tokyo-night` | [`delivery.md`](color-themes/delivery.md) |
| Semantic role tokens (`@layer theme`) | `50` `--vantage-*` variables (`9` surface, `6` text, `4` border/focus, `25` hue, `6` solid) | [`semantic-tokens.md`](color-themes/semantic-tokens.md) |
| Property-scoped `@theme inline` bindings | `66` (`25` bg, `16` text, `13` border, `11` ring, `1` outline) | [`semantic-tokens.md`](color-themes/semantic-tokens.md) |
| Minimum contrast floor & tracked pairs | `3:1` (`50` `SEMANTIC_TEXT_PAIRS`, `5` legacy `TEXT_PAIRS`, `0` `ACCENT_ON_CHROME`, `0` `BANNER_TEXT_PAIRS`) | [`contrast-and-guards.md`](color-themes/contrast-and-guards.md) |
| Raw-neutral allowlist | `79` exact sites across `11` files | [`contrast-and-guards.md`](color-themes/contrast-and-guards.md) |
| User themes directory | `~/.config/vantage/themes` (`$XDG_CONFIG_HOME/vantage/themes`) | [`delivery.md`](color-themes/delivery.md) |

---

## Why it's this way

Rulings and rejected alternatives preserved from the designs this constellation
replaced (`docs/design/color-themes.md` and `docs/design/semantic-color-tokens.md`,
2026-09-21 through 2026-12-19), keeping every id cited by sibling documents,
code comments, and roadmaps.

| ID | Ruling | Date |
| :--- | :--- | :--- |
| OQ-CT1 | **Ramps first, semantic tokens above them.** The system recolors Tailwind's existing color ramps directly rather than rewriting components onto semantic tokens first; semantic tokens are ruled as a separate layer defined over the ramps so existing ramp-based themes keep working ([`semantic-tokens.md`](color-themes/semantic-tokens.md)) | 2026-09-21 |
| OQ-CT2 | **Convert the review UI's literals**, accepting the slight shift in the built-in look, in a PR that does only that and carries before/after screenshots — so the shift is reviewed on its own rather than hidden inside a larger change ([§3](#3-known-gaps-and-boundaries)) | 2026-09-21 |
| OQ-CT3 | The settings control stays **Colors**, avoiding collision with Light/Dark, which the user guide already calls themes ([`delivery.md`](color-themes/delivery.md#1-built-ins-user-files-and-the-managed-element)) | 2026-09-21 |
| OQ-CT4 | **Repository default narrowed to an offer.** A repository may name a default in `.vantage.toml` but never overrides the reader; precedence is browser choice → user `config.toml` → repository `.vantage.toml` → Slate ([`delivery.md`](color-themes/delivery.md#4-repository-offered-defaults)) | 2026-09-21 |
| OQ-CT5 | **Ship maintained built-in palettes** (originally Catppuccin and Lila, now six) so the project exercises its own contract and keeps the user guide's worked example honest ([`delivery.md`](color-themes/delivery.md#1-built-ins-user-files-and-the-managed-element)) | 2026-09-21 |
| OQ-CT6 | **A — Keep `.vantage.toml` name-only.** Repositories may only name a built-in or user-installed theme and may not ship custom CSS theme files, avoiding untrusted CSS and trust prompts ([`delivery.md`](color-themes/delivery.md#4-repository-offered-defaults)) | 2026-12-15 |
| OQ-ST1 | **A — Bounded collapse to 50 semantic roles with visual review.** Collapse drifting utility pairings onto the 50 roles the app actually needs rather than maintaining ~90+ zero-shift tokens, verifying Slate look shifts via before/after review in both light and dark modes ([`semantic-tokens.md`](color-themes/semantic-tokens.md#2-tier-2--semantic-role-tokens---vantage-)) | 2026-12-18 |
| OQ-ST2 | **A — Public two-tier contract.** Keep ramp-only themes working unchanged and allow built-in and user themes to override `--vantage-*` semantic role tokens directly, documented in `userguide/guides/themes.md` ([`semantic-tokens.md`](color-themes/semantic-tokens.md#3-wiring-direct-overrides-and-boundaries)) | 2026-12-18 |
| — | **Runtime CSS variables over a semantic-token rewrite first:** recoloring Tailwind's existing variables shipped theming with zero component edits and kept Slate pixel-identical ([`literal-palettes.md`](color-themes/literal-palettes.md#4-the-slate-baseline-and-zero-change-guarantee)) | 2026-09-21 |
| — | **Property-scoped `@theme inline` over plain `@theme` or `bg-[var(…)]` (`P3`):** plain `@theme` freezes values on `:root` and breaks scoped `.dark` subtrees; arbitrary `var()` classes weaken `tailwind-merge` and bloat JSX; `--color-*` leaks utilities across properties ([`semantic-tokens.md`](color-themes/semantic-tokens.md#3-wiring-direct-overrides-and-boundaries)) | 2026-12-18 |
| — | **Decoupled canvas/chrome, decoupled `--vantage-text-on-accent`, and `hover:bg-surface-inverted/90`:** separating `--vantage-surface` from `--vantage-surface-chrome` and `#ffffff` button ink from `--color-white` eliminates ramp-order inversions and light-canvas collisions; inverted buttons use `/90` opacity instead of a 51st token ([`semantic-tokens.md`](color-themes/semantic-tokens.md#2-tier-2--semantic-role-tokens---vantage-)) | 2026-12-19 |
| — | **Rejected alternatives:** build-time `@theme` bundles (embedded binary cannot accept user themes without rebuild), all themes scoped in the page (requires rewriting arbitrary user selectors), TOML/JSON color schemas (duplicates validation across two languages and loses CSS `color-mix()` / `oklch()`), CSS filters (recolor images and diagrams along with chrome), and using host `@theme inline` utilities inside `packages/vantage-md/src/` (would break external npm consumers, `P5`) | 2026-09-21 – 2026-12-18 |

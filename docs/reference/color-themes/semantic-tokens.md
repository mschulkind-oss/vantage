---
title: "Color themes — two-tier token contract"
status: accepted
stage: CURRENT
verified: 2026-12-19
verified_commit: 2d94d190
covers:
  - frontend/src/index.css
  - frontend/src/themes/catppuccin.css
  - frontend/src/themes/gruvbox.css
  - frontend/src/themes/lila.css
  - frontend/src/themes/nord.css
  - frontend/src/themes/solarized.css
  - frontend/src/themes/tokyo-night.css
  - packages/vantage-md/src/mermaidTheme.ts
tags: [frontend, theming, design-system]
summary: "Specifies the Tier 1 --color-* ramp contract, the 50 Tier 2 --vantage-* semantic role tokens and 66 @theme inline bindings, the --vantage-text-on-accent literal exception, built-in direct semantic overrides, and the vantage-md package boundary."
---

# Color themes — two-tier token contract

**Status:** Verified 2026-12-19 against `2d94d190`. **Part of:**
[`color-themes.md`](../color-themes.md) · [constellation index](README.md) — see
the hub for governing principles `P1`–`P5` and decision history
([`OQ-CT1`](../color-themes.md#why-its-this-way),
[`OQ-ST1`](../color-themes.md#why-its-this-way),
[`OQ-ST2`](../color-themes.md#why-its-this-way)).

**Sibling pages:** [`literal-palettes.md`](literal-palettes.md) (prose, code,
scrollbars, Slate baseline) · [`delivery.md`](delivery.md) (theme loading,
first paint, `has_dark`, repository defaults) ·
[`contrast-and-guards.md`](contrast-and-guards.md) (3:1 floor and regression
guards).

---

## 1. Tier 1 — Color ramps and non-utility roles

A theme stylesheet declares CSS custom properties on `:root` (light) and
`:root.dark` (dark). Tier 1 covers Tailwind's ramps and the non-utility roles:

- **The ramps**: `--color-<family>-<step>` for `slate` (neutral surfaces and
  text), `blue` (accent), `purple` (review, secondary accent), `red` (danger),
  `amber` (warning), `green` (success), and the minor families `gray`, `indigo`,
  `emerald`, `yellow`, and `orange`. Each ramp must stay monotonic in Tailwind's
  order (`50` lightest to `950` darkest) because every ramp-backed semantic
  default and raw-ramp utility relies on that ordering (`P1`).
- **`--color-white` and `--color-black`**: light-tinted themes may tint
  `--color-white` for light page surfaces without altering solid accent/danger
  button ink, because `--vantage-text-on-accent` defaults to literal `#ffffff`
  rather than `var(--color-white)` ([§2](#2-tier-2--semantic-role-tokens---vantage-)).
  Changing `--color-white` therefore does **not** change accent-button text.
- **Tones**: `--vantage-tone-<tone>-{accent,ink,wash,chip}`, declared in
  `packages/vantage-md`'s directive stylesheet.
- **Code roles**:
  `--vantage-code-{fg,comment,keyword,string,number,title,tag,attr,builtin,meta,addition,deletion}`.
- **Scrollbars**: `--vantage-scrollbar-thumb` and
  `--vantage-scrollbar-thumb-hover`.

Mermaid diagrams participate without variables of their own, reading back seven
structural colors from the live `slate` ramp
([`literal-palettes.md` §3.2](literal-palettes.md#32-mermaid-structural-ramp-read-back)).

---

## 2. Tier 2 — Semantic role tokens (`--vantage-*`)

[`frontend/src/index.css`](../../../frontend/src/index.css#L39-L280) declares
**50** mode-switching `--vantage-*` custom properties inside `@layer theme` on
`:root` (light) and `.dark` (dark), bound to **66** Tailwind v4 utilities
through property-scoped `@theme inline` namespaces (`P2`, `P3`). Every token
except `--vantage-text-on-accent` defaults to a `--color-*` ramp variable (or a
`color-mix()` over one).

### 2.1 Neutral surfaces (9 tokens)

| CSS variable | Utility | Light default | Dark default | Role |
| :--- | :--- | :--- | :--- | :--- |
| `--vantage-surface` | `bg-surface` | `var(--color-white)` | `var(--color-slate-900)` | Reading pane and primary content canvas |
| `--vantage-surface-backdrop` | `bg-surface-backdrop` | `var(--color-slate-50)` | `var(--color-slate-900)` | Outer app shell, work board backdrop, recessed gutters |
| `--vantage-surface-chrome` | `bg-surface-chrome` | `var(--color-white)` | `var(--color-slate-800)` | Sidebar, top bar, cards, popovers, dropdowns, modals |
| `--vantage-surface-subtle` | `bg-surface-subtle` | `var(--color-slate-100)` | `var(--color-slate-700)` | Neutral chips, raised list headers, subtle wells |
| `--vantage-surface-hover` | `bg-surface-hover` | `var(--color-slate-100)` | `var(--color-slate-700)` | Resting button/row hover fill |
| `--vantage-surface-hover-subtle` | `bg-surface-hover-subtle` | `var(--color-slate-50)` | `color-mix(in oklab, var(--color-slate-700) 50%, transparent)` | Soft table/card row hover |
| `--vantage-surface-strong` | `bg-surface-strong` | `var(--color-slate-200)` | `var(--color-slate-700)` | Pressed controls, `<kbd>` caps, hover on subtle chips |
| `--vantage-surface-inverted` | `bg-surface-inverted` | `var(--color-slate-900)` | `var(--color-slate-100)` | Tooltips, inverted tags, inverted buttons (`hover:bg-surface-inverted/90`) |
| `--vantage-surface-scrim` | `bg-surface-scrim` | `color-mix(in oklab, var(--color-black) 50%, transparent)` | `color-mix(in oklab, var(--color-black) 50%, transparent)` | Modal and mobile-sidebar backdrops |

### 2.2 Neutral text (6 tokens) and borders / focus (4 tokens)

| CSS variable | Utilities | Light default | Dark default | Role |
| :--- | :--- | :--- | :--- | :--- |
| `--vantage-text-primary` | `text-primary` | `var(--color-slate-900)` | `var(--color-slate-100)` | Headings, titles, primary labels, active tabs |
| `--vantage-text-body` | `text-body` | `var(--color-slate-700)` | `var(--color-slate-200)` | Standard UI copy, tree labels, menu items |
| `--vantage-text-secondary` | `text-secondary` | `var(--color-slate-600)` | `var(--color-slate-300)` | Secondary metadata, toolbar icons |
| `--vantage-text-muted` | `text-muted` | `var(--color-slate-500)` | `var(--color-slate-400)` | Timestamps, breadcrumbs, captions, placeholders |
| `--vantage-text-inverted` | `text-inverted` | `var(--color-white)` | `var(--color-slate-900)` | Ink on `--vantage-surface-inverted` |
| `--vantage-text-on-accent` | `text-on-accent` | `#ffffff` | `#ffffff` | Ink on `-solid` accent/danger buttons; **literal exception to ramp-backed defaults (`P1`)** |
| `--vantage-border-subtle` | `border-subtle`, `divide-subtle` | `var(--color-slate-100)` | `var(--color-slate-700)` | Hairline row dividers and inner separators |
| `--vantage-border` | `border-default`, `divide-default` | `var(--color-slate-200)` | `var(--color-slate-700)` | Panel, card, sidebar, header, and popover borders |
| `--vantage-border-strong` | `border-strong`, `divide-strong` | `var(--color-slate-300)` | `var(--color-slate-600)` | Inputs, checkboxes, outlined buttons |
| `--vantage-focus-ring` | `ring-focus`, `outline-focus` | `var(--color-blue-500)` | `var(--color-blue-500)` | Keyboard focus rings and `focus-visible` outlines |

### 2.3 Semantic hues (31 tokens across 5 hues)

The 5 semantic hues map onto Tier 1 families: `accent` (`blue`), `review`
(`purple`), `danger` (`red`), `warning` (`amber`), and `success` (`green`). Each
hue provides 5 core roles (`25` tokens) plus `6` solid fill tokens:

| Token pattern | Utilities | Light default | Dark default | Exceptions |
| :--- | :--- | :--- | :--- | :--- |
| `--vantage-<h>-ink` | `text-<h>`, `border-<h>-strong`, `ring-<h>-strong` | `var(--color-<f>-600)` | `var(--color-<f>-400)` | `warning` light = `amber-700`, `success` light = `green-700` (clears 3:1 floor) |
| `--vantage-<h>-ink-strong` | `text-<h>-strong` | `var(--color-<f>-700)` | `var(--color-<f>-300)` | `accent` dark = `blue-400` |
| `--vantage-<h>-wash` | `bg-<h>-wash` | `var(--color-<f>-50)` | `color-mix(in oklab, var(--color-<f>-900) 30%, transparent)` | — |
| `--vantage-<h>-wash-hover` | `bg-<h>-wash-hover` | `var(--color-<f>-100)` | `color-mix(in oklab, var(--color-<f>-900) 45%, transparent)` | — |
| `--vantage-<h>-border` | `border-<h>`, `divide-<h>`, `ring-<h>` | `var(--color-<f>-200)` | `var(--color-<f>-700)` | `warning` dark = `amber-800` |
| `--vantage-{accent,danger}-solid` | `bg-{accent,danger}-solid` | `var(--color-{blue,red}-600)` | `var(--color-{blue,red}-600)` | `lila.css` overrides dark `--vantage-accent-solid` only (`blue-700`) for `#ffffff` contrast (`danger` keeps `red-600`) |
| `--vantage-{accent,danger}-solid-hover` | `bg-{accent,danger}-solid-hover` | `var(--color-{blue,red}-700)` | `var(--color-{blue,red}-700)` | `lila.css` overrides dark `--vantage-accent-solid-hover` only (`blue-800`; `danger` keeps `red-700`) |
| `--vantage-{warning,success}-solid` | `bg-{warning,success}-solid` | `var(--color-{amber,green}-500)` | `var(--color-{amber,green}-500)` | Status dots |

---

## 3. Wiring, direct overrides, and boundaries

- **Cascade order:** `:root` and `.dark` inside `@layer theme` have equal
  specificity `(0, 1, 0)`; `.dark` is declared *after* `:root` so dark mode wins
  by source order, while any unlayered theme stylesheet (`#vantage-color-theme`)
  outranks `@layer theme` regardless of `<head>` order.
- **Property-scoped `@theme inline` (`P3`):** `frontend/src/index.css` declares
  **66** bindings (`25` `--background-color-*`, `16` `--text-color-*`, `13`
  `--border-color-*`, `11` `--ring-color-*`, `1` `--outline-color-*`) and never
  declares `--color-*`. `inline` keeps `var(--vantage-*)` live on scoped `.dark`
  subtrees, compiles opacity modifiers (`bg-surface-chrome/90`,
  `hover:bg-surface-inverted/90`) via `color-mix(in oklab, …)`, and avoids
  `tailwind-merge` font-size collisions (no `text-base` or `text-default`).
- **Built-in direct semantic overrides ([`OQ-ST2`](../color-themes.md#why-its-this-way)):**
  - [`lila.css`](../../../frontend/src/themes/lila.css) overrides 4 tokens in
    both modes: `--vantage-surface`, `--vantage-surface-chrome` (recessing dark
    chrome to `#181825` below `#1e1e2e` content while keeping `slate-800` and
    `slate-900` monotonic), `--vantage-accent-solid` (`blue-600` light /
    `blue-700` dark), and `--vantage-accent-solid-hover` (`blue-700` light /
    `blue-800` dark).
  - [`catppuccin.css`](../../../frontend/src/themes/catppuccin.css),
    [`gruvbox.css`](../../../frontend/src/themes/gruvbox.css),
    [`solarized.css`](../../../frontend/src/themes/solarized.css), and
    [`tokyo-night.css`](../../../frontend/src/themes/tokyo-night.css) set
    `--vantage-text-on-accent: #ffffff` explicitly (in addition to
    `catppuccin.css`'s Tier 1 tone, code, and scrollbar variables).
  - [`nord.css`](../../../frontend/src/themes/nord.css) declares no
    `--vantage-*` variables at all (neither semantic role tokens nor
    tone/code/scrollbar overrides), exercising pure Tier 1 ramp compatibility.
  - User-facing guidance for optional semantic overrides lives in
    [Color Themes](../../../userguide/guides/themes.md).
- **What stays off semantic tokens by design:**
  - `packages/vantage-md/src/` stays on standard Tailwind utilities (`P5`); in
    [`MermaidDiagram.tsx`](../../../packages/vantage-md/src/MermaidDiagram.tsx),
    `slate` and `amber` replaced the former `gray-*` and `yellow-*` utilities
    while `white` and `black` utilities (`bg-white`, `bg-white/95`,
    `bg-white/90`, `bg-black/50`) remain in use.
  - Markdown `.prose-slate` modifiers ([`literal-palettes.md` §1](literal-palettes.md#1-prose-restating-the-typography-plugins-palette)),
    decorative multi-stop gradients, and the exact allowlisted sites pinned in
    [`rawNeutralGuard.test.ts`](../../../frontend/src/lib/rawNeutralGuard.test.ts)
    remain on ramp utilities.

---
title: "Semantic color tokens — one named layer above the color ramps"
date: 2026-12-18
status: accepted
stage: BUILT
next: "Graduate the built vocabulary into docs/reference/color-themes.md; new components paint through --vantage-* roles"
tags: [frontend, theming, design-system, contrast]
summary: "Defines a 50-token semantic CSS vocabulary layered over Vantage's existing Tailwind color ramps, inventories all 2,477 current utility occurrences and 197 light/dark pairings, bounds built-in Slate look shifts, and sequences migration across nine PRs."
vantage:
  status-chip: true
---

# Semantic color tokens — one named layer above the color ramps

**Status:** 2026-12-18. Design accepted ([`OQ-ST1`](#OQ-ST1) = A, [`OQ-ST2`](#OQ-ST2) = A). Built: PRs 0–8 are in the tree. Inventory verified against `4d93f05f`.

> **In short.** Components should name *what a color means* (`bg-surface-chrome`,
> `text-muted`, `border-default`) rather than repeating light and dark Tailwind
> ramp steps at every call site. Defining 50 `--vantage-*` custom properties
> directly over the existing `--color-*` ramps gives every component one
> mode-aware class while keeping every existing theme working unchanged.

**Why it matters.** Across 54 source files, 2,477 color utility occurrences have
drifted into 197 distinct light/dark pairings — eleven neutral text pairings and
twelve neutral border pairings — and built-in themes already bend ramp order
([`lila.css`](../../frontend/src/themes/lila.css#L107-L113)) or overload
`--color-white`
([`catppuccin.css`](../../frontend/src/themes/catppuccin.css)) to work around
colliding roles.

**The shape.** Three layers: Tailwind's `--color-*` ramps underneath, 50
mode-switching `--vantage-*` role tokens in `@layer theme`, and Tailwind v4
`@theme inline` property-scoped utilities in JSX.

**Cost.** Nine migration PRs touching 52 component/page files (51 in
`frontend/src/` plus `MermaidDiagram.tsx` in `packages/vantage-md/src/`), a
temporary dual-scanner contrast guard while legacy and semantic utilities
coexist, and a policy-bounded shift on minority drifting pairings under Slate.

**Start at [§3](#3-the-semantic-token-vocabulary)** — the 50-token vocabulary.
The shift bounds, contrast guard, and PR sequence fall out of it.

**Settled rulings:** [OQ-ST1](#decision-ledger) (A — bounded collapse to the right number of roles, verified via before/after visual review and iteration), [OQ-ST2](#decision-ledger) (A — public two-tier contract giving themes full freedom to override semantic tokens).

**Reads with:** [`color-themes.md`](../reference/color-themes.md) (standing ramp
contract and prior color-theme rulings),
[`vantage-md-consumer-surface.md`](../reference/vantage-md-consumer-surface.md)
(published npm CSS boundary), and
[`themes.md`](../../userguide/guides/themes.md) (author-facing theme guide).

---

## 1. Verdict and governing principles

Standing ruling [`OQ-CT1`](../reference/color-themes.md#why-its-this-way) sets
the direction: semantic tokens sit *above* the existing color ramps, never
instead of them, and components migrate one area of the app per PR after the
vocabulary is settled. Both remaining policy questions
([OQ-ST1](#decision-ledger) and [OQ-ST2](#decision-ledger)) are now ruled by the
owner in the [Decision Ledger](#decision-ledger).

### Defined terms

- **Ramp token** — a Tailwind v4 color variable `--color-<family>-<step>` (for
  example `--color-slate-500`), owned by the color-theme contract in
  [`color-themes.md` §1](../reference/color-themes.md#1-the-color-contract).
- **Semantic role token** *(coined here)* — a mode-switching CSS custom property
  `--vantage-<role>` (for example `--vantage-surface-chrome`,
  `--vantage-text-muted`) whose default value is a ramp token or `color-mix()`
  over a ramp token, bound to a property-scoped Tailwind utility. It is *not* a
  literal hex palette and does not replace the ramps.
- **Collapse snap** *(coined here)* — the change in rendered color on the
  built-in **Slate** look when a minority drifting utility pairing (such as
  `border-slate-200 dark:border-slate-600`) migrates to a canonical semantic
  token whose default differs by one ramp step in one mode.
- **Dual-scanner bridge** *(coined here)* — the transitional state of
  [`textContrast.test.ts`](../../frontend/src/lib/textContrast.test.ts) and
  [`color_theme_contrast.spec.ts`](../../frontend/e2e/color_theme_contrast.spec.ts)
  that enforces the 3:1 contrast floor across both legacy ramp utilities and new
  semantic utilities simultaneously while files migrate PR by PR.

### Principles

- **P1. Ramps stay underneath, never replaced.** Every semantic token defaults
  to `var(--color-<family>-<step>)` (or a `color-mix()` over one) except
  `--vantage-text-on-accent` ([§3.2](#32-neutral-text-6-tokens)). Any theme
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
  pair in `SEMANTIC_TEXT_PAIRS` ([§5.2](#52-the-dual-scanner-bridge-during-migration))
  — including translucent `-wash` surfaces composited over named neutral
  backdrops — clears `CONTRAST_FLOOR` (`3:1` in
  [`contrast.ts`](../../frontend/src/lib/contrast.ts)) in Slate and every
  built-in theme.
- **P5. Published `vantage-md` stays host-independent.** Components shipped in
  `packages/vantage-md` never rely on host-only `@theme inline` utilities that
  external npm consumers do not load
  ([`vantage-md-consumer-surface.md`](../reference/vantage-md-consumer-surface.md)).

---

## 2. Current-state inventory

Measured against commit `4d93f05f` over all non-test `.ts`/`.tsx` files in
`frontend/src/` and `packages/vantage-md/src/` (excluding `*.test.*`,
`*.spec.*`, `src/test/*`, comments, `contrast.ts` reference tables, `prose-*`
typography modifiers, and non-palette keywords `transparent`/`current`/`inherit`):

- **2,477** named Tailwind color utility occurrences across **54** files: **51**
  files (`2,359` utilities) in `frontend/src/` and **3** files (`118` utilities)
  in `packages/vantage-md/src/` (up from the 1,368 counted on 2026-09-21 as
  Planning, Work, and Scan Analysis pages landed).
- **1,151** line-matched light/dark pair occurrences (`2,302` utilities) across
  **197 distinct pairings**, plus **175** solo utility occurrences across **63**
  distinct tokens (`2 × 1,151 + 175 = 2,477`).
- **Power-law concentration:** the top 10 pairings account for **664** paired
  occurrences (**57.7%**), and the top 20 account for **798** (**69.3%**). The
  remaining 177 pairings are a drifting tail of one-to-nine-use combinations.

### 2.1 Family and property distribution

| Family | Count | Share | Role today |
| :--- | ---: | ---: | :--- |
| `slate` | 1,675 | 67.6% | Neutral surfaces, borders, dividers, text |
| `blue` | 351 | 14.2% | Primary accent, links, selection, focus rings |
| `amber` | 147 | 5.9% | Warnings, unsaved/drifted state, open attention |
| `white` | 121 | 4.9% | Light canvas/chrome (`bg-white`) and button ink (`text-white`) |
| `red` | 70 | 2.8% | Danger, errors, deletions |
| `green` | 32 | 1.3% | Success, additions, confirmations |
| `purple` | 23 | 0.9% | Review mode, secondary accent |
| `gray` | 17 | 0.7% | Stray neutral utilities (16 in `MermaidDiagram.tsx`, 1 in `Modal.tsx:67`) |
| `yellow` | 16 | 0.6% | Stray warning utilities (all 16 in `MermaidDiagram.tsx`) |
| `black` | 15 | 0.6% | Modal/drawer scrims (`bg-black/40`, `/50`, `/60`) |
| `indigo` | 4 | 0.2% | Logo/header gradient stop (`to-indigo-600`) |
| `emerald` | 3 | 0.1% | 1 gradient stop (`DiffViewer.tsx:99`), 2 banner borders (`PlanningLifecycleBanner.tsx:55`) |
| `violet` | 2 | 0.1% | 2 banner borders (`PlanningLifecycleBanner.tsx:59`) |
| `orange` | 1 | <0.1% | 1 gradient stop (`DiffViewer.tsx:100`) |

By CSS property (`2,477` total): `text` (`1,278`), `bg` (`692`), `border`
(`441`), `ring` (`31`), `from`/`to`/`via` gradients (`19`), `divide` (`10`), and
`outline` (`6`). Opacity modifiers appear on `189` occurrences (`/50`: 56,
`/30`: 35, `/60`: 20, `/20`: 19, `/40`: 19, `/80`: 13, `/70`: 12, `/25`: 6,
`/10`/`/15`/`/90`/`/95`: 2 each, `/5`: 1).

### 2.2 Dominant pairings and the drifting tail

| Group | Distinct pairings | Top pairings (occurrences) | Drifting tail examples |
| :--- | ---: | :--- | :--- |
| Neutral `bg` (resting) | 26 | `white / slate-800` (69), `slate-100 / slate-700` (16), `slate-50 / slate-900` (12), `white / slate-900` (11) | `slate-50 / slate-800` (5), `slate-100 / slate-800` (5), `slate-50 / slate-700` (3), `white / slate-700` (2), translucent variants |
| Neutral `hover:bg` | 12 | `slate-100 / slate-700` (49), `slate-50 / slate-700/50` (13), `slate-50 / slate-700` (4) | `slate-200 / slate-600` (2), `slate-200 / slate-700` (2), `slate-50 / slate-600` (1), `slate-50 / slate-800` (1) |
| Neutral `text` (resting) | 11 | `slate-500 / slate-400` (232), `slate-600 / slate-300` (66), `slate-700 / slate-200` (39), `slate-900 / slate-100` (24) | `slate-700 / slate-300` (16), `slate-600 / slate-400` (14), `slate-800 / slate-100` (11), `slate-800 / slate-200` (8), `slate-500 / slate-300` (6) |
| Neutral `border` (resting) | 12 | `slate-200 / slate-700` (73), `slate-300 / slate-600` (46), `slate-200 / slate-600` (17), `slate-100 / slate-700` (8) | `slate-100 / slate-600` (3), plus translucent border variants (`/50`, `/60`, `/70`, `/80`) |
| Accent `bg` washes | 21 | `blue-50 / blue-900/30` (12), `blue-50 / blue-950/60` (5), `amber-50 / amber-950/50` (5), `amber-50 / amber-900/30` (4) | Six resting dark wash depths in `frontend/src/` (`900/20`: 8, `900/30`: 21, `950/30`: 2, `950/40`: 3, `950/50`: 8, `950/60`: 5) plus `900/40` resting/hover fills |
| Accent `text` inks | 20 | `blue-600 / blue-400` (39), `blue-700 / blue-400` (27), `red-600 / red-400` (12), `amber-700 / amber-400` (7) | `blue-700 / blue-300` (6), `amber-600 / amber-400` (6 — fails 3:1 in light), `amber-700 / amber-300` (6), `green-600 / green-400` (4 — fails 3:1 on chrome in light) |
| Accent `border` & `ring` | 24 | `amber-600 / amber-400` (6), `amber-200 / amber-800` (5), `blue-200 / blue-700` (3), `blue-300 / blue-700` (3) | Mixed `200`/`300`/`500`/`600`/`700` light borders paired against `400`/`600`/`700`/`800` dark borders, plus translucent status rings in `WorkPage.tsx` |

### 2.3 Structural role collisions hurting built-in themes today

Two role collisions already force built-in themes to distort Tailwind's ramps:

1. **Chrome vs. document canvas (`slate-800` vs. `slate-900`).** In dark mode,
   [`AppShell.tsx`](../../frontend/src/components/AppShell.tsx#L517) paints the
   sidebar, top header, and menus with `dark:bg-slate-800` (69 uses across the
   app) and the reading pane with `dark:bg-slate-900`
   ([`AppShell.tsx`](../../frontend/src/components/AppShell.tsx#L768)). Because
   Tailwind orders `800` lighter than `900`,
   [`lila.css`](../../frontend/src/themes/lila.css#L107-L113) had to break ramp
   order (`slate-800` = `#181825` darker than `slate-900` = `#1e1e2e`) just to
   recess chrome below content.
2. **Light canvas vs. button ink (`--color-white`).** `bg-white` paints the
   light page and menus while `text-white` paints ink on solid accent buttons.
   Four built-ins (`catppuccin.css`, `gruvbox.css`, `solarized.css`,
   `tokyo-night.css`) therefore set `--color-white` to their tinted light base
   in `:root` and flip it back to `#ffffff` in `:root.dark` solely so dark
   accent buttons stay legible.

Separating `--vantage-surface` from `--vantage-surface-chrome` and
`--vantage-text-on-accent` removes both collisions cleanly.

---

## 3. The semantic-token vocabulary

```mermaid
flowchart LR
  ramps["Tailwind v4 ramps<br/>(--color-slate-*, --color-blue-*, ...)<br/>in @layer theme"] --> tokens["Semantic role tokens<br/>(--vantage-surface-*, --vantage-text-*, ...)<br/>on :root and .dark in @layer theme"]
  theme["Active theme stylesheet<br/>(unlayered :root / :root.dark link)"] -->|"overrides ramps (always)<br/>or tokens (if OQ-ST2 = A)"| tokens
  tokens --> inline["@theme inline<br/>property-scoped bindings<br/>(--background-color-*, --text-color-*, --border-color-*,<br/>--ring-color-*, --outline-color-*)"]
  inline --> jsx["Migrated JSX components<br/>(bg-surface-chrome, text-muted, border-default, ring-accent)"]
  tokens --> guard["Contrast guards<br/>(textContrast.test.ts + Playwright e2e)"]
```

Every CSS variable uses the `--vantage-*` prefix already shared by
`--vantage-tone-*`, `--vantage-code-*`, and `--vantage-scrollbar-*`
([`color-themes.md` §1](../reference/color-themes.md#1-the-color-contract)).
Tailwind utilities omit the prefix via `@theme inline` ([§3.5](#35-tailwind-v4-wiring-and-layering)).

### 3.1 Neutral surfaces (9 tokens)

| CSS variable | Utility | Light default | Dark default | Role |
| :--- | :--- | :--- | :--- | :--- |
| `--vantage-surface` | `bg-surface` | `var(--color-white)` | `var(--color-slate-900)` | Reading pane and primary content canvas (`AppShell.tsx:768`) |
| `--vantage-surface-backdrop` | `bg-surface-backdrop` | `var(--color-slate-50)` | `var(--color-slate-900)` | Outer app shell, work board backdrop, secondary page canvas, recessed gutters (`AppShell.tsx:495`) |
| `--vantage-surface-chrome` | `bg-surface-chrome` | `var(--color-white)` | `var(--color-slate-800)` | Sidebar, top bar, cards, popovers, dropdown menus, modals (`AnchoredMenu.tsx:192`) |
| `--vantage-surface-subtle` | `bg-surface-subtle` | `var(--color-slate-100)` | `var(--color-slate-700)` | Neutral chips, raised list headers, segmented-control tracks, subtle wells (`FileTree.tsx:335`) |
| `--vantage-surface-hover` | `bg-surface-hover` | `var(--color-slate-100)` | `var(--color-slate-700)` | Resting button/row hover fill on chrome and canvas (`FileTree.tsx:212`) |
| `--vantage-surface-hover-subtle` | `bg-surface-hover-subtle` | `var(--color-slate-50)` | `color-mix(in oklab, var(--color-slate-700) 50%, transparent)` | Soft table/card row hover (`AppShell.tsx:866`) |
| `--vantage-surface-strong` | `bg-surface-strong` | `var(--color-slate-200)` | `var(--color-slate-700)` | Pressed controls, `<kbd>` caps, hover on subtle chips (`KeyboardShortcuts.tsx:248`) |
| `--vantage-surface-inverted` | `bg-surface-inverted` | `var(--color-slate-900)` | `var(--color-slate-100)` | Tooltips, inverted floating tags, and inverted action buttons (`TooltipLayer.tsx:248`, `ViewerPage.tsx:867, 1376`, `HistoryPage.tsx:260`, `DiffViewer.tsx:179`) |
| `--vantage-surface-scrim` | `bg-surface-scrim` | `color-mix(in oklab, var(--color-black) 50%, transparent)` | `color-mix(in oklab, var(--color-black) 50%, transparent)` | Modal and mobile-sidebar backdrops (`Modal.tsx:55`) |

Translucent surface panels (`bg-white/90 dark:bg-slate-800/90`) need no separate
tokens: Tailwind v4 opacity modifiers (`bg-surface-chrome/90`, `bg-surface/60`)
compile via `color-mix()` against the resolved token ([§3.5](#35-tailwind-v4-wiring-and-layering)).
Interactive inverted buttons (`bg-surface-inverted text-inverted`) use the same
mechanism for hover — `hover:bg-surface-inverted/90` — rather than minting a
51st `--vantage-surface-inverted-hover` token for four error/close buttons
([D6](#decision-ledger)). Mixing `--vantage-surface-inverted` at 90% over the
underlying light or dark surface shifts 10% toward the backdrop in every theme
and both modes (on Slate, `slate-900/90` over `white` approximates `slate-800`
at >13:1 against `white`, and `slate-100/90` over `slate-900`/`slate-800`
approximates `slate-200` at >12:1 against `slate-900`) while keeping a single
mode-aware hover class (P2).

### 3.2 Neutral text (6 tokens)

Every resting contrast ratio below is computed against `REFERENCE_COLORS` in
[`contrast.ts`](../../frontend/src/lib/contrast.ts) on the hardest chrome
surface (`slate-100` light, `slate-800` dark).

| CSS variable | Utility | Light default (ratio) | Dark default (ratio) | Role |
| :--- | :--- | :--- | :--- | :--- |
| `--vantage-text-primary` | `text-primary` | `var(--color-slate-900)` (16.28:1) | `var(--color-slate-100)` (13.34:1) | Headings, page titles, primary labels, active tabs |
| `--vantage-text-body` | `text-body` | `var(--color-slate-700)` (9.45:1) | `var(--color-slate-200)` (11.86:1) | Standard UI copy, tree labels, menu items, input values |
| `--vantage-text-secondary` | `text-secondary` | `var(--color-slate-600)` (6.92:1) | `var(--color-slate-300)` (9.83:1) | Secondary metadata, toolbar icons, button hover ink |
| `--vantage-text-muted` | `text-muted` | `var(--color-slate-500)` (4.35:1) | `var(--color-slate-400)` (5.56:1) | Timestamps, breadcrumbs, captions, placeholders, separators (232 uses) |
| `--vantage-text-inverted` | `text-inverted` | `var(--color-white)` (17.85:1 on `slate-900`) | `var(--color-slate-900)` (16.28:1 on `slate-100`) | Ink on `--vantage-surface-inverted` tooltips |
| `--vantage-text-on-accent` | `text-on-accent` | `#ffffff` (5.25:1 on `blue-600`) | `#ffffff` (5.25:1 on `blue-600`) | Ink on `-solid` accent/danger buttons; decoupled from `--color-white` (in light mode, shifts button ink on the four `--color-white`-tinting built-in themes from their tinted base to `#ffffff`, raising contrast; dark mode is already `#ffffff`) |

### 3.3 Neutral borders, dividers, and focus (4 tokens)

| CSS variable | Utilities | Light default | Dark default | Role |
| :--- | :--- | :--- | :--- | :--- |
| `--vantage-border-subtle` | `border-subtle`, `divide-subtle` | `var(--color-slate-100)` | `var(--color-slate-700)` | Hairline row dividers and inner separators (`FileTree.tsx:345`) |
| `--vantage-border` | `border-default`, `divide-default` | `var(--color-slate-200)` | `var(--color-slate-700)` | Standard panel, card, sidebar, header, and popover borders (`AnchoredMenu.tsx:192`) |
| `--vantage-border-strong` | `border-strong`, `divide-strong` | `var(--color-slate-300)` | `var(--color-slate-600)` | Form inputs, checkboxes, outlined buttons, prominent card edges (`EnterReviewDialog.tsx:113`) |
| `--vantage-focus-ring` | `ring-focus`, `outline-focus` | `var(--color-blue-500)` | `var(--color-blue-500)` | Keyboard focus rings and `focus-visible` outlines (`ReviewCommentPopover.tsx:162`) |

### 3.4 Semantic hues (31 tokens across 5 hues)

Five semantic hue names map one-to-one onto the five primary accent families in
[`color-themes.md` §1](../reference/color-themes.md#1-the-color-contract):
`accent` (`blue`), `review` (`purple`), `danger` (`red`), `warning` (`amber`),
and `success` (`green`). Each hue provides five core roles (25 tokens), plus six
`-solid` / `-solid-hover` tokens where the interface paints solid hue fills.

| Role pattern | Utilities | Default formula (`<f>` = family) | Exceptions & contrast notes |
| :--- | :--- | :--- | :--- |
| `--vantage-<h>-ink` | `text-<h>`, `border-<h>-strong`, `ring-<h>-strong` | Light `var(--color-<f>-600)` · Dark `var(--color-<f>-400)` | `warning` light = `amber-700` (4.59:1 on `slate-100`; `amber-600` is 2.92:1 and fails 3:1). `success` light = `green-700` (4.51:1 on `slate-100`; `green-600` is 2.94:1 and fails 3:1). Also bound to `--border-color-<h>-strong` and `--ring-color-<h>-strong` so high-contrast status borders (such as `PlanningLifecycleBanner.tsx`'s `border-2` bands and `WorkPage.tsx`'s translucent `ring-<h>-strong/20` pills) reuse the ink token with zero extra CSS variables. |
| `--vantage-<h>-ink-strong` | `text-<h>-strong` | Light `var(--color-<f>-700)` · Dark `var(--color-<f>-300)` | `accent` dark = `blue-400` (matches the 27 existing `text-blue-700 / dark:text-blue-400` selected-row and link sites — #9 in the codebase — clears 5.05:1 on `blue-900/30` over `slate-800`, and matches every built-in theme where `blue-400` is the primary dark accent ink). Every hue clears 4.5:1 on its light wash (`blue-700` on `blue-50` = 6.28:1; `amber-700` on `amber-50` = 4.85:1). |
| `--vantage-<h>-wash` | `bg-<h>-wash` | Light `var(--color-<f>-50)` · Dark `color-mix(in oklab, var(--color-<f>-900) 30%, transparent)` | Tinted selected rows, badges, banners, and diff hunks. Unifies the six resting dark wash depths (`900/20`..`950/60`); see [§4.1](#41-hard-invariants-hold-under-every-pr) and [OQ-ST1](#OQ-ST1). |
| `--vantage-<h>-wash-hover` | `bg-<h>-wash-hover` | Light `var(--color-<f>-100)` · Dark `color-mix(in oklab, var(--color-<f>-900) 45%, transparent)` | Hover background over a `-wash` row or tinted action button (matches `bg-blue-100 / dark:bg-blue-900/40` within +5 pp dark). |
| `--vantage-<h>-border` | `border-<h>`, `divide-<h>`, `ring-<h>` | Light `var(--color-<f>-200)` · Dark `var(--color-<f>-700)` | Tinted banner, badge, and ring outlines (`warning` dark = `amber-800` to match the 5 existing `amber-200/800` banners). Bound via both `--border-color-<h>` and `--ring-color-<h>` so `border-accent`, `divide-accent`, and `ring-accent` resolve to the same token ([§3.5](#35-tailwind-v4-wiring-and-layering)). |

Solid fill tokens (6 tokens):

| CSS variable | Utility | Light default | Dark default | Role |
| :--- | :--- | :--- | :--- | :--- |
| `--vantage-accent-solid` | `bg-accent-solid` | `var(--color-blue-600)` | `var(--color-blue-600)` | Primary action buttons, unread/active dots (`PlanningPage.tsx`, `WorkPage.tsx`, `ReviewPanel.tsx`) |
| `--vantage-accent-solid-hover` | `bg-accent-solid-hover` | `var(--color-blue-700)` | `var(--color-blue-700)` | Primary action button hover |
| `--vantage-danger-solid` | `bg-danger-solid` | `var(--color-red-600)` | `var(--color-red-600)` | Destructive action buttons, connection-error banner (`ConnectionBanner.tsx:30`, 4.77:1 with `text-on-accent`) |
| `--vantage-danger-solid-hover` | `bg-danger-solid-hover` | `var(--color-red-700)` | `var(--color-red-700)` | Destructive action button hover |
| `--vantage-warning-solid` | `bg-warning-solid` | `var(--color-amber-500)` | `var(--color-amber-500)` | Modified-file status dots (`FileTree.tsx`) |
| `--vantage-success-solid` | `bg-success-solid` | `var(--color-green-500)` | `var(--color-green-500)` | Added-file status dots (`FileTree.tsx`) |

**Why dark `--vantage-accent-solid` defaults to `blue-600` (and why `lila.css`
overrides it in PR 0):** Four of the six built-in dark palettes place bright
accent ink at `--color-blue-500` (`catppuccin.css` 2.91:1, `gruvbox.css` 2.69:1,
`lila.css` 2.03:1, `nord.css` 2.69:1 against `#ffffff`), failing the `3:1` floor
(`CONTRAST_FLOOR`). Defaulting dark `--vantage-accent-solid` to
`var(--color-blue-600)` and hover to `var(--color-blue-700)` mirrors
`--vantage-danger-solid` (`red-600` / `red-700` in both modes), matches the four
existing `bg-blue-600 text-white` sites (`WorkPage.tsx:1131, 1178`,
`ReviewPanel.tsx:399, 634`) with zero Slate shift, snaps `PlanningPage.tsx:956,
4222`'s `dark:bg-blue-500` buttons by one step in dark mode only (within
[§4.1](#41-hard-invariants-hold-under-every-pr) Invariant 2 while raising Slate
contrast from `3.76:1` to `5.25:1`), and clears `3:1` out of the box on Slate
(`5.25:1`) plus five of the six built-in themes (`catppuccin` `4.63:1`,
`gruvbox` `4.23:1`, `nord` `4.03:1`, `solarized` `3.68:1`, `tokyo-night`
`6.68:1`). Only [`lila.css`](../../frontend/src/themes/lila.css) still misses
`3:1` at dark `blue-600` (`#b48ae8`, `2.71:1`) because its dark mauve ramp
repeats `#cba6f7` at both `400` and `500`, placing its first `3:1`-clearing fill
at `blue-700` (`#9a72cf`, `3.70:1`, with `blue-800` `#4a3a63` at `10.11:1`).
Under [OQ-ST2](#decision-ledger) (A), PR 0 sets `--vantage-accent-solid` and
`--vantage-accent-solid-hover` directly in `lila.css` on both `:root`
(`var(--color-blue-600)` / `var(--color-blue-700)`) and `:root.dark`
(`var(--color-blue-700)` / `var(--color-blue-800)`), keeping `colorThemeCss.test.ts`'s
light/dark key-parity invariant intact with zero visual change to unmigrated
components.

Total vocabulary: **9 surfaces + 6 text + 4 border/focus + 25 core hue + 6 solid
hue = 50 tokens**.

### 3.5 Tailwind v4 wiring and layering

Token defaults live inside `@layer theme` in
[`frontend/src/index.css`](../../frontend/src/index.css), directly after the
`@import` / `@plugin` / `@custom-variant` preamble, and utility bindings use
`@theme inline` with property-scoped namespaces exclusively:

```css
@layer theme {
  :root {
    --vantage-surface: var(--color-white);
    --vantage-surface-chrome: var(--color-white);
    --vantage-text-muted: var(--color-slate-500);
    --vantage-border: var(--color-slate-200);
    --vantage-focus-ring: var(--color-blue-500);
    --vantage-accent-ink: var(--color-blue-600);
    --vantage-accent-border: var(--color-blue-200);
    /* … remaining 43 tokens … */
  }
  .dark {
    --vantage-surface: var(--color-slate-900);
    --vantage-surface-chrome: var(--color-slate-800);
    --vantage-text-muted: var(--color-slate-400);
    --vantage-border: var(--color-slate-700);
    --vantage-focus-ring: var(--color-blue-500);
    --vantage-accent-ink: var(--color-blue-400);
    --vantage-accent-border: var(--color-blue-700);
    /* … */
  }
}

@theme inline {
  --background-color-surface: var(--vantage-surface);
  --background-color-surface-chrome: var(--vantage-surface-chrome);
  --text-color-muted: var(--vantage-text-muted);
  --border-color-default: var(--vantage-border);
  --border-color-accent: var(--vantage-accent-border);
  --border-color-accent-strong: var(--vantage-accent-ink);
  --ring-color-accent: var(--vantage-accent-border);
  --ring-color-accent-strong: var(--vantage-accent-ink);
  --ring-color-focus: var(--vantage-focus-ring);
  --outline-color-focus: var(--vantage-focus-ring);
  /* … remaining bindings, all property-scoped … */
}
```

Four mechanical properties make this exact shape load-bearing (verified directly
against the workspace's `tailwindcss@4.3.3` compiler and `tailwind-merge`):

1. **Why `@theme inline`, never plain `@theme`.** Plain `@theme` re-declares a
   second custom property on `:root`, whose computed value is frozen on `:root`
   and inherited by descendants — breaking any scoped `.dark` subtree.
   `@theme inline` emits `var(--vantage-*)` directly into each utility rule, so
   `.dark` resolves live on both `:root.dark` and nested `.dark` containers, and
   Tailwind opacity modifiers (`bg-surface-chrome/90`, `ring-accent-strong/20`)
   compile cleanly to `color-mix(in oklab, var(--vantage-*) <pct>%, transparent)`.
2. **Why `@layer theme` for defaults, and why `.dark` must follow `:root`.**
   Because `#vantage-color-theme` is an unlayered `<link>`, putting semantic
   defaults inside `@layer theme` ensures any unlayered theme stylesheet
   outranks them by cascade layer regardless of `<head>` order. Inside
   `@layer theme`, `:root` and `.dark` have **equal specificity** `(0, 1, 0)`:
   on `:root.dark`, the `.dark` block wins solely by **source order** because it
   is declared after `:root` in the same layer (matching how `directives.css`
   orders its `:root` and `.dark` tone blocks), while on any nested `.dark`
   subtree it wins by direct match over inheritance. Ordering `.dark` after
   `:root` inside `@layer theme` is therefore mandatory and pinned by
   `colorThemeCss.test.ts` ([§5.2](#52-the-dual-scanner-bridge-during-migration)).
3. **Why every binding is property-scoped (`--background-color-*`,
   `--text-color-*`, `--border-color-*`, `--ring-color-*`, `--outline-color-*`)
   and never `--color-*`.** In `tailwindcss@4.3.3`, each namespace emits only
   its own utilities: `--text-color-muted` generates `text-muted` (never
   `bg-muted`), `--border-color-default` generates `border-default`,
   `border-b-default`, and `divide-default`, `--ring-color-accent` generates
   `ring-accent` (never `bg-accent` or `text-accent`), and
   `--ring-color-focus` + `--outline-color-focus` generate `ring-focus` and
   `outline-focus` without leaking `bg-focus`, `text-focus`, or `border-focus`.
4. **Forbidden utility-name invariant (`tailwind-merge`).** The frontend uses
   `tailwind-merge` (`cn()` in [`frontend/src/lib/utils.ts`](../../frontend/src/lib/utils.ts)).
   No `--text-color-*` token may ever be named `xs`, `sm`, `base`, `lg`, `xl`,
   `left`, `center`, `right`, `wrap`, or `ellipsis`, and no `--border-color-*`
   or `--ring-color-*` token may be named `0`, `1`, `2`, `4`, `8`, `solid`,
   `dashed`, `inset`, or a side letter (`t`, `r`, `b`, `l`). Every name in
   [§3.1](#31-neutral-surfaces-9-tokens)–[§3.4](#34-semantic-hues-31-tokens-across-5-hues)
   obeys this invariant (verified against the installed `tailwind-merge` `3.x`:
   `cn("text-sm", "text-muted") === "text-sm text-muted"`,
   `cn("border-2", "border-accent") === "border-2 border-accent"`, and
   `cn("ring-2", "ring-focus") === "ring-2 ring-focus"`).

### 3.6 What stays off semantic tokens by design

- **Decorative brand/diff gradients (19 utilities):** the four
  `from-blue-500 to-indigo-600` app badges (`AppShell.tsx:527`,
  `RecentsModal.tsx:182`, `HistoryPage.tsx:108`, `RecentsPage.tsx:86` —
  including the inner `<GitBranch className="text-white" />` icon at
  `AppShell.tsx:528` and `<Clock className="text-white" />` icons at
  `RecentsModal.tsx:183` and `RecentsPage.tsx:87`, all staying on `text-white`
  so the static semantic scanner does not measure `text-on-accent` against
  `SEMANTIC_SURFACE` on a background-less line), two
  diff-header gradients (`DiffViewer.tsx:99-100`), and one purple review accent
  rule (`ViewerPage.tsx`) stay on ramp utilities rather than minting single-use
  gradient tokens.
- **Typography `prose-*` modifiers:** Markdown prose already recolors through
  the `.prose-slate` restatement in
  [`frontend/src/index.css`](../../frontend/src/index.css#L450-L522)
  ([`color-themes.md` §3.1](../reference/color-themes.md#31-prose-restating-the-typography-plugins-palette)).
- **Document directives (`--vantage-tone-*`), syntax roles (`--vantage-code-*`),
  and scrollbars (`--vantage-scrollbar-*`):** already semantic and unchanged.
- **Print styles (`@media print`):** remain unlayered literals in `index.css` so
  printing stays unthemed regardless of active theme or token overrides.

---

## 4. Bounding built-in look shifts

Collapsing 197 pairings onto 50 tokens cannot leave every minority pairing
pixel-identical on Slate without recreating ~90+ near-duplicate tokens. The
policy choice between a **bounded collapse** (with or without unifying the
deeper dark washes) and **strict zero-shift** is open in [OQ-ST1](#OQ-ST1). This
section specifies the exact collapse rules and bounds under the recommended
policy (**A — bounded collapse with unified dark washes**).

### 4.1 Hard invariants (hold under every PR)

1. **Zero shift on the 16 canonical pairings (740 of 1,151 paired sites —
   64.3%).** Every one of the **10 highest-frequency pairings** in the inventory
   (664 sites, 57.7%) maps to a token whose light and dark Slate defaults equal
   its exact current ramp steps:
   - #1 `text-slate-500 / dark:text-slate-400` (232) → `text-muted`
   - #2 `border-slate-200 / dark:border-slate-700` (73) → `border-default`
   - #3 `bg-white / dark:bg-slate-800` (69) → `bg-surface-chrome`
   - #4 `text-slate-600 / dark:text-slate-300` (66) → `text-secondary`
   - #5 `hover:bg-slate-100 / dark:hover:bg-slate-700` (49) → `hover:bg-surface-hover`
   - #6 `border-slate-300 / dark:border-slate-600` (46) → `border-strong`
   - #7 `text-slate-700 / dark:text-slate-200` (39) → `text-body`
   - #8 `text-blue-600 / dark:text-blue-400` (39) → `text-accent`
   - #9 `text-blue-700 / dark:text-blue-400` (27) → `text-accent-strong`
   - #10 `text-slate-900 / dark:text-slate-100` (24) → `text-primary`

   Six additional canonical structural roles ranked #13 and #15–#19 (76 sites)
   are likewise exact on Slate: `bg-slate-100 / dark:bg-slate-700` (16 →
   `bg-surface-subtle`), `hover:bg-slate-50 / dark:hover:bg-slate-700/50` (13 →
   `hover:bg-surface-hover-subtle`), `bg-slate-50 / dark:bg-slate-900` (12 →
   `bg-surface-backdrop`), `bg-blue-50 / dark:bg-blue-900/30` (12 →
   `bg-accent-wash`), `text-red-600 / dark:text-red-400` (12 → `text-danger`),
   and `bg-white / dark:bg-slate-900` (11 → `bg-surface`).

   The remaining four pairings in the top 20 — #11 `border-slate-200/600` (17),
   #12 `text-slate-700/300` (16), #14 `text-slate-600/400` (14), and #20
   `text-slate-800/100` (11) — are intentionally excluded from the zero-shift
   set because each is an off-diagonal neutral hybrid mixing two adjacent
   canonical rungs rather than a distinct semantic role; each collapses by ±1
   step in one mode only.

2. **Same-family opaque ramp snap bound (±1 step, one mode only).** Within a
   color family, any collapsing opaque pairing may move by at most one Tailwind
   ramp step in **one** mode (light or dark, never both). Two-step snaps and
   two-mode snaps are forbidden unless explicitly approved by owner ruling.
   - **Outliers that would exceed this bound do not silently snap:** the small
     set of rare pairings that sit ≥2 steps away, differ in both modes, or have
     no matching token in the 50-token vocabulary — `FilePicker.tsx:418` and
     `ProjectPicker.tsx:213` selected-row `text-blue-900 / dark:text-blue-100`
     (2 sites; fixing an earlier misattribution to `RoadmapPicker.tsx`, which
     uses `text-blue-700 / dark:text-blue-400` at line 603 — their background
     migrates to `bg-accent-wash` under the owner's 2026-12-19 ruling for
     [OQ-ST1](#decision-ledger) = A ["migrate FilePicker.tsx and
     ProjectPicker.tsx selected rows from bg-blue-50 dark:bg-blue-900/30 to
     bg-accent-wash" and "update the two component test assertions in
     frontend/src/components/FilePicker.test.tsx (lines 104-105) and
     frontend/src/components/ProjectPicker.test.tsx (lines 81-82) to expect
     bg-accent-wash"], while the ink stays on its ramp utilities because
     snapping to `text-accent-strong` [`blue-700 / blue-400`] would exceed this
     invariant without owner approval), `WorkPage.tsx:569, 636, 1495`
     conflict/blocked/pending-update badges (`bg-amber-50 text-amber-700
     dark:bg-amber-950/50 dark:text-amber-100`, 3 sites — both the ink and its
     background stay on ramp utilities so `textContrast.test.ts`'s legacy
     scanner does not fall back to measuring unrecorded `amber-100` against
     `SURFACE.dark` [`slate-800`]),
     `PlanningLifecycleBanner.tsx:72` dashed `border-slate-500 /
     dark:border-slate-400` (1 site), `DegradedBanner.tsx:144` /
     `CommentSessionViews.tsx:209` `border-amber-300 / dark:border-amber-600|700`
     (3 sites), `SettingsDropdown.tsx:164, 176` paired active Light/Dark mode
     toggle buttons (`bg-slate-100 text-slate-900 dark:bg-slate-600
     dark:text-white` and `bg-slate-700 text-white`, asserted by
     `SettingsDropdown.test.tsx:436, 440, 459`, 2 sites), `RecentsModal.tsx:217`
     and `RecentsPage.tsx:108` animated refresh progress bars `bg-blue-500`
     (2 sites, same shade in both modes — snapping to `bg-accent-solid`
     [`blue-600 / blue-600`] would be a two-mode snap, and `--vantage-focus-ring`
     has no `bg-*` utility by P3),
     `RoadmapPicker.tsx:408` trigger hover border `hover:border-slate-400
     dark:hover:border-slate-500` (1 site, one neutral border rung beyond
     `border-strong` [`slate-300 / slate-600`]; the rest of line 408 migrates to
     `border-strong bg-surface-chrome text-primary hover:bg-surface-hover-subtle
     focus-visible:outline-focus`), `RoadmapPicker.tsx:498` translucent popover
     ring `ring-slate-900/10 dark:ring-slate-100/15` (1 site) and
     `WorkPage.tsx:83` done-badge ring `ring-slate-500/15 dark:ring-slate-500/25`
     (1 site; its fill and ink migrate to `bg-surface-subtle text-muted`) — no
     neutral `--ring-color-*` token exists in
     [§3.3](#33-neutral-borders-dividers-and-focus-4-tokens),
     `StyleGuideModal.tsx:38` copy-button hover `hover:bg-slate-50
     dark:hover:bg-slate-600` (1 site — snapping to `hover:bg-surface-hover`
     [`slate-100 / slate-700`] would move one step in both modes, violating this
     invariant without owner approval; the rest of line 38 migrates to
     `bg-surface-chrome border-default text-secondary`),
     `DiffViewer.tsx:92, 174` modal header/footer chrome bars
     `bg-slate-50 / dark:bg-slate-800` (2 sites, where mapping to
     `bg-surface-chrome` [`white / slate-800`] would cross from `slate-50` to
     the separate theme-overridable `--color-white` token and mapping to
     `bg-surface-backdrop` [`slate-50 / slate-900`] would flatten the bars into
     the modal's `slate-900` body in dark mode),
     `ScanAnalysisPage.tsx:483` primary diagnostic button `bg-blue-700
     text-white` (1 site — same `blue-700` fill in both modes; snapping to
     `bg-accent-solid` [`blue-600 / blue-600`] would be a two-mode snap
     forbidden by this invariant without owner approval, while mapping a resting
     button onto the hover-only token `bg-accent-solid-hover` would misuse the
     hover role — resolving to dark `blue-800` in `lila.css` — and add an
     unintended resting pair to `SEMANTIC_TEXT_PAIRS`),
     `ScanAnalysisPage.tsx:248, 258` (`border-amber-300`, 2 sites) and
     `ScanAnalysisPage.tsx:277` (`border-red-300`, 1 site — while its background
     migrates to `bg-surface-backdrop` per
     [§4.2](#42-canonical-collapse-map-for-the-drifting-tail)) solo light-rung
     alert borders with no `dark:` override (where `border-warning` [`200 / 800`]
     or `border-danger` [`200 / 700`] would shift dark mode by 4–5 steps), and
     `WorkPage.tsx:924, 1268, 1299, 1339, 1455, 1464, 1486` interactive control
     hover borders `hover:border-blue-400` (7 sites — solo `blue-400` in both
     modes; `hover:border-accent-strong` [`blue-600 / blue-400`] would snap
     light by 2 steps and `hover:border-accent` [`blue-200 / blue-700`] would
     move ≥2 steps in both modes) — stay explicitly allowlisted on their
     existing ramp utilities rather than violating this invariant or the
     cross-family bound below (designer-proposed PR 2 and PR 7 allowlist
     additions, overturnable by owner). For the two floating opaque warning
     toasts (`DegradedBanner.tsx:144` and `CommentSessionViews.tsx:209`),
     composing `bg-warning-wash dark:bg-surface-chrome` and
     `text-warning dark:text-primary` / `dark:text-body` preserves opaque dark
     backgrounds over scrolled text with zero cross-family shift (and
     `DegradedBanner.tsx:152`'s `hover:text-amber-900 dark:hover:text-white`
     plus `DegradedBanner.tsx:165`'s `hover:bg-black/5 dark:hover:bg-white/10`
     stay on their existing utilities alongside the allowlisted border).
3. **Cross-family shift bound (minor/unthemed families only, same step).**
   Cross-family shifts between primary role families (`slate`, `blue`, `purple`,
   `red`, `amber`, `green`) are **forbidden**. The **only** permitted
   cross-family shifts are **same-step** (0-step lightness delta) normalizations
   of stray unthemed or minor families onto their documented primary role family
   in [`color-themes.md` §1](../reference/color-themes.md#1-the-color-contract):
   - **`gray` → `slate` (neutral):** 1 site in `frontend/src/`
     ([`Modal.tsx`](../../frontend/src/components/Modal.tsx#L67),
     `hover:bg-gray-100 / dark:hover:bg-slate-700` → `hover:bg-surface-hover`,
     light `100 → 100`, dark exact) and 16 utilities in
     [`MermaidDiagram.tsx`](../../packages/vantage-md/src/MermaidDiagram.tsx#L87-L559)
     (PR 8, same steps).
   - **`yellow` → `amber` (warning):** 16 utilities in
     [`MermaidDiagram.tsx`](../../packages/vantage-md/src/MermaidDiagram.tsx#L517-L535)
     (PR 8, same steps).
   - **`emerald` → `green` (success) and `violet` → `purple` (review):** 2 sites
     in [`PlanningLifecycleBanner.tsx`](../../frontend/src/components/PlanningLifecycleBanner.tsx#L55-L59)
     (`border-emerald-700 / dark:border-emerald-400` → `border-success-strong`
     [`green-700 / green-400`]; `border-violet-600 / dark:border-violet-400` →
     `border-review-strong` [`purple-600 / purple-400`], exact same steps in
     both modes). Because `violet` is not in the color-theme contract at all and
     `gray`/`yellow`/`emerald` are omitted by most themes, these same-step
     normalizations bring 37 unthemed utilities under theme control without
     altering lightness, and are included in [OQ-ST1](#OQ-ST1) for explicit
     owner sign-off.
4. **Explicit opacity-normalization bounds (scrims vs. dark washes).**
   - **Backdrop scrims (`bg-black/40`, `/50`, `/60` → `bg-surface-scrim` at
     `black/50`):** maximum **±10 percentage points** opacity on `black`,
     affecting 4 sites (3 at `/40`, 1 at `/60`).
   - **Resting dark accent washes (collapsing onto the dominant `900/30`):** 21
     of the 47 resting dark accent-wash sites in `frontend/src/` already use
     `900/30` (zero shift), and 13 more (`900/20`: 8, `950/30`: 2, `950/40`: 3)
     move by at most 1 ramp step and ≤10 percentage points. The remaining **13
     deeper sites** (`950/50`: 8, `950/60`: 5) exceed ±10 percentage points —
     they move 1 step lighter (`950` → `900`) and 20–30 percentage points lower
     in opacity. Because those 13 sites exceed the ±10 pp bound, that exception
     is put explicitly before the owner in [OQ-ST1](#OQ-ST1) (with Option C
     adding 5 `-wash-deep` tokens if rejected).
   - **Hover/active blue tint (`bg-blue-100 / dark:bg-blue-900/40`):** maps to
     `bg-accent-wash-hover` (`100 / 900/45`), light exact and dark +5 pp.
   - **Translucent light-wash sites** (`bg-blue-50/70 dark:bg-blue-950/40`: 2;
     `bg-amber-50/70 dark:bg-amber-950/30`: 1; `bg-blue-50/30
     dark:bg-blue-900/20`: 2, including `RecentsPage.tsx:157`
     `hover:bg-blue-50/30 dark:hover:bg-blue-900/20` — kept on its ramp wash
     utilities because applying `/30` to `--vantage-accent-wash` would
     double-dilute dark `900/30` to 9%, while `hover:border-blue-200
     dark:hover:border-blue-700` on the same line migrates to
     `hover:border-accent`): keep explicit opacity modifiers or normalize under
     screenshot review if opaque light `50` matches visually.
5. **Monotonic contrast improvement.** No collapse may reduce contrast below
   `3:1` (`CONTRAST_FLOOR`). Where existing light pairings sit *below* 3:1
   (`text-amber-600` at 2.92:1, `text-green-600` at 2.94:1,
   `placeholder:text-slate-400` at 2.40:1), snapping onto `text-warning`
   (`amber-700`, 4.59:1), `text-success` (`green-700`, 4.51:1), and `text-muted`
   (`slate-500`, 4.35:1) intentionally moves them *above* the floor.
6. **Screenshot review gate.** Any migration PR that snaps more than 10 sites,
   alters a top-level shell/page surface, performs a minor-to-primary
   cross-family normalization, or includes any of the 13 `950/50`–`950/60`
   dark-wash normalizations carries before/after Slate screenshots in both light
   and dark modes (the same review standard established for
   [`OQ-CT2`](../reference/color-themes.md#why-its-this-way)).

### 4.2 Canonical collapse map for the drifting tail

Every row below conforms strictly to Invariants 2–4 in
[§4.1](#41-hard-invariants-hold-under-every-pr) (same-family snaps first,
same-step minor-family normalizations second, opacity normalizations last).

| Current drifting pairing (count) | Target semantic token / class | Shift on built-in Slate |
| :--- | :--- | :--- |
| `text-slate-800 / dark:text-slate-100` (11) | `text-primary` (`900 / 100`) | Light +1 step darker; dark exact |
| `text-slate-800 / dark:text-slate-200` (8) | `text-body` (`700 / 200`) | Light -1 step lighter; dark exact |
| `text-slate-700 / dark:text-slate-300` (16) | `text-body` (`700 / 200`) or `text-secondary` (`600 / 300`) by role | ±1 step in one mode only |
| `text-slate-600 / dark:text-slate-400` (14) | `text-secondary` (`600 / 300`) or `text-muted` (`500 / 400`) by role | ±1 step in one mode only |
| `text-slate-500 / dark:text-slate-300` (6) | `text-muted` (`500 / 400`) | Light exact; dark +1 step deeper |
| `border-slate-200 / dark:border-slate-600` (17) | `border-default` (`200 / 700`) for panels; `border-strong` (`300 / 600`) for inputs | ±1 step in one mode only |
| `border-slate-100 / dark:border-slate-600` (3) | `border-subtle` (`100 / 700`) | Light exact; dark +1 step softer |
| `bg-slate-50 / dark:bg-slate-800` and `bg-slate-50 / dark:bg-slate-800/80` (4 inset/gutter/footer sites: `DiffViewer.tsx:66`, `ScanAnalysisPage.tsx:277`, `PlanningQuestionCard.tsx:1990`, and `KeyboardShortcuts.tsx:245` footer below a `bg-surface-chrome` body; 2 modal chrome bars in `DiffViewer.tsx:92, 174` stay allowlisted per [§4.1](#41-hard-invariants-hold-under-every-pr)) | `bg-surface-backdrop` (`50 / 900`) | Light exact; dark +1 step darker on `slate` (no `slate-50 → white` cross-family shift; separates `KeyboardShortcuts.tsx:245` from its `bg-surface-chrome` body) |
| `bg-white / dark:bg-slate-700` (2) | `bg-surface-chrome` (`white / 800`) | Light exact (`white`); dark +1 step darker on `slate` |
| `bg-slate-200 / dark:bg-slate-600` (1, `SettingsDropdown.tsx:136`) | `bg-surface-strong` (`200 / 700`) | Light exact; dark +1 step darker |
| `bg-slate-100 / dark:bg-slate-800` (5) | `bg-surface-subtle` (`100 / 700`) | Light exact; dark -1 step lighter |
| `bg-slate-50 / dark:bg-slate-700` (3) | `bg-surface-subtle` (`100 / 700`) | Light +1 step darker; dark exact |
| `hover:bg-slate-50 / dark:hover:bg-slate-700` (4, `SettingsDropdown.tsx:165, 177`, `FilePicker.tsx:419`, `ProjectPicker.tsx:214`) | `hover:bg-surface-hover` (`100 / 700`) | Light +1 step darker; dark exact |
| `bg-slate-50 / dark:bg-slate-700/20` (1, `RecentsModal.tsx:280` zebra stripe) | `bg-surface-hover-subtle` (`50 / 700/50`) | Light exact; dark stays on translucent `slate-700` (+30 pp opacity over `bg-surface-chrome`) |
| `group-hover:text-slate-900 / dark:group-hover:text-white` and `hover:text-slate-900 / dark:hover:text-white` (6, `SettingsDropdown.tsx:228, 252, 277, 289, 301, 317`) | `group-hover:text-primary` / `hover:text-primary` (`900 / 100`) | **Designer proposal (overturnable by owner):** light exact; dark moves hover emphasis ink off overloaded `--color-white` onto the theme's brightest neutral text rung `slate-100` |
| `text-blue-700 / dark:text-blue-300` (6) | `text-accent-strong` (`700 / 400`) | Light exact; dark +1 step deeper |
| `border-blue-500 / dark:border-blue-400` (1, `RoadmapPicker.tsx:410`) | `border-accent-strong` (`600 / 400`) | Light +1 step darker; dark exact |
| `text-amber-600 / dark:text-amber-400` (6) | `text-warning` (`700 / 400`) | Light +1 step darker (fixes 2.92:1 → 4.59:1); dark exact |
| `text-green-600 / dark:text-green-400` (4) | `text-success` (`700 / 400`) | Light +1 step darker (fixes 2.94:1 → 4.51:1); dark exact |
| `border-amber-600 / dark:border-amber-400` (5, `PlanningLifecycleBanner.tsx`) | `border-warning-strong` (`amber-700 / 400`) | Light +1 step darker; dark exact |
| `border-red-700 / dark:border-red-400` (1, `PlanningLifecycleBanner.tsx`) | `border-danger-strong` (`red-600 / 400`) | Light -1 step lighter; dark exact |
| `hover:bg-gray-100 / dark:hover:bg-slate-700` (1, `Modal.tsx:67`) | `hover:bg-surface-hover` (`slate-100 / 700`) | Cross-family minor→primary: `gray-100 → slate-100` (0-step delta); dark exact |
| `border-emerald-700 / dark:border-emerald-400` (1, `PlanningLifecycleBanner.tsx:55`) | `border-success-strong` (`green-700 / 400`) | Cross-family minor→primary: `emerald → green` at exact `700 / 400` (0-step delta) |
| `border-violet-600 / dark:border-violet-400` (1, `PlanningLifecycleBanner.tsx:59`) | `border-review-strong` (`purple-600 / 400`) | Cross-family minor→primary: `violet → purple` at exact `600 / 400` (0-step delta) |
| `bg-black/40` (3), `bg-black/60` (1) | `bg-surface-scrim` (`black/50`) | ±10 pp backdrop opacity on `black` |
| `bg-<f>-50 / dark:bg-<f>-900/20` (8), `950/30` (2), `950/40` (3) | `bg-<h>-wash` (`50 / 900/30`) | Light exact; dark ≤1 step and ≤10 pp opacity |
| `bg-<f>-50 / dark:bg-<f>-950/50` (8), `950/60` (5) | `bg-<h>-wash` (`50 / 900/30`) | Light exact; dark 1 step (`950→900`) and -20 to -30 pp opacity (**explicit exception in [OQ-ST1](#OQ-ST1)**) |
| `bg-blue-600 / dark:bg-blue-500` (2, `PlanningPage.tsx:956, 4222`) | `bg-accent-solid` (`600 / 600`) | Light exact; dark +1 step darker (raises Slate contrast `3.76:1 → 5.25:1` and clears `3:1` on 5 of 6 built-in dark ramps; `lila.css` clears `3:1` via its `:root.dark` override to `blue-700`, `3.70:1`) |
| `bg-red-600 / dark:bg-red-700` (1, `ConnectionBanner.tsx:30`) | `bg-danger-solid` (`600 / 600`) | Light exact; dark -1 step lighter (within [§4.1](#41-hard-invariants-hold-under-every-pr) Invariant 2; `4.77:1` with `text-on-accent` on Slate, clears `3:1` across all 6 built-in themes) |
| `text-red-100` helper line on solid danger banner (1, `ConnectionBanner.tsx:38`) | Inherit `text-on-accent` (`#ffffff`) from parent banner (`<span className="text-xs">`) | Replaces pale `red-100` with `#ffffff` (`3.91:1 → 4.77:1` light Slate, `5.27:1 → 4.77:1` dark Slate); required by P4 because `red-100` on dark `red-600` fails `3:1` in `lila.css` (`2.43:1`), `nord.css` (`2.50:1`), and `solarized.css` (`2.94:1`), and 90%-opacity `#ffffff` still fails in `lila.css` (`2.83:1`), whereas full-opacity `text-on-accent` clears `3:1` on Slate and all 6 built-in themes while avoiding `text-on-accent` on a line without a semantic `bg-*` |
| `bg-blue-100 / dark:bg-blue-900/40` (resting/hover) | `bg-accent-wash-hover` (`100 / 900/45`) | Light exact; dark +5 pp opacity |
| `hover:bg-slate-800 / dark:hover:bg-slate-200` (1, `ViewerPage.tsx:1376`) and un-darked `hover:bg-slate-800` on `bg-slate-900 text-white` buttons (3: `ViewerPage.tsx:867`, `HistoryPage.tsx:260`, `DiffViewer.tsx:179`) | `hover:bg-surface-inverted/90` (`90%` of `slate-900 / slate-100` via `color-mix()`) | Light `slate-900/90` over `white` (>13:1 with `white`, matching `slate-800` hover lighten); dark `slate-100/90` over `slate-900`/`slate-800` (>12:1 with `slate-900`, matching `slate-200` and bringing the 3 un-darked buttons into dark-mode parity with `bg-surface-inverted text-inverted`) |

### 4.3 Degenerate and edge-case behaviors

- **Light-only user themes (`has_dark: false`):** continue working identically.
  Because `:root` ramp overrides apply in both modes unless `:root.dark`
  restates them, semantic tokens referencing `var(--color-*)` inherit the user
  theme's light ramp in both modes without change.
- **Partial user themes (setting only `slate` or one accent):** every omitted
  ramp keeps Tailwind's default `--color-*` value, so every semantic token
  resolves cleanly with zero broken or transparent colors.
- **Theme switch timing & Mermaid redraw:** unchanged. `#vantage-color-theme`
  swaps on `load` before `data-vantage-theme` flips; Mermaid continues reading
  the `slate` ramp through [`mermaidTheme.ts`](../../packages/vantage-md/src/mermaidTheme.ts).
- **Static exports (`isStaticMode()`):** emit the exact same compiled CSS
  containing `@layer theme` defaults and `@theme inline` utilities, so built-in
  themes work identically in static bundles.

---

## 5. Contrast guards, ownership, and package boundaries

### 5.1 One-writer ownership and pure/effectful split

| Concern | Single owner | Kind |
| :--- | :--- | :--- |
| Semantic token defaults & `@theme inline` bindings | [`frontend/src/index.css`](../../frontend/src/index.css) | Declarative CSS (single source of truth) |
| WCAG arithmetic, `CONTRAST_FLOOR`, legacy & semantic pair lists | [`frontend/src/lib/contrast.ts`](../../frontend/src/lib/contrast.ts) | Pure module (no DOM, no `node:*`) |
| Static class-name drift check across `frontend/src/` | [`frontend/src/lib/textContrast.test.ts`](../../frontend/src/lib/textContrast.test.ts) | Effectful Vitest runner |
| Real-browser resolution & contrast check across all built-in themes | [`frontend/e2e/color_theme_contrast.spec.ts`](../../frontend/e2e/color_theme_contrast.spec.ts) | Effectful Playwright runner |

### 5.2 The dual-scanner bridge during migration

Today, [`textContrast.test.ts`](../../frontend/src/lib/textContrast.test.ts#L133-L185)
recognizes only `text-<family>-<step>` and `bg-<family>-<step>` tokens, and
[`color_theme_contrast.spec.ts`](../../frontend/e2e/color_theme_contrast.spec.ts)
probes only `--color-<token>`. Migrating a single component to `text-muted` or
`bg-surface-chrome` without updating both guards first would silently drop that
component from contrast enforcement.

PR 0 therefore installs a **dual-scanner bridge** with four mechanically
checkable assertions before any component moves:

1. **Resolution check (all 50 tokens).** [`contrast.ts`](../../frontend/src/lib/contrast.ts)
   exports `SEMANTIC_TOKENS` (all 50 `--vantage-*` custom property names).
   [`color_theme_contrast.spec.ts`](../../frontend/e2e/color_theme_contrast.spec.ts)
   probes every token on `:root` and `:root.dark` across Slate and all six
   built-in themes, asserting each declaration is non-empty and resolves in
   Chrome to a valid computed RGBA color (with alpha > 0 for translucent tokens
   such as `--vantage-surface-scrim`, `--vantage-surface-hover-subtle`,
   `--vantage-<h>-wash`, and `--vantage-<h>-wash-hover`).
2. **Contrast floor check (45 baseline foreground/background role pairs in
   `SEMANTIC_TEXT_PAIRS`, growing as migration PRs paint text on additional
   surfaces).** WCAG contrast is defined on foreground/background
   pairs, never on standalone tokens. [`contrast.ts`](../../frontend/src/lib/contrast.ts)
   exports `SEMANTIC_SURFACE` (`{ light: "--vantage-surface-subtle", dark: "--vantage-surface-chrome" }`,
   matching existing `SURFACE` `slate-100` / `slate-800`) and
   `SEMANTIC_TEXT_PAIRS`, where each entry is `{ ink, surface, backdrop? }`:

   | Group | Pairs in PR 0 | Backdrop for translucent surfaces | Count |
   | :--- | :--- | :--- | ---: |
   | Neutral text on neutral surfaces | `--vantage-text-{primary,body,secondary,muted}` × `{ --vantage-surface, --vantage-surface-chrome, --vantage-surface-subtle }` | None (opaque) | 12 |
   | Inverted & on-accent text | `--vantage-text-inverted` on `--vantage-surface-inverted`; `--vantage-text-on-accent` on `--vantage-accent-solid` and `--vantage-danger-solid` | None (opaque) | 3 |
   | Hue ink on chrome | `--vantage-<h>-ink` (5 hues) and `--vantage-<h>-ink-strong` (5 hues) on `SEMANTIC_SURFACE` (`--vantage-surface-subtle` light, `--vantage-surface-chrome` dark) | None (opaque) | 10 |
   | Hue ink on translucent washes | `--vantage-<h>-ink` (5 hues) and `--vantage-<h>-ink-strong` (5 hues) on `--vantage-<h>-wash`, tested over both `--vantage-surface-chrome` and `--vantage-surface` | `--vantage-surface-chrome` (10) and `--vantage-surface` (10) | 20 |

   **Compositing rule for translucent surfaces:** whenever `backdrop` is named,
   the Playwright 1×1 canvas probe paints `backdrop` first, paints `surface` on
   top (`source-over`), reads the resulting opaque sRGB pixel, and asserts WCAG
   contrast against `ink` clears `3:1` (`CONTRAST_FLOOR`) in both light and dark
   modes across Slate and all six built-in themes.

   **Tokens intentionally outside `SEMANTIC_TEXT_PAIRS` (resolution-checked
   only):**
   - Decorative borders and dividers (`--vantage-border-subtle`,
     `--vantage-border`, `--vantage-border-strong`, `--vantage-<h>-border`) —
     subtle hairline outlines have no WCAG text-contrast counterpart.
   - Modal dimming overlay (`--vantage-surface-scrim`) — never carries text.
   - Non-text / hover-only / status-dot / focus tokens
     (`--vantage-surface-backdrop`, `--vantage-surface-hover`,
     `--vantage-surface-hover-subtle`, `--vantage-surface-strong`,
     `--vantage-<h>-wash-hover`, `--vantage-accent-solid-hover`,
     `--vantage-danger-solid-hover`, `--vantage-warning-solid`,
     `--vantage-success-solid`, `--vantage-focus-ring`) — checked for valid
     resolution in PR 0; whenever a migrated component paints text directly on
     one of these surfaces (for example `text-primary` on
     `bg-surface-backdrop` at `AppShell.tsx:495` in PR 1, or `text-body` on
     `bg-surface-strong` at `SettingsDropdown.tsx:136` / `KeyboardShortcuts.tsx:248`
     and `bg-surface-backdrop` at `StyleGuideModal.tsx:55` in PR 2),
     `textContrast.test.ts` flags it until that pair is added to
     `SEMANTIC_TEXT_PAIRS`. The PR 0 count of **45** is a
     starting floor, not a fixed ceiling: PR 1 appends
     `{ ink: "--vantage-text-primary", surface: "--vantage-surface-backdrop" }`,
     and PR 2 appends
     `{ ink: "--vantage-text-body", surface: "--vantage-surface-strong" }` and
     `{ ink: "--vantage-text-body", surface: "--vantage-surface-backdrop" }`
     (also switching the unrecorded-surface unit test fixture at
     [`textContrast.test.ts`](../../frontend/src/lib/textContrast.test.ts#L492-L498)
     from `bg-surface-strong` to a surface that remains unrecorded, such as
     `bg-surface-hover` or `bg-surface-scrim`); whichever migration PR lands
     first relaxes the length checks in
     [`textContrast.test.ts`](../../frontend/src/lib/textContrast.test.ts#L513)
     and
     [`color_theme_contrast.spec.ts`](../../frontend/e2e/color_theme_contrast.spec.ts#L623)
     to assert `SEMANTIC_TEXT_PAIRS.length >= 45` (`toBeGreaterThanOrEqual(45)`)
     rather than an exact `toHaveLength(45)` so subsequent migration PRs can
     record newly exercised surface pairs without count churn.
3. **Static drift scanner (`textContrast.test.ts`).** Keeps scanning legacy
   `text-<family>-<step>` tokens (so `TEXT_PAIRS` shrinks PR by PR as files
   migrate, never silently drifting) *and* adds a second scanner pass matching
   semantic text utilities (`text-primary`, `text-body`, `text-secondary`,
   `text-muted`, `text-inverted`, `text-on-accent`,
   `text-{accent,review,danger,warning,success}(-strong)?`) paired with any
   semantic `bg-*` on the same element (or defaulting to `SEMANTIC_SURFACE`).
   Any unrecorded semantic ink/surface pair fails Vitest until added to
   `SEMANTIC_TEXT_PAIRS`. When PR 1 migrates
   [`ConnectionBanner.tsx`](../../frontend/src/components/ConnectionBanner.tsx#L30)
   to `bg-danger-solid text-on-accent` and its helper span
   ([`ConnectionBanner.tsx`](../../frontend/src/components/ConnectionBanner.tsx#L38))
   to `<span className="text-xs">` inheriting `text-on-accent`, the banner's
   contrast is guarded by `{ ink: "--vantage-text-on-accent", surface: "--vantage-danger-solid" }`
   in `SEMANTIC_TEXT_PAIRS`; PR 1 empties `BANNER_TEXT_PAIRS` to
   `{ light: [], dark: [] }` in [`contrast.ts`](../../frontend/src/lib/contrast.ts)
   (keeping the export for `color_theme_contrast.spec.ts`, matching
   `ACCENT_ON_CHROME`) and updates the banner test in
   [`textContrast.test.ts`](../../frontend/src/lib/textContrast.test.ts#L325)
   to pin the semantic classes, empty `BANNER_TEXT_PAIRS`, and the
   `SEMANTIC_TEXT_PAIRS` entry. Similarly, when PR 2 migrates
   `FilePicker.tsx:418` and `ProjectPicker.tsx:213` to
   `bg-accent-wash text-blue-900 dark:text-blue-100` (keeping the allowlisted
   ink per [§4.1](#41-hard-invariants-hold-under-every-pr)), the legacy
   `surfaceOf` scanner sees no legacy `bg-*` on those lines and falls back to
   `SURFACE` (`slate-100` light, `slate-800` dark), so PR 2 updates
   `TEXT_PAIRS` in [`contrast.ts`](../../frontend/src/lib/contrast.ts) to
   record `["blue-900", "slate-100"]` (light) and `["blue-100", "slate-800"]`
   (dark) (both tokens already live in `REFERENCE_COLORS` and clear `3:1`
   across Slate and all six built-in themes) while pruning retired legacy
   pairs (such as `["blue-900", "blue-50"]` if no remaining legacy site paints
   it).
4. **CSS wiring guard (`colorThemeCss.test.ts`).** Asserts every semantic
   variable in `SEMANTIC_TOKENS` is declared on both `:root` and `.dark` inside
   `@layer theme` with `.dark` declared after `:root` (required because both
   selectors have equal `(0, 1, 0)` specificity), is bound in `@theme inline`
   through a property-scoped namespace (never `--color-*`), and has no circular
   `var()` references.

### 5.3 The `packages/vantage-md` package boundary

Three files in `packages/vantage-md/src/` emit **118** named Tailwind color
utilities (`MermaidDiagram.tsx`: 57, `MarkdownViewer.tsx`: 32,
`FrontmatterDisplay.tsx`: 29). Because `vantage-md` is published to npm for
external React apps that do **not** import Vantage's `frontend/src/index.css`
([`vantage-md-consumer-surface.md`](../reference/vantage-md-consumer-surface.md)),
using host-only `bg-surface-chrome` or `text-muted` utilities inside
`packages/vantage-md/src/` would render transparent, unstyled controls for
external consumers.

**Boundary rule:** `packages/vantage-md/src/` stays **excluded** from host
`@theme inline` semantic utilities. Its only color change in this series is
normalizing the **32** `gray` and `yellow` utilities in
[`MermaidDiagram.tsx`](../../packages/vantage-md/src/MermaidDiagram.tsx#L87-L559)
onto same-step `slate` and `amber` (standard Tailwind classes that work for
every external consumer and pick up Vantage's existing ramp themes
automatically); the remaining **86** standard Tailwind utilities across the
three files stay untouched.

### 5.4 Coordination with Roadmap #2 and `index.css` review rules

- **Roadmap #2 (per-mode accent glyphs in `ACCENT_ON_CHROME`):** independent.
  If #2 lands first, those glyphs already have clean light/dark pairs and map
  straight onto `text-warning`/`text-accent`/`text-success` during their area's
  PR. If an area PR lands before #2, it leaves those 10 un-darked glyph sites on
  their existing classes (tracked by `ACCENT_ON_CHROME`) rather than smuggling a
  visible glyph change into a mechanical migration PR.
- **Review-mode CSS rules in `frontend/src/index.css` ([`OQ-CT2`](../reference/color-themes.md#why-its-this-way)):**
  already moved from literal `rgb()` values onto Tailwind `--color-*` theme
  ramps in `4d93f05f`, so they already recolor under every ramp theme. They live
  in plain CSS rather than JSX utilities and remain out of scope for PRs 1–8
  (any later adoption of `--vantage-*` variables in those rules is a separate,
  optional CSS cleanup).

---

## 6. PR-by-PR migration sequence

Each PR is independently shippable, passes the full gate (`just done` plus
`color_theme_contrast.spec.ts`), and stays bounded to one logical area of the
app. **No application components change until PR 0 merges after
[OQ-ST1](#OQ-ST1) and [OQ-ST2](#OQ-ST2) are ruled.**

The **Utilities** column reports exact named Tailwind color utility occurrences
in the PR's files at commit `4d93f05f` ([§2](#2-current-state-inventory)): PRs
1–7 partition all **51** files and **2,359** utilities in `frontend/src/`
(inclusive of the 19 decorative gradient utilities kept on ramps per
[§3.6](#36-what-stays-off-semantic-tokens-by-design), the 30 allowlisted
non-collapsing outlier sites per [§4.1](#41-hard-invariants-hold-under-every-pr),
and any `ACCENT_ON_CHROME` glyphs deferred to Roadmap #2). PR 8 normalizes the
**32** `gray`/`yellow` utilities in `MermaidDiagram.tsx`, leaving the remaining
**86** utilities across `packages/vantage-md/src/`'s 3 files untouched for npm
consumers (`2,359 + 32 + 86 = 2,477`).

| PR | Area & scope (files) | Utilities | Depends on | Done condition |
| :--- | :--- | ---: | :--- | :--- |
| **PR 0** | **Foundation (0 JSX files):** add 50 `--vantage-*` defaults (`@layer theme`) and property-scoped `@theme inline` bindings in `frontend/src/index.css`; add the `--vantage-accent-solid` / `--vantage-accent-solid-hover` semantic overrides to `frontend/src/themes/lila.css` (`:root` and `:root.dark` under [OQ-ST2](#decision-ledger) = A); add `SEMANTIC_TOKENS`, `SEMANTIC_SURFACE`, `SEMANTIC_TEXT_PAIRS` (45 baseline role pairs), and the dual-scanner bridge to `contrast.ts`, `textContrast.test.ts`, `colorThemeCss.test.ts`, `utils.test.ts` (`cn()` merge checks), and `color_theme_contrast.spec.ts` | 0 | Rulings on [OQ-ST1](#OQ-ST1), [OQ-ST2](#OQ-ST2) | Zero visual change; all 50 `--vantage-*` tokens resolve to valid colors in both modes, and all 45 baseline role pairs in `SEMANTIC_TEXT_PAIRS` (with translucent `-wash` surfaces composited over `--vantage-surface-chrome` and `--vantage-surface`) clear 3:1 across Slate + 6 built-in themes in Playwright; unit + CSS tests pass |
| **PR 1** | **Shell & global chrome (5):** `AppShell.tsx`, `TooltipLayer.tsx`, `ConnectionBanner.tsx`, `DegradedBanner.tsx`, `HeaderOverflow.tsx`; plus contrast-guard updates in `contrast.ts`, `textContrast.test.ts`, and `color_theme_contrast.spec.ts` | 134 | PR 0 | Sidebar, header, canvas, tooltips, and banners use semantic classes; `{ ink: "--vantage-text-primary", surface: "--vantage-surface-backdrop" }` added to `SEMANTIC_TEXT_PAIRS` (`>= 45` length floor in unit & Playwright specs); `ConnectionBanner.tsx` inherits `text-on-accent` on `bg-danger-solid` and empties `BANNER_TEXT_PAIRS`; before/after Slate screenshots reviewed |
| **PR 2** | **Modals, pickers & settings (9):** `SettingsDropdown.tsx`, `RoadmapPicker.tsx`, `RecentsModal.tsx`, `FilePicker.tsx`, `KeyboardShortcuts.tsx`, `ProjectPicker.tsx`, `StyleGuideModal.tsx`, `Modal.tsx`, `AnchoredMenu.tsx`; plus test & contrast-guard updates in `FilePicker.test.tsx`, `ProjectPicker.test.tsx`, `contrast.ts`, `textContrast.test.ts`, and `color_theme_contrast.spec.ts` | 404 | PR 0 | All dialogs, menus, and pickers use semantic classes (normalizes `Modal.tsx:67`'s stray `gray-100` to `hover:bg-surface-hover`, maps `KeyboardShortcuts.tsx:245` footer to `bg-surface-backdrop` and `:248` `<kbd>` to `bg-surface-strong`, migrates `FilePicker.tsx:418` and `ProjectPicker.tsx:213` selected-row backgrounds to `bg-accent-wash` with matching test updates, and keeps only [§3.6](#36-what-stays-off-semantic-tokens-by-design) [`RecentsModal.tsx:182-183`] and [§4.1](#41-hard-invariants-hold-under-every-pr) [`FilePicker.tsx:418` & `ProjectPicker.tsx:213` `text-blue-900 / dark:text-blue-100`, `SettingsDropdown.tsx:164, 176`, `RecentsModal.tsx:217`, `RoadmapPicker.tsx:408` hover border, `RoadmapPicker.tsx:498` ring, `StyleGuideModal.tsx:38` copy-button hover] allowlisted sites on ramp utilities); updates `TEXT_PAIRS` (prunes retired legacy entries and records `["blue-900", "slate-100"]` light + `["blue-100", "slate-800"]` dark for the allowlisted picker ink on `bg-accent-wash`), appends `{ ink: "--vantage-text-body", surface: "--vantage-surface-strong" }` and `{ ink: "--vantage-text-body", surface: "--vantage-surface-backdrop" }` to `SEMANTIC_TEXT_PAIRS` (`>= 45` length floor in unit & Playwright specs, switching `textContrast.test.ts:492-498`'s unrecorded-surface fixture off `bg-surface-strong`); `SettingsDropdown.test.tsx`, `FilePicker.test.tsx`, `ProjectPicker.test.tsx`, `RoadmapPicker.test.tsx`, and contrast guards pass |
| **PR 3** | **Viewer, directory & outline chrome (11):** `ViewerPage.tsx`, `DirectoryViewer.tsx`, `MarkdownViewer.tsx` (app wrapper), `StarredSection.tsx`, `ReferencedBy.tsx`, `CollapsedFolders.tsx`, `TableOfContents.tsx`, `StarButton.tsx`, `RecentFilePopover.tsx`, `RemoveBookmarkButton.tsx`, `CopyRequestButton.tsx` | 351 | PR 0 | Document viewer chrome, directory listings, and TOC use semantic classes; `prose-*` utilities remain untouched |
| **PR 4** | **Git, history, diff & file tree (3):** `HistoryPage.tsx`, `DiffViewer.tsx`, `FileTree.tsx` | 228 | PR 0 | Tree rows, commit list, and diff hunks use semantic classes; 2 decorative gradients stay on ramps |
| **PR 5** | **Review UI components, JSX only (7):** `ReviewPanel.tsx`, `ReviewControls.tsx`, `ReviewCommentPopover.tsx`, `UnsavedComments.tsx`, `EnterReviewDialog.tsx`, `CommentSessionViews.tsx`, `CommentsDriftedIndicator.tsx` | 236 | PR 0 | Review JSX uses semantic classes (`bg-review-wash`, `text-review`, etc.); `index.css` review CSS rules (already on `--color-*` ramps as of `4d93f05f`) stay unchanged |
| **PR 6** | **Planning components & pages (13):** `PlanningPage.tsx`, `PlanningQuestionCard.tsx`, `PlanningFilterLine.tsx`, `PlanningNeedsYou.tsx`, `PlanningGroups.tsx`, `PlanningLifecycleBanner.tsx`, `PlanningCopyPanel.tsx`, `PlanningOutline.tsx`, `PlanningPendingAnswers.tsx`, `PlanningUnresolved.tsx`, `PlanningMotionPage.tsx`, `PlanningViewsHeader.tsx`, `PlanningUpdates.tsx` | 551 | PR 0 | Entire planning UI uses semantic classes (optionally split into two PRs: cards/controls vs. `PlanningPage.tsx` if diff exceeds comfort); `PlanningLifecycleBanner.tsx` normalizes `emerald`/`violet` onto `border-success-strong`/`border-review-strong` |
| **PR 7** | **Work, recents & scan pages (3):** `WorkPage.tsx`, `RecentsPage.tsx`, `ScanAnalysisPage.tsx` | 455 | PR 0 | Remaining app pages migrated (`WorkPage.tsx:75-81` stage badges to `bg-<h>-wash text-<h>-strong ring-<h>-strong/20 dark:ring-<h>-strong/25`, `:429, 1620` to `focus-visible:outline-focus`, `:562, 655, 931, 1267, 1506` to semantic accent/warning utilities; `RecentsPage.tsx:114, 119, 157` border, `:165` to semantic warning/accent utilities; `ScanAnalysisPage.tsx` neutrals and `:277` `bg-surface-backdrop`), keeping only [§3.6](#36-what-stays-off-semantic-tokens-by-design) (`RecentsPage.tsx:86-87`), [§4.1](#41-hard-invariants-hold-under-every-pr) Invariant 2 (`ScanAnalysisPage.tsx:483` `bg-blue-700 text-white` primary button, `ScanAnalysisPage.tsx:248, 258, 277` solo alert borders, `RecentsPage.tsx:108` `bg-blue-500` progress bar, `WorkPage.tsx:83` neutral badge ring, `WorkPage.tsx:569, 636, 1495` amber conflict/blocked/pending badges, `WorkPage.tsx:924, 1268, 1299, 1339, 1455, 1464, 1486` `hover:border-blue-400`), and [§4.1](#41-hard-invariants-hold-under-every-pr) Invariant 4 (`RecentsPage.tsx:157` translucent hover wash) allowlisted sites on ramp utilities; requires no `contrast.ts` edits; `frontend/src/pages/` has zero unallowlisted raw neutral `slate-*` utilities |
| **PR 8** | **Cleanup, `vantage-md` minor-family fix & enforcement (1 `vantage-md` file):** normalize `MermaidDiagram.tsx`'s 32 `gray`/`yellow` utilities to same-step `slate`/`amber` (86 other `vantage-md` utilities stay untouched); prune empty legacy `TEXT_PAIRS` entries; add a test guard disallowing new raw `slate-*`/`gray-*` utilities in `frontend/src/`; if [OQ-ST2](#OQ-ST2) = A, update `lila.css`'s remaining semantic overrides (such as recessed chrome) + the four `--color-white` built-ins and document semantic overrides in [`themes.md`](../../userguide/guides/themes.md) | 32 (+86 untouched) | PR 1–7 | Zero unallowlisted raw neutral utilities left in `frontend/src/`; regression guard prevents new pairing drift; docs updated |

PRs 1 through 7 are mutually independent once PR 0 lands (they touch disjoint
files and only share `contrast.ts`'s shrinking legacy `TEXT_PAIRS` list, which
resolves trivially on rebase).

---

## 7. Non-goals

- **Migrating application components in this item.** This document settles the
  vocabulary, bounds, and sequence; no `.tsx` or `.css` files change here.
- **Rewriting `frontend/src/index.css`'s review-mode CSS rules onto
  `--vantage-*` tokens.** Those rules already moved from `rgb()` literals onto
  `--color-*` theme ramps in `4d93f05f` ([`OQ-CT2`](../reference/color-themes.md#why-its-this-way))
  and already recolor under every ramp theme.
- **Fixing the 10 failing single-shade accent glyphs in `ACCENT_ON_CHROME`.**
  Owned by Roadmap item #2.
- **Changing `packages/vantage-md`'s npm consumer CSS contract.** External
  consumers do not load Vantage's host `@theme inline` definitions.
- **Altering theme loading, `/api/themes`, precedence, Mermaid ramp read-back,
  code-role variables, or `@media print`.** Those contracts are settled and
  verified in [`color-themes.md`](../reference/color-themes.md).
- **Adding a theme-builder UI or JSON/TOML color schema.** Already rejected in
  [`color-themes.md` §Why it's this way](../reference/color-themes.md#why-its-this-way).

---

## 8. Alternatives considered

| Alternative | Trade-off | Verdict |
| :--- | :--- | :--- |
| **Arbitrary CSS variables in JSX (`bg-[var(--vantage-surface)]`)** | Needs no `@theme inline` block, but doubles class-string noise, forces manual `color-mix()` for opacity modifiers, and weakens `tailwind-merge` conflict resolution. | **Rejected** — `@theme inline` gives first-class Tailwind v4 utilities with zero runtime cost. |
| **Plain `@theme` instead of `@theme inline`** | Slightly shorter syntax, but freezes computed values on `:root`, breaking any scoped `.dark` container that is not `:root`. | **Rejected** — `@theme inline` is Tailwind v4's documented mechanism for mode-switching variables. |
| **Unprefixed CSS variables (`--surface`, `--text-muted`) on `:root`** | Shorter CSS variable names, but breaks consistency with `--vantage-tone-*`, `--vantage-code-*`, and `--vantage-scrollbar-*`, and risks collisions with third-party styles or embedded hosts. | **Rejected** — keep `--vantage-*` in CSS and short unprefixed names (`bg-surface`, `text-muted`) in Tailwind utilities. |
| **Replace `--color-*` ramps with semantic tokens directly** | Smaller CSS contract for brand-new themes, but breaks every existing built-in and user theme. | **Rejected** — foreclosed by standing ruling [`OQ-CT1`](../reference/color-themes.md#why-its-this-way). |
| **Big-bang single-PR migration across all 54 files** | Avoids the dual-scanner bridge, but produces a 2,400-line diff mixing look shifts across every screen. | **Rejected** — foreclosed by [`OQ-CT1`](../reference/color-themes.md#why-its-this-way)'s one-area-per-PR rule. |

---

## 9. Risks and mitigations

| Risk | Mitigation |
| :--- | :--- |
| **Silent contrast drop when a component stops using `text-slate-*`** | PR 0 installs the dual-scanner bridge in `textContrast.test.ts` and Playwright `color_theme_contrast.spec.ts` *before* PR 1 touches any component ([§5.2](#52-the-dual-scanner-bridge-during-migration)). |
| **Translucent dark washes (`-wash`) drop below 3:1 over lighter dark chrome** | Playwright's probe composites `--vantage-<h>-wash` over both `--vantage-surface-chrome` and `--vantage-surface` before measuring `--vantage-<h>-ink` and `--vantage-<h>-ink-strong`. |
| **`tailwind-merge` (`cn()`) strips a semantic `text-*` class as a font size or vice versa** | Forbidden-name invariant ([§3.5](#35-tailwind-v4-wiring-and-layering)) plus a unit test in PR 0 asserting `cn("text-sm", "text-muted") === "text-sm text-muted"`, `cn("text-primary", "text-muted") === "text-muted"`, and `cn("ring-2", "ring-accent") === "ring-2 ring-accent"`. |
| **Half-migrated codebase stays half-migrated forever** | PR 8 adds a Vitest guard disallowing new raw `slate-*`/`gray-*` utilities in `frontend/src/` (with an explicit allowlist only for the documented outliers in [§3.6](#36-what-stays-off-semantic-tokens-by-design) and [§4.1](#41-hard-invariants-hold-under-every-pr)). |
| **External `vantage-md` npm consumers break from missing host tokens** | `packages/vantage-md/src/` stays strictly on standard Tailwind utilities ([§5.3](#53-the-packagesvantage-md-package-boundary)); `just check` already runs published-package consumer checks. |
| **Public semantic variable renames break user themes (if [OQ-ST2](#OQ-ST2) = A)** | Do not document semantic overrides in [`themes.md`](../../userguide/guides/themes.md) until PR 8, after all 51 `frontend/src/` files have exercised the full 50-token vocabulary in practice. |

---

## 10. What done looks like

Observable outcomes once PR 0 through PR 8 land:

1. **Zero unallowlisted raw neutral utility drift in `frontend/src/`:** every
   migrated component and page uses `--vantage-*` semantic utilities
   (`bg-surface*`, `text-primary`/`body`/`secondary`/`muted`,
   `border-subtle`/`default`/`strong`, and semantic hue classes); the regression
   guard rejects any new raw `slate-*` or `gray-*` class.
2. **Existing ramp-only themes still work untouched:** loading an unmodified
   user theme that sets only `--color-slate-*` and accent ramps recolors 100% of
   migrated components in both light and dark modes.
3. **All 50 tokens resolve and all `SEMANTIC_TEXT_PAIRS` clear 3:1 across every
   built-in theme:** `frontend/e2e/color_theme_contrast.spec.ts` passes for
   Slate and all six built-in palettes in both modes with zero unresolved tokens
   and zero skipped neutral pairs.
4. **Built-in look matches the ruled shift bound:** Slate matches the exact
   policy settled in [OQ-ST1](#OQ-ST1), verified by before/after screenshots on
   every PR that triggers the screenshot gate.
5. **External `vantage-md` and `@media print` stay intact:** published package
   checks pass without host CSS, and printing any themed page produces the same
   unthemed output as before.

---

## Decision Ledger

Designer-proposed architectural choices recorded here (overturnable by the
owner; not owner rulings). Standing owner rulings from the color-theme design
live in [`color-themes.md` §Why it's this way](../reference/color-themes.md#why-its-this-way).

| ID | Ruling / Decision | Date | Settled in | Built |
| :--- | :--- | :--- | :--- | :--- |
| D1 | **Designer proposal:** Use `--vantage-*` CSS custom properties in `@layer theme` bound exclusively via Tailwind v4 `@theme inline` property-scoped namespaces (`--background-color-*`, `--text-color-*`, `--border-color-*`, `--ring-color-*`, `--outline-color-*`) | 2026-12-18 | [§3.5](#35-tailwind-v4-wiring-and-layering) | — |
| D2 | **Designer proposal:** Decouple `--vantage-surface` (canvas) from `--vantage-surface-chrome` (sidebar/bars/menus) and `--vantage-text-on-accent` (`#ffffff`) from `--color-white` | 2026-12-18 | [§2.3](#23-structural-role-collisions-hurting-built-in-themes-today), [§3.1](#31-neutral-surfaces-9-tokens), [§3.2](#32-neutral-text-6-tokens) | — |
| D3 | **Designer proposal (revised 2026-12-19, overturnable by owner):** Floor light `--vantage-warning-ink` at `amber-700` (4.59:1) and `--vantage-success-ink` at `green-700` (4.51:1), default dark `--vantage-accent-ink-strong` to `blue-400` (matching 27 existing sites), reuse `--vantage-<h>-ink` for `border-<h>-strong`/`ring-<h>-strong`, and default dark `--vantage-accent-solid` / `--vantage-accent-solid-hover` to `blue-600` / `blue-700` (clearing 3:1 with `#ffffff` across Slate and 5 of 6 built-in themes; `lila.css` overrides to `blue-700` / `blue-800` in `:root.dark` and `blue-600` / `blue-700` in `:root` under [OQ-ST2](#decision-ledger) = A) | 2026-12-19 | [§3.2](#32-neutral-text-6-tokens), [§3.4](#34-semantic-hues-31-tokens-across-5-hues), [§4.2](#42-canonical-collapse-map-for-the-drifting-tail), [§6](#6-pr-by-pr-migration-sequence) | — |
| D4 | **Designer proposal:** Exclude `packages/vantage-md/src/` from host `@theme inline` utilities to keep npm consumers self-contained; normalize its 32 `gray`/`yellow` utilities onto same-step `slate`/`amber` | 2026-12-18 | [§5.3](#53-the-packagesvantage-md-package-boundary) | — |
| D5 | **Designer proposal (revised 2026-12-19, overturnable by owner):** Land a dual-scanner contrast bridge in PR 0 (all 50 tokens resolving + 45 baseline foreground/background role pairs in `SEMANTIC_TEXT_PAIRS` with composited wash backdrops) before migrating any component, followed by 7 area PRs covering all 51 `frontend/src/` files and 1 cleanup/guard PR; grow `SEMANTIC_TEXT_PAIRS` beyond the 45-pair PR 0 floor as migration PRs paint text directly on previously unrecorded surfaces (PR 1 appends `--vantage-text-primary` on `--vantage-surface-backdrop` for `AppShell.tsx:495`; PR 2 appends `--vantage-text-body` on `--vantage-surface-strong` and `--vantage-surface-backdrop`, switches `textContrast.test.ts:492-498`'s unrecorded-surface fixture off `bg-surface-strong`, updates `TEXT_PAIRS` for the allowlisted `text-blue-900 / dark:text-blue-100` ink on semantic `bg-accent-wash` in `FilePicker.tsx:418` and `ProjectPicker.tsx:213`, and records the PR 2 allowlist and collapse-map clarifications in [§3.6](#36-what-stays-off-semantic-tokens-by-design), [§4.1](#41-hard-invariants-hold-under-every-pr), and [§4.2](#42-canonical-collapse-map-for-the-drifting-tail); whichever PR lands first relaxes `toHaveLength(45)` in `textContrast.test.ts` and `color_theme_contrast.spec.ts` to `>= 45`), and migrate `ConnectionBanner.tsx:30,38` to `bg-danger-solid text-on-accent` with `<span className="text-xs">` inheriting `text-on-accent` (clearing `3:1` across all built-in themes and emptying `BANNER_TEXT_PAIRS`). For PR 7 (`WorkPage.tsx`, `RecentsPage.tsx`, `ScanAnalysisPage.tsx`), keep `ScanAnalysisPage.tsx:483` (`bg-blue-700 text-white`) allowlisted on its existing ramp utilities rather than snapping both modes to `bg-accent-solid` (forbidden by [§4.1](#41-hard-invariants-hold-under-every-pr) Invariant 2 without owner approval) or misusing hover-only `bg-accent-solid-hover` at rest, alongside the other PR 7 allowlist sites recorded in [§3.6](#36-what-stays-off-semantic-tokens-by-design), [§4.1](#41-hard-invariants-hold-under-every-pr), and [§6](#6-pr-by-pr-migration-sequence), so PR 7 needs zero `contrast.ts` edits | 2026-12-19 | [§3.6](#36-what-stays-off-semantic-tokens-by-design), [§4.1](#41-hard-invariants-hold-under-every-pr), [§4.2](#42-canonical-collapse-map-for-the-drifting-tail), [§5.2](#52-the-dual-scanner-bridge-during-migration), [§6](#6-pr-by-pr-migration-sequence) | — |
| D6 | **Designer decision (overturnable by owner):** Interactive inverted buttons (`bg-surface-inverted text-inverted`) use `hover:bg-surface-inverted/90` (`color-mix()` at 90% opacity) rather than adding a 51st `--vantage-surface-inverted-hover` token or leaving raw `hover:bg-slate-800` / `dark:hover:bg-slate-200` utilities allowlisted; preserves the 50-token vocabulary under [OQ-ST1](#decision-ledger) and satisfies P2/P4 across all themes (`ViewerPage.tsx:867, 1376`, `HistoryPage.tsx:260`, `DiffViewer.tsx:179`) | 2026-12-19 | [§3.1](#31-neutral-surfaces-9-tokens), [§4.2](#42-canonical-collapse-map-for-the-drifting-tail) | — |
| OQ-ST1 | **Owner ruling (Option A — bounded collapse with before/after visual review):** Collapse to the semantic roles we actually need (50 tokens) and no more; judge whether any Slate look shift matters by showing before/after comparisons in both light and dark modes during migration and iterating where needed. | 2026-12-18 | [§4](#4-bounding-built-in-look-shifts), [§6](#6-pr-by-pr-migration-sequence) | — |
| OQ-ST2 | **Owner ruling (Option A — public two-tier contract):** Do not artificially limit what themes can override — keep ramp themes working unchanged and allow themes to override `--vantage-*` semantic tokens directly (documented in `userguide/guides/themes.md` in PR 8 once all migrated files have exercised the names). | 2026-12-18 | [§3.5](#35-tailwind-v4-wiring-and-layering), [§6](#6-pr-by-pr-migration-sequence) | — |

---

## Open Questions

None. All policy questions are ruled in the [Decision Ledger](#decision-ledger).

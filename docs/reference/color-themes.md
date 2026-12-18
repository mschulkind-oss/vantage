---
title: "Color themes — a runtime palette over the colors the app already uses"
status: accepted
stage: CURRENT
verified: 2026-12-15
verified_commit: 5de45715
covers:
  - frontend/src/lib/colorTheme.ts
  - frontend/src/main.tsx
  - frontend/src/components/SettingsDropdown.tsx
  - frontend/src/index.css
  - frontend/src/lib/contrast.ts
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
summary: "A color theme is one stylesheet of CSS variables on :root and :root.dark. Only the active theme's stylesheet is in the page, loaded through a single <link> element and gated by data-vantage-theme on <html>. With the built-in look (Slate) selected, no stylesheet or attribute is present and the page is unchanged."
---

# Color themes — a runtime palette over the colors the app already uses

**Status:** Verified 2026-12-15 against `5de45715`. Inside the `covers:`
perimeter, the graduating commit updated only comments in
[`internal/server/server.go`](../../internal/server/server.go) and
[`internal/model/models.go`](../../internal/model/models.go) to point at this
document, so the behavior described is `5de45715`'s, unchanged. This document
replaces `docs/design/color-themes.md`, whose history is in git. MEASURED: the
Go theme suites in `internal/api` and `internal/config` pass on this tree; the
frontend unit suites (`colorTheme.test.ts`, `colorThemeCss.test.ts`,
`textContrast.test.ts`, `SettingsDropdown.test.tsx`) and the browser contrast
guard (`frontend/e2e/color_theme_contrast.spec.ts`) run in CI.

A color theme is a CSS stylesheet that sets custom properties on `:root` (light)
and `:root.dark` (dark — the class the app already toggles for light/dark mode).
Only the active theme's stylesheet is in the page. That recolors almost the
entire interface without changing component markup, because Tailwind v4 compiles
every color utility to `var(--color-<family>-<step>)` and declares the defaults
in `@layer theme`, which any unlayered stylesheet outranks. Three things did not
read a variable — the typography plugin's inlined palette, the syntax-highlighting
colors, and the scrollbars — and each is routed through variables in a way that
restates the built-in look exactly. With the built-in look (**Slate**) selected,
no theme stylesheet or attribute is present in the page.

| Component | Lives in |
| :--- | :--- |
| Theme selection, `<link>` swap, startup precedence, cross-tab sync | `frontend/src/lib/colorTheme.ts` (`initColorTheme`, `applyColorTheme`, `chooseColorTheme`, `followColorTheme`, `listColorThemes`, `subscribeColorTheme`) |
| Pre-render startup wiring | `frontend/src/main.tsx` (`initColorTheme`, `followColorTheme`) |
| Built-in palette stylesheets (`?url` build assets) | `frontend/src/themes/` (`catppuccin.css`, `gruvbox.css`, `lila.css`, `nord.css`, `solarized.css`, `tokyo-night.css`) |
| **Colors** picker and `(light only)` label | `frontend/src/components/SettingsDropdown.tsx` |
| Prose restatement, highlight.js code roles, scrollbar fallbacks | `frontend/src/index.css` |
| Mermaid attribute names, palette key, and ramp read-back | `packages/vantage-md/src/mermaidTheme.ts` (`COLOR_THEME_ATTRIBUTE`, `COLOR_THEME_SOURCE_ATTRIBUTE`, `currentMermaidPalette`) |
| Contrast floor and scanned ink/surface pairs | `frontend/src/lib/contrast.ts` (`CONTRAST_FLOOR`, `SURFACE`, `TEXT_PAIRS`, `ACCENT_ON_CHROME`), `frontend/src/lib/textContrast.test.ts`, `frontend/e2e/color_theme_contrast.spec.ts` |
| User theme directory listing, `has_dark` scan, CSS serving, ID validation | `internal/api/theme_handlers.go` (`ThemesList`, `ThemeCSS`, `ValidThemeID`, `themeHasDark`) |
| User config `theme` key and themes directory path | `internal/config/config.go` (`LoadUserTheme`, `UserThemesDir`) |
| Per-repository `.vantage.toml` `theme` collection | `internal/server/server.go` (`Server.themeDefaults`), `internal/api/api.go` (`Deps.ThemeDefaults`) |
| Wire types for `/api/themes` | `internal/model/models.go` (`ThemeList`, `ThemeInfo`) |

**Reads with:** [`repo-config.md`](repo-config.md) (`.vantage.toml`'s reader
contract and how top-level `theme` sits beside `[starred]`, `[check]`, and
`[planning]`), [`technical_spec.md`](../design/technical_spec.md) (`ScopeGlobal`
API routes and user config loading), and for readers and theme authors:
[Color Themes](../../userguide/guides/themes.md).

---

## 1. The color contract

The app speaks in Tailwind's color families by *role* and picks a step within a
family for its lightness. Counted over the component sources when theming was
designed (`.ts`/`.tsx` under `frontend/src` and `packages/vantage-md/src`, tests
excluded): 1,368 Tailwind color utility classes (925 in `slate`) across 193
distinct light/dark pairings resolve through a few dozen CSS variables, plus
about 300 literal colors in [`frontend/src/index.css`](../../frontend/src/index.css)
for the review UI, anchors, flashes, and print styles.

A theme may set:

- **The ramps**: `--color-<family>-<step>` for `slate` (neutral surfaces and
  text), `blue` (accent), `purple` (review, secondary accent), `red` (danger),
  `amber` (warning), `green` (success), and the minor families `gray`, `indigo`,
  `emerald`, `yellow`, and `orange`. Each ramp must stay in Tailwind's order,
  `50` lightest to `950` darkest, because that order is the only thing a
  component's choice of step relies on.
- **`--color-white` and `--color-black`.** White plays two roles at once — the
  light page and the ink on accent buttons — which is why the built-in
  Catppuccin sets it to the flavor's base in light mode and leaves it white in
  dark.
- **Tones**: `--vantage-tone-<tone>-{accent,ink,wash,chip}`, declared in
  `packages/vantage-md`'s directive stylesheet.
- **Code roles**:
  `--vantage-code-{fg,comment,keyword,string,number,title,tag,attr,builtin,meta,addition,deletion}`.
- **Scrollbars**: `--vantage-scrollbar-thumb` and
  `--vantage-scrollbar-thumb-hover`.

Mermaid diagrams participate without variables of their own: under an active
theme, the seven structural colors Vantage hands mermaid are read back from the
`slate` steps the built-in hex values were chosen from
([`mermaidTheme.ts`](../../packages/vantage-md/src/mermaidTheme.ts)).

---

## 2. Delivery and precedence

```mermaid
flowchart LR
  pick["Settings menu<br/>(Colors)"] --> ls["localStorage<br/>vantage:colorTheme"]
  cfg["config.toml<br/>theme = …"] --> api["GET /api/themes<br/>(defaults + list)"]
  repo[".vantage.toml<br/>theme = …"] --> api
  dir["~/.config/vantage/themes/*.css"] --> api
  dir --> css["GET /api/themes/{id}"]
  ls --> init["initColorTheme()"]
  api --> init
  init -->|"built-in"| bundled["link element<br/>(bundle asset, before first render)"]
  init -->|"user theme"| linkEl["link element<br/>(swap on load)"]
  bundled --> attr["data-vantage-theme on html"]
  linkEl --> attr
  attr --> mm["mermaid redraws"]
```

### 2.1 Built-ins, user files, and the managed element

- **Built-ins ship as stylesheet assets.** `default` (named **Slate**, after the
  ramp the contract is built on) has no stylesheet. The six palettes that do are
  one file each in [`frontend/src/themes/`](../../frontend/src/themes/) —
  `catppuccin`, `gruvbox`, `lila`, `nord`, `solarized`, and `tokyo-night` —
  imported with `?url` so Vite emits each as a hashed asset loaded through the
  same `<link>` path a reader's own theme uses
  ([§2.2](#22-first-paint-without-flash)).
- **The control is called Colors**, a native `<select>` under the Light/Dark
  buttons in
  [`SettingsDropdown.tsx`](../../frontend/src/components/SettingsDropdown.tsx)
  ([OQ-CT3](#why-its-this-way)). It subscribes to `data-vantage-theme` and
  `data-vantage-theme-source` via `useSyncExternalStore` rather than holding an
  optimistic copy, and fetches `/api/themes` each time the menu opens so a newly
  dropped file appears without reloading.
- **User themes are files.** `GET /api/themes` lists
  `~/.config/vantage/themes/*.css` (or `$XDG_CONFIG_HOME/vantage/themes`),
  re-reading the directory on every request, and `GET /api/themes/{id}` serves
  one with `Cache-Control: no-cache`. An id must match
  `^[a-z0-9][a-z0-9_-]{0,63}$`, which also closes path traversal (no dot, so no
  `..` and no dotfiles). Lowercase is mandatory because macOS folds case and
  Linux does not: `ThemeCSS` serves only an id the directory listing returned,
  compared byte for byte, never by opening `<id>.css` directly. Only regular
  files qualify (`os.Stat`, following symlinks so dotfiles symlinks work while
  FIFOs and directories named `x.css` are ignored). Both routes are global
  (`ScopeGlobal`), because a palette is a reader's setting rather than a
  repository's.
- **One managed element.** The active theme is a single `<link>` with id
  `vantage-color-theme`, appended at the end of `<head>` so it follows the app
  stylesheet. A new theme's `<link>` loads beside the previous theme and swaps
  in only on `load`, and only then are `data-vantage-theme-source` and
  `data-vantage-theme` set on `<html>` — so mermaid, which watches those
  attributes, redraws once with the new variables live. A sheet that fails to
  load is removed and the previous theme stays untouched; a newer call to
  `applyColorTheme` discards any earlier pending `<link>`.
- **A user theme with a built-in's id replaces the built-in**, keeping the
  built-in's display name. The id `default` cannot be taken because it means
  "no stylesheet". Because a stored built-in applies immediately and a same-id
  user file replaces it once `/api/themes` answers, `data-vantage-theme-source`
  (`built-in` or `user`) is set before `data-vantage-theme`, and
  `currentMermaidPalette()` includes `" user"` for user themes so diagrams drawn
  in between are not served from cache in the built-in's colors.
- **Cross-tab sync.** `followColorTheme()` subscribes to `localStorage` changes
  on `vantage:colorTheme` and applies the new theme via `applyColorTheme` (never
  writing back to storage), incrementing the internal `choices` counter so a
  still-pending `initColorTheme()` does not overwrite a pick made in another
  tab.
- **Static exports get built-ins only.** `isStaticMode()` skips `/api/themes`;
  neither user config defaults nor repository defaults are carried in an export.

### 2.2 First paint without flash

Built-in themes are `?url` imports rather than `?inline` strings, so readers on
the built-in look do not download or parse unused theme CSS in the entry chunk,
and built-in and user themes share a single `<link>` swap path.

No-flash startup depends on *when* the `<link>` is appended, not on inlining:
`initColorTheme()` runs in [`frontend/src/main.tsx`](../../frontend/src/main.tsx)
before `createRoot(…).render(…)`, and appends a stored theme's `<link>` before
its first `await` — possible because `?url` resolves to a build-time constant
href. A stylesheet pending in `<head>` blocks first paint, so the first frame
the reader sees is already in their palette. The call is deliberately not
awaited: what first paint needs is the `<link>` in the document, not the bytes
already loaded.

> [!WARNING]
> **Deferring that append causes a flash that is invisible on localhost.** A
> dynamic `import()` of the asset, awaiting `/api/themes` before appending, or
> deferring to an idle callback moves the append past first paint. On localhost
> the asset is a cache hit and the unthemed frame disappears within one frame;
> only a cold load over a real network exposes it. Keep the append synchronous
> before `createRoot(…).render(…)`.

If a stored *user* theme fails to load at startup (for example, its file was
deleted) and the reader has not made a new choice in the meantime,
`initColorTheme()` clears `vantage:colorTheme` from `localStorage` and falls
through to the configured or repository default so the dead id does not cause a
permanent 404 on every load.

### 2.3 Light-only detection

`:root` applies in both modes and `:root.dark` layers over it, so a theme that
declares only `:root` renders its light palette in dark mode. `GET /api/themes`
therefore reports `has_dark` per user theme, and the **Colors** picker appends
**(light only)** when `has_dark` is `false`.

```json
{
  "default": "",
  "repo_defaults": { "": "catppuccin" },
  "themes": [{ "id": "ocean", "name": "ocean", "has_dark": true }]
}
```

`themeHasDark` in
[`internal/api/theme_handlers.go`](../../internal/api/theme_handlers.go) strips
`/* … */` comments (`stripCSSComments`) and searches for `:root.dark` or
`.dark:root`. The read is bounded by `maxThemeRead` (1 MiB); a file larger than
`maxThemeRead` is refused for scanning rather than truncated, so a dark half
past the cut is never misread. `ThemeCSS` skips the scan (`scanThemes(dir,
false)`) so fetching one stylesheet never reads the rest of the directory.

The test is textual by design: a dark half written another way (`html.dark`) or
in a file over 1 MiB is labeled `(light only)` while still working normally.
Nothing is rejected; a light-only theme is valid. When a currently active theme
is absent from the fetched list, the picker synthesizes an option with
`hasDark: true` so it never prints `(light only)` as a guess.

### 2.4 Contrast floor

Every built-in theme is held to a **3:1** minimum contrast floor (`CONTRAST_FLOOR`
in [`frontend/src/lib/contrast.ts`](../../frontend/src/lib/contrast.ts)), the
same floor [`textContrast.test.ts`](../../frontend/src/lib/textContrast.test.ts)
enforces on the built-in Slate look. Two guards share `contrast.ts`:

- `textContrast.test.ts` scans component class names in `frontend/src` and
  asserts `TEXT_PAIRS` and `ACCENT_ON_CHROME` still match every ink/surface pair
  the app paints. `TEXT_PAIRS` holds pairs whose surface is known — slate inks
  against `SURFACE` (`slate-100` in light, `slate-800` in dark) plus explicit
  same-element accent pairs such as `blue-900 on blue-50` — and every pair in it
  must clear 3:1 unconditionally. `ACCENT_ON_CHROME` holds accent inks painted
  with no background of their own (status glyphs, spinners, check marks, matched
  characters, diff gutter `+`/`−`) measured against `SURFACE`; because the
  built-in Slate palette itself misses 3:1 on ten of these pairs, the guard does
  not enforce an unconditional floor on them, and instead requires every theme
  to clear 3:1 on every pair where Slate does.
- [`frontend/e2e/color_theme_contrast.spec.ts`](../../frontend/e2e/color_theme_contrast.spec.ts)
  runs in a real browser — necessary because themes use `oklch()`,
  `color-mix(in oklab, …)`, and `var()` chains that jsdom cannot compute — picks
  each built-in through the settings menu, resolves each token through a probe
  element and a 1×1 canvas, asserts every `TEXT_PAIRS` entry (and every
  `ACCENT_ON_CHROME` entry that Slate passes) clears 3:1, and asserts the theme
  visibly recolors real elements.

User themes are not checked at runtime; the user guide documents the 3:1 rule
and the tested step lists instead.

### 2.5 Repository-offered defaults

A repository may offer a default theme with a **top-level** `theme = "…"` in
`.vantage.toml`, beside `[starred]`, `[check]`, and `[planning]`. Its reader
contract — repository root only, no upward walk, malformed file ignored whole,
lazy re-stat — is owned by
[`repo-config.md` §3](repo-config.md#3-the-file-and-its-two-readers).

> [!WARNING]
> **In TOML, "top level" means _before the first `[table]` header_.** Writing
> `theme = "catppuccin"` after `[check]` makes it `check.theme`: the server
> misses it and `vantage-check` fails with an unknown-key error in `[check]`.

**A repository offers by name only; it never overrides the reader and never
ships CSS files ([OQ-CT6](#why-its-this-way)).** The name resolves only against
built-in palettes and the reader's own `~/.config/vantage/themes/` directory, so
cloned repositories never introduce untrusted CSS or a trust prompt.

Precedence, highest first ([OQ-CT4](#why-its-this-way)):

1. The choice stored in this browser (`vantage:colorTheme`) — picking **Slate**
   stores `"default"` explicitly so lower levels cannot override it.
2. `theme` in the reader's `~/.config/vantage/config.toml` (read once at startup
   by `config.LoadUserTheme`, in serve and daemon mode alike).
3. `theme` in the repository's `.vantage.toml` (read through
   `internal/repoconfig`'s lazy reload, so edits take effect on the next page
   load).
4. The built-in look (**Slate**).

The two `theme` keys refresh differently because each follows its existing
reader contract: `.vantage.toml` reloads lazily while user `config.toml` is read
once at startup. Neither configured default nor repository offer is written to
`localStorage`, so changing the file takes effect for readers who have not
stored a personal pick.

Both defaults are validated with `api.ValidThemeID`: an invalid id is dropped
with a warning naming it rather than handed to the browser as a permanent 404.
A malformed `.vantage.toml` is ignored for that repository with a warning so one
repository's typo cannot affect others in daemon mode. A valid id that names no
built-in or installed user theme acts as no default.

The frontend determines the current repository from the URL's first path segment
(`repoOfferedTheme` in
[`colorTheme.ts`](../../frontend/src/lib/colorTheme.ts)): `repo_defaults` is
keyed by repository name in daemon mode and `""` in single-directory mode. A
top-level route such as `/` matches no repository key and gets no repository
default.

---

## 3. Routing literal palettes through variables

### 3.1 Prose: restating the typography plugin's palette

`@tailwindcss/typography` inlines `prose-slate` as literal colors into
`--tw-prose-*`. [`frontend/src/index.css`](../../frontend/src/index.css)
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

### 3.2 Code: highlight.js role rules

The built-in look keeps `highlight.js/styles/github.css` and the existing
`.dark .hljs-*` overrides untouched. Role rules in
[`frontend/src/index.css`](../../frontend/src/index.css) apply only under
`:root[data-vantage-theme]` (and `:root[data-vantage-theme].dark`), with
`!important` to match the dark overrides they replace. Each
`--vantage-code-<role>` falls back to a step of the theme's own ramps (for
example, keyword to `purple`, string to `green`, title to `blue`), so a theme
that sets only ramps still gets coherent code highlighting. The entire block is
wrapped in `@media screen` so themed pastel syntax colors do not outrank print's
near-white `pre` styles.

### 3.3 Scrollbars

The four `::-webkit-scrollbar-thumb` rules in
[`frontend/src/index.css`](../../frontend/src/index.css) read
`--vantage-scrollbar-thumb` and `--vantage-scrollbar-thumb-hover` with the old
hex colors as fallbacks (`#d1d5db`, `#9ca3af` in light; `#4b5563`, `#6b7280` in
dark).

---

## 4. The zero-change guarantee

With the built-in look (**Slate**, id `default`) selected, the initial theme
system left the app pixel-identical to the pre-theming interface by
construction:

| Piece | Why the built-in look is unchanged |
| :--- | :--- |
| Theme stylesheet | Under `default`, `#vantage-color-theme` is absent from `<head>` |
| `data-vantage-theme` | Absent under `default`, so every rule gated on it (code roles) matches nothing |
| Prose restatement | Each value is the exact `slate` step, `white`, or `black` the plugin inlined, and Tailwind's variables still define those steps |
| Invert re-assertion | Restores the plugin's existing invert mapping |
| Scrollbars | Variables are unset, so the old hex fallbacks apply |
| Mermaid | `currentMermaidPalette()` returns the bare mode key (`default` or `dark`), using the exact hard-coded hex variables with no DOM read or conversion |
| Tones, print styles, review UI | Untouched in the initial rollout (review UI and non-review `index.css` accents are ruled in for standalone conversion by [OQ-CT2](#why-its-this-way)) |

That guarantee governed the initial theme-system rollout so a Slate shift would
not hide inside a larger change. Converting the Tailwind v3 `rgb()` literals in
[`frontend/src/index.css`](../../frontend/src/index.css) onto Tailwind v4's
`oklch()` theme ramp variables — accepting the slight shift under Slate — is
explicitly ruled in as its own follow-up PR by [OQ-CT2](#why-its-this-way).

---

## 5. Known gaps and boundaries

- **Review UI literals** in
  [`frontend/src/index.css`](../../frontend/src/index.css) — highlights, inline
  comment cards, and their states — currently remain literal `rgb()` values
  (Tailwind v3 palette steps, which differ from v4's `oklch()` in the last
  digits). Under dark themes whose surfaces differ strongly from Tailwind's
  slate, these areas do not follow the theme. They were kept out of the initial
  theme-system rollout to preserve [§4](#4-the-zero-change-guarantee)'s
  zero-change guarantee, and [OQ-CT2](#why-its-this-way) explicitly rules their
  conversion onto theme ramp variables in as a standalone follow-up PR that
  accepts the slight v3-to-v4 Slate shift.
- **Non-review accents in `index.css`**: heading `¶` anchors
  (`.heading-anchor`) and `#L42` line-anchor highlights
  (`.line-anchor-highlight`, v3 blue), plus the content-changed flashes
  (`@keyframes flash-update`, `@keyframes flash-update-dark`) and copy-error
  toast (`.copy-error-toast`, v3 amber), currently remain literal for the same
  initial-rollout reason and move in the same [OQ-CT2](#why-its-this-way)
  conversion pass.
- **Per-mode accent glyphs**: a small set of icons painted in a single accent
  shade for both modes sit in `contrast.ts`'s `ACCENT_ON_CHROME` list — pairs
  measured against chrome without an unconditional 3:1 floor because Slate
  itself misses 3:1 on ten of them ([§2.4](#24-contrast-floor)).
- **Print** is intentionally unthemed: a themed page prints identically to the
  built-in look in the same mode.
- **Static exports** carry built-ins only ([§2.1](#21-built-ins-user-files-and-the-managed-element)).
- **User theme display names**: `ThemeInfo.Name` equals `ThemeInfo.ID` (the file
  stem), carried as a separate field in the `/api/themes` wire format.
- **Tailwind variable-name coupling**: the contract rests on Tailwind's
  `--color-*` variable names; a Tailwind major renaming them breaks themes and
  is mitigated by documenting every family in the user guide.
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

Verified at `5de45715`.

| Value | Setting | Defined in |
| :--- | :--- | :--- |
| Built-in default id and label | `"default"` / `"Slate"` | `DEFAULT_COLOR_THEME`, `BUILT_INS` in `frontend/src/lib/colorTheme.ts` |
| Shipped built-in theme ids | `catppuccin`, `gruvbox`, `lila`, `nord`, `solarized`, `tokyo-night` | `BUILT_INS`, `BUILT_IN_HREF` in `frontend/src/lib/colorTheme.ts` |
| `localStorage` preference key | `"vantage:colorTheme"` | `COLOR_THEME_STORAGE_KEY` in `frontend/src/lib/colorTheme.ts` |
| Managed `<head>` element id | `"vantage-color-theme"` | `COLOR_THEME_ELEMENT_ID` in `frontend/src/lib/colorTheme.ts` |
| Active theme HTML attributes | `data-vantage-theme`, `data-vantage-theme-source` | `COLOR_THEME_ATTRIBUTE`, `COLOR_THEME_SOURCE_ATTRIBUTE` in `packages/vantage-md/src/mermaidTheme.ts` |
| Valid theme id pattern | `^[a-z0-9][a-z0-9_-]{0,63}$` | `themeID`, `ValidThemeID` in `internal/api/theme_handlers.go` |
| `has_dark` scan size limit | `1 << 20` (1 MiB) | `maxThemeRead` in `internal/api/theme_handlers.go` |
| `has_dark` selectors matched | `:root.dark`, `.dark:root` (after `stripCSSComments`) | `themeHasDark` in `internal/api/theme_handlers.go` |
| Theme CSS response caching | `Cache-Control: no-cache` | `Handlers.ThemeCSS` in `internal/api/theme_handlers.go` |
| Minimum contrast ratio | `3` (3:1) | `CONTRAST_FLOOR` in `frontend/src/lib/contrast.ts` |
| Chrome surfaces for contrast guard | `slate-100` (light), `slate-800` (dark) | `SURFACE` in `frontend/src/lib/contrast.ts` |
| User themes directory | `~/.config/vantage/themes` (`$XDG_CONFIG_HOME/vantage/themes`) | `UserThemesDir` in `internal/config/config.go` |

---

## Why it's this way

Rulings and rejected alternatives preserved from the design this document
replaced (2026-09-21 through 2026-12-15), keeping every id cited by sibling
documents and roadmaps.

| ID | Ruling | Date |
| :--- | :--- | :--- |
| OQ-CT1 | **Ramps first, semantic tokens above them.** The system recolors Tailwind's existing color ramps directly rather than rewriting components onto semantic tokens first; semantic tokens are ruled as a separate layer defined over the ramps so existing ramp-based themes keep working ([§1](#1-the-color-contract), [§4](#4-the-zero-change-guarantee)) | 2026-09-21 |
| OQ-CT2 | **Convert the review UI's literals**, accepting the slight shift in the built-in look, in a PR that does only that and carries before/after screenshots — so the shift is reviewed on its own rather than hidden inside a larger change ([§4](#4-the-zero-change-guarantee), [§5](#5-known-gaps-and-boundaries)) | 2026-09-21 |
| OQ-CT3 | The settings control stays **Colors**, avoiding collision with Light/Dark, which the user guide already calls themes ([§2.1](#21-built-ins-user-files-and-the-managed-element)) | 2026-09-21 |
| OQ-CT4 | **Repository default narrowed to an offer.** A repository may name a default in `.vantage.toml` but never overrides the reader; precedence is browser choice → user `config.toml` → repository `.vantage.toml` → Slate ([§2.5](#25-repository-offered-defaults)) | 2026-09-21 |
| OQ-CT5 | **Ship maintained built-in palettes** (originally Catppuccin and Lila, now six) so the project exercises its own contract and keeps the user guide's worked example honest ([§2.1](#21-built-ins-user-files-and-the-managed-element)) | 2026-09-21 |
| OQ-CT6 | **A — Keep `.vantage.toml` name-only.** Repositories may only name a built-in or user-installed theme and may not ship custom CSS theme files, avoiding untrusted CSS and trust prompts ([§2.5](#25-repository-offered-defaults)) | 2026-12-15 |
| — | **Runtime CSS variables over a semantic-token rewrite first:** recoloring Tailwind's existing variables shipped theming with zero component edits and kept Slate pixel-identical ([§4](#4-the-zero-change-guarantee)) | 2026-09-21 |
| — | **Rejected alternatives:** build-time `@theme` bundles (embedded binary cannot accept user themes without rebuild), all themes scoped in the page (requires rewriting arbitrary user selectors), TOML/JSON color schemas (duplicates validation across two languages and loses CSS `color-mix()` / `oklch()`), and CSS filters (recolor images and diagrams along with chrome) | 2026-09-21 |

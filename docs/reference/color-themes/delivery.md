---
title: "Color themes — delivery, first paint, and precedence"
status: accepted
stage: CURRENT
verified: 2026-12-19
verified_commit: 2d94d190
covers:
  - frontend/src/lib/colorTheme.ts
  - frontend/src/main.tsx
  - frontend/src/components/SettingsDropdown.tsx
  - internal/api/theme_handlers.go
  - internal/api/api.go
  - internal/config/config.go
  - internal/server/server.go
  - internal/model/models.go
  - packages/vantage-md/src/mermaidTheme.ts
tags: [frontend, theming, config, server]
summary: "Specifies how built-in and user theme stylesheets are listed, served, swapped via one managed <link> without first-paint flash, scanned for has_dark, and resolved across browser, user config, and .vantage.toml precedence."
---

# Color themes — delivery, first paint, and precedence

**Status:** Verified 2026-12-19 against `2d94d190`. **Part of:**
[`color-themes.md`](../color-themes.md) · [constellation index](README.md) — see
the hub for `P1`–`P5` and decision history
([`OQ-CT3`](../color-themes.md#why-its-this-way)–[`OQ-CT6`](../color-themes.md#why-its-this-way)).

**Sibling pages:** [`semantic-tokens.md`](semantic-tokens.md) ·
[`literal-palettes.md`](literal-palettes.md) ·
[`contrast-and-guards.md`](contrast-and-guards.md).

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

---

## 1. Built-ins, user files, and the managed element

- **Built-ins ship as `?url` stylesheet assets.** `default` (**Slate**) has no
  stylesheet. The six built-in palettes in
  [`frontend/src/themes/`](../../../frontend/src/themes/) — `catppuccin`,
  `gruvbox`, `lila`, `nord`, `solarized`, and `tokyo-night` — are imported with
  `?url` so Vite emits hashed assets loaded through the same `<link>` path as
  user themes ([§2](#2-first-paint-without-flash)).
- **The control is called Colors**, a native `<select>` under the Light/Dark
  buttons in
  [`SettingsDropdown.tsx`](../../../frontend/src/components/SettingsDropdown.tsx)
  ([`OQ-CT3`](../color-themes.md#why-its-this-way)). It subscribes to
  `data-vantage-theme` and `data-vantage-theme-source` via
  `useSyncExternalStore` and fetches `/api/themes` whenever the menu opens so
  newly dropped files appear without reloading.
- **User themes are files.** `GET /api/themes` re-reads
  `~/.config/vantage/themes/*.css` (or `$XDG_CONFIG_HOME/vantage/themes` when
  `$XDG_CONFIG_HOME` is an absolute path, falling back beside a legacy macOS
  `~/Library/Application Support/vantage/config.toml` if present) on every
  request; `GET /api/themes/{id}` serves one with `Cache-Control: no-cache`.
  IDs must match `^[a-z0-9][a-z0-9_-]{0,63}$` (closing path traversal and
  macOS/Linux case folding), and `ThemeCSS` serves only an ID returned by the
  directory listing compared byte for byte. Only regular files (`os.Stat`,
  following symlinks) qualify; both routes are `ScopeGlobal`.
- **One managed `<link>` element (`#vantage-color-theme`)** is appended at the
  end of `<head>` so it follows the app stylesheet. A new `<link>` loads beside
  the previous theme and swaps in only on `load`, setting
  `data-vantage-theme-source` before `data-vantage-theme` so Mermaid redraws
  once with live variables. Load errors remove only the failed element; newer
  `applyColorTheme` calls discard earlier pending links.
- **User overrides & Mermaid cache key:** a user file with a built-in's ID
  replaces that built-in while keeping its display name (`default` cannot be
  taken). `currentMermaidPalette()` appends `" user"` for user themes so cached
  diagrams never stick to a replaced built-in palette.
- **Cross-tab sync & static exports:** `followColorTheme()` listens to
  `localStorage` (`vantage:colorTheme`), calls `applyColorTheme` without writing
  back, and increments the `choices` counter so a pending `initColorTheme()`
  cannot overwrite another tab's pick. `isStaticMode()` skips `/api/themes` and
  exposes built-ins only.

---

## 2. First paint without flash

`?url` imports keep unused theme CSS out of the entry chunk while sharing one
`<link>` swap path across built-in and user themes. `initColorTheme()` runs in
[`frontend/src/main.tsx`](../../../frontend/src/main.tsx) before
`createRoot(…).render(…)` and appends a stored theme's `<link>` synchronously
before its first `await` (using build-time constant hrefs for built-ins). A
pending stylesheet in `<head>` blocks first paint, so the first rendered frame
uses the stored palette without awaiting bytes.

> [!WARNING]
> **Deferring that append causes a flash that is invisible on localhost.** A
> dynamic `import()`, awaiting `/api/themes` first, or deferring to an idle
> callback moves the append past first paint, which only shows on cold network
> loads. Keep the append synchronous before `createRoot(…).render(…)`.

If a stored *user* theme fails to load at startup (for example, after deletion)
and no newer pick occurred, `initColorTheme()` clears `vantage:colorTheme` from
`localStorage` and falls through to the configured or repository default.

---

## 3. Light-only detection

Because `:root` applies in both modes and `:root.dark` layers over it, a theme
with only `:root` renders light in dark mode. `GET /api/themes` reports
`has_dark` per user theme, and the **Colors** picker appends **(light only)**
when `has_dark` is `false`.

```json
{
  "default": "",
  "repo_defaults": { "": "catppuccin" },
  "themes": [{ "id": "ocean", "name": "ocean", "has_dark": true }]
}
```

`themeHasDark` in
[`internal/api/theme_handlers.go`](../../../internal/api/theme_handlers.go)
strips `/* … */` comments (`stripCSSComments`) and searches for `:root.dark` or
`.dark:root` up to `maxThemeRead` (1 MiB; larger files skip scanning rather than
truncating). `ThemeCSS` skips scanning (`scanThemes(dir, false)`). The check is
textual and non-blocking: alternative dark selectors or >1 MiB files still work,
and missing active themes synthesize `hasDark: true` so the picker never guesses
`(light only)`.

---

## 4. Repository-offered defaults

A repository may offer a default with a **top-level** `theme = "…"` in
`.vantage.toml`, beside `[starred]`, `[check]`, and `[planning]` (reader
contract owned by
[`repo-config.md` §3](../repo-config.md#3-the-file-and-its-two-readers)).

> [!WARNING]
> **In TOML, "top level" means _before the first `[table]` header_.** Writing
> `theme = "catppuccin"` after `[check]` makes it `check.theme`: the server
> misses it and `vantage-check` fails with an unknown-key error in `[check]`.

**A repository offers by name only; it never overrides the reader and never
ships CSS files ([`OQ-CT6`](../color-themes.md#why-its-this-way)).** Names
resolve only against built-ins and `~/.config/vantage/themes/`.

Precedence, highest first ([`OQ-CT4`](../color-themes.md#why-its-this-way)):

1. Browser choice in `localStorage` (`vantage:colorTheme`) — picking **Slate**
   stores `"default"` explicitly so lower tiers cannot override it.
2. `theme` in `~/.config/vantage/config.toml` (read once at startup by
   `config.LoadUserTheme`).
3. `theme` in the repository's `.vantage.toml` (reloaded lazily via
   `internal/repoconfig`).
4. Built-in **Slate**.

Configured and repository defaults are never written to `localStorage`. Both are
validated with `api.ValidThemeID` (invalid IDs or malformed `.vantage.toml` log
a warning and are ignored; unknown valid IDs act as no default).
`repoOfferedTheme` in
[`colorTheme.ts`](../../../frontend/src/lib/colorTheme.ts) matches the URL's
first path segment against `repo_defaults` (keyed by repo name in daemon mode,
`""` in single-directory mode; `/` gets no repo offer).

---

## Current values

Verified at `2d94d190`.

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
| User themes directory | `~/.config/vantage/themes` (absolute `$XDG_CONFIG_HOME/vantage/themes`, or legacy macOS Application Support fallback) | `UserThemesDir` in `internal/config/config.go` |

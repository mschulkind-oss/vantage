---
title: "vantage-md consumer surface — exports, embedded viewer, and planning subpath"
status: accepted
stage: CURRENT
verified: 2026-12-12
verified_commit: 086be5e6
covers:
  - packages/vantage-md/package.json
  - packages/vantage-md/tsdown.config.ts
  - packages/vantage-md/README.md
  - packages/vantage-md/src/MarkdownViewer.tsx
  - packages/vantage-md/src/planning/index.ts
  - packages/vantage-md/typetest/consumer.ts
  - packages/vantage-md/scripts/check-published-entry.mjs
  - packages/vantage-md/scripts/check-published-css.mjs
  - packages/vantage-md/scripts/typecheck-published.mjs
  - frontend/src/lib/embeddedMarkdownViewer.test.tsx
  - .gitignore
tags: [vantage-md, packaging, npm, esm, directives, consumers, planning]
summary: "The published vantage-md npm package ships ESM only across three code entry points (., ./react, ./planning) and two stylesheets (./styles, ./prose). MarkdownViewer supports embedded rendering through hideFrontmatter, the README documents the HTML-comment directive dialect and links to inline-markup.md, and published-artifact scripts verify every entry point, stylesheet import, and TypeScript declaration against dist/."
---

# vantage-md consumer surface

**Status:** Verified 2026-12-12 against `086be5e6` by source inspection of every file listed in `covers:`. Shipped in `v0.12.0` (2026-11-16, [`CHANGELOG.md`](../../CHANGELOG.md)).

Inside this repository, the frontend resolves `vantage-md`, `vantage-md/react`, and `vantage-md/planning` to TypeScript source through Vite aliases in [`frontend/vite.config.ts`](../../frontend/vite.config.ts), and `packages/vantage-check` imports source modules by relative path (for example [`packages/vantage-check/src/cli.ts`](../../packages/vantage-check/src/cli.ts) and [`packages/vantage-check/src/commands/styleGuide.ts`](../../packages/vantage-check/src/commands/styleGuide.ts)); `rg -n 'vantage-md/dist' frontend/src packages/vantage-check/src` returns 0 matches at `086be5e6`. External npm consumers load the built `dist/` artifacts and [`packages/vantage-md/README.md`](../../packages/vantage-md/README.md). This document records the contract that published surface keeps and the scripts that pin it.

| Surface | Lives in |
| :--- | :--- |
| Package manifest and `exports` map | [`packages/vantage-md/package.json`](../../packages/vantage-md/package.json) |
| Bundler configuration and stylesheet copy hook | [`packages/vantage-md/tsdown.config.ts`](../../packages/vantage-md/tsdown.config.ts) |
| Embedded React viewer (`hideFrontmatter`) | [`packages/vantage-md/src/MarkdownViewer.tsx`](../../packages/vantage-md/src/MarkdownViewer.tsx) |
| Published planning model (`vantage-md/planning`) | [`packages/vantage-md/src/planning/index.ts`](../../packages/vantage-md/src/planning/index.ts) |
| Consumer documentation and directive overview | [`packages/vantage-md/README.md`](../../packages/vantage-md/README.md) |
| Published-artifact verification | [`packages/vantage-md/scripts/check-published-entry.mjs`](../../packages/vantage-md/scripts/check-published-entry.mjs), [`check-published-css.mjs`](../../packages/vantage-md/scripts/check-published-css.mjs), [`typecheck-published.mjs`](../../packages/vantage-md/scripts/typecheck-published.mjs), [`typetest/consumer.ts`](../../packages/vantage-md/typetest/consumer.ts) |

**Reads with:** [`inline-markup.md`](inline-markup.md) (the directive grammar and `data-vantage-*` vocabulary that the package README summarizes), [`planning-index.md`](planning-index.md) (the planning model exposed by `vantage-md/planning`), and [`pypi-distribution.md`](pypi-distribution.md) (how a `v<semver>` tag publishes `vantage-md` to npm alongside the binaries).

---

## 1. Published entry points and the ESM-only contract

`vantage-md` declares `"type": "module"` and exposes five subpaths in the `exports` map of [`packages/vantage-md/package.json`](../../packages/vantage-md/package.json) (each code entry declares `"types"` and `"default"` conditions):

| Subpath | Types | Artifact | Contents |
| :--- | :--- | :--- | :--- |
| `vantage-md` (`.`) | `./dist/index.d.ts` | `./dist/index.js` | Framework-agnostic rendering pipeline, frontmatter parser, line anchors, sanitizer schema, color-theme helpers |
| `vantage-md/react` | `./dist/react.d.ts` | `./dist/react.js` | `MarkdownViewer`, `FrontmatterDisplay`, `MermaidDiagram`, `DocumentStatusChip`, `useLineAnchor`, plus all core exports |
| `vantage-md/planning` | `./dist/planning.d.ts` | `./dist/planning.js` | Pure planning-index scanner, index builder, section derivation, routing, badges, filters, card blocks, and agent requests |
| `vantage-md/styles` | — | `./dist/styles.css` | Line-anchor highlight CSS, `data-vantage-*` theme layer, and chrome chips (copied from `src/styles/index.css` with its sibling `@import` files) |
| `vantage-md/prose` | — | `./dist/prose.css` | Prose stylesheet |

In [`packages/vantage-md/package.json`](../../packages/vantage-md/package.json), the manifest sets `"type": "module"`, `"module": "./dist/index.js"`, and `"types": "./dist/index.d.ts"`, with ESM-only `"types"` and `"default"` conditions under `exports`. [`packages/vantage-md/tsdown.config.ts`](../../packages/vantage-md/tsdown.config.ts) builds with `format: ["esm"]`, `dts: true`, `sourcemap: true`, `treeshake: true`, and `fixedExtension: false` (preserving `.js` and `.d.ts` extensions rather than emitting `.mjs` and `.d.mts`, as documented in the `shared` config comment). [`packages/vantage-md/scripts/check-published-entry.mjs`](../../packages/vantage-md/scripts/check-published-entry.mjs) enforces the ESM-only layout on every build by failing if `package.json` declares a `main` field, if `exports` contains a `"require"` condition, or if `dist/` contains `index.cjs`, `react.cjs`, `index.d.cts`, or `react.d.cts`.

**Why ESM only.** As recorded in the header comment of [`packages/vantage-md/tsdown.config.ts`](../../packages/vantage-md/tsdown.config.ts) (`"ESM only, since 2026-11-13. The package's renderers are ESM-only too — unified, remark-parse, the rehype-* plugins and react-markdown"`) and the commit message of `10f9088d` (2026-11-13, `git show 10f9088d`), the package's runtime renderers are ESM-only. As both that header comment and the header comment of [`packages/vantage-md/scripts/check-published-entry.mjs`](../../packages/vantage-md/scripts/check-published-entry.mjs) document, the prior CommonJS bundle reached those dependencies through `require()`, whose interop passed the ESM namespace object to `unified().use()` instead of the plugin function and threw an `"empty preset"` error at import time. Commit `10f9088d` (`git show 10f9088d -- packages/vantage-md/package.json`) removed the `"main": "./dist/index.cjs"` field and the `"require"` export conditions in favor of ESM-only exports rather than bundling a duplicate copy of the renderer dependency graph into CommonJS artifacts; that change shipped in `v0.12.0`.

**Shared chunking and stylesheets.** The first entry in [`packages/vantage-md/tsdown.config.ts`](../../packages/vantage-md/tsdown.config.ts) builds `src/index.ts` and `src/planning/index.ts` together so rolldown emits a shared chunk for the directive grammar, frontmatter reader, and remark modules. The `build:done` hook in the second entry copies every `.css` file in `packages/vantage-md/src/styles/` (`directives.css`, `index.css`, `inline-svg.css`, `line-anchor.css`, `prose.css`, `task-list.css`) into `dist/`, renaming `index.css` to `styles.css` so relative `@import` directives in `index.css` resolve inside `dist/`.

## 2. Embedded viewer: `hideFrontmatter` on `MarkdownViewer`

`MarkdownViewerProps` in [`packages/vantage-md/src/MarkdownViewer.tsx`](../../packages/vantage-md/src/MarkdownViewer.tsx) accepts `hideFrontmatter?: boolean` (default `false` in `MarkdownViewerInner`) for panels that embed a document's prose inside chrome that already titles the document.

- In `MarkdownViewerInner`, `{!hideFrontmatter && <FrontmatterDisplay frontmatter={frontmatter} />}` renders the frontmatter card only when `hideFrontmatter` is `false`, leaving the `ReactMarkdown` render call identical.
- `parseFrontmatter(content)` still runs in `MarkdownViewerInner` and passes `bodyLineOffset` to `buildPipeline({ bodyLineOffset })`, preserving file-relative `data-source-line` attributes and heading `id`s (verified in [`frontend/src/lib/embeddedMarkdownViewer.test.tsx`](../../frontend/src/lib/embeddedMarkdownViewer.test.tsx)).
- The outer `<div>` retains `proseClasses` and any caller-supplied `className`, and `useLineAnchor`, `handleLinkClick`, `transformImageUri`, and `MermaidDiagram` stay wired identically.
- The `React.memo` comparator on `MarkdownViewer` compares all eight props (`content`, `currentPath`, `hash`, `baseUrl`, `imageApiBase`, `className`, `onNavigate`, `hideFrontmatter`), so updates to `baseUrl`, `imageApiBase`, `onNavigate`, or `hideFrontmatter` trigger a re-render.

Keeping embedded rendering as a prop on `MarkdownViewer` preserves a single React viewer implementation over `buildPipeline` (documented in the `MarkdownViewerProps.hideFrontmatter` comment in [`packages/vantage-md/src/MarkdownViewer.tsx`](../../packages/vantage-md/src/MarkdownViewer.tsx)).

## 3. Published planning model (`vantage-md/planning`)

[`packages/vantage-md/src/planning/index.ts`](../../packages/vantage-md/src/planning/index.ts) is a published subpath and semver API (introduced in commit `90acecb6` on 2026-11-13 and shipped in `v0.12.0`). It re-exports the planning-index model — `scanPlanningDocument`, `buildPlanningIndex`, `derivePlanningSections`, `routeQuestions`, `questionFor`, `questionState`, `referencedBy`, `badgeFor`, `planningAgentRequest`, `parsePlanningFilter`, `applyPlanningFilter`, `cardBlockFor`, `DEFAULT_PLANNING_CONFIG`, and their supporting types (7,902 lines measured by `wc -l packages/vantage-md/src/planning/*.ts` at `086be5e6`).

Its boundary contract is documented in the header comment of [`packages/vantage-md/src/planning/index.ts`](../../packages/vantage-md/src/planning/index.ts) (`"Everything is a pure function of JSON-serializable data: no Map, no Set, no class instance crosses this boundary, so a result can be posted between threads or printed as JSON without a translation step"`). Within `packages/vantage-md/src/planning/`, `rg -n 'from ["'\''](react|node:)' packages/vantage-md/src/planning/` returns 0 matches at `086be5e6`. The frontend keeps its `vantage-md/planning` Vite alias in [`frontend/vite.config.ts`](../../frontend/vite.config.ts) so app dev and test builds resolve TypeScript source directly; npm consumers resolve `dist/planning.js` and `dist/planning.d.ts` through the `exports` map in [`packages/vantage-md/package.json`](../../packages/vantage-md/package.json).

## 4. Directive dialect documentation

The **Directives** section of [`packages/vantage-md/README.md`](../../packages/vantage-md/README.md) documents:

- the HTML-comment carrier with the `vantage:` sentinel (`<!-- vantage: ... -->`);
- the closed set of five directive names (`section`, `block`, `question`, `fallback`, and the deprecated `oq` spelling of `question`);
- their compilation to `data-vantage-*` attributes styled by `vantage-md/styles`; and
- the explicit note that fenced forms (`:::question`) render as literal text rather than directives.

That section links directly to [`inline-markup.md`](inline-markup.md) for the full grammar, key tables, and `data-vantage-*` vocabulary.

## 5. Repository `.gitignore` for agent scratch trees

[`.gitignore`](../../.gitignore) lists `/scratch/` and `/scratch-*` (added in commit `10f9088d`) so agent scratch trees remain untracked in every clone via repository-tracked ignore rules rather than relying on a machine-local global git exclude.

## 6. Verification and tests

The `_published-package` recipe in [`Justfile`](../../Justfile) runs the package build and three published-artifact verification scripts in sequence, and [`frontend/src/lib/embeddedMarkdownViewer.test.tsx`](../../frontend/src/lib/embeddedMarkdownViewer.test.tsx) covers the embedded viewer prop:

| Check | Script or test | What it verifies |
| :--- | :--- | :--- |
| Published entry points | [`packages/vantage-md/scripts/check-published-entry.mjs`](../../packages/vantage-md/scripts/check-published-entry.mjs) | Checks that `package.json` has no `main` field or `"require"` export condition and that `dist/` has no `index.cjs`, `react.cjs`, `index.d.cts`, or `react.d.cts`; dynamically imports `dist/index.js`, `dist/react.js`, and `dist/planning.js`, exercising `renderMarkdown`, `MarkdownViewer`, and `scanPlanningDocument` |
| Published stylesheets | [`packages/vantage-md/scripts/check-published-css.mjs`](../../packages/vantage-md/scripts/check-published-css.mjs) | Walks every CSS target in `exports` and every relative `@import` inside `dist/`, failing if any imported file is missing or resolves outside `dist/` |
| Published declarations | [`packages/vantage-md/scripts/typecheck-published.mjs`](../../packages/vantage-md/scripts/typecheck-published.mjs) + [`typetest/consumer.ts`](../../packages/vantage-md/typetest/consumer.ts) | Compiles a consumer of `vantage-md` and `vantage-md/planning` against `dist/` under both `typescript-5` (`~5.9.3`) and `typescript` (`~6.0.3`) |
| Embedded viewer | [`frontend/src/lib/embeddedMarkdownViewer.test.tsx`](../../frontend/src/lib/embeddedMarkdownViewer.test.tsx) | Renders `MarkdownViewer` with and without `hideFrontmatter`, asserting that only the frontmatter card is omitted while body prose, file-relative `data-source-line`, and heading `id`s are preserved |

## Why it's this way

Rulings settled during design and preserved here so a maintainer does not undo them inadvertently.

| ID | Ruling | Where it holds |
| :--- | :--- | :--- |
| OQ-VM1 | The planning index is published as `vantage-md/planning` (commit `90acecb6`, [`packages/vantage-md/src/planning/index.ts`](../../packages/vantage-md/src/planning/index.ts)). Accepting its semver surface (7,902 lines across `packages/vantage-md/src/planning/*.ts` at `086be5e6`) lets external tools build question cards and planning boards from the same model the viewer uses. | [§3](#3-published-planning-model-vantage-mdplanning) |
| OQ-VM2 | `vantage-md` ships ESM only: commit `10f9088d` removed the CommonJS `main` entry and `require` export conditions rather than bundling ESM renderer dependencies, because the renderer stack is ESM-only and the prior CJS bundle threw at import time on `unified().use(...)` (documented in [`packages/vantage-md/tsdown.config.ts`](../../packages/vantage-md/tsdown.config.ts) and [`packages/vantage-md/scripts/check-published-entry.mjs`](../../packages/vantage-md/scripts/check-published-entry.mjs)). | [§1](#1-published-entry-points-and-the-esm-only-contract) |
| OQ-VM3 | `hideFrontmatter` is a prop on `MarkdownViewer` rather than a second embedded-viewer component, keeping one React implementation over `buildPipeline` ([`packages/vantage-md/src/MarkdownViewer.tsx`](../../packages/vantage-md/src/MarkdownViewer.tsx)). | [§2](#2-embedded-viewer-hidefrontmatter-on-markdownviewer) |
| OQ-VM4 | The directive dialect is summarized in the **Directives** section of [`packages/vantage-md/README.md`](../../packages/vantage-md/README.md) and linked to [`inline-markup.md`](inline-markup.md) as the single grammar reference. | [§4](#4-directive-dialect-documentation) |
| OQ-VM5 | `/scratch/` and `/scratch-*` live in [`.gitignore`](../../.gitignore) (commit `10f9088d`) so the ignore rule travels with clones. | [§5](#5-repository-gitignore-for-agent-scratch-trees) |

# AGENTS.md

Only what is not discoverable from `just --list`, `ls`, or config files.

## Shape

- One Go binary serves an embedded React SPA and **shells out to the `git` CLI** (no in-process git library).
- `web/dist` is **untracked**. `//go:embed all:dist` accepts an empty directory, so builds without `just web-sync` serve `Frontend bundle not found.`. `just release` carries `web/dist` in a tag-only commit for `go install` ([`docs/reference/pypi-distribution.md` §5](docs/reference/pypi-distribution.md#5-the-frontend-bundle-is-in-the-tag-never-on-main)).
- `packages/vantage-md` is consumed **from TypeScript source, never `dist/`**: Vite alias in [`frontend/vite.config.ts`](frontend/vite.config.ts), relative import in `packages/vantage-check`. `dist/` is built only at publish.
- One root npm workspace and [`package-lock.json`](package-lock.json) (`npm ci` at root only). `mermaid` and `katex` (root `overrides` in [`package.json`](package.json)) resolve to one hoisted copy shared by viewer, `rehype-katex`, and CLI; [`packages/vantage-check/test/deps.test.ts`](packages/vantage-check/test/deps.test.ts) asserts file identity.
- `packages/vantage-check` ships as one standalone Bun binary (~92 MB/platform), never published to npm ([`docs/reference/agent-cli.md`](docs/reference/agent-cli.md), [`docs/reference/check-performance.md`](docs/reference/check-performance.md)).
- Worker threads re-run [`packages/vantage-check/src/main.ts`](packages/vantage-check/src/main.ts) (branching on `isMainThread`). Do not split the worker into a second entry point: `bun build --compile` names it under `/$bunfs/root/…` where the parent cannot address it ([`docs/reference/check-performance.md` §5.3](docs/reference/check-performance.md#53-the-worker-is-this-programs-own-entry-point)).

## Ports

- **Develop against :8201** (Vite, or `$PORT` under Waykeeper). `:8200` is the Go backend proxied behind it and serves whatever `web/dist` was last built.
- `:8000` is the production default and may be a live `systemctl --user` service. Never kill it.

## Gate Gotchas

- `just check-fast` is optional quick feedback for staged paths ([`scripts/check-fast.sh`](scripts/check-fast.sh)); **`just done` is the gate** (refuses dirty tree, runs `check-ci`). `just check-fast` refuses staged paths that differ on disk.
- `scripts/hooks/` is wired per clone via `core.hooksPath` by `just setup`. CI's `commits` job runs [`scripts/check-commit-messages.sh`](scripts/check-commit-messages.sh) over PR ranges (forbids AI co-author trailers; exempts merge commits).
- `check-ci` starts with `_deps-match` (verifying `node_modules` matches manifests). ESLint uses `--deny-warnings --report-unused-disable-directives`.
- **`tsc --noEmit` in `frontend/` checks nothing** (solution-style `files: []`). Always use `tsc --build frontend`.
- Every package shares one root `typescript` pin (`~7.1.2`); `just _published-package` builds `vantage-md` `dist/` and type-checks [`packages/vantage-md/typetest/consumer.ts`](packages/vantage-md/typetest/consumer.ts) under both `typescript` and `typescript-5`.
- Editing Markdown can fail `_self-check` (runs compiled `vantage-check` over `docs/`, `userguide/`, [`CHANGELOG.md`](./CHANGELOG.md), and READMEs).
- `just compat-previous` (needs network; CI job `compat-previous`) checks notation compatibility against the previous published `vantage-md` ([`docs/reference/checker-version-skew.md`](./docs/reference/checker-version-skew.md) P0, [`frontend/src/compat/notation.ts`](frontend/src/compat/notation.ts)).
- Cloudflare's `Workers Builds: vantage` dashboard calls [`scripts/build-site.sh`](scripts/build-site.sh) — update the dashboard if renaming it.
- Every `just` recipe must leave tracked files unchanged.

## Releases

- Cut releases with `just release` (never tag by hand). It reads the newest dated section of [`CHANGELOG.md`](CHANGELOG.md) and dispatches [`.github/workflows/release-request.yml`](.github/workflows/release-request.yml) for exact `HEAD`, gating on green `ci.yml` (`tools/release-gate`) before creating the tag-only `web/dist` commit ([`docs/reference/release-process.md`](docs/reference/release-process.md)).
- One `v[0-9]*` tag publishes archives (both binaries), PyPI (`vantage-md`, `vantage-check`), npm (`vantage-md`), and Homebrew. All three registries use OIDC trusted publishing bound to filename **`publish.yml`** — do not rename it or mint `NPM_TOKEN`.

## Flapboard

- Project: `vantage` — run the `flapboard` skill to check in and absorb accepted tickets into [`roadmap.md`](roadmap.md).

# Release Process

Vantage uses an exact-commit pre-tag release gate (`just release`,
`.github/workflows/release-request.yml`, `tools/release-gate`,
`.github/workflows/release.yml`, and `.github/workflows/publish.yml`).

## Versionless `just release`

`just release` takes no version argument. It reads the newest dated
`## [X.Y.Z] - YYYY-MM-DD` section from [`CHANGELOG.md`](../../CHANGELOG.md) via
[`scripts/release-version.sh`](../../scripts/release-version.sh), verifies that the working tree is
clean, `HEAD` is an ancestor of `origin/main`, the version is not already tagged,
and `CHANGELOG.md` has usable release notes, then dispatches
`.github/workflows/release-request.yml` for that exact `HEAD` commit SHA.

## Exact-commit pre-tag gate

1. **`eligibility`** in `.github/workflows/release-request.yml` checks that the
   requested `sha` is an ancestor of `main` and runs `go run ./tools/release-gate`
   with `--dispatch-on-missing`. `release-gate` waits for a green
   `.github/workflows/ci.yml` run for that exact SHA (dispatching one under
   concurrency group `CI-release-<sha>` if missing or cancelled) and verifies all
   six CI jobs (`secrets-scan`, `commits`, `check (ubuntu-latest)`,
   `check (macos-latest)`, `compat-previous`, `e2e`).
2. **`prepare-target`** checks out the frozen SHA, validates its `CHANGELOG.md`
   section, runs `just web-sync` with `VANTAGE_RELEASE=<version>`, and uploads the
   built `web/dist` bundle as an artifact.
3. **`tag-and-release`** re-verifies `release-gate`, creates the tag-only commit
   carrying `web/dist` on top of the frozen SHA using git plumbing so
   `go install github.com/mschulkind-oss/vantage@v<version>` embeds the built SPA
   without tracking `web/dist` on `main` (see
   [`pypi-distribution.md` §5](pypi-distribution.md#5-the-frontend-bundle-is-in-the-tag-never-on-main)),
   tags `v<version>`, pushes the tag, and dispatches `.github/workflows/release.yml`.

## `release.yml` and `publish.yml` split

- `.github/workflows/release.yml` runs on `workflow_dispatch` (`mode=publish`),
  creates the GitHub Release from `CHANGELOG.md`, builds the 4 platform archives
  (`linux`/`darwin` × `amd64`/`arm64`), updates `mschulkind-oss/homebrew-tap`, and
  dispatches `.github/workflows/publish.yml`.
- `.github/workflows/publish.yml` runs on `workflow_dispatch` (`version`) and
  publishes the PyPI wheels (`vantage-md` and `vantage-check`) and npm package
  (`vantage-md`). Keeping this filename as `publish.yml` is required for PyPI and
  npm OIDC trusted publishing.

## Resuming a tag-only release

If a `v<version>` tag already exists whose parent commit is the exact `HEAD` SHA
and no GitHub Release exists yet for `v<version>`, `release-request.yml` permits
resuming publication against that existing tag without recreating it. If a
broken tag already has a GitHub Release or points elsewhere, delete it only if
unpublished or bump to the next patch version in `CHANGELOG.md` and run
`just release`.

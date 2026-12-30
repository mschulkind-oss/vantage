# Vantage Justfile

# The documents the gate runs vantage-check over (see _self-check), besides
# CHANGELOG.md, which it checks on its own terms. They are named rather than
# swept from the repository root, so an untracked scratch file in someone's
# working tree cannot fail the gate.
doc_paths := "docs userguide README.md AGENTS.md packages/vantage-check/README.md packages/vantage-md/README.md"

default:
    @just --list

# Install dependencies and git hooks (run once after cloning).
setup: _hooks
    mise install
    go mod download
    # One npm workspace, one lockfile, one install. No dist build needed — the
    # frontend imports vantage-md's TS source directly (see
    # frontend/vite.config.ts), and so does packages/vantage-check. dist/ is
    # built only at release.
    npm ci

# Both halves live-reload: vite rebuilds the frontend and packages/vantage-md
# (which it resolves through a source alias, not from dist/), and air rebuilds
# and restarts the Go backend — see .air.toml.
#
# Develop against :8201, the vite port. :8200 is the backend it proxies to, and
# on its own it serves whatever web/dist was last built with, so frontend and
# vantage-md edits are invisible there. That is the one mistake that makes a
# stylesheet change look like it did nothing.

# Run the backend + frontend dev servers, both live-reloading (Ctrl-C to stop).
dev host="" port="" path=".":
    #!/usr/bin/env bash
    set -euo pipefail
    effective_port="{{port}}"
    if [ -z "$effective_port" ]; then
        effective_port="${PORT:-8201}"
    fi
    DEV_HOST="{{host}}" DEV_FRONTEND_PORT="$effective_port" TARGET_REPO="{{path}}" overmind start

# Rebuilds the frontend first (web-sync), which writes only ignored files, so the
# binary always embeds the current frontend/ sources.

# Build the vantage binary with a freshly built frontend embedded.
build: web-sync build-bin

# The fast path: skip the frontend build when only Go changed. It used to mean
# "embed the export committed in web/dist", but nothing is committed there any
# more, so on a fresh clone there is no export to embed and //go:embed would
# cheerfully produce a binary serving "Frontend bundle not found."
#
# So it builds one when there is none. That keeps the fast path fast — an
# existing bundle is left exactly as it is — without leaving a recipe that
# silently produces a broken binary the first time anyone runs it.

# Build the binary without rebuilding an existing frontend bundle.
build-bin:
    #!/usr/bin/env bash
    set -euo pipefail
    if [ ! -f web/dist/index.html ]; then
        echo "web/dist has no bundle — building the frontend first"
        just web-sync
    fi
    go build -ldflags "-X github.com/mschulkind-oss/vantage/internal/buildinfo.commit=$(git rev-parse --short HEAD)" -o vantage ./cmd/vantage

# bun compiles the TypeScript into one self-contained executable in about a
# second, which is why the gate can afford to rebuild it on every run. The
# output lands in packages/vantage-check/dist, which is gitignored, so this
# never dirties a tracked file.
#
# Build the vantage-check CLI for the current host.
cli:
    cd packages/vantage-check && bun run build

# Installs both binaries, matching what a release ships: one archive and one
# Homebrew formula carry `vantage` and `vantage-check` together.

# Build, install both binaries onto PATH, and restart the systemd user service.
deploy: build cli
    #!/usr/bin/env bash
    set -euo pipefail
    if [ -n "${YOLO_VERSION:-}" ] || [ -f /run/.containerenv ]; then
        echo "Refusing to run 'just deploy' inside a jail container (YOLO_VERSION/containerenv detected); run it on the host." >&2
        exit 1
    fi
    bindir="$(go env GOBIN)"
    [ -n "$bindir" ] || bindir="$(go env GOPATH)/bin"
    mkdir -p "$bindir"
    for bin in vantage vantage-check; do
        # Replace any stale binary/symlink from a previous install.
        rm -f "$bindir/$bin"
    done
    install -m 0755 ./vantage "$bindir/vantage"
    install -m 0755 ./packages/vantage-check/dist/vantage-check "$bindir/vantage-check"
    echo "Installed $bindir/vantage and $bindir/vantage-check"
    systemctl --user restart vantage

# Format the code (Go + all three npm packages). No tests — run before committing.
format: _deps-match
    gofmt -w cmd internal web tools
    npm run format --workspaces

# Format, then lint, type-check, and test. The full local gate.
check: format
    go vet ./cmd/... ./internal/... ./web/... ./tools/...
    staticcheck ./cmd/... ./internal/... ./web/... ./tools/...
    go test ./cmd/... ./internal/... ./web/... ./tools/...
    npm run lint -w vantage-md && npm run typecheck -w vantage-md
    just _published-package
    npm run lint -w vantage-check && npm run typecheck -w vantage-check && npm run test -w vantage-check
    npm run lint -w frontend && npx tsc --build frontend && npm run test -w frontend
    sh scripts/test-commit-messages.sh
    sh scripts/test-changelog-section.sh
    sh scripts/test-publish-refusals.sh
    sh scripts/test-check-fast.sh
    python3 -m unittest scripts/test_build_wheel.py
    just _self-check

# Run the Playwright end-to-end suite. Self-hosts a real serve + Vite pair
# (see frontend/playwright.config.ts). First run downloads chromium:
# `npx playwright install` from frontend/. CI runs this on every push to main
# and every pull request against it.
e2e: cli
    sh scripts/e2e-fixture.sh
    cd frontend && VANTAGE_CHECK="${VANTAGE_CHECK:-$(pwd)/../packages/vantage-check/dist/vantage-check}" npx playwright test

# The planning index's scale targets (docs/reference/planning-index.md §18), on
# the production bundle in headless Chromium: the scale fixture at 15, 30, 45 and
# 60 documents, written to a temporary directory and never committed, or a
# repository named with --repo. It rebuilds web/dist, which is ignored, and
# writes its raw results to the OS temp directory unless --out says where, so it
# leaves tracked files unchanged. Not part of the gate or CI: timings on a busy
# machine are noise. frontend/perf/planning/README.md says what each target
# reads; `just planning-perf --help` lists the options.

# Measure the planning index's scale targets (§18) on the production bundle; --help for options.
planning-perf *args:
    node frontend/perf/planning/run.ts {{args}}

# P0 of docs/reference/checker-version-skew.md, as a check: a release never gives
# existing notation a new meaning. This renders every example the style guide
# shows, every directive form the vocabulary accepts and every `vantage:`
# frontmatter value through the previous release's *published* vantage-md, and
# fails where that release's viewer would read one differently from this tree.
#
# It installs that release from npm into a temporary directory of its own, never
# into the workspace, so it needs the network. That is why check-ci, which must
# pass offline, does not run it; CI runs it as the compat-previous job. Offline
# it skips and says so, and in CI a failed fetch fails it. The previous release
# is the newest release tag npm has, or CHANGELOG.md's newest such version in a
# clone without tags; name a version to compare with that one instead. See
# frontend/src/compat/notation.ts for what counts as a misreading.

# Fail where the previous release's viewer would misread this tree's notation (needs the network).
compat-previous version="":
    cd frontend && VANTAGE_COMPAT_PREVIOUS='{{version}}' npx vitest run --config src/test/compat/vitest.config.ts

# Static checks for CI and local verification (no tests).
lint-ci: _deps-match
    #!/usr/bin/env bash
    set -euo pipefail
    test -z "$(gofmt -l cmd internal web tools)" || { echo "unformatted Go (run: just format):"; gofmt -l cmd internal web tools; exit 1; }
    # Target the Go source dirs explicitly: `./...` would descend into
    # packages/*/node_modules, which contains third-party Go code (flatted).
    go vet ./cmd/... ./internal/... ./web/... ./tools/...
    staticcheck ./cmd/... ./internal/... ./web/... ./tools/...
    # Each package gets its own subshell so a bare `cd` cannot leak.
    ( npm run format:check -w vantage-md && npm run lint -w vantage-md && npm run typecheck -w vantage-md )
    just _published-package
    ( npm run format:check -w vantage-check && npm run lint -w vantage-check && npm run typecheck -w vantage-check )
    ( npm run format:check -w frontend && npm run lint -w frontend && npx tsc --build frontend )

# Test suites across Go, npm workspaces, and shell policy scripts.
test: _deps-match
    #!/usr/bin/env bash
    set -euo pipefail
    # A tillr lane's `go` shim refuses an unsharded whole-module run: compile-check
    # there (-exec true), and let the loop's gate run the tests at landing.
    if [ -n "${TILLR_SHIM_DIR:-}" ]; then
        go test -exec true ./cmd/... ./internal/... ./web/... ./tools/...
    else
        go test ./cmd/... ./internal/... ./web/... ./tools/...
    fi
    npm run test -w vantage-check
    npm run test -w frontend
    sh scripts/test-commit-messages.sh
    sh scripts/test-changelog-section.sh
    sh scripts/test-publish-refusals.sh
    sh scripts/test-check-fast.sh
    python3 -m unittest scripts/test_build_wheel.py

# Go statement coverage gate (default 70%).
coverage threshold="70":
    #!/usr/bin/env bash
    set -euo pipefail
    profile_dir="${YOLO_DURABLE_DIR:-.}"
    profile="${profile_dir}/cover-$$.out"
    trap 'rm -f "$profile"' EXIT
    go test -coverprofile="$profile" ./cmd/... ./internal/... ./web/... ./tools/...
    total="$(go tool cover -func="$profile" | awk '/^total:/ { gsub(/%/, "", $3); print $3 }')"
    echo "Total Go coverage: ${total}% (threshold: {{threshold}}%)"
    awk -v got="$total" -v want="{{threshold}}" 'BEGIN { exit (got + 0 >= want + 0) ? 0 : 1 }'

# Run Go fuzz target(s) for bounded smoke testing.
fuzz time="10s":
    go test -run=^$ -fuzz=FuzzIndexRefused -fuzztime={{time}} ./internal/api

# Run mutation testing when a Go mutator is installed.
mutate:
    #!/usr/bin/env bash
    set -euo pipefail
    if command -v go-mutesting >/dev/null 2>&1; then
        go-mutesting ./internal/api/...
    else
        echo "go-mutesting not installed; install with: go install github.com/avito-tech/go-mutesting/cmd/go-mutesting@latest" >&2
        exit 1
    fi

# The whole gate, read-only. `just done` and CI run it; a commit runs it only when check-fast falls back.
check-ci:
    just lint-ci
    just build
    just test
    just _self-check

# Optional fast local check: runs only the checks the staged paths call for,
# side by side, taking seconds where the whole gate takes a minute. It reads the
# files on disk, so it refuses to run when a staged path is not on disk as
# staged. scripts/check-fast.sh says which paths call for which checks, and why.
#
# It is not the gate, and passing it does not finish anything: `just done` runs
# check-ci over a clean tree and must pass before work is called done, and CI
# runs check-ci on every push to main and every pull request against it.

# Fast local checks for staged files (`--plan` prints the choice). Not the gate — run `just done`.
check-fast *args:
    @sh scripts/check-fast.sh {{args}}

# Assert node_modules matches the manifests, in both npm packages.
#
# CI installs with `npm ci`, so it lints and tests against the lockfile. Locally
# the gate uses whatever is already in node_modules, which silently answers a
# different question: a stale eslint plugin let three genuinely-live suppressions
# be deleted as dead (caba056, fixed in 5226587) because the older version simply
# did not report them. A local green that CI cannot reproduce is worse than a red.
[private]
_deps-match:
    #!/usr/bin/env bash
    set -euo pipefail
    if [ ! -d node_modules ]; then
        echo "node_modules is missing — this is a fresh clone."
        echo "Run: just setup   (mise install alone provisions the toolchain, not the packages)"
        exit 1
    fi
    # One tree for all three workspaces, so one question: does it match the
    # manifests? CI installs with `npm ci`, which answers that differently from
    # a stale local install.
    if ! out="$(npm ls --depth=0 --workspaces 2>&1)"; then
        echo "node_modules does not match the manifests (run: npm ci):"
        echo "$out" | grep -E 'invalid|missing|npm error' | head -20 || echo "$out" | head -20
        exit 1
    fi

# Commits run only `just check-fast`, the part of the gate the staged paths call
# for, so this is where the whole gate runs locally: check-ci, over a tree with
# nothing uncommitted in it, which makes what it checks the committed state and
# not whatever happened to be on disk mid-task. Work is not finished until it
# passes. Run it as the last thing you do; CI runs the same gate as a backstop.

# Finish a task: assert the tree is clean, then run the whole gate. Required before work is done.
done:
    #!/usr/bin/env bash
    set -euo pipefail
    dirty="$(git status --porcelain)"
    if [ -n "$dirty" ]; then
        echo "working tree is dirty — commit or discard before finishing:"
        echo "$dirty"
        exit 1
    fi
    just check-ci
    echo
    echo "✓ tree clean, gate green — $(git log -1 --format='%h %s')"

# ── helpers ─────────────────────────────────────────────────────────

# Build the vantage-check CLI and run it over this repository's own docs.
#
# Dogfooding, and the only thing keeping the docs' links and anchors honest: the
# checker we hand to other people's agents has to pass the tree it ships from.
# It runs the compiled binary rather than the TypeScript sources, so anything
# that type-checks but cannot be bundled — or cannot run with no Node and no
# node_modules in the picture — fails here instead of at release.
#
# The documents themselves are checked by _check-docs, which the pre-commit
# hook's `just check-fast` also runs whenever a document changes.
[private]
_self-check: cli
    #!/usr/bin/env bash
    set -euo pipefail
    bin=./packages/vantage-check/dist/vantage-check
    paths=({{doc_paths}} CHANGELOG.md)
    cfg=$(mktemp) one=$(mktemp) many=$(mktemp) stamped=$(mktemp)
    trap 'rm -f "$cfg" "$one" "$many" "$stamped"' EXIT
    # `just cli` is not the release workflow, so it stamps no release and the
    # binary must say it is a development build. It printed the manifest's
    # placeholder, 0.1.0, until checker-version-skew.md §4.2 — and the unit
    # tests cannot see this, because only bun's --define puts the stamp there.
    version=$("$bin" version)
    echo "$version"
    case "$version" in
        "vantage-check development build"*) ;;
        *) echo "a just cli build must call itself a development build, not a release"; exit 1 ;;
    esac
    guide=$("$bin" style-guide)
    test -n "$guide" || { echo "style-guide printed nothing"; exit 1; }
    case "${guide%%$'\n'*}" in
        *"development build"*) ;;
        *) echo "style-guide's first line must say it is a development build"; exit 1 ;;
    esac
    # And what a release stamps, built the way publish.yml builds it but with a
    # version standing in for the tag. Only this sees the stamp travel through
    # bun's --define into a compiled binary; publish.yml's smoke test sees it
    # too, but after the tag is pushed, and a tag is never moved.
    ( cd packages/vantage-check && bun ./scripts/build.ts --manifest-version 9.9.9 --outfile "$stamped" ) > /dev/null
    test "$("$stamped" version)" = "vantage-check 9.9.9" \
        || { echo "a release build must print its release: got '$("$stamped" version)'"; exit 1; }
    guide=$("$stamped" style-guide)
    test "${guide%%$'\n'*}" = "Vantage 9.9.9's conventions: for readers on 9.9.9 or later." \
        || { echo "a release build's style-guide must open by naming its release"; exit 1; }
    # A reader that stops early, as `index | head` does, closes the pipe, and
    # the binary's next write fails with EPIPE. It must still exit with its own
    # code. `true` reads nothing, so the pipe is closed before the first write,
    # and pipefail makes the binary's status this line's. The unit tests prove
    # the same under Node; this proves it under Bun, which is what ships.
    "$bin" index | true
    just _check-docs
    # And the same run in one thread, byte for byte. A parallel check exists to
    # produce the sequential report sooner, never a different one — and the
    # worker-thread half of it can only be proved here: a worker runs the
    # compiled binary's own entry point, which vitest cannot load because in the
    # source tree it is TypeScript. So the unit tests drive the shard seam
    # in-process, and this drives the threads.
    #
    # With the hygiene family turned up to warnings, because the tree above is
    # clean and two empty finding lists agree no matter how badly the merge is
    # ordered. This config turns those warnings into a dozen-odd findings spread
    # across several files, which is what makes the diff an assertion about
    # ordering rather than about emptiness.
    printf '[check]\nexit-code = 0\n\n[check.rules]\n"markdown/hygiene" = "warning"\n' > "$cfg"
    "$bin" check --config "$cfg" --format json --jobs 1 "${paths[@]}" > "$one"
    "$bin" check --config "$cfg" --format json --jobs 4 "${paths[@]}" > "$many"
    if grep -q '"warnings": 0' "$one"; then
        echo "the parallel-agreement check found nothing to compare — is the hygiene family still reporting?"
        exit 1
    fi
    diff -u "$one" "$many" || { echo "a 4-thread check disagreed with a 1-thread check"; exit 1; }

# Run the CLI that `just cli` built over the documents the gate covers.
#
# CHANGELOG.md is here because publish.yml lifts a section out of it and posts it
# as the GitHub release body, and a tag is never moved: a dead link in a release
# that has shipped cannot be fixed, only apologized for.
#
# It runs on its own with ref/unlinked-file off. That rule asks for a link
# wherever prose names a file that exists beside the document, and beside
# CHANGELOG.md is the repository root. So "reads per-project settings from
# `.vantage.toml`", which names the reader's file, became a demand to link this
# repository's own the day that file was added. The link would be wrong where it
# lands, too: changelog-section.sh --link-base pins each section's links to its
# own tag, and v0.7.0's tree has no .vantage.toml. Every link rule still runs.
[private]
_check-docs:
    #!/usr/bin/env bash
    set -euo pipefail
    bin=./packages/vantage-check/dist/vantage-check
    changelog=$(mktemp)
    trap 'rm -f "$changelog"' EXIT
    "$bin" check {{doc_paths}}
    printf '[check.rules]\n"ref/unlinked-file" = "off"\n' > "$changelog"
    "$bin" check --config "$changelog" CHANGELOG.md

# Refresh web/dist — the local, ignored frontend export — from frontend/ sources.
#
# web/dist is ignored (see .gitignore), so this writes only untracked files and
# there is nothing to commit afterwards. //go:embed accepts an empty directory,
# so a binary built without running this serves the "Frontend bundle not found."
# placeholder — which is what a fresh clone gets until you run it.
#
# `go install …@latest` has no npm and cannot run this, so it relies on the
# bundle being present in the tag's tree; `just release` is what puts it there.
#
# Without npm this warns and leaves whatever is already in web/dist alone, so a
# checkout with only a Go toolchain still builds.

# Rebuild web/dist (the local, ignored frontend export) from frontend/ sources.
web-sync:
    #!/usr/bin/env bash
    set -euo pipefail
    if ! command -v npm >/dev/null 2>&1; then
        echo "warning: npm not found — embedding the committed web/dist export (may be stale)"
        exit 0
    fi
    npm run build --workspace frontend
    rm -rf web/dist
    mkdir -p web/dist
    cp -R frontend/dist/. web/dist/
    touch web/dist/.gitkeep

# Cut a release: build the frontend into a commit that exists only on the tag,
# then push the tag. publish.yml does everything else.
#
# web/dist is not tracked on main, so nothing derived can drift out of step with
# its sources. But `go install …@latest` builds from whatever git holds at the
# tag, with no npm in the picture, so the tag itself has to carry the bundle. It
# gets its own commit, reachable only from the tag: main stays clean, and the tag
# is created once, already correct.
#
# The tag is NEVER moved afterwards, and that is why CI cannot do this job. Go's
# checksum database records a tag's tree hash the first time anyone fetches it;
# re-pointing the tag makes every later fetch fail with a mismatch. A workflow
# triggered *by* the tag push is already too late to add anything to it.
#
# Architecture and invariants: docs/reference/pypi-distribution.md

# Request a release of the newest dated CHANGELOG.md section at exact HEAD.
release *args:
    #!/usr/bin/env bash
    set -euo pipefail
    if [ -n {{ quote(args) }} ]; then
        if v="$(sh scripts/release-version.sh 2>/dev/null)"; then
            echo "✗ 'just release' takes no version; it releases $v from CHANGELOG.md — run 'just release' with no argument." >&2
        else
            echo "✗ 'just release' takes no version; it reads it from CHANGELOG.md's newest dated section — run 'just release' with no argument." >&2
        fi
        exit 2
    fi
    if ! v="$(sh scripts/release-version.sh)"; then
        echo "  No release request was sent." >&2
        exit 1
    fi
    echo "Releasing v$v, CHANGELOG.md's newest dated section."
    if [ -n "$(git status --porcelain)" ]; then
        echo "✗ the working tree is dirty — commit or stash first. No release request was sent." >&2
        git status --short >&2
        exit 1
    fi
    sha="$(git rev-parse HEAD)"
    if ! git fetch --quiet --prune origin main; then
        echo "✗ could not refresh origin/main — restore connectivity and retry. No release request was sent." >&2
        exit 1
    fi
    if ! git merge-base --is-ancestor "$sha" FETCH_HEAD; then
        echo "✗ HEAD ($sha) is not contained in origin/main — push/merge this exact commit first." >&2
        echo "  No release request was sent and no newer main commit will be substituted." >&2
        exit 1
    fi
    if ! refs="$(git ls-remote origin "refs/tags/v$v" "refs/tags/v$v^{}")"; then
        echo "✗ could not ask origin whether v$v is already tagged — restore connectivity and retry. No release request was sent." >&2
        exit 1
    fi
    if [ -n "$refs" ]; then
        tagged="$(printf '%s\n' "$refs" | awk -v peeled="refs/tags/v$v^{}" '$2 == peeled { print $1 }')"
        [ -n "$tagged" ] || tagged="$(printf '%s\n' "$refs" | awk 'NR == 1 { print $1 }')"
        if ! git fetch --quiet --no-tags origin "refs/tags/v$v"; then
            echo "✗ could not fetch refs/tags/v$v from origin — restore connectivity and retry. No release request was sent." >&2
            exit 1
        fi
        tag_parent="$(git rev-parse "FETCH_HEAD^" 2>/dev/null || true)"
        if [ "$tag_parent" = "$sha" ]; then
            echo "v$v is already tagged for HEAD ($sha); requesting it again, which only a tag-only release can resume (docs/reference/release-process.md#resuming-a-tag-only-release)."
        elif [ "$(sh scripts/release-version.sh --unreleased)" = content ]; then
            echo "✗ v$v, CHANGELOG.md's newest dated section, is already tagged at $tagged, and [Unreleased] holds the changes since — rename '## [Unreleased]' to '## [X.Y.Z] - $(date -u +%Y-%m-%d)' for the next version, commit, and run 'just release' again. No release request was sent." >&2
            exit 1
        else
            echo "✗ v$v, CHANGELOG.md's newest dated section, is already tagged at $tagged, and nothing is under [Unreleased] — there is nothing new to release. No release request was sent." >&2
            exit 1
        fi
    fi
    if ! sh scripts/changelog-section.sh "$v" >/dev/null; then
        echo "✗ CHANGELOG.md has no usable section for $v — write and commit it, then retry. No release request was sent." >&2
        exit 1
    fi
    repo="$(sh scripts/github-repo-of.sh)"
    if ! gh workflow run release-request.yml ${repo:+--repo "$repo"} --ref main -f "version=$v" -f "sha=$sha"; then
        echo "✗ could not submit the release request — check gh authentication and Actions permissions, then retry. No tag was created by this command." >&2
        exit 1
    fi
    echo "release request submitted for v$v at $sha; inspect the release-request Actions run, then release.yml and publish.yml."

# Build vantage-md and check what a consumer of the result gets: its types
# under every TypeScript version we support, and stylesheets whose every
# relative `@import` is in the package.
#
# Everything in this repo imports vantage-md's SOURCE, so nothing else would
# notice if the emitted declarations were wrong, or if `vantage-md/styles`
# imported files the build never copied — and `dist/` is what npm consumers
# get. Building here is the point, not overhead: the checks are meaningless
# against a stale dist.
[private]
_published-package:
    #!/usr/bin/env bash
    set -euo pipefail
    npm run build --workspace vantage-md >/dev/null
    npm run typecheck:published --workspace vantage-md
    node packages/vantage-md/scripts/check-published-css.mjs
    node packages/vantage-md/scripts/check-published-entry.mjs

# Point git at the tracked hooks dir. Idempotent.
[private]
_hooks:
    #!/usr/bin/env bash
    set -euo pipefail
    chmod +x scripts/hooks/commit-msg scripts/hooks/pre-push
    # Both message hooks exec this, so a non-executable copy breaks every commit.
    chmod +x scripts/check-commit-messages.sh scripts/test-commit-messages.sh
    git config core.hooksPath scripts/hooks
    echo "Hooks active via core.hooksPath=scripts/hooks"

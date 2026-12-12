#!/usr/bin/env bash
set -euo pipefail

# Never leave TMPDIR inside /workspace: intentionally rootless vantage-check
# tests would inherit this repository's .vantage.toml, and overlay/disk paths
# slow down Go's temp-dir stress tests compared to /tmp.
case "${TMPDIR:-}" in
    /workspace/*|/workspace) unset TMPDIR ;;
esac

# Worktrees do not carry untracked node_modules. Reuse the root workspace
# install when package-lock.json matches; otherwise install cleanly.
if [ ! -e node_modules ]; then
    if [ -d /workspace/node_modules ] && [ -f /workspace/package-lock.json ] && cmp -s package-lock.json /workspace/package-lock.json; then
        ln -s /workspace/node_modules node_modules
    else
        npm ci
    fi
fi

exec just check-ci

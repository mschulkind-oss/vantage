#!/bin/sh
# Tests that .github/workflows/publish.yml's two tag-refusal messages tell the
# maintainer to delete the tag and cut the next patch version with `just release`,
# never to re-cut the same version (defect 13).

set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
workflow=${1:-"$here/../.github/workflows/publish.yml"}

if [ ! -f "$workflow" ]; then
    echo "FAIL: workflow not found: $workflow" >&2
    exit 1
fi

pass=0
fail=0

ok() {
    pass=$((pass + 1))
}

bad() {
    fail=$((fail + 1))
    echo "FAIL: $1" >&2
}

# Global check: the old wording must never return anywhere in publish.yml.
if grep -q 're-cut' "$workflow"; then
    bad "publish.yml still mentions 're-cut'"
else
    ok
fi

if grep -Eq 'just release \$\{(version|GITHUB_REF_NAME#v)\}' "$workflow"; then
    bad "publish.yml still tells the maintainer to run 'just release' with the refused tag's version"
else
    ok
fi

check_refusal() {
    _label=$1
    _marker=$2
    _block=$(awk -v m="$_marker" '
        index($0, m) { in_block = 1 }
        in_block { print }
        in_block && /exit 1/ { exit }
    ' "$workflow")

    if [ -z "$_block" ]; then
        bad "$_label: refusal block not found"
        return
    fi

    for _needle in "Delete this tag" "next patch version" "just release"; do
        if printf '%s\n' "$_block" | grep -qF "$_needle"; then
            ok
        else
            bad "$_label: missing '$_needle'"
        fi
    done
}

check_refusal "missing CHANGELOG.md section" "has no usable CHANGELOG.md section"
check_refusal "missing web/dist" "has no web/dist"

if [ "$fail" -ne 0 ]; then
    echo "$fail check(s) failed, $pass passed" >&2
    exit 1
fi

echo "ok ($pass checks passed)"

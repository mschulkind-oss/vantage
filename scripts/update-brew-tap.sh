#!/usr/bin/env bash
# Generate the Homebrew formula for a released vantage version and write it into
# a checkout of the Homebrew tap.
#
# Usage: update-brew-tap.sh <version> <tap-dir>
#   <version>  release version without the leading "v" (e.g. 0.4.0)
#   <tap-dir>  path to a checkout of mschulkind-oss/homebrew-tap
#
# The four release archives must already be attached to the GitHub release for
# tag v<version>; this script downloads them to compute their sha256 sums.
#
# Each archive carries BOTH binaries — the `vantage` server and the
# `vantage-check` CLI — so one formula, one url and one sha install both. That is
# polyclav's shape, and it is why there is no second `resource` block here.
#
# Architecture and invariants: docs/reference/pypi-distribution.md
set -euo pipefail

VERSION="${1:?usage: update-brew-tap.sh <version> <tap-dir>}"
TAP_DIR="${2:?usage: update-brew-tap.sh <version> <tap-dir>}"
TAG="v${VERSION}"
REPO="mschulkind-oss/vantage"
BASE="https://github.com/${REPO}/releases/download/${TAG}"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

declare -A SHA
for triple in linux_amd64 linux_arm64 darwin_amd64 darwin_arm64; do
  name="vantage_${VERSION}_${triple}.tar.gz"
  f="${tmp}/${name}"
  # Release asset replication can lag a few seconds behind publish; retry.
  downloaded=false
  for _ in 1 2 3 4 5 6; do
    if curl -fsSL -o "$f" "${BASE}/${name}"; then
      downloaded=true
      break
    fi
    echo "asset ${name} not ready, retrying in 15s..." >&2
    sleep 15
  done
  if [ "$downloaded" != true ]; then
    echo "failed to download ${name} after retries" >&2
    exit 1
  fi
  SHA[$triple]="$(sha256sum "$f" | cut -d' ' -f1)"
done

mkdir -p "${TAP_DIR}/Formula"
cat > "${TAP_DIR}/Formula/vantage.rb" <<RUBY
class Vantage < Formula
  desc "Beautiful local Markdown viewer with live reload and Git awareness"
  # Installs two binaries: the `vantage` server and the `vantage-check` CLI.
  homepage "https://github.com/mschulkind-oss/vantage"
  version "${VERSION}"
  license "Apache-2.0"

  on_macos do
    on_arm do
      url "${BASE}/vantage_${VERSION}_darwin_arm64.tar.gz"
      sha256 "${SHA[darwin_arm64]}"
    end
    on_intel do
      url "${BASE}/vantage_${VERSION}_darwin_amd64.tar.gz"
      sha256 "${SHA[darwin_amd64]}"
    end
  end

  on_linux do
    on_arm do
      url "${BASE}/vantage_${VERSION}_linux_arm64.tar.gz"
      sha256 "${SHA[linux_arm64]}"
    end
    on_intel do
      url "${BASE}/vantage_${VERSION}_linux_amd64.tar.gz"
      sha256 "${SHA[linux_amd64]}"
    end
  end

  def install
    bin.install "vantage"
    bin.install "vantage-check"
  end

  test do
    assert_match "vantage-md, version", shell_output("#{bin}/vantage --version")
    assert_match "vantage-check ${VERSION}", shell_output("#{bin}/vantage-check --version")
  end
end
RUBY

echo "Wrote ${TAP_DIR}/Formula/vantage.rb (version ${VERSION})"

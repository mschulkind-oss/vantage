#!/usr/bin/env python3
"""Wrap an already-compiled binary in a platform-specific Python wheel.

`uvx <dist>` is a first-choice channel because Python-first machines and agent
sandboxes are common, and uvx fetches and caches a wheel for exactly this
platform. The wheel carries no Python code that matters: the binary is installed
as the console script itself, so uvx execs a real executable with no interpreter
in the path.

**It does not care what produced the binary.** `publish.yml` uses it for both
the bun-compiled `vantage-check` and the Go `vantage` server, and hands over the
same binary it already attached to the GitHub release, so the wheel and the
archive are the same bytes. That property is the reason this exists rather than
a tool that compiles for itself.

Architecture and invariants: docs/reference/pypi-distribution.md (§6.1).

Deliberately zero-dependency — no setuptools, no hatchling, no build backend.
A wheel is a zip with three metadata files, and adding a Python build toolchain
to this repo to produce one would cost more than writing the zip out.

Usage:
    python3 scripts/build-wheel.py \\
        --binary dist/vantage-check \\
        --distribution vantage-check \\
        --summary "..." \\
        --readme packages/vantage-check/README.md \\
        --platform-tag manylinux_2_28_x86_64 \\
        --version 0.1.0 \\
        --out-dir wheels

An --alias adds a second installed command for the same binary, which is how
`uvx vantage-md` keeps working while `vantage` stays the real command. It is a
console-script entry point rather than a copied binary or a hand-written shell
shim: the installer generates the launcher with the right shebang for the
environment it is installing into, and a `$0`-relative shell shim would break the
moment a caller passes a bare argv[0].
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import re
import stat
import struct
import zipfile
from pathlib import Path

HOMEPAGE = "https://github.com/mschulkind-oss/vantage"
LICENSE = "Apache-2.0"

MH_MAGIC = 0xFEEDFACE
MH_MAGIC_64 = 0xFEEDFACF
LC_BUILD_VERSION = 0x32
PLATFORM_MACOS = 1


def read_macho_minos(binary: Path) -> tuple[int, int, int]:
    """Read the macOS LC_BUILD_VERSION minos (major, minor, patch) from a Mach-O binary."""
    with binary.open("rb") as f:
        header = f.read(32)
        if len(header) < 28:
            raise ValueError(f"{binary}: file too small to be a Mach-O binary")
        (magic,) = struct.unpack("<I", header[:4])
        if magic == MH_MAGIC_64:
            if len(header) < 32:
                raise ValueError(f"{binary}: truncated 64-bit Mach-O header")
            _, _, _, _, ncmds, sizeofcmds, _ = struct.unpack("<IiiIIII", header[:28])
            cmds_offset = 32
        elif magic == MH_MAGIC:
            _, _, _, _, ncmds, sizeofcmds, _ = struct.unpack("<IiiIIII", header[:28])
            cmds_offset = 28
        else:
            raise ValueError(f"{binary}: not a Mach-O binary (magic 0x{magic:08x})")
        f.seek(cmds_offset)
        cmds = f.read(sizeofcmds)

    if len(cmds) < sizeofcmds:
        raise ValueError(f"{binary}: truncated Mach-O load commands")

    offset = 0
    for _ in range(ncmds):
        if offset + 8 > len(cmds):
            raise ValueError(f"{binary}: truncated Mach-O load command header")
        cmd, cmdsize = struct.unpack("<II", cmds[offset : offset + 8])
        if cmdsize < 8 or offset + cmdsize > len(cmds):
            raise ValueError(f"{binary}: invalid Mach-O load command size {cmdsize}")
        if cmd == LC_BUILD_VERSION:
            if cmdsize < 24:
                raise ValueError(f"{binary}: truncated LC_BUILD_VERSION command")
            platform, minos, _, _ = struct.unpack(
                "<IIII", cmds[offset + 8 : offset + 24]
            )
            if platform == PLATFORM_MACOS:
                major = (minos >> 16) & 0xFFFF
                minor = (minos >> 8) & 0xFF
                patch = minos & 0xFF
                return (major, minor, patch)
        offset += cmdsize

    raise ValueError(f"{binary}: no macOS LC_BUILD_VERSION load command found")


def semver_to_pep440(raw_version: str) -> str:
    """Translate a semver version (X.Y.Z or X.Y.Z-pre) to PEP 440."""
    if "-" not in raw_version:
        return raw_version
    base, pre = raw_version.split("-", 1)
    if re.fullmatch(r"\d+", pre):
        return f"{base}a{pre}"
    match = re.fullmatch(r"([A-Za-z]+)(?:[.\-]?(\d+))?", pre)
    if match:
        ident, num = match.group(1).lower(), match.group(2) or "0"
        if ident in ("a", "alpha"):
            return f"{base}a{num}"
        if ident in ("b", "beta"):
            return f"{base}b{num}"
        if ident in ("c", "rc", "pre", "preview"):
            return f"{base}rc{num}"
        if ident == "dev":
            return f"{base}.dev{num}"
        if ident == "post":
            return f"{base}.post{num}"
        return f"{base}.dev{num}"
    digits = re.search(r"(\d+)$", pre)
    num = digits.group(1) if digits else "0"
    return f"{base}.dev{num}"


def record_line(archive_path: str, data: bytes) -> str:
    digest = base64.urlsafe_b64encode(hashlib.sha256(data).digest())
    return f"{archive_path},sha256={digest.decode().rstrip('=')},{len(data)}"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--binary", required=True, type=Path)
    parser.add_argument(
        "--platform-tag",
        required=True,
        help="wheel platform tag, e.g. manylinux_2_17_x86_64 or macosx_12_0_arm64",
    )
    parser.add_argument("--version", required=True)
    parser.add_argument("--out-dir", default=Path("dist"), type=Path)
    parser.add_argument(
        "--distribution",
        required=True,
        help="PyPI distribution name, e.g. vantage-check",
    )
    parser.add_argument(
        "--script",
        help="installed command name (default: the distribution name)",
    )
    parser.add_argument(
        "--alias",
        action="append",
        default=[],
        metavar="NAME",
        help="extra command name that execs --script (repeatable)",
    )
    parser.add_argument("--summary", required=True, help="one-line description")
    parser.add_argument(
        "--readme",
        required=True,
        type=Path,
        help="markdown file to use as the PyPI long description",
    )
    parser.add_argument(
        "--requires-python",
        default=">=3.8",
        help="Requires-Python metadata (default: %(default)s)",
    )
    args = parser.parse_args()

    binary = args.binary.resolve()
    if not binary.is_file():
        parser.error(f"no binary at {binary}")
    if not args.readme.is_file():
        parser.error(f"no readme at {args.readme}")

    distribution: str = args.distribution
    # PEP 503 normalization, which is also the name used inside the archive.
    package = distribution.replace("-", "_")
    description = args.readme.read_text()
    raw_version: str = args.version
    version: str = semver_to_pep440(raw_version)
    tag = f"py3-none-{args.platform_tag}"
    dist_info = f"{package}-{version}.dist-info"
    data_scripts = f"{package}-{version}.data/scripts"
    # The script name has to be the name the installed executable is invoked by:
    # there is no console-script shim in this wheel, the binary *is* the script,
    # so `uvx vantage-check` resolves `vantage-check` directly. The server's
    # wheel is `vantage-md` carrying a `vantage` script, which is why this is a
    # flag rather than the distribution name (docs/reference/pypi-distribution.md
    # §6.2).
    script_name = args.script or distribution

    # Windows is not a target (docs/reference/pypi-distribution.md §6.3). It used
    # to be, and it carried the whole reason this check exists: bun suffixes
    # only its Windows output with .exe, so a tag and a binary that disagreed
    # produced a wheel that installed cleanly and failed on first run. Rather
    # than keep that branch alive with nothing exercising it, refuse the tag.
    if "win" in args.platform_tag:
        parser.error(
            f"--platform-tag {args.platform_tag}: Windows is not a supported "
            "target. Re-adding one means restoring the .exe script naming here "
            "and in the release workflow."
        )

    if args.platform_tag.startswith("macosx_"):
        match = re.fullmatch(r"macosx_(\d+)_(\d+)_.+", args.platform_tag)
        if not match:
            parser.error(
                f"--platform-tag {args.platform_tag}: invalid macOS platform tag"
            )
        tag_version = (int(match.group(1)), int(match.group(2)), 0)
        try:
            minos = read_macho_minos(binary)
        except ValueError as exc:
            parser.error(str(exc))
        if tag_version < minos:
            minos_str = (
                f"{minos[0]}.{minos[1]}"
                if minos[2] == 0
                else f"{minos[0]}.{minos[1]}.{minos[2]}"
            )
            parser.error(
                f"--platform-tag {args.platform_tag} declares macOS "
                f"{match.group(1)}.{match.group(2)}, which is lower than the "
                f"binary's LC_BUILD_VERSION minimum ({minos_str})"
            )

    args.out_dir.mkdir(parents=True, exist_ok=True)
    wheel_path = args.out_dir / f"{package}-{version}-{tag}.whl"

    # An alias is a console script the *installer* generates, pointing at the
    # launcher module below. Writing a shell shim here instead would mean
    # guessing a shebang and locating the binary from $0 — which is the command
    # name, not a path, whenever the caller does not pass a full one.
    alias_files: list[tuple[str, bytes, bool]] = []
    if args.alias:
        alias_files.append(
            (
                f"{package}/_alias.py",
                (
                    f'"""Exec the {script_name} binary installed beside this '
                    'package."""\n\n'
                    "import os\n"
                    "import sys\n"
                    "import sysconfig\n\n\n"
                    "def main() -> None:\n"
                    f'    name = "{script_name}"\n'
                    "    # The scripts dir of the environment this launcher was\n"
                    "    # installed into; under a venv or a uv/pipx tool install\n"
                    "    # that is where the real binary landed too.\n"
                    '    target = os.path.join(sysconfig.get_path("scripts"), name)\n'
                    "    if not os.path.exists(target):\n"
                    "        here = os.path.dirname(os.path.realpath(sys.argv[0]))\n"
                    "        target = os.path.join(here, name)\n"
                    "    os.execv(target, [target, *sys.argv[1:]])\n"
                ).encode(),
                False,
            )
        )
        entry_points = "[console_scripts]\n" + "".join(
            f"{alias} = {package}._alias:main\n" for alias in args.alias
        )
        alias_files.append(
            (f"{dist_info}/entry_points.txt", entry_points.encode(), False)
        )

    files: list[tuple[str, bytes, bool]] = [
        (
            f"{package}/__init__.py",
            (
                f'"""{distribution} — see the ``{script_name}`` executable '
                'installed alongside this package."""\n'
                f'__version__ = "{version}"\n'
            ).encode(),
            False,
        ),
        (f"{data_scripts}/{script_name}", binary.read_bytes(), True),
        (
            f"{dist_info}/METADATA",
            (
                "Metadata-Version: 2.1\n"
                f"Name: {distribution}\n"
                f"Version: {version}\n"
                f"Summary: {args.summary}\n"
                f"License: {LICENSE}\n"
                f"Project-URL: Homepage, {HOMEPAGE}\n"
                # PyPI renders Project-URLs in the sidebar, and a wheel has no
                # release-notes field of its own — this link is the only signpost
                # an installer from PyPI gets. It points at the GitHub release
                # for the version in this wheel, not at CHANGELOG.md on the
                # default branch: publish.yml puts that version's changelog
                # section in that release's body, so the link lands on the prose
                # for the bytes they installed rather than at the top of a file
                # that has already moved on. Wheels are only ever built from a
                # tag, which is what makes the URL resolvable.
                f"Project-URL: Changelog, {HOMEPAGE}/releases/tag/v{raw_version}\n"
                f"Requires-Python: {args.requires_python}\n"
                "Description-Content-Type: text/markdown\n"
                "\n" + description
            ).encode(),
            False,
        ),
        (
            f"{dist_info}/WHEEL",
            (
                "Wheel-Version: 1.0\n"
                "Generator: vantage build-wheel.py\n"
                # The wheel is platform-specific, so its root belongs in
                # platlib rather than purelib.
                "Root-Is-Purelib: false\n"
                f"Tag: {tag}\n"
            ).encode(),
            False,
        ),
    ]

    files.extend(alias_files)

    records = [record_line(name, data) for name, data, _ in files]
    records.append(f"{dist_info}/RECORD,,")

    with zipfile.ZipFile(wheel_path, "w", zipfile.ZIP_DEFLATED) as wheel:
        for name, data, executable in files:
            info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            mode = 0o755 if executable else 0o644
            info.external_attr = (stat.S_IFREG | mode) << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            wheel.writestr(info, data)
        record_info = zipfile.ZipInfo(
            f"{dist_info}/RECORD", date_time=(1980, 1, 1, 0, 0, 0)
        )
        record_info.external_attr = (stat.S_IFREG | 0o644) << 16
        record_info.compress_type = zipfile.ZIP_DEFLATED
        wheel.writestr(record_info, "\n".join(records) + "\n")

    size_mb = wheel_path.stat().st_size / 1024 / 1024
    commands = ", ".join([script_name, *args.alias])
    print(f"wheel: {wheel_path} ({size_mb:.0f} MB) — installs: {commands}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

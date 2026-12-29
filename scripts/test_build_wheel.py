#!/usr/bin/env python3
"""Tests for scripts/build-wheel.py."""

from __future__ import annotations

import struct
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
BUILD_WHEEL = REPO_ROOT / "scripts" / "build-wheel.py"


def make_macho_binary(
    path: Path,
    *,
    minos: tuple[int, int, int] = (12, 0, 0),
    include_build_version: bool = True,
    preceding_nop_cmds: int = 1,
) -> Path:
    """Write a minimal 64-bit Mach-O fixture binary with LC_BUILD_VERSION."""
    cmds = bytearray()
    ncmds = 0

    # Include a harmless LC_UUID (0x1B) load command before LC_BUILD_VERSION
    # so the parser has to walk past other load commands rather than assuming
    # LC_BUILD_VERSION is always first.
    for _ in range(preceding_nop_cmds):
        cmds.extend(struct.pack("<II", 0x1B, 24))
        cmds.extend(b"\x00" * 16)
        ncmds += 1

    if include_build_version:
        major, minor, patch = minos
        encoded_minos = ((major & 0xFFFF) << 16) | ((minor & 0xFF) << 8) | (patch & 0xFF)
        # LC_BUILD_VERSION = 0x32, cmdsize = 24, platform = 1 (PLATFORM_MACOS)
        cmds.extend(struct.pack("<IIIIII", 0x32, 24, 1, encoded_minos, encoded_minos, 0))
        ncmds += 1

    # 64-bit Mach-O header: magic=0xFEEDFACF, cputype=0x0100000C (arm64),
    # cpusubtype=0, filetype=2 (MH_EXECUTE), ncmds, sizeofcmds, flags=0, reserved=0
    header = struct.pack(
        "<IiiIIIII",
        0xFEEDFACF,
        0x0100000C,
        0,
        2,
        ncmds,
        len(cmds),
        0,
        0,
    )
    path.write_bytes(header + cmds)
    return path


class BuildWheelMacOSTagTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmpdir.cleanup)
        self.root = Path(self.tmpdir.name)
        self.readme = self.root / "README.md"
        self.readme.write_text("# Test\n")
        self.out_dir = self.root / "wheels"

    def run_build_wheel(
        self, binary: Path, platform_tag: str, version: str = "0.0.0"
    ) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [
                sys.executable,
                str(BUILD_WHEEL),
                "--binary",
                str(binary),
                "--distribution",
                "vantage-md",
                "--script",
                "vantage",
                "--summary",
                "Test wheel",
                "--readme",
                str(self.readme),
                "--platform-tag",
                platform_tag,
                "--version",
                version,
                "--out-dir",
                str(self.out_dir),
            ],
            capture_output=True,
            text=True,
        )

    def test_refuses_tag_lower_than_lc_build_version(self) -> None:
        binary = make_macho_binary(self.root / "vantage-12", minos=(12, 0, 0))
        res = self.run_build_wheel(binary, "macosx_11_0_arm64")
        self.assertNotEqual(res.returncode, 0)
        self.assertIn("12.0", res.stderr)
        self.assertFalse(list(self.out_dir.glob("*.whl")))

    def test_refuses_tag_lower_than_patch_lc_build_version(self) -> None:
        binary = make_macho_binary(self.root / "vantage-12-1", minos=(12, 1, 0))
        res = self.run_build_wheel(binary, "macosx_12_0_arm64")
        self.assertNotEqual(res.returncode, 0)
        self.assertIn("12.1", res.stderr)
        self.assertFalse(list(self.out_dir.glob("*.whl")))

    def test_accepts_tag_equal_to_lc_build_version(self) -> None:
        binary = make_macho_binary(self.root / "vantage-12", minos=(12, 0, 0))
        res = self.run_build_wheel(binary, "macosx_12_0_arm64")
        self.assertEqual(res.returncode, 0, msg=res.stderr)
        wheels = list(self.out_dir.glob("*.whl"))
        self.assertEqual(len(wheels), 1)
        self.assertIn("macosx_12_0_arm64", wheels[0].name)

    def test_accepts_tag_higher_than_lc_build_version(self) -> None:
        binary = make_macho_binary(self.root / "vantage-12", minos=(12, 0, 0))
        res = self.run_build_wheel(binary, "macosx_13_0_arm64")
        self.assertEqual(res.returncode, 0, msg=res.stderr)
        wheels = list(self.out_dir.glob("*.whl"))
        self.assertEqual(len(wheels), 1)
        self.assertIn("macosx_13_0_arm64", wheels[0].name)

    def test_refuses_non_macho_binary_for_macos_tag(self) -> None:
        binary = self.root / "not-macho"
        binary.write_bytes(b"\x7fELF" + b"\x00" * 64)
        res = self.run_build_wheel(binary, "macosx_12_0_x86_64")
        self.assertNotEqual(res.returncode, 0)
        self.assertFalse(list(self.out_dir.glob("*.whl")))

    def test_refuses_macho_without_lc_build_version_for_macos_tag(self) -> None:
        binary = make_macho_binary(
            self.root / "no-build-ver", include_build_version=False
        )
        res = self.run_build_wheel(binary, "macosx_12_0_arm64")
        self.assertNotEqual(res.returncode, 0)
        self.assertFalse(list(self.out_dir.glob("*.whl")))

    def test_accepts_non_macho_for_linux_tag(self) -> None:
        binary = self.root / "linux-bin"
        binary.write_bytes(b"\x7fELF" + b"\x00" * 64)
        res = self.run_build_wheel(binary, "manylinux_2_17_x86_64")
        self.assertEqual(res.returncode, 0, msg=res.stderr)
        self.assertEqual(len(list(self.out_dir.glob("*.whl"))), 1)

    def test_translates_semver_prerelease_to_pep440_and_keeps_raw_tag_url(self) -> None:
        binary = self.root / "linux-bin"
        binary.write_bytes(b"\x7fELF" + b"\x00" * 64)
        cases = [
            ("0.4.0-rc.1", "0.4.0rc1"),
            ("0.4.0-alpha.2", "0.4.0a2"),
            ("0.4.0-beta.3", "0.4.0b3"),
            ("0.4.0-pre", "0.4.0rc0"),
            ("0.4.0-dev.4", "0.4.0.dev4"),
            ("0.4.0-next.1", "0.4.0.dev1"),
        ]
        for raw_ver, pep_ver in cases:
            with self.subTest(raw_ver=raw_ver):
                out_dir = self.root / f"wheels-{pep_ver}"
                res = subprocess.run(
                    [
                        sys.executable,
                        str(BUILD_WHEEL),
                        "--binary",
                        str(binary),
                        "--distribution",
                        "vantage-md",
                        "--script",
                        "vantage",
                        "--summary",
                        "Test wheel",
                        "--readme",
                        str(self.readme),
                        "--platform-tag",
                        "manylinux_2_17_x86_64",
                        "--version",
                        raw_ver,
                        "--out-dir",
                        str(out_dir),
                    ],
                    capture_output=True,
                    text=True,
                )
                self.assertEqual(res.returncode, 0, msg=res.stderr)
                expected_whl = (
                    out_dir / f"vantage_md-{pep_ver}-py3-none-manylinux_2_17_x86_64.whl"
                )
                self.assertTrue(
                    expected_whl.is_file(),
                    f"expected {expected_whl}, got {list(out_dir.glob('*.whl'))}",
                )
                with zipfile.ZipFile(expected_whl) as zf:
                    metadata = zf.read(
                        f"vantage_md-{pep_ver}.dist-info/METADATA"
                    ).decode()
                    self.assertIn(f"Version: {pep_ver}\n", metadata)
                    self.assertIn(
                        f"Project-URL: Changelog, https://github.com/mschulkind-oss/vantage/releases/tag/v{raw_ver}\n",
                        metadata,
                    )


if __name__ == "__main__":
    unittest.main()

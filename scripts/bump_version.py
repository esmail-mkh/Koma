#!/usr/bin/env python3
"""Single-source-of-truth version manager for Koma.

Reads/writes the root `VERSION` file and synchronizes (or verifies) all static
platform packaging manifests, build configs, workflow hints, and README version
references in one command.

Usage:
    python scripts/bump_version.py 1.2.4          # Set explicit version & bump Android versionCode
    python scripts/bump_version.py --patch        # Bump X.Y.Z -> X.Y.(Z+1) & Android versionCode
    python scripts/bump_version.py --minor        # Bump X.Y.Z -> X.(Y+1).0 & Android versionCode
    python scripts/bump_version.py --major        # Bump X.Y.Z -> (X+1).0.0 & Android versionCode
    python scripts/bump_version.py --sync         # Sync all files to current `VERSION`
    python scripts/bump_version.py --check        # Verify all files match `VERSION` (CI check)
"""

from __future__ import annotations

import argparse
import dataclasses
import pathlib
import re
import sys
from typing import Callable

ROOT = pathlib.Path(__file__).resolve().parent.parent
VERSION_FILE = ROOT / "VERSION"
SEMVER_RE = re.compile(
    r"^(?P<major>0|[1-9]\d*)\.(?P<minor>0|[1-9]\d*)\.(?P<patch>0|[1-9]\d*)"
    r"(?:-(?P<pre>[0-9A-Za-z.-]+))?$"
)


@dataclasses.dataclass(frozen=True)
class SyncTarget:
    rel_path: str
    updater: Callable[[str, str, int | None], str]


def parse_semver(raw: str) -> tuple[int, int, int, str | None]:
    m = SEMVER_RE.match(raw.strip())
    if not m:
        raise ValueError(
            f"Invalid version {raw!r}; expected SemVer like 1.2.3 or 1.2.3-rc.1"
        )
    return (
        int(m.group("major")),
        int(m.group("minor")),
        int(m.group("patch")),
        m.group("pre"),
    )


def msix_version(version: str) -> str:
    major, minor, patch, _ = parse_semver(version)
    return f"{major}.{minor}.{patch}.0"


def read_text_preserve_eol(path: pathlib.Path) -> str:
    with path.open("r", encoding="utf-8", newline="") as f:
        return f.read()


def write_text_preserve_eol(path: pathlib.Path, content: str) -> None:
    with path.open("w", encoding="utf-8", newline="") as f:
        f.write(content)


def replace_required(
    pattern: str,
    replacement: str | Callable[[re.Match[str]], str],
    text: str,
    rel_path: str,
    flags: int = 0,
) -> str:
    new_text, count = re.subn(pattern, replacement, text, flags=flags)
    if count == 0:
        raise RuntimeError(f"Expected version pattern not found in {rel_path}: {pattern}")
    return new_text


def update_build_config(text: str, version: str, _android_code: int | None) -> str:
    return replace_required(
        r'(?m)^(info:\r?\n(?:[ \t]+[^\r\n]*\r?\n)*?[ \t]+version:\s*)"[^"]+"',
        rf'\g<1>"{version}"',
        text,
        "build/config.yml",
    )


def update_android_gradle(text: str, version: str, android_code: int | None) -> str:
    out = text
    if android_code is not None:
        out = replace_required(
            r'(def versionCodeText = System\.getenv\("ANDROID_VERSION_CODE"\) \?: )"[^"]+"',
            rf'\g<1>"{android_code}"',
            out,
            "build/android/app/build.gradle",
        )
    out = replace_required(
        r'(\(!fileVersionName\.isEmpty\(\) \? fileVersionName : )"[^"]+"(\))',
        rf'\g<1>"{version}"\g<2>',
        out,
        "build/android/app/build.gradle",
    )
    return out


def update_darwin_plist(rel_path: str) -> Callable[[str, str, int | None], str]:
    def _update(text: str, version: str, _android_code: int | None) -> str:
        out = replace_required(
            r"(<key>CFBundleVersion</key>\r?\n\s*<string>)[^<]+(</string>)",
            rf"\g<1>{version}\g<2>",
            text,
            rel_path,
        )
        return replace_required(
            r"(<key>CFBundleShortVersionString</key>\r?\n\s*<string>)[^<]+(</string>)",
            rf"\g<1>{version}\g<2>",
            out,
            rel_path,
        )

    return _update


def update_nfpm(text: str, version: str, _android_code: int | None) -> str:
    return replace_required(
        r'(?m)^(version:\s*)"[^"]+"',
        rf'\g<1>"{version}"',
        text,
        "build/linux/nfpm/nfpm.yaml",
    )


def update_windows_info_json(text: str, version: str, _android_code: int | None) -> str:
    out = text
    for key in ("file_version", "product_version", "FileVersion", "ProductVersion"):
        out = replace_required(
            rf'("{key}":\s*)"[^"]+"',
            rf'\g<1>"{version}"',
            out,
            "build/windows/info.json",
        )
    return out


def update_windows_exe_manifest(text: str, version: str, _android_code: int | None) -> str:
    return replace_required(
        r'(<assemblyIdentity\b[^>]*\bversion=")[^"]+(")',
        rf"\g<1>{version}\g<2>",
        text,
        "build/windows/wails.exe.manifest",
    )


def update_msix_manifest(rel_path: str, tag_name: str) -> Callable[[str, str, int | None], str]:
    def _update(text: str, version: str, _android_code: int | None) -> str:
        ver4 = msix_version(version)
        return replace_required(
            rf'(<{tag_name}\b[^>]*\bVersion=")[^"]+(")',
            rf"\g<1>{ver4}\g<2>",
            text,
            rel_path,
            flags=re.DOTALL,
        )

    return _update


def update_nsis(text: str, version: str, _android_code: int | None) -> str:
    return replace_required(
        r'(!define INFO_PRODUCTVERSION\s+)"[^"]+"',
        rf'\g<1>"{version}"',
        text,
        "build/windows/nsis/wails_tools.nsh",
    )


def update_vite_config(text: str, version: str, _android_code: int | None) -> str:
    return replace_required(
        r"(const appVersion = existsSync\(rootVersionPath\)\r?\n\s*\? readFileSync\(rootVersionPath, 'utf-8'\)\.trim\(\) \|\| )'[^']+'(\r?\n\s*: )'[^']+'",
        rf"\g<1>'{version}'\g<2>'{version}'",
        text,
        "frontend/vite.config.ts",
    )


def update_wails_bridge(text: str, version: str, _android_code: int | None) -> str:
    return replace_required(
        r"(version:\s*typeof __APP_VERSION__ !== 'undefined' \? __APP_VERSION__ : )'[^']+'",
        rf"\g<1>'{version}'",
        text,
        "frontend/src/api/wailsBridge.ts",
    )


def update_workflow(text: str, version: str, _android_code: int | None) -> str:
    return replace_required(
        r"(Optional release tag name \(e\.g\. v)[^)]+(\); defaults to v<version> from VERSION)",
        rf"\g<1>{version}\g<2>",
        text,
        ".github/workflows/build.yml",
    )


def update_readme(text: str, version: str, _android_code: int | None) -> str:
    out = replace_required(
        r"(\*\*Koma\*\* \(`v)[^`]+(`, `com\.esmailmkh\.koma`\))",
        rf"\g<1>{version}\g<2>",
        text,
        "README.md",
    )
    out = replace_required(
        r"(\*\*کوما \(Koma\)\*\* \(نسخه `)[^`]+(`، شناسه `com\.esmailmkh\.koma`\))",
        rf"\g<1>{version}\g<2>",
        out,
        "README.md",
    )
    out = replace_required(
        r"(\(e\.g\., `v)[^`]+(`\))",
        rf"\g<1>{version}\g<2>",
        out,
        "README.md",
    )
    out = replace_required(
        r"(\(مثلاً `v)[^`]+(`\))",
        rf"\g<1>{version}\g<2>",
        out,
        "README.md",
    )
    return out


def update_changelog(text: str, version: str, _android_code: int | None) -> str:
    has_section = re.search(
        rf"(?m)^## \[(?:v)?{re.escape(version)}\]",
        text,
    )
    if not has_section:
        return text
    return re.sub(
        r"(?m)^(\[Unreleased\]:\s*https://github\.com/esmail-mkh/Koma/compare/)v[^.\s]+(?:\.[^.\s]+)*\.\.\.HEAD$",
        rf"\g<1>v{version}...HEAD",
        text,
    )


TARGETS: tuple[SyncTarget, ...] = (
    SyncTarget("build/config.yml", update_build_config),
    SyncTarget("build/android/app/build.gradle", update_android_gradle),
    SyncTarget("build/darwin/Info.plist", update_darwin_plist("build/darwin/Info.plist")),
    SyncTarget("build/darwin/Info.dev.plist", update_darwin_plist("build/darwin/Info.dev.plist")),
    SyncTarget("build/linux/nfpm/nfpm.yaml", update_nfpm),
    SyncTarget("build/windows/info.json", update_windows_info_json),
    SyncTarget("build/windows/wails.exe.manifest", update_windows_exe_manifest),
    SyncTarget("build/windows/msix/app_manifest.xml", update_msix_manifest("build/windows/msix/app_manifest.xml", "Identity")),
    SyncTarget("build/windows/msix/template.xml", update_msix_manifest("build/windows/msix/template.xml", "PackageInformation")),
    SyncTarget("build/windows/nsis/wails_tools.nsh", update_nsis),
    SyncTarget("frontend/vite.config.ts", update_vite_config),
    SyncTarget("frontend/src/api/wailsBridge.ts", update_wails_bridge),
    SyncTarget(".github/workflows/build.yml", update_workflow),
    SyncTarget("README.md", update_readme),
    SyncTarget("CHANGELOG.md", update_changelog),
)


def read_current_version() -> str:
    if not VERSION_FILE.is_file():
        raise FileNotFoundError(f"Root version file not found: {VERSION_FILE}")
    raw = VERSION_FILE.read_text(encoding="utf-8").strip()
    parse_semver(raw)
    return raw


def read_current_android_code() -> int:
    gradle_path = ROOT / "build/android/app/build.gradle"
    text = gradle_path.read_text(encoding="utf-8")
    m = re.search(
        r'def versionCodeText = System\.getenv\("ANDROID_VERSION_CODE"\) \?: "(\d+)"',
        text,
    )
    if not m:
        raise RuntimeError("Could not parse fallback ANDROID_VERSION_CODE in build/android/app/build.gradle")
    return int(m.group(1))


def bump_semver(current: str, part: str) -> str:
    major, minor, patch, _ = parse_semver(current)
    if part == "major":
        return f"{major + 1}.0.0"
    if part == "minor":
        return f"{major}.{minor + 1}.0"
    if part == "patch":
        return f"{major}.{minor}.{patch + 1}"
    raise ValueError(f"Unsupported bump part: {part}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Bump or verify Koma version across VERSION and all platform manifests."
    )
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("version", nargs="?", help="Explicit SemVer version (e.g. 1.2.4)")
    mode.add_argument("--patch", action="store_true", help="Bump patch version (X.Y.Z -> X.Y.Z+1)")
    mode.add_argument("--minor", action="store_true", help="Bump minor version (X.Y.Z -> X.Y+1.0)")
    mode.add_argument("--major", action="store_true", help="Bump major version (X.Y.Z -> X+1.0.0)")
    mode.add_argument("--sync", action="store_true", help="Sync all files to current VERSION")
    mode.add_argument("--check", action="store_true", help="Check all files match current VERSION")
    parser.add_argument(
        "--android-code",
        type=int,
        default=None,
        help="Explicit fallback Android versionCode (auto-increments on version bumps when omitted)",
    )

    args = parser.parse_args(argv)
    current_version = read_current_version()

    if args.check:
        out_of_sync: list[str] = []
        for target in TARGETS:
            path = ROOT / target.rel_path
            before = read_text_preserve_eol(path)
            after = target.updater(before, current_version, None)
            if before != after:
                out_of_sync.append(target.rel_path)
        if out_of_sync:
            print(
                f"Version check failed (VERSION={current_version}). Out-of-sync files:",
                file=sys.stderr,
            )
            for rel in out_of_sync:
                print(f"  - {rel}", file=sys.stderr)
            print("Run `python scripts/bump_version.py --sync` to update them.", file=sys.stderr)
            return 1
        print(f"All {len(TARGETS)} version targets match VERSION={current_version}.")
        return 0

    if args.sync:
        target_version = current_version
        next_android_code = args.android_code
    else:
        if args.version:
            parse_semver(args.version)
            target_version = args.version.strip()
        elif args.major:
            target_version = bump_semver(current_version, "major")
        elif args.minor:
            target_version = bump_semver(current_version, "minor")
        else:
            target_version = bump_semver(current_version, "patch")

        if args.android_code is not None:
            next_android_code = args.android_code
        elif target_version != current_version:
            next_android_code = read_current_android_code() + 1
        else:
            next_android_code = None

    changed: list[str] = []
    if current_version != target_version:
        write_text_preserve_eol(VERSION_FILE, f"{target_version}\n")
        changed.append("VERSION")

    for target in TARGETS:
        path = ROOT / target.rel_path
        before = read_text_preserve_eol(path)
        after = target.updater(before, target_version, next_android_code)
        if before != after:
            write_text_preserve_eol(path, after)
            changed.append(target.rel_path)

    if changed:
        print(f"Synchronized version {target_version} across {len(changed)} file(s):")
        for rel in changed:
            print(f"  - {rel}")
    else:
        print(f"Already synchronized at version {target_version}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

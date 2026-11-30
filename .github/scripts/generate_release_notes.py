#!/usr/bin/env python3
"""Generate structured GitHub Release notes for Koma from CHANGELOG.md and git log.

Uses only the Python standard library so CI runners can execute it directly
without extra dependencies.
"""

from __future__ import annotations

import argparse
import dataclasses
import pathlib
import re
import subprocess
import sys
from typing import Optional, Sequence

RELEASE_ASSETS: tuple[tuple[str, str, str], ...] = (
    ("Windows (Portable)", "`Koma.exe`", "Standalone `amd64` executable (requires WebView2 runtime)"),
    ("Windows (Archive)", "`Koma-windows-amd64.zip`", "Compressed `amd64` executable package"),
    ("Linux (Binary)", "`Koma-linux-amd64.tar.gz`", "Standalone `amd64` binary (requires GTK4 & WebKitGTK 6.0)"),
    ("Linux (Debian/Ubuntu)", "`Koma-linux-amd64.deb`", "`.deb` installer package (`amd64`)"),
    ("Linux (Fedora/RHEL)", "`Koma-linux-amd64.rpm`", "`.rpm` installer package (`amd64`)"),
    ("macOS (Universal)", "`Koma-macos-universal.zip`", "Universal `Koma.app` bundle (`arm64` + `amd64`, macOS 12.0+)"),
    ("Android (Universal)", "`Koma.apk`", "Universal APK (`arm64-v8a` + `x86_64`, `minSdk 21` / `targetSdk 36`)"),
    ("Checksums", "`SHA256SUMS.txt`", "SHA-256 checksums for all release artifacts"),
)

COMMIT_GROUPS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("### ✨ Features", ("feat",)),
    ("### 🐛 Bug Fixes", ("fix",)),
    ("### 🌐 Localization & Styling", ("i18n", "style")),
    ("### ⚡ Performance & Refactoring", ("perf", "refactor")),
    ("### 📝 Documentation", ("docs",)),
    ("### 🔧 Build, CI & Maintenance", ("build", "ci", "chore", "test")),
)
OTHER_GROUP_TITLE = "### 📦 Other Changes"

_PREFIX_TO_GROUP: dict[str, str] = {
    prefix: title
    for title, prefixes in COMMIT_GROUPS
    for prefix in prefixes
}

_CONVENTIONAL_RE = re.compile(
    r"^(?P<type>[A-Za-z][A-Za-z0-9_-]*)(?:\((?P<scope>[^)]+)\))?(?P<breaking>!)?:\s*(?P<desc>.+)$"
)
_CHANGELOG_HEADING_RE = re.compile(r"^##\s+\[([^\]]+)\](.*)$")
_LINK_DEF_RE = re.compile(r"^\[[^\]]+\]:\s+\S+")
_SEMVER_RE = re.compile(
    r"^[vV]?(?P<major>\d+)\.(?P<minor>\d+)\.(?P<patch>\d+)"
    r"(?:-(?P<pre>[0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$"
)
_MERGE_SUBJECT_RE = re.compile(
    r"^Merge (?:pull request #\d+|branch |remote-tracking branch |tag )"
)


@dataclasses.dataclass(frozen=True)
class ChangelogSection:
    """Curated release section extracted from CHANGELOG.md."""

    version: str
    date: Optional[str]
    body: str


@dataclasses.dataclass(frozen=True)
class GitCommit:
    """Single git commit summary entry."""

    short_hash: str
    subject: str


def strip_leading_v(tag_or_version: str) -> str:
    """Strip a single leading 'v' or 'V' prefix from a version string."""
    cleaned = tag_or_version.strip()
    if cleaned.startswith(("v", "V")):
        return cleaned[1:]
    return cleaned


def parse_semver_key(
    tag_or_version: str,
) -> Optional[tuple[int, int, int, int, tuple[tuple[int, object], ...]]]:
    """Return a SemVer-2.0.0-compatible sort key, or None if not SemVer."""
    match = _SEMVER_RE.match(tag_or_version.strip())
    if not match:
        return None
    major = int(match.group("major"))
    minor = int(match.group("minor"))
    patch = int(match.group("patch"))
    pre = match.group("pre")
    if pre is None:
        return (major, minor, patch, 1, ())
    tokens: list[tuple[int, object]] = []
    for part in pre.split("."):
        if part.isdigit():
            tokens.append((0, int(part)))
        else:
            tokens.append((1, part))
    return (major, minor, patch, 0, tuple(tokens))


def extract_changelog_section(
    changelog_text: str,
    tag: str,
) -> Optional[ChangelogSection]:
    """Extract the exact matching version section from Keep-a-Changelog text.

    Matches `## [<ver>]` or `## [v<ver>]` strictly and never falls back to
    `[Unreleased]` or any other version heading.
    """
    target_version = strip_leading_v(tag)
    if not target_version or target_version.lower() == "unreleased":
        return None

    lines = changelog_text.splitlines()
    start_idx: Optional[int] = None
    matched_version = target_version
    release_date: Optional[str] = None

    for idx, line in enumerate(lines):
        heading = _CHANGELOG_HEADING_RE.match(line.strip())
        if not heading:
            continue
        raw_label = heading.group(1).strip()
        if raw_label.lower() == "unreleased":
            continue
        normalized_label = strip_leading_v(raw_label)
        if normalized_label == target_version:
            start_idx = idx + 1
            matched_version = normalized_label
            trailing = heading.group(2).strip()
            if trailing.startswith("-"):
                date_candidate = trailing[1:].strip()
                if date_candidate:
                    release_date = date_candidate
            break

    if start_idx is None:
        return None

    section_lines: list[str] = []
    for line in lines[start_idx:]:
        stripped = line.strip()
        if stripped.startswith("## "):
            break
        if _LINK_DEF_RE.match(stripped):
            break
        section_lines.append(line)

    while section_lines and not section_lines[0].strip():
        section_lines.pop(0)
    while section_lines and (not section_lines[-1].strip() or section_lines[-1].strip() == "---"):
        section_lines.pop()

    body = "\n".join(section_lines).strip()
    if not body:
        return None
    return ChangelogSection(version=matched_version, date=release_date, body=body)


def _run_git(args: Sequence[str], cwd: Optional[pathlib.Path] = None) -> subprocess.CompletedProcess[str]:
    """Run a git command with UTF-8 output decoding."""
    cmd = ["git", "-c", "i18n.logOutputEncoding=UTF-8", *args]
    return subprocess.run(
        cmd,
        cwd=str(cwd) if cwd else None,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
    )


def detect_previous_tag(
    tag: str,
    cwd: Optional[pathlib.Path] = None,
) -> Optional[str]:
    """Auto-detect the highest reachable `v*` git tag prior to `tag`."""
    clean_tag = tag.strip()
    target_norm = strip_leading_v(clean_tag)

    ref_check = _run_git(["rev-parse", "--verify", "--quiet", f"refs/tags/{clean_tag}"], cwd=cwd)
    target_ref = clean_tag if ref_check.returncode == 0 else "HEAD"

    tag_res = _run_git(
        ["tag", "--merged", target_ref, "--sort=-v:refname", "--list", "v*"],
        cwd=cwd,
    )
    if tag_res.returncode != 0:
        return None

    raw_tags = [line.strip() for line in tag_res.stdout.splitlines() if line.strip()]
    candidates = [t for t in raw_tags if strip_leading_v(t) != target_norm]
    if not candidates:
        return None

    target_semver = parse_semver_key(clean_tag)
    if target_semver is not None:
        prior_semver: list[tuple[tuple[int, int, int, int, tuple[tuple[int, object], ...]], str]] = []
        for candidate in candidates:
            cand_semver = parse_semver_key(candidate)
            if cand_semver is not None and cand_semver < target_semver:
                prior_semver.append((cand_semver, candidate))
        if prior_semver:
            prior_semver.sort(key=lambda item: item[0], reverse=True)
            return prior_semver[0][1]
        return None

    return candidates[0]


def collect_commits(
    prev_tag: Optional[str],
    cwd: Optional[pathlib.Path] = None,
) -> list[GitCommit]:
    """Collect non-merge commits in `<prev_tag>..HEAD` or up to `HEAD`."""
    rev_range = f"{prev_tag}..HEAD" if prev_tag else "HEAD"
    log_res = _run_git(
        ["log", "--no-merges", "--format=%h%x1f%s", rev_range],
        cwd=cwd,
    )
    if log_res.returncode != 0:
        return []

    commits: list[GitCommit] = []
    for raw_line in log_res.stdout.splitlines():
        if "\x1f" not in raw_line:
            continue
        short_hash, subject = raw_line.split("\x1f", 1)
        short_hash = short_hash.strip()
        subject = subject.strip()
        if not short_hash or not subject:
            continue
        if _MERGE_SUBJECT_RE.match(subject):
            continue
        commits.append(GitCommit(short_hash=short_hash, subject=subject))
    return commits


def classify_commit(subject: str) -> str:
    """Map a commit subject to its Conventional Commit section heading."""
    match = _CONVENTIONAL_RE.match(subject.strip())
    if not match:
        return OTHER_GROUP_TITLE
    commit_type = match.group("type").lower()
    return _PREFIX_TO_GROUP.get(commit_type, OTHER_GROUP_TITLE)


def group_commits(commits: Sequence[GitCommit]) -> list[tuple[str, list[GitCommit]]]:
    """Group commits in fixed section order, omitting empty sections."""
    ordered_titles = [title for title, _ in COMMIT_GROUPS] + [OTHER_GROUP_TITLE]
    buckets: dict[str, list[GitCommit]] = {title: [] for title in ordered_titles}
    for commit in commits:
        group_title = classify_commit(commit.subject)
        buckets[group_title].append(commit)
    return [(title, buckets[title]) for title in ordered_titles if buckets[title]]


def format_commit_line(commit: GitCommit, repo: Optional[str]) -> str:
    """Format a commit bullet with its subject and short hash."""
    if repo:
        url = f"https://github.com/{repo}/commit/{commit.short_hash}"
        return f"- {commit.subject} ([`{commit.short_hash}`]({url}))"
    return f"- {commit.subject} (`{commit.short_hash}`)"


def render_release_notes(
    tag: str,
    changelog_section: Optional[ChangelogSection],
    commits: Sequence[GitCommit],
    repo: Optional[str] = None,
    prev_tag: Optional[str] = None,
) -> str:
    """Render complete GitHub Release markdown notes."""
    clean_tag = tag.strip()
    clean_repo = repo.strip().strip("/") if repo and repo.strip() else None
    clean_prev_tag = prev_tag.strip() if prev_tag and prev_tag.strip() else None

    lines: list[str] = [f"# Koma {clean_tag}"]
    if changelog_section and changelog_section.date:
        lines.append("")
        lines.append(f"_Release Date: {changelog_section.date}_")

    if changelog_section:
        lines.extend(["", "## Release Highlights", "", changelog_section.body])

    lines.extend(["", "## Changes in This Release"])
    if clean_prev_tag:
        lines.append("")
        lines.append(f"_Commits from `{clean_prev_tag}` to `HEAD`:_")

    grouped = group_commits(commits)
    if grouped:
        for heading, group_items in grouped:
            lines.extend(["", heading, ""])
            for commit in group_items:
                lines.append(format_commit_line(commit, clean_repo))
    else:
        lines.extend(["", "_No commits recorded in this range._"])

    if clean_repo and clean_prev_tag:
        compare_url = f"https://github.com/{clean_repo}/compare/{clean_prev_tag}...{clean_tag}"
        lines.extend(["", f"**Full Changelog**: {compare_url}"])

    lines.extend(
        [
            "",
            "## Downloads & Checksums",
            "",
            "| Platform | File | Description |",
            "| :--- | :--- | :--- |",
        ]
    )
    for platform_label, filename, description in RELEASE_ASSETS:
        lines.append(f"| **{platform_label}** | {filename} | {description} |")

    lines.extend(
        [
            "",
            "### Verify Checksums",
            "",
            "```bash",
            "# Linux / macOS",
            "sha256sum -c SHA256SUMS.txt",
            "```",
            "",
            "```powershell",
            "# Windows PowerShell",
            "Get-FileHash .\\Koma.exe -Algorithm SHA256",
            "```",
            "",
        ]
    )

    return "\n".join(lines)


def build_arg_parser() -> argparse.ArgumentParser:
    """Build the CLI argument parser."""
    parser = argparse.ArgumentParser(
        description="Generate GitHub Release notes from CHANGELOG.md and git history."
    )
    parser.add_argument("--tag", required=True, help="Release tag (e.g. v1.0.0).")
    parser.add_argument(
        "--changelog",
        default="CHANGELOG.md",
        help="Path to CHANGELOG.md (default: CHANGELOG.md).",
    )
    parser.add_argument(
        "--output",
        required=True,
        help="Output markdown file path.",
    )
    parser.add_argument(
        "--repo",
        default=None,
        help="Optional GitHub repository slug (owner/name) for commit and compare links.",
    )
    parser.add_argument(
        "--prev-tag",
        default=None,
        help="Optional previous tag; auto-detected from reachable v* tags if omitted.",
    )
    return parser


def main(argv: Optional[Sequence[str]] = None, cwd: Optional[pathlib.Path] = None) -> int:
    """CLI entrypoint."""
    parser = build_arg_parser()
    args = parser.parse_args(list(argv) if argv is not None else None)

    base_dir = cwd if cwd is not None else pathlib.Path.cwd()
    changelog_path = pathlib.Path(args.changelog)
    if not changelog_path.is_absolute():
        changelog_path = base_dir / changelog_path

    changelog_section: Optional[ChangelogSection] = None
    if changelog_path.is_file():
        changelog_text = changelog_path.read_text(encoding="utf-8")
        changelog_section = extract_changelog_section(changelog_text, args.tag)

    prev_tag = args.prev_tag.strip() if args.prev_tag and args.prev_tag.strip() else None
    if prev_tag is None:
        prev_tag = detect_previous_tag(args.tag, cwd=base_dir)

    commits = collect_commits(prev_tag, cwd=base_dir)
    markdown = render_release_notes(
        tag=args.tag,
        changelog_section=changelog_section,
        commits=commits,
        repo=args.repo,
        prev_tag=prev_tag,
    )

    output_path = pathlib.Path(args.output)
    if not output_path.is_absolute():
        output_path = base_dir / output_path
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(markdown, encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())

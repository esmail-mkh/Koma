#!/usr/bin/env python3
"""Generate bilingual (English + Persian) GitHub Release notes for Koma.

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

RELEASE_ASSETS: tuple[tuple[str, str, str, str, str], ...] = (
    (
        "Windows (Portable)",
        "ویندوز (نسخه قابل حمل)",
        "`Koma-{tag}.exe`",
        "Standalone `amd64` executable (requires WebView2 runtime)",
        "فایل اجرایی مستقل `amd64` (نیازمند WebView2 runtime)",
    ),
    (
        "Windows (Archive)",
        "ویندوز (آرشیو ZIP)",
        "`Koma-{tag}-windows-amd64.zip`",
        "Compressed `amd64` executable package",
        "بستهٔ فشردهٔ فایل اجرایی `amd64`",
    ),
    (
        "Linux (Binary)",
        "لینوکس (باینری)",
        "`Koma-{tag}-linux-amd64.tar.gz`",
        "Standalone `amd64` binary (requires GTK4 & WebKitGTK 6.0)",
        "باینری مستقل `amd64` (نیازمند GTK4 و WebKitGTK 6.0)",
    ),
    (
        "Linux (Debian/Ubuntu)",
        "لینوکس (دبیان / اوبونتو)",
        "`Koma-{tag}-linux-amd64.deb`",
        "`.deb` installer package (`amd64`)",
        "بستهٔ نصبی `.deb` (`amd64`)",
    ),
    (
        "Linux (Fedora/RHEL)",
        "لینوکس (فدورا / RHEL)",
        "`Koma-{tag}-linux-amd64.rpm`",
        "`.rpm` installer package (`amd64`)",
        "بستهٔ نصبی `.rpm` (`amd64`)",
    ),
    (
        "macOS (Universal)",
        "مک‌اواس (یونیورسال)",
        "`Koma-{tag}-macos-universal.zip`",
        "Universal `Koma.app` bundle (`arm64` + `amd64`, macOS 12.0+)",
        "باندل یونیورسال `Koma.app` (`arm64` + `amd64`، نسخهٔ macOS 12.0+)",
    ),
    (
        "Android (Universal)",
        "اندروید (یونیورسال)",
        "`Koma-{tag}.apk`",
        "Universal APK (`arm64-v8a` + `x86_64`, `minSdk 21` / `targetSdk 36`)",
        "فایل نصبی یونیورسال APK (`arm64-v8a` + `x86_64`، `minSdk 21` / `targetSdk 36`)",
    ),
    (
        "Checksums",
        "چک‌سام‌ها",
        "`SHA256SUMS.txt`",
        "SHA-256 checksums for all release artifacts",
        "هش‌های SHA-256 برای بررسی صحت تمام فایل‌های انتشار",
    ),
)


def format_asset_filename(template: str, tag: str) -> str:
    """Substitute {tag} in an asset filename template with a clean release tag."""
    return template.replace("{tag}", tag.strip())

COMMIT_GROUPS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("### ✨ Features", ("feat",)),
    ("### 🐛 Bug Fixes", ("fix",)),
    ("### 🌐 Localization & Styling", ("i18n", "style")),
    ("### ⚡ Performance & Refactoring", ("perf", "refactor")),
    ("### 📝 Documentation", ("docs",)),
    ("### 🔧 Build, CI & Maintenance", ("build", "ci", "chore", "test", "revert")),
)
OTHER_GROUP_TITLE = "### 📦 Other Changes"

PERSIAN_GROUP_TITLES: dict[str, str] = {
    "### ✨ Features": "#### ✨ ویژگی‌های جدید",
    "### 🐛 Bug Fixes": "#### 🐛 رفع باگ‌ها",
    "### 🌐 Localization & Styling": "#### 🌐 بومی‌سازی و ظاهر",
    "### ⚡ Performance & Refactoring": "#### ⚡ بهینه‌سازی و بازنویسی",
    "### 📝 Documentation": "#### 📝 مستندات",
    "### 🔧 Build, CI & Maintenance": "#### 🔧 بیلد، CI و نگهداری",
    OTHER_GROUP_TITLE: "#### 📦 سایر تغییرات",
}

PERSIAN_COMMIT_TYPES: dict[str, str] = {
    "feat": "ویژگی",
    "fix": "رفع باگ",
    "i18n": "بومی‌سازی",
    "style": "ظاهر",
    "perf": "کارایی",
    "refactor": "بازنویسی",
    "docs": "مستندات",
    "build": "بیلد",
    "ci": "CI",
    "chore": "نگهداری",
    "test": "تست",
    "revert": "برگشت",
}

_PREFIX_TO_GROUP: dict[str, str] = {
    prefix: title
    for title, prefixes in COMMIT_GROUPS
    for prefix in prefixes
}

_CONVENTIONAL_RE = re.compile(
    r"^(?P<type>[A-Za-z][A-Za-z0-9_-]*)(?:\((?P<scope>[^)]+)\))?(?P<breaking>!)?:\s*(?P<desc>.+)$"
)
_CHANGELOG_HEADING_RE = re.compile(r"^##\s+\[([^\]]+)\](.*)$")
_PERSIAN_SECTION_RE = re.compile(r"^#{2,4}\s+(?:🇮🇷\s*)?(?:فارسی|خلاصه فارسی)\b.*$")
_MD_HEADING_RE = re.compile(r"^(#{1,6})(\s+.+)$")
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


def split_bilingual_changelog(body: str) -> tuple[str, Optional[str]]:
    """Split a changelog body into (english_body, persian_body)."""
    lines = body.splitlines()
    split_idx: Optional[int] = None
    in_fence = False
    for idx, line in enumerate(lines):
        stripped = line.strip()
        if stripped.startswith("```"):
            in_fence = not in_fence
            continue
        if not in_fence and _PERSIAN_SECTION_RE.match(stripped):
            split_idx = idx
            break

    if split_idx is None:
        return body.strip(), None

    en_lines = list(lines[:split_idx])
    fa_lines = list(lines[split_idx + 1 :])

    while en_lines and (not en_lines[-1].strip() or en_lines[-1].strip() == "---"):
        en_lines.pop()
    while fa_lines and not fa_lines[0].strip():
        fa_lines.pop(0)
    while fa_lines and (not fa_lines[-1].strip() or fa_lines[-1].strip() == "---"):
        fa_lines.pop()

    en_body = "\n".join(en_lines).strip()
    fa_body = "\n".join(fa_lines).strip() or None
    return en_body, fa_body


def normalize_subsection_headings(markdown: str, min_level: int = 4) -> str:
    """Shift Markdown headings so subsections nest cleanly under a ### heading."""
    lines = markdown.splitlines()
    levels: list[int] = []
    in_fence = False
    for line in lines:
        stripped = line.strip()
        if stripped.startswith("```"):
            in_fence = not in_fence
            continue
        if not in_fence:
            m = _MD_HEADING_RE.match(stripped)
            if m:
                levels.append(len(m.group(1)))

    if not levels:
        return markdown

    delta = min_level - min(levels)
    if delta <= 0:
        return markdown

    out: list[str] = []
    in_fence = False
    for line in lines:
        stripped = line.strip()
        if stripped.startswith("```"):
            in_fence = not in_fence
            out.append(line)
            continue
        if not in_fence:
            m = _MD_HEADING_RE.match(stripped)
            if m:
                new_level = min(6, len(m.group(1)) + delta)
                out.append("#" * new_level + m.group(2))
                continue
        out.append(line)
    return "\n".join(out)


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


def _commit_hash_suffix(commit: GitCommit, repo: Optional[str]) -> str:
    if repo:
        url = f"https://github.com/{repo}/commit/{commit.short_hash}"
        return f"([`{commit.short_hash}`]({url}))"
    return f"(`{commit.short_hash}`)"


def format_commit_line(commit: GitCommit, repo: Optional[str]) -> str:
    """Format an English commit bullet with its subject and short hash."""
    return f"- {commit.subject} {_commit_hash_suffix(commit, repo)}"


def format_commit_line_fa(commit: GitCommit, repo: Optional[str]) -> str:
    """Format a commit bullet for the Persian section with translated type/scope."""
    suffix = _commit_hash_suffix(commit, repo)
    match = _CONVENTIONAL_RE.match(commit.subject.strip())
    if not match:
        return f"- {commit.subject} {suffix}"

    commit_type = match.group("type").lower()
    fa_type = PERSIAN_COMMIT_TYPES.get(commit_type)
    if not fa_type:
        return f"- {commit.subject} {suffix}"

    scope = match.group("scope")
    breaking = " (تغییر ناسازگار)" if match.group("breaking") else ""
    scope_part = f" (`{scope}`)" if scope else ""
    desc = match.group("desc").strip()
    return f"- **{fa_type}{scope_part}{breaking}:** {desc} {suffix}"


def _render_downloads_section(
    clean_tag: str,
    *,
    heading: str,
    table_headers: tuple[str, str, str],
    verify_heading: str,
    unix_comment: str,
    windows_comment: str,
    is_persian: bool,
) -> list[str]:
    col_platform, col_file, col_desc = table_headers
    align_row = "| ---: | ---: | ---: |" if is_persian else "| :--- | :--- | :--- |"
    lines: list[str] = [
        "",
        heading,
        "",
        f"| {col_platform} | {col_file} | {col_desc} |",
        align_row,
    ]
    for en_platform, fa_platform, template, en_desc, fa_desc in RELEASE_ASSETS:
        platform = fa_platform if is_persian else en_platform
        desc = fa_desc if is_persian else en_desc
        filename = format_asset_filename(template, clean_tag)
        lines.append(f"| **{platform}** | {filename} | {desc} |")

    portable_exe = format_asset_filename("Koma-{tag}.exe", clean_tag)
    code_lines: list[str] = [
        "```bash",
        unix_comment,
        "sha256sum -c SHA256SUMS.txt",
        "```",
        "",
        "```powershell",
        windows_comment,
        f"Get-FileHash .\\{portable_exe} -Algorithm SHA256",
        "```",
    ]
    lines.extend(["", verify_heading, ""])
    if is_persian:
        lines.extend(["<div dir=\"ltr\">", "", *code_lines, "", "</div>"])
    else:
        lines.extend(code_lines)
    return lines


def _render_english_section(
    clean_tag: str,
    en_body: str,
    grouped: Sequence[tuple[str, Sequence[GitCommit]]],
    clean_repo: Optional[str],
    clean_prev_tag: Optional[str],
) -> list[str]:
    lines: list[str] = ["## 🇬🇧 English"]

    if en_body:
        lines.extend(["", "### ✨ Release Highlights", "", normalize_subsection_headings(en_body)])

    lines.extend(["", "### 🔄 Changes in This Release"])
    if clean_prev_tag:
        lines.extend(["", f"_Commits from `{clean_prev_tag}` to `HEAD`:_"])

    if grouped:
        for heading, group_items in grouped:
            sub_heading = heading.replace("### ", "#### ", 1) if heading.startswith("### ") else heading
            lines.extend(["", sub_heading, ""])
            for commit in group_items:
                lines.append(format_commit_line(commit, clean_repo))
    else:
        lines.extend(["", "_No commits recorded in this range._"])

    if clean_repo and clean_prev_tag:
        compare_url = f"https://github.com/{clean_repo}/compare/{clean_prev_tag}...{clean_tag}"
        lines.extend(["", f"**Full Changelog**: {compare_url}"])

    lines.extend(
        _render_downloads_section(
            clean_tag,
            heading="### 📦 Downloads & Checksums",
            table_headers=("Platform", "File", "Description"),
            verify_heading="#### Verify Checksums",
            unix_comment="# Linux / macOS",
            windows_comment="# Windows PowerShell",
            is_persian=False,
        )
    )
    return lines


def _render_persian_section(
    clean_tag: str,
    fa_body: Optional[str],
    grouped: Sequence[tuple[str, Sequence[GitCommit]]],
    clean_repo: Optional[str],
    clean_prev_tag: Optional[str],
) -> list[str]:
    lines: list[str] = ['<div dir="rtl">', "", "## 🇮🇷 فارسی"]

    if fa_body:
        lines.extend(["", "### ✨ نکات برجسته این نسخه", "", normalize_subsection_headings(fa_body)])

    lines.extend(["", "### 🔄 تغییرات این نسخه"])
    if clean_prev_tag:
        lines.extend(["", f"_کامیت‌های ثبت‌شده از `{clean_prev_tag}` تا `HEAD`:_"])

    if grouped:
        for heading, group_items in grouped:
            fa_heading = PERSIAN_GROUP_TITLES.get(heading, "#### 📦 سایر تغییرات")
            lines.extend(["", fa_heading, ""])
            for commit in group_items:
                lines.append(format_commit_line_fa(commit, clean_repo))
    else:
        lines.extend(["", "_در این بازه کامیتی ثبت نشده است._"])

    if clean_repo and clean_prev_tag:
        compare_url = f"https://github.com/{clean_repo}/compare/{clean_prev_tag}...{clean_tag}"
        lines.extend(["", f"**مقایسهٔ کامل تغییرات (Full Changelog)**: {compare_url}"])

    lines.extend(
        _render_downloads_section(
            clean_tag,
            heading="### 📦 دانلودها و چک‌سام‌ها",
            table_headers=("پلتفرم", "فایل", "توضیحات"),
            verify_heading="#### بررسی اصالت فایل‌ها (Verify Checksums)",
            unix_comment="# لینوکس / مک‌اواس",
            windows_comment="# ویندوز (PowerShell)",
            is_persian=True,
        )
    )
    lines.extend(["", "</div>"])
    return lines


def render_release_notes(
    tag: str,
    changelog_section: Optional[ChangelogSection],
    commits: Sequence[GitCommit],
    repo: Optional[str] = None,
    prev_tag: Optional[str] = None,
) -> str:
    """Render complete bilingual GitHub Release markdown notes."""
    clean_tag = tag.strip()
    clean_repo = repo.strip().strip("/") if repo and repo.strip() else None
    clean_prev_tag = prev_tag.strip() if prev_tag and prev_tag.strip() else None

    en_body = ""
    fa_body: Optional[str] = None
    if changelog_section:
        en_body, fa_body = split_bilingual_changelog(changelog_section.body)

    grouped = group_commits(commits)

    lines: list[str] = [f"# Koma {clean_tag} • کوما"]
    if changelog_section and changelog_section.date:
        lines.extend(
            [
                "",
                f"_Release Date: {changelog_section.date} · تاریخ انتشار: {changelog_section.date}_",
            ]
        )
    lines.extend(["", "[🇬🇧 English](#-english) · [🇮🇷 فارسی](#-فارسی)", "", "---", ""])
    lines.extend(_render_english_section(clean_tag, en_body, grouped, clean_repo, clean_prev_tag))
    lines.extend(["", "---", ""])
    lines.extend(_render_persian_section(clean_tag, fa_body, grouped, clean_repo, clean_prev_tag))
    lines.append("")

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

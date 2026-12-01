#!/usr/bin/env python3
"""Unit tests for .github/scripts/generate_release_notes.py."""

from __future__ import annotations

import os
import pathlib
import subprocess
import sys
import tempfile
import unittest

SCRIPT_DIR = pathlib.Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import generate_release_notes as grn  # noqa: E402


SAMPLE_CHANGELOG = """# Changelog

## [Unreleased]

- Future unreleased work that must never leak into versioned releases.

## [1.0.0] - 2026-11-30

### Added
- Wails v3.1.0 cross-platform runtime.
- Zero-temp-disk `/manga-media/` HTTP streaming.

### Fixed
- Webtoon `0px` seam stitching.

### 🇮🇷 فارسی

#### ✨ امکانات جدید
- اجرای چندسکویی با Wails v3.1.0.
- استریم HTTP از مسیر `/manga-media/` بدون ایجاد فایل موقت روی دیسک.

#### 🐛 رفع باگ‌ها
- اتصال بدون فاصله (`0px`) صفحات وب‌تون.

## [v1.1.0-rc.1] - 2026-12-05

### Added
- Release candidate preview improvements.

[Unreleased]: https://github.com/esmail-mkh/Koma/compare/v1.1.0-rc.1...HEAD
[1.0.0]: https://github.com/esmail-mkh/Koma/releases/tag/v1.0.0
"""


class ChangelogExtractionTests(unittest.TestCase):
    def test_extracts_exact_version_with_or_without_v_prefix(self) -> None:
        sec_v1 = grn.extract_changelog_section(SAMPLE_CHANGELOG, "v1.0.0")
        self.assertIsNotNone(sec_v1)
        assert sec_v1 is not None
        self.assertEqual(sec_v1.version, "1.0.0")
        self.assertEqual(sec_v1.date, "2026-11-30")
        self.assertIn("Wails v3.1.0", sec_v1.body)
        self.assertNotIn("Future unreleased work", sec_v1.body)
        self.assertNotIn("Release candidate preview", sec_v1.body)

        sec_plain = grn.extract_changelog_section(SAMPLE_CHANGELOG, "1.0.0")
        self.assertEqual(sec_plain, sec_v1)

        sec_rc = grn.extract_changelog_section(SAMPLE_CHANGELOG, "1.1.0-rc.1")
        self.assertIsNotNone(sec_rc)
        assert sec_rc is not None
        self.assertEqual(sec_rc.version, "1.1.0-rc.1")
        self.assertIn("Release candidate preview", sec_rc.body)
        self.assertNotIn("[Unreleased]:", sec_rc.body)

    def test_never_falls_back_to_unreleased_or_other_versions(self) -> None:
        self.assertIsNone(grn.extract_changelog_section(SAMPLE_CHANGELOG, "v2.0.0"))
        self.assertIsNone(grn.extract_changelog_section(SAMPLE_CHANGELOG, "v1.0.0-beta.1"))
        self.assertIsNone(grn.extract_changelog_section(SAMPLE_CHANGELOG, "v1.1.0"))
        self.assertIsNone(grn.extract_changelog_section(SAMPLE_CHANGELOG, "Unreleased"))
        self.assertIsNone(grn.extract_changelog_section(SAMPLE_CHANGELOG, "vUnreleased"))


class CommitGroupingTests(unittest.TestCase):
    def test_groups_conventional_commits_and_fallback(self) -> None:
        commits = [
            grn.GitCommit("a1b2c3d", "feat: add android support"),
            grn.GitCommit("b2c3d4e", "feat(ui)!: new layout"),
            grn.GitCommit("c3d4e5f", "fix: zero gap seam"),
            grn.GitCommit("d4e5f6a", "i18n: use چپتر instead of فصل"),
            grn.GitCommit("e5f6a7b", "style: update app icon"),
            grn.GitCommit("f6a7b8c", "perf: preload 6 pages"),
            grn.GitCommit("1122334", "refactor(reader): split media handler"),
            grn.GitCommit("2233445", "docs: update README"),
            grn.GitCommit("3344556", "build: update gradle wrapper"),
            grn.GitCommit("4455667", "ci: publish draft release"),
            grn.GitCommit("5566778", "chore: rename to Koma"),
            grn.GitCommit("6677889", "test: cover rar streaming"),
            grn.GitCommit("7788990", "Initial prototype snapshot"),
        ]
        grouped = dict(grn.group_commits(commits))
        self.assertEqual(len(grouped["### ✨ Features"]), 2)
        self.assertEqual(len(grouped["### 🐛 Bug Fixes"]), 1)
        self.assertEqual(len(grouped["### 🌐 Localization & Styling"]), 2)
        self.assertEqual(len(grouped["### ⚡ Performance & Refactoring"]), 2)
        self.assertEqual(len(grouped["### 📝 Documentation"]), 1)
        self.assertEqual(len(grouped["### 🔧 Build, CI & Maintenance"]), 4)
        self.assertEqual(len(grouped["### 📦 Other Changes"]), 1)


class GitIntegrationTests(unittest.TestCase):
    def _git(self, repo_dir: pathlib.Path, *args: str) -> str:
        env = os.environ.copy()
        env.setdefault("GIT_AUTHOR_NAME", "Koma Test")
        env.setdefault("GIT_AUTHOR_EMAIL", "test@example.com")
        env.setdefault("GIT_COMMITTER_NAME", "Koma Test")
        env.setdefault("GIT_COMMITTER_EMAIL", "test@example.com")
        proc = subprocess.run(
            ["git", "-c", "i18n.logOutputEncoding=UTF-8", *args],
            cwd=str(repo_dir),
            env=env,
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=True,
        )
        return proc.stdout.strip()

    def _commit(self, repo_dir: pathlib.Path, filename: str, content: str, message: str) -> None:
        (repo_dir / filename).write_text(content, encoding="utf-8")
        self._git(repo_dir, "add", filename)
        self._git(repo_dir, "commit", "-m", message)

    def test_no_prior_tags_collects_all_commits_and_omits_compare_url(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            repo = pathlib.Path(tmp)
            self._git(repo, "init")
            self._commit(repo, "a.txt", "1", "feat: initial release")
            self._commit(repo, "b.txt", "2", "i18n: use خواندن in Persian UI")
            (repo / "CHANGELOG.md").write_text(SAMPLE_CHANGELOG, encoding="utf-8")

            out_file = repo / "release-notes.md"
            rc = grn.main(
                [
                    "--tag",
                    "v1.0.0",
                    "--changelog",
                    "CHANGELOG.md",
                    "--output",
                    str(out_file),
                    "--repo",
                    "esmail-mkh/Koma",
                ],
                cwd=repo,
            )
            self.assertEqual(rc, 0)
            notes = out_file.read_text(encoding="utf-8")

            self.assertIn("# Koma v1.0.0 • کوما", notes)
            self.assertIn("[🇬🇧 English](#-english) · [🇮🇷 فارسی](#-فارسی)", notes)
            self.assertIn("## 🇬🇧 English", notes)
            self.assertIn("### ✨ Release Highlights", notes)
            self.assertIn("#### Added", notes)
            self.assertIn("#### Fixed", notes)
            self.assertIn("Zero-temp-disk `/manga-media/` HTTP streaming.", notes)
            self.assertNotIn("Future unreleased work", notes)
            self.assertIn("### 🔄 Changes in This Release", notes)
            self.assertIn("feat: initial release", notes)
            self.assertIn("i18n: use خواندن in Persian UI", notes)
            self.assertNotIn("**Full Changelog**", notes)
            self.assertNotIn("مقایسهٔ کامل تغییرات (Full Changelog)", notes)
            self.assertIn("### 📦 Downloads & Checksums", notes)
            self.assertIn("#### Verify Checksums", notes)

            self.assertIn('<div dir="rtl">\n\n## 🇮🇷 فارسی', notes)
            self.assertIn("### ✨ نکات برجسته این نسخه", notes)
            self.assertIn("#### ✨ امکانات جدید", notes)
            self.assertIn(
                "استریم HTTP از مسیر `/manga-media/` بدون ایجاد فایل موقت روی دیسک.",
                notes,
            )
            self.assertIn("| ---: | ---: | ---: |", notes)
            self.assertIn('<div dir="ltr">\n\n```bash', notes)
            self.assertTrue(notes.rstrip().endswith("</div>"))
            self.assertIn("### 🔄 تغییرات این نسخه", notes)
            self.assertIn("#### ✨ ویژگی‌های جدید", notes)
            self.assertIn("#### 🌐 بومی‌سازی و ظاهر", notes)
            self.assertIn(
                f"**{grn.PERSIAN_COMMIT_TYPES['feat']}:** initial release", notes
            )
            self.assertIn(
                f"**{grn.PERSIAN_COMMIT_TYPES['i18n']}:** use خواندن in Persian UI",
                notes,
            )
            self.assertIn("### 📦 دانلودها و چک‌سام‌ها", notes)
            self.assertIn("#### بررسی اصالت فایل‌ها (Verify Checksums)", notes)
            self.assertIn("Get-FileHash .\\Koma-v1.0.0.exe -Algorithm SHA256", notes)
            self.assertNotIn("{tag}", notes)

            for _, _, template, _, fa_desc in grn.RELEASE_ASSETS:
                asset_name = grn.format_asset_filename(template, "v1.0.0").strip("`")
                self.assertIn(asset_name, notes)
                self.assertIn(fa_desc, notes)
                if asset_name != "SHA256SUMS.txt":
                    self.assertIn("v1.0.0", asset_name)

    def test_auto_detects_semver_prev_tag_and_filters_range(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            repo = pathlib.Path(tmp)
            self._git(repo, "init")
            self._commit(repo, "f.txt", "1", "feat: old v0.9 commit")
            self._git(repo, "tag", "v0.9.0")

            self._commit(repo, "f.txt", "2", "feat: v0.10 commit")
            self._git(repo, "tag", "v0.10.0")

            self._commit(repo, "f.txt", "3", "fix: prerelease rc fix")
            self._git(repo, "tag", "v1.0.0-rc.1")

            self._commit(repo, "f.txt", "4", "perf: final 1.0.0 cache tuning")
            self._git(repo, "tag", "v1.0.0")

            self.assertEqual(grn.detect_previous_tag("v1.0.0", cwd=repo), "v1.0.0-rc.1")
            self.assertEqual(grn.detect_previous_tag("v1.0.0-rc.1", cwd=repo), "v0.10.0")
            self.assertEqual(grn.detect_previous_tag("v1.1.0", cwd=repo), "v1.0.0")

            out_file = repo / "out.md"
            rc = grn.main(
                [
                    "--tag",
                    "v1.0.0",
                    "--changelog",
                    "missing.md",
                    "--output",
                    str(out_file),
                    "--repo",
                    "esmail-mkh/Koma",
                ],
                cwd=repo,
            )
            self.assertEqual(rc, 0)
            notes = out_file.read_text(encoding="utf-8")

            self.assertNotIn("### ✨ Release Highlights", notes)
            self.assertNotIn("### ✨ نکات برجسته این نسخه", notes)
            self.assertIn("## 🇬🇧 English", notes)
            self.assertIn("## 🇮🇷 فارسی", notes)
            self.assertIn("### 🔄 تغییرات این نسخه", notes)
            self.assertIn("perf: final 1.0.0 cache tuning", notes)
            self.assertIn(
                f"**{grn.PERSIAN_COMMIT_TYPES['perf']}:** final 1.0.0 cache tuning",
                notes,
            )
            self.assertNotIn("prerelease rc fix", notes)
            self.assertNotIn("old v0.9 commit", notes)
            self.assertIn(
                "**Full Changelog**: https://github.com/esmail-mkh/Koma/compare/v1.0.0-rc.1...v1.0.0",
                notes,
            )
            self.assertIn(
                "**مقایسهٔ کامل تغییرات (Full Changelog)**: https://github.com/esmail-mkh/Koma/compare/v1.0.0-rc.1...v1.0.0",
                notes,
            )

    def test_explicit_prev_tag_overrides_detection_and_excludes_merges(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            repo = pathlib.Path(tmp)
            self._git(repo, "init")
            self._commit(repo, "f.txt", "1", "feat: base commit")
            self._git(repo, "tag", "v0.9.0")

            default_branch = self._git(repo, "rev-parse", "--abbrev-ref", "HEAD")
            self._git(repo, "checkout", "-b", "feature/side")
            self._commit(repo, "side.txt", "s", "fix: side branch fix")
            self._git(repo, "checkout", default_branch)
            self._commit(repo, "main.txt", "m", "docs: main update")
            self._git(repo, "merge", "--no-ff", "feature/side", "-m", "Merge branch 'feature/side'")

            out_file = repo / "notes.md"
            rc = grn.main(
                [
                    "--tag",
                    "v1.0.0",
                    "--prev-tag",
                    "v0.9.0",
                    "--output",
                    str(out_file),
                    "--repo",
                    "esmail-mkh/Koma",
                ],
                cwd=repo,
            )
            self.assertEqual(rc, 0)
            notes = out_file.read_text(encoding="utf-8")

            self.assertIn("fix: side branch fix", notes)
            self.assertIn("docs: main update", notes)
            self.assertNotIn("Merge branch", notes)
            self.assertNotIn("feat: base commit", notes)
            self.assertIn(
                "**Full Changelog**: https://github.com/esmail-mkh/Koma/compare/v0.9.0...v1.0.0",
                notes,
            )
            self.assertIn(
                "**مقایسهٔ کامل تغییرات (Full Changelog)**: https://github.com/esmail-mkh/Koma/compare/v0.9.0...v1.0.0",
                notes,
            )


class BilingualFormattingTests(unittest.TestCase):
    def test_split_bilingual_changelog(self) -> None:
        body = (
            "### Added\n"
            "- Reader view.\n\n"
            "```markdown\n"
            "### 🇮🇷 فارسی\n"
            "example inside fence\n"
            "```\n\n"
            "---\n\n"
            "### 🇮🇷 فارسی\n\n"
            "#### ✨ امکانات جدید\n"
            "- نمای مطالعه.\n"
        )
        en_body, fa_body = grn.split_bilingual_changelog(body)
        self.assertIn("example inside fence", en_body)
        self.assertFalse(en_body.endswith("---"))
        self.assertIsNotNone(fa_body)
        assert fa_body is not None
        self.assertIn("#### ✨ امکانات جدید", fa_body)
        self.assertNotIn("Reader view.", fa_body)

        en_only, none_fa = grn.split_bilingual_changelog("### Added\n- Only English.")
        self.assertEqual(en_only, "### Added\n- Only English.")
        self.assertIsNone(none_fa)

    def test_normalize_subsection_headings(self) -> None:
        raw = (
            "### Added\n"
            "#### Nested\n"
            "###### Deepest\n"
            "```md\n"
            "### Keep inside code\n"
            "```\n"
        )
        normalized = grn.normalize_subsection_headings(raw, min_level=4)
        self.assertIn("#### Added", normalized)
        self.assertIn("##### Nested", normalized)
        self.assertIn("###### Deepest", normalized)
        self.assertIn("### Keep inside code", normalized)

        already_deep = "#### Already Level 4\n##### Level 5"
        self.assertEqual(
            grn.normalize_subsection_headings(already_deep, min_level=4),
            already_deep,
        )

    def test_format_commit_line_fa(self) -> None:
        c1 = grn.GitCommit("abc1234", "feat(android)!: open zip archives")
        line1 = grn.format_commit_line_fa(c1, "esmail-mkh/Koma")
        self.assertEqual(
            line1,
            "- **ویژگی (`android`) (تغییر ناسازگار):** open zip archives "
            "([`abc1234`](https://github.com/esmail-mkh/Koma/commit/abc1234))",
        )

        c2 = grn.GitCommit("def5678", "fix: restore CSS compatibility")
        line2 = grn.format_commit_line_fa(c2, None)
        self.assertEqual(
            line2,
            "- **رفع باگ:** restore CSS compatibility (`def5678`)",
        )

        c3 = grn.GitCommit("999aaaa", "Update README badges")
        self.assertEqual(
            grn.format_commit_line_fa(c3, None),
            "- Update README badges (`999aaaa`)",
        )

        c4 = grn.GitCommit("bbb2222", "wip: experimental test")
        self.assertEqual(
            grn.format_commit_line_fa(c4, None),
            "- wip: experimental test (`bbb2222`)",
        )

    def test_format_asset_filename(self) -> None:
        self.assertEqual(
            grn.format_asset_filename("`Koma-{tag}.exe`", " v1.2.3 "),
            "`Koma-v1.2.3.exe`",
        )
        self.assertEqual(
            grn.format_asset_filename("`Koma-{tag}-linux-amd64.deb`", "v1.2.3-rc.1"),
            "`Koma-v1.2.3-rc.1-linux-amd64.deb`",
        )
        self.assertEqual(
            grn.format_asset_filename("`SHA256SUMS.txt`", "v1.2.3"),
            "`SHA256SUMS.txt`",
        )


if __name__ == "__main__":
    unittest.main()

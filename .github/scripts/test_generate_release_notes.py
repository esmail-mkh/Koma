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

            self.assertIn("# Koma v1.0.0", notes)
            self.assertIn("## Release Highlights", notes)
            self.assertIn("Zero-temp-disk `/manga-media/` HTTP streaming.", notes)
            self.assertNotIn("Future unreleased work", notes)
            self.assertIn("feat: initial release", notes)
            self.assertIn("i18n: use خواندن in Persian UI", notes)
            self.assertNotIn("**Full Changelog**", notes)

            for _, filename, _ in grn.RELEASE_ASSETS:
                asset_name = filename.strip("`")
                self.assertIn(asset_name, notes)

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

            self.assertNotIn("## Release Highlights", notes)
            self.assertIn("perf: final 1.0.0 cache tuning", notes)
            self.assertNotIn("prerelease rc fix", notes)
            self.assertNotIn("old v0.9 commit", notes)
            self.assertIn(
                "**Full Changelog**: https://github.com/esmail-mkh/Koma/compare/v1.0.0-rc.1...v1.0.0",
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


if __name__ == "__main__":
    unittest.main()

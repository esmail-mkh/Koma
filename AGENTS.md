# Koma — Agent Instructions

## Versioning & Releases

`VERSION` at the repository root is the single source of truth for the app version.
`service.go` (`//go:embed VERSION`), `frontend/vite.config.ts` (`__APP_VERSION__`),
`build/android/app/build.gradle`, and `.github/workflows/build.yml` all read from `VERSION` automatically.

**Never manually edit version strings across the 15+ platform manifest files.**
When bumping the version or preparing a release:

1. Bump and synchronize all platform manifests, configs, workflow hints, and `README.md` with one command:
   ```bash
   python scripts/bump_version.py --patch   # or --minor, --major, or an explicit version like 1.2.4
   ```
   (If you edited `VERSION` directly, run `python scripts/bump_version.py --sync` instead. This also updates the fallback `ANDROID_VERSION_CODE` in `build/android/app/build.gradle` when bumping to a new version, or pass `--android-code <N>` explicitly.)
2. Add a bilingual (`English` + `### 🇮🇷 فارسی`) section `## [<version>] - YYYY-MM-DD` and update the `[Unreleased]` / `[<version>]` compare links in `CHANGELOG.md`.
3. Re-run `--sync` (if you added the `CHANGELOG.md` section after bumping) and verify everything:
   ```bash
   python scripts/bump_version.py --check
   python .github/scripts/test_generate_release_notes.py
   ```

## Build & Test Verification

- **Go**: `go test -count=1 ./internal/...` and `go vet ./...`
- **Android Go vet**: `GOOS=android GOARCH=arm64 CGO_ENABLED=0 go vet . ./internal/...`
- **Frontend**: `cd frontend && npm run build` (must preserve `chrome74` / Android 10 WebView compatibility).

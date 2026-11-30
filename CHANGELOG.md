# Changelog

All notable changes to **Koma** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0] - 2026-11-30

### Added
- **Wails v3.1.0 Desktop & Android Runtime**: Migrated Koma to Wails `v3.1.0` (`@wailsio/runtime`, Go `1.26.0`, React `19.1.0`, Tailwind CSS `4.3.5`) with unified `Taskfile.yml` / `build/config.yml` orchestration across Windows (`amd64`), Linux (`amd64` binary, `.deb`, `.rpm` via GTK4 / WebKitGTK 6.0), macOS Universal (`arm64` + `amd64`, macOS `12.0+`), and Android Universal (`arm64-v8a` + `x86_64`, `minSdk 21` / `targetSdk 36`).
- **Zero-Temp-Disk Media Streaming & RAM LRU Cache**: Direct `/manga-media/{chapterId}/{pageIndex}` HTTP streaming with `ETag`, `Cache-Control`, and magic-byte MIME detection (including AVIF), backed by a `384 MiB` byte-bounded RAM-only LRU cache (`DefaultCacheBudgetBytes`) tracked per chapter, header-only dimension probing (`image.DecodeConfig`), and predictive backend/frontend (`img.decode()`, 72-image handle cache) preloading.
- **Archives, Solid Streams & Series Queue**: Native reading for `.cbz`/`.zip`, `.cbr`/`.rar`, `.cb7`/`.7z`, folders, and nested series directories with single-pass cancelable background streaming for solid RAR (`rardecode/v2`), sequential `singleflight` warming for solid 7z (`sevenzip`), OS junk filtering (`__MACOSX`, `._*`, `.DS_Store`, `Thumbs.db`, `desktop.ini`), `.cbz`/`.cbr`/`.cb7` desktop file associations, and Unicode/Persian/Arabic-Indic natural sorting.
- **Reader Modes, Pinch-to-Zoom, Auto-Scroll & Eye-Care Filters**: Webtoon continuous mode, Single Page, and Double Spread (auto wide-page solo, cover solo toggle, LTR/RTL manga direction); focal scroll anchoring across zoom/layout changes; two-finger touch pinch-to-zoom (`25%–300%`) and `Ctrl + Wheel`; `requestAnimationFrame` auto-scroll (`20–600 px/s`) with auto-pause on manual input; Brightness, Contrast, Warm Paper Tint, Grayscale, and Invert filters; thumbnail strip drawer, page jump popover, Zen fullscreen, and smooth animations respecting `prefers-reduced-motion`.
- **Bilingual English (`LTR`) / Persian (`RTL`) Interface & Mobile UX**: Complete EN/FA UI with bundled offline `Plus Jakarta Sans`, `Vazirmatn`, and `JetBrains Mono` fonts, Light & Dark themes, responsive mobile drawers, tap-to-hide HUD, `safe-area-inset` padding, and Android SAF file picking.
- **4-OS GitHub Actions CI & Draft Release Pipeline**: Automated multi-platform builds and verification (`go test`, `go vet`, `lipo`/`codesign`, dual-ABI APK checks), `SHA256SUMS.txt` generation, and Draft GitHub Releases with automated changelog and commit notes.

### Changed
- **App Identity & Storage Migration**: Renamed application to **Koma** (`com.esmailmkh.koma`) with high-contrast manga emblem icons and atomic `settings.json` / `history.json` persistence (up to `200` history entries prioritizing bookmarks) under `Documents\EMKH_Apps\Koma` (Windows `FOLDERID_Documents`), `$XDG_CONFIG_HOME` / `~/Documents` (Linux), `~/Documents` / `~/Library/Application Support` (macOS), and `Context.getFilesDir()` (Android), automatically migrating data from legacy `Documents\EMKH_Apps\MangaReader` non-destructively.
- **Persian Reader Terminology**: Refined Persian UI copy to use natural reader terms (`خواندن` and `چپتر`).

### Fixed
- **Seamless Webtoon Stitching**: Defaulted Webtoon page gap to `0px` and eliminated subpixel seams between consecutive vertical pages.
- **Frameless Titlebar Hitboxes**: Prevented `:active` scaling from shrinking button hitboxes and guarded against Wails frameless resize-border interception so Minimize, Maximize/Restore, and Close respond cleanly across full edges and corners.

### خلاصه فارسی (Persian Summary)
- **نسخه `1.0.0` کوما (Koma)** با مهاجرت کامل به **Wails v3.1.0** روی **ویندوز، لینوکس، مک‌اواس و اندروید** (`minSdk 21` تا `targetSdk 36`) منتشر شد.
- **معماری بدون فایل موقت**: استریم مستقیم صفحات از مسیر `/manga-media/` همراه با کش هوشمند ۳۸۴ مگابایتی در رم، پشتیبانی از آرشیوهای `CBZ/CBR/CB7` (از جمله آرشیوهای Solid)، وبتون پیوسته `0px` بدون درز، زوم دو انگشتی لمسی (`Pinch-to-Zoom`)، اسکرول خودکار نرم (`rAF`) و فیلترهای محافظ چشم.
- **رابط کاربری دوزبانه و ذخیره‌سازی امن**: پشتیبانی کامل از فارسی راست‌به‌چپ (`Vazirmatn`) و انگلیسی با انتقال خودکار تنظیمات و تاریخچه قدیمی به مسیر `Documents\EMKH_Apps\Koma` و پایپ‌لاین خودکار ساخت و پیش‌نویس انتشار (Draft Release) برای هر ۴ سیستم‌عامل.

[Unreleased]: https://github.com/esmail-mkh/Koma/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/esmail-mkh/Koma/releases/tag/v1.0.0

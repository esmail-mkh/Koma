<div align="center">
  <img src="build/appicon.png" width="108" height="108" alt="Koma" />
  <h1>Koma • کوما</h1>
  <p>
    <strong>Fast, distraction-free offline Manga, Manhwa, Comic &amp; PDF Reader</strong><br />
    مانگاخوان، وبتون‌خوان، کمیک‌خوان و PDFخوان سریع، آفلاین و بدون حواس‌پرتی
  </p>
  <p>
    <img src="https://img.shields.io/badge/Go-1.26%2B-00ADD8?style=for-the-badge&logo=go&logoColor=white" alt="Go 1.26+" />
    <img src="https://img.shields.io/badge/Wails-v3.1.0-DF0000?style=for-the-badge" alt="Wails v3.1.0" />
    <img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=111827" alt="React 19" />
    <img src="https://img.shields.io/badge/Platforms-Windows%20%E2%80%A2%20Linux%20%E2%80%A2%20macOS%20%E2%80%A2%20Android-4F46E5?style=for-the-badge" alt="Windows • Linux • macOS • Android" />
    <img src="https://img.shields.io/badge/CI%2FCD-GitHub%20Actions-2088FF?style=for-the-badge&logo=githubactions&logoColor=white" alt="GitHub Actions" />
  </p>
  <p>
    <a href="#-english">English Documentation</a> ·
    <a href="#-فارسی">مستندات فارسی</a> ·
    <a href="#-keyboard--mouse-shortcuts">Shortcuts</a> ·
    <a href="#-building-from-source">Build &amp; CI</a>
  </p>
</div>

---

## 🇬🇧 English

### ✨ About Koma

<p align="center">
  <img src="docs/koma-banner-en.webp" alt="Koma — Manga, Webtoon & Comic Reader Banner" width="100%" />
</p>

**Koma** (`v1.2.3`, `com.esmailmkh.koma`) is a fast, offline Manga, Manhwa, Webtoon, Comic, and PDF Reader built with **Go 1.26**, **Wails v3.1.0**, **React 19**, **TypeScript**, and **Tailwind CSS v3**.

Designed from the ground up for effortless long-form reading across desktop and Android, Koma opens folders, comic archives, and PDFs directly from disk and memory without unpacking temporary images to your drive—combining instant startup, smooth scroll anchoring, eye-care filters, a Glassmorphism UI across `Dark`, `AMOLED`, and `Light` themes, and a bilingual English (`LTR`) / Persian (`RTL`) interface.

---

### 🚀 Features

#### 📦 Formats & Opening
- **Supported Images**: `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.bmp`, `.avif`
- **Supported Archives & Multi-Chapter Splitting**: `.cbz`, `.zip`, `.cbr`, `.rar`, `.cb7`, `.7z` with magic-byte format detection (`RAR4`/`RAR5`, `7z`, `ZIP` even when extensions are misnamed), multi-chapter folder splitting across all archive formats (`internal/reader/source.go`, `internal/reader/zip_chapters.go`), and desktop file associations for `.cbz`, `.cbr`, and `.cb7`
- **Native PDF Support**: Open and stream `.pdf` manga/comics (`internal/reader/pdf.go`, `frontend/src/pdf/pdfEngine.ts`) with password-protected PDF detection, automatic first-page cover generation, and Android Open With / SAF (`application/pdf`) integration
- **Folders & Nested Series**: Open a single chapter image folder directly, or open a series directory containing chapter subdirectories and/or archive files (with symlink resolution and automatic filtering of OS metadata junk such as `__MACOSX`, `._*`, `.DS_Store`, `Thumbs.db`, and `desktop.ini`)
- **Drag & Drop, Pickers & Android SAF Library**: Drop folders, archives, PDFs, or loose images anywhere in the desktop window, open via native multi-file/folder pickers (`Ctrl + O` / `Ctrl + Shift + O`), or browse pinned storage roots in Android's built-in multi-root SAF library browser (`AndroidLibraryModal`)

#### ⚡ Zero-Temp-Disk Architecture
- **Direct HTTP Media & PDF Range Streaming**: Serves pages over `/manga-media/{chapterId}/{pageIndex}` and streams PDFs over `/manga-media/{chapterId}/pdf` and `512 KB` chunks at `/manga-media/{chapterId}/pdf-chunk/{begin}/{length}` via Wails asset middleware (`main.go`, `internal/reader/media.go`, `internal/reader/pdf.go`) with `ETag` and `Cache-Control: public, max-age=3600` headers and magic-byte MIME detection (including AVIF `ftyp` brands)—no Base64 IPC overhead and **zero extracted image files written to disk**
- **384 MiB RAM-Only LRU Cache & Storage Manager**: Bounded in-memory page cache (`DefaultCacheBudgetBytes = 384 MiB` in `internal/reader/cache.go`) tracked per chapter so closing a chapter frees its cached bytes immediately, paired with automatic temp-file cleanup (`internal/reader/temp_cleanup.go`) and a Settings cache inspector (`GetStorageStats`, `ClearCache`) for RAM, temp imports, and `220×330` cover thumbnails (`internal/reader/covers.go`)
- **Single-Pass Solid Archive Streaming**:
  - **RAR / CBR (`internal/reader/rar_stream.go`)**: Uses direct random access for non-solid RAR entries and a single cancelable background sequential pass for solid RAR archives with per-page readiness signaling
  - **7z / CB7 (`internal/reader/source.go`, `internal/reader/engine.go`)**: Detects solid streams and warms pages sequentially in archive stream order with per-page `singleflight` deduplication
- **Header-Only Dimension Probing**: Probes image width/height from headers (`image.DecodeConfig` in `internal/reader/dimensions.go`) without decoding full pixels—probing `12` pages around the opening page within a `20ms` synchronous window (`4` workers) and completing remaining pages asynchronously to prevent Webtoon scrollbar jump and layout shift
- **Predictive Prefetch & Tiled PDF Rendering**: Backend prefetches the next `6` pages and warms `3` opening pages of the next queued chapter; frontend (`frontend/src/hooks/useImagePreloader.ts`, `frontend/src/pdf/pdfEngine.ts`) preloads the next `6` and previous `2` image pages via `img.decode()` inside a bounded `72`-image handle cache, renders tall Webtoon PDF pages as full-width vertical tiles (`12288px` desktop / `4096px` mobile) with fast JPEG encoding and prioritized visible-page queues, and uses CSS `content-visibility: auto`
- **Unicode & Persian-Aware Natural Sorting**: `NaturalLess` and `NaturalPathLess` (`internal/reader/sort.go`) compare numeric runs without integer overflow and recognize ASCII (`0–9`), Persian (`۰–۹`), and Arabic-Indic (`٠–٩`) digits across both filenames and folder paths

#### 📚 Library, Reading Status, Chapter Queue & History
- **My Library Browser & First-Page Poster Covers**: Add manga/comic root folders once (`libraryRoots`, managed via `LibraryView`, `WelcomeScreen`, `TitleBar`, and the `SidebarDrawer` Library tab, shortcut `L`) to browse series folders, chapter folders, archives (`.cbz`/`.zip`/`.cbr`/`.rar`/`.cb7`/`.7z`), and `.pdf` files with breadcrumbs, search, status/type/bookmark filters, sorting, and `Open All Chapters`. Automatically extracts and caches (`covers/`, `220×330` JPEG, plus on-demand PDF.js page-1 rendering) the **first page** of each comic, archive, folder, series, and PDF as its poster thumbnail across the Library, History, Open Chapters, Neighbor Chapters, and matched `AndroidLibraryModal` entries
- **Chapter & Series Reading Status (`ReadingStatus`)**: Track titles across `Unread`, `Reading`, `Completed`, `Plan to Read`, and `Dropped` with automatic progress advancement (`Unread`/`Plan`/`Reading` → `Reading` → `Completed`, while preserving manual `Dropped`/`Completed` states), page reset when marked `Unread`, status retention priority in `history.json`, and inline status menus, badges, and filter chips across `LibraryView`, `SidebarDrawer`, and `AndroidLibraryModal`
- **Multi-Chapter Queue & Undo Close**: Load multiple files, archives, PDFs, or folder chapters at once; filter open chapters by search; view page counts, format badges, and reading progress percentages; close individual chapters (`×`) with a `4.5s` deferred-close **Undo** toast, `Close Others`, or `Close All`
- **Folder Neighbor Discovery & Read Badges**: Automatically discovers adjacent chapters (`DiscoverSiblings` in `internal/reader/engine.go`) in the same parent directory on desktop (toggleable in Settings) with read/status/progress indicators
- **Reading History, Poster Shelf, Backups & SAF Recovery**: Persists up to `200` recent entries (`history.json`) deduplicated by normalized path with bookmarked and status-tagged items prioritized on capping, exact `lastPage` and `scrollRatio` resume, a featured **Continue Reading** Spotlight card and `2:3` poster cover shelf on `WelcomeScreen`, search & Bookmarks-only filters, per-entry deletion, two-step clear confirmation, versioned JSON **Backup & Restore** (`Export` and `Merge`/`Replace` import on desktop and Android SAF), and transparent Android SAF origin re-import (`AssociateSAFSource`) for cleaned temporary entries

#### 📖 Reading Experience
- **Per-Series Reader Profiles (`profiles.json`)**: Automatically saves and restores reading mode, direction, fit mode, zoom, solo cover offset, and eye-care image filters per series/comic without affecting global defaults, with an enable toggle (`perSeriesProfiles`) and 1-click Reset Profile control in `SettingsDrawer`
- **3 Reading Modes & 1-Tap Presets**:
  - **Webtoon**: Continuous vertical strip with `0px` seamless default gap (adjustable `0–40px` in Settings), configurable max content width (`480–1800px` or `Full`), and bottom overscroll **Pull-to-Next Chapter** gesture
  - **Single Page**: Centered single-page reader with direction-aware edge click/tap zones (`< 28%` / `> 72%`) and horizontal touch swipe paging
  - **Double Spread**: Two-page book view with automatic wide-page solo detection (`width > height * 1.15`), `Solo First Page (Cover)` offset toggle, horizontal swipe paging, and `LTR` / `RTL` (Manga) ordering
  - **Quick Presets & Reset**: 1-tap `Webtoon / Manhwa`, `Manga (RTL)`, and `Comic (LTR)` presets plus **Reset All Settings to Defaults**
- **Zoom, Fit & Focal Anchoring**: `Fit Width` (default), `Fit Height`, `Original 100%`, and `Custom` (`25%–300%`) zoom with focal scroll-position preservation across zoom/layout changes, `Ctrl + Wheel` smooth zoom, **Double-Tap Zoom**, and **two-finger Touch Pinch-to-Zoom** with live zoom percentage badge
- **Smooth rAF Auto-Scroll**: Frame-accurate `requestAnimationFrame` sub-pixel scroller for Webtoon mode (`20–600 px/s`, `0.5×` / `1×` / `2×` / `3×` presets) that automatically pauses on manual wheel, touch, middle-click, or scrollbar interaction, with optional auto-advance to the next chapter
- **Eye-Care Comfort Filters**: Real-time Brightness (`50%–150%`), Contrast (`50%–150%`), Warm Paper Tint (`0%–80%` sepia + warm multiply overlay), Grayscale, Invert Colors, and one-click filter reset
- **Page Strip, Live Scrubber Preview & Zen Mode**: Horizontal thumbnail strip drawer (`T`), interactive page scrubber with **live thumbnail preview popup**, jump-to-page popover, quick mode & `RTL`/`LTR` toggles in `FloatingHud`, optional page number badges, end-of-chapter navigation card, and auto-hiding **Zen Fullscreen** (`F` / `F11`)

#### 🎨 Desktop & Mobile UI
- **Frameless Desktop Titlebar & Compact Resizing**: Custom draggable titlebar (`1360×860` default, resizable down to `240×320` with persisted window geometry and a `6px` resize gutter around RTL/LTR scrollbars), adaptive `FloatingHud` (`ResizeObserver` compact pill on narrow windows), protected titlebar hitboxes, and non-interactive hidden HUD overlays (`pointer-events: none` / `inert`)
- **Responsive Android & Narrow-Viewport UI**: Floating glass header capsule and 2-row `FloatingHud`, slide-over sidebar & settings drawers with dual-edge open/close swipes, tap-to-hide HUD, true Android Immersive fullscreen with optional clock & battery status pill (`showStatusOverlay`), **Keep Screen On**, **Volume-Key Paging**, **Screen Orientation Lock** (`Auto` / `Portrait` / `Landscape`), `OpenIntentActivity` external `ACTION_VIEW`/`ACTION_SEND` handling, and `env(safe-area-inset-top)` / `env(safe-area-inset-bottom)` padding
- **Themes, Glassmorphism & Bilingual Localization**: `Dark` (*Deep Ink-Obsidian*), pure-black **`AMOLED`**, and `Light` (*Warm Archival Paper*) themes with toggleable Chrome 74+ compatible **Glassmorphism**, instant switching between **English (`LTR`)** and **Persian (`RTL`)** with bundled offline `Plus Jakarta Sans`, `Vazirmatn`, and `JetBrains Mono` fonts, and spring-like animations respecting `prefers-reduced-motion`

---

### 💻 Supported Platforms & Android Requirements

| Platform | Architecture / Target | Distribution Outputs | Requirements & Notes |
| :--- | :--- | :--- | :--- |
| **Windows** | `amd64` | `Koma-<tag>.exe`, `Koma-<tag>-windows-amd64.zip` | Windows 10/11 (WebView2 runtime); native `CGO_ENABLED=0` build |
| **Linux** | `amd64` | `Koma-<tag>-linux-amd64.tar.gz`, `.deb`, `.rpm` | **GTK4** & **WebKitGTK 6.0** (`libgtk-4-1`, `libwebkitgtk-6.0-4` / `gtk4`, `webkitgtk6.0`) |
| **macOS** | Universal (`arm64` + `amd64`) | `Koma.app` (`Koma-<tag>-macos-universal.zip`) | macOS **12.0 Monterey+** (`LSMinimumSystemVersion: 12.0.0`) |
| **Android** | Universal (`arm64-v8a` + `x86_64`) | `Koma-<tag>.apk` (`com.esmailmkh.koma`) | `minSdk 21` (Android 5.0+) · `targetSdk 36` |

> [!NOTE]
> **Android Recommendations & Behavior**: While `Koma.apk` targets `minSdk 21` (Android 5.0+), **Android 8.0+ with an up-to-date Android System WebView** is recommended for the smoothest WebP/AVIF decoding and modern CSS rendering. Because mobile apps use Android's Storage Access Framework (SAF) file picker (`Open Images` / `Open Archives` / `Open PDF`) and built-in multi-root SAF library browser, desktop-only folder picking, sibling folder scanning, and `Open Data Folder` are automatically disabled on mobile.

---

### 💾 Data Storage Paths

Koma **never extracts manga pages to disk** on desktop. Only `settings.json`, `history.json`, `profiles.json` (atomic write-sync-rename via `internal/storage/store.go`, plus optional JSON backup export/import via `SettingsDrawer`), and cached `220×330` cover thumbnails (`covers/`) are persisted inside the application data directory:

| Platform | Resolved Storage Directory | Notes |
| :--- | :--- | :--- |
| **Windows** | `%USERPROFILE%\Documents\EMKH_Apps\Koma\` | Resolved via `FOLDERID_Documents`; automatically copies legacy `Documents\EMKH_Apps\MangaReader\` files if present |
| **Linux** | `$XDG_CONFIG_HOME/EMKH_Apps/Koma/` *(if absolute)*<br />otherwise `~/Documents/EMKH_Apps/Koma/` | Falls back to `os.UserConfigDir()` or temp directory |
| **macOS** | `~/Documents/EMKH_Apps/Koma/` *(when `~/Documents` exists)*<br />otherwise `~/Library/Application Support/EMKH_Apps/Koma/` | Falls back to `os.UserConfigDir()` or temp directory |
| **Android** | `<App Private Internal Storage>/EMKH_Apps/Koma/` | Resolved via Android `Context.getFilesDir()` (`application.Mobile.StoragePath()`) |

---

### ⌨️ Keyboard & Mouse Shortcuts

#### Navigation
| Shortcut | Action |
| :--- | :--- |
| `←` / `→` or `A` / `D` | Previous / Next page *(automatically respects RTL Manga direction in Single/Double modes)* |
| `↑` / `↓` or `W` / `S` | Smooth scroll step (`±220px`) in Webtoon mode · Previous / Next page in Single/Double mode |
| `PageUp` / `PageDown` | Large scroll step (`±640px`) in Webtoon mode · Previous / Next page in Single/Double mode |
| `[` / `]` | Previous / Next chapter (open queue & folder siblings) |
| `Space` | Play / Pause auto-scroll in Webtoon mode · Next page in Single/Double mode (`Shift + Space` = Previous page) |

#### Zoom & Display
| Shortcut | Action |
| :--- | :--- |
| `+` (`=`) / `-` | Zoom in / Zoom out (`±15%`) |
| `0` | Reset zoom (`Fit Width`, `100%`) |
| `Ctrl + Wheel` *(or `Cmd + Wheel`)* | Smooth zoom (`±10%` per step) |
| `1` / `2` / `3` | Switch reading mode: `Webtoon` / `Single` / `Double` |

#### Workspace & Files
| Shortcut | Action |
| :--- | :--- |
| `B` | Toggle bookmark for current chapter |
| `L` | Toggle My Library browser |
| `M` | Toggle Chapters, Library & History sidebar |
| `T` | Toggle Page Thumbnail strip drawer |
| `G` | Toggle Reader Settings drawer |
| `F` or `F11` | Toggle Zen Fullscreen mode *(Desktop)* |
| `Ctrl + O` *(or `Cmd + O`)* | Open images or comic archives |
| `Ctrl + Shift + O` *(or `Cmd + Shift + O`)* | Open manga folder *(Desktop)* |
| `?` | Show Keyboard Shortcuts modal |
| `Esc` | Close active modal, Settings, Thumbnails, or Mobile Drawer, exit Fullscreen, or close active chapter |

#### Mouse & Touch Gestures
| Gesture | Action |
| :--- | :--- |
| **Left / Right Zone Click** | In Single/Double modes, clicking the outer `28%` edges turns pages (direction-aware for LTR/RTL) |
| **Center Tap / Click** | Toggles HUD visibility on mobile or Zen controls in Fullscreen |
| **Double-Tap Zoom** | Quick toggle zoom at tap point *(Touch / Mobile)* |
| **Horizontal Swipe** | Swipe left/right to turn pages in Single/Double modes, or swipe screen edges to open/close Sidebar & Settings drawers |
| **Pull-to-Next Chapter** | Overscroll at the bottom of Webtoon mode to advance to the next chapter |
| **Volume Keys** *(Android)* | Page turn or scroll using hardware volume buttons *(toggleable in Settings)* |
| **Double-Click Titlebar** | Maximize / Restore window *(Desktop)* |
| **Two-Finger Pinch** | Smooth Touch Pinch-to-Zoom (`25%–300%`) with focal scroll anchor preservation |
| **Drag & Drop** | Drop folders, `.cbz`/`.cbr`/`.cb7`/`.zip`/`.rar`/`.7z` archives, `.pdf` files, or images anywhere *(Desktop)* |

---

### 🧱 Tech Stack & Architecture

| Layer | Technology / Package | Purpose |
| :--- | :--- | :--- |
| **Runtime & Shell** | Go `1.26.0` · Wails `v3.1.0` (`@wailsio/runtime 3.1.0`) | Native Desktop & Android app lifecycle, dialogs, file drop, HTTP asset middleware |
| **Archive Engines** | `archive/zip` · `rardecode/v2 v2.4.6` · `sevenzip v1.6.5` | Direct & solid-stream extraction for ZIP/CBZ, RAR/CBR, and 7z/CB7 |
| **PDF Engine** | Pure-Go PDF parser/streamer (`internal/reader/pdf.go`) · `pdfjs-dist 4.10.38` | `512 KB` chunked HTTP streaming & DPR-aware tiled canvas rendering |
| **Image Probing** | `image` (`gif`, `jpeg`, `png`) · `golang.org/x/image v0.48.0` (`bmp`, `webp`) | Zero-pixel-decode header dimension probing |
| **Frontend UI** | React `19.1.0` · TypeScript `5.6+` · Tailwind CSS `3.4.19` · Vite `7.0+` · `lucide-react` | Chrome 74+ compatible responsive viewport, glass drawers, HUD & bilingual UI |
| **Bundled Fonts** | `@fontsource/plus-jakarta-sans` · `@fontsource/vazirmatn` · `@fontsource/jetbrains-mono` | 100% offline typography for English, Persian, and tabular counters |
| **Build Orchestration** | `wails3` Taskfiles (`Taskfile.yml`, `build/*/Taskfile.yml`) · Gradle `9.2.1` / AGP `9.0.1` | Cross-platform desktop packaging & universal Android APK/AAB builds |

<details>
<summary>📁 Project Directory Layout</summary>

```text
.
├── .github/
│   ├── workflows/build.yml            # 4-OS CI & Draft GitHub Release pipeline
│   └── scripts/
│       ├── generate_release_notes.py  # Automated CHANGELOG.md + git release notes generator
│       └── test_generate_release_notes.py # Unit tests for release notes generator
├── docs/                              # Bilingual README promo banners (EN & FA)
├── scripts/
│   └── bump_version.py                # Single-source VERSION sync/check script across all manifests
├── AGENTS.md                          # Versioning & build/test guidelines
├── CHANGELOG.md                       # Keep a Changelog version history
├── VERSION                            # Single source of truth for app version
├── main.go                            # Wails v3 app bootstrap, /manga-media/ middleware, window hooks
├── service.go                         # KomaService Go<->JS bindings, dialogs, file drop & platform info
├── Taskfile.yml                       # Root Wails v3 task dispatcher
├── go.mod                             # Go 1.26.0 module & archive/image dependencies
├── internal/
│   ├── models/types.go                # Shared data models & DefaultReaderSettings
│   ├── reader/
│   │   ├── cache.go                   # 384 MiB byte-bounded per-chapter LRU cache
│   │   ├── covers.go                  # On-demand 220x330 first-page JPEG cover extractor & cache
│   │   ├── dimensions.go              # Header-only image dimension decoder
│   │   ├── engine.go                  # Chapter opening, sibling discovery, prefetch & sync dim probing
│   │   ├── formats.go                 # Image/archive/PDF extension checks, junk filter & MIME detection
│   │   ├── library.go                 # Multi-root library scanner for series, chapters, archives & PDFs
│   │   ├── media.go                   # /manga-media HTTP streamer for pages, covers & libpdf range chunks
│   │   ├── pdf.go                     # Pure-Go PDF parser, XRef/page-tree scanner & 64 KB range streamer
│   │   ├── rar_stream.go              # Direct non-solid + single-pass solid RAR/CBR stream manager
│   │   ├── sort.go                    # Unicode & Persian/Arabic digit natural sorting
│   │   ├── source.go                  # Disk, ZIP, 7z, and RAR chapter source adapters + magic-byte sniffing
│   │   ├── temp_cleanup.go            # Automatic cleanup of inactive wails-picker / SAF temp files
│   │   └── zip_chapters.go            # Multi-chapter folder splitting across ZIP, RAR & 7z archives
│   └── storage/
│       ├── store.go                   # Atomic settings.json, history.json, profiles.json & backup export/import
│       ├── documents_windows.go       # Windows FOLDERID_Documents resolver
│       ├── documents_other.go         # Linux ($XDG_CONFIG_HOME / ~/Documents) & macOS resolver
│       └── documents_android.go       # Android internal files directory resolver
├── frontend/
│   ├── package.json                   # React 19, Tailwind CSS v3, PDF.js, Vite 7 & Fontsource fonts
│   └── src/
│       ├── App.tsx                    # Workspace state, shortcuts, Zen mode & Wails resize/drop guards
│       ├── style.css                  # Light/Dark/AMOLED tokens, RTL/LTR rules, glassmorphism & animations
│       ├── api/wailsBridge.ts         # Wails v3 service bridge + browser preview fallback
│       ├── pdf/pdfEngine.ts           # PDF.js range-transport tiled canvas renderer & page cache
│       ├── components/                # TitleBar, LibraryView, CoverThumb, ReadingStatusControl, Drawers, HUD & Modals
│       ├── hooks/                     # useImagePreloader, usePdfLibraryCovers, useAutoScroll, useKeyboardShortcuts & Swipes
│       └── i18n/                      # Complete English (en.ts) & Persian (fa.ts) translations
└── build/
    ├── config.yml                     # Wails v3 app metadata & .cbz/.cbr/.cb7 file associations
    ├── appicon.png                    # Application icon
    ├── Taskfile.yml                   # Shared build, bindings & icon tasks
    ├── windows/                       # Windows icon, manifest, NSIS & MSIX packaging tasks
    ├── linux/                         # Linux .desktop, AppImage & nfpm (.deb/.rpm) packaging
    ├── darwin/                        # macOS universal bundle, Info.plist & DMG packaging
    └── android/                       # Gradle project (compileSdk 36, minSdk 21) & NDK build tasks
```

</details>

---

### 🛠️ Building from Source

#### Common Prerequisites
- **Go** `1.26+`
- **Node.js** `22+` (with `npm`)
- **Wails v3 CLI** `v3.1.0`:
  ```bash
  go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0
  ```
- Install frontend dependencies:
  ```bash
  cd frontend && npm ci && cd ..
  ```

#### Live Development & Testing
```bash
# Run Go unit tests and static analysis
go test -v -count=1 ./internal/...
go vet ./...

# Start live development mode (Vite on port 9245 + hot reload)
wails3 dev
```

#### Platform Builds

##### Windows (`amd64`)
- Requires **WebView2 Runtime** (preinstalled on Windows 10/11).
```powershell
wails3 build
# Output: bin/Koma.exe
```

##### Linux (`amd64` — Binary, `.deb`, `.rpm`)
- Install **GTK4** and **WebKitGTK 6.0** development headers (Ubuntu 24.04+ / Debian 13+):
```bash
sudo apt-get update
sudo apt-get install -y --no-install-recommends \
  build-essential \
  pkg-config \
  libgtk-4-dev \
  libwebkitgtk-6.0-dev

wails3 build
wails3 task linux:generate:deb
wails3 task linux:generate:rpm
# Outputs: bin/Koma, bin/Koma.deb, bin/Koma.rpm
```

##### macOS (`Universal arm64 + amd64`)
- Requires **Xcode Command Line Tools** (targets macOS `12.0+`):
```bash
wails3 task darwin:package:universal
# Output: bin/Koma.app (Universal arm64 + x86_64)
```

##### Android (`Universal APK: arm64-v8a + x86_64`)
- Built on Linux/macOS with **JDK 21** (required by AGP `9.0.1` / Gradle `9.2.1`), **Android SDK 36** (`platform-tools`, `platforms;android-36`, `build-tools;36.0.0`), and **Android NDK `29.0.14206865`**:
```bash
export ANDROID_HOME="$HOME/Android/Sdk"
export ANDROID_NDK_HOME="$ANDROID_HOME/ndk/29.0.14206865"

wails3 task android:package:fat
# Output: bin/Koma.apk (includes lib/arm64-v8a/libwails.so & lib/x86_64/libwails.so)
```

> [!TIP]
> For single-architecture `arm64` Android builds or Play Store AAB bundles, run `wails3 task android:package` or `wails3 task android:bundle:fat`. Release builds automatically sign with `ANDROID_KEYSTORE_FILE`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD` when set, falling back to the debug keystore for local testing.

---

### ⚙️ CI/CD & GitHub Actions Releases

[`.github/workflows/build.yml`](.github/workflows/build.yml) runs only on manual dispatch: **Actions → Build and Release → Run workflow**. It tests and packages all four platforms and can create a **Draft GitHub Release**:

| Job | Runner | Verification & Outputs |
| :--- | :--- | :--- |
| `prepare` | `ubuntu-latest` | Runs `bump_version.py --check` & `test_generate_release_notes.py`, resolves `tag` (`v<version>`) from `release_tag` or [`VERSION`](VERSION), and guards published releases |
| `build-windows` | `windows-latest` | Runs `go test` + `go vet`, builds `Koma-<tag>.exe` & `Koma-<tag>-windows-amd64.zip` |
| `build-linux` | `ubuntu-24.04` | Installs GTK4 + WebKitGTK 6.0, runs tests/vet, packages `Koma-<tag>-linux-amd64.tar.gz`, `.deb`, `.rpm` |
| `build-macos` | `macos-latest` | Runs tests/vet, builds universal `.app` (`lipo` + `codesign --verify`), packages `Koma-<tag>-macos-universal.zip` |
| `build-android` | `ubuntu-24.04` | JDK 21 + SDK 36 + NDK `29.0.14206865`, verifies `arm64-v8a` & `x86_64` in `Koma-<tag>.apk` + `GOOS=android go vet` |
| `release` (`Create Draft GitHub Release`) | `ubuntu-latest` | Runs when `create_draft_release` is enabled and all 4 builds pass; generates `SHA256SUMS.txt` and release notes, then creates/updates a **draft** release (`draft: true`) |

**Draft Release & Automated Notes Behavior**:
- **Manual `workflow_dispatch` Options**:
  - `create_draft_release` (`boolean`, default `true`): creates or updates a Draft GitHub Release once all 4 platform builds succeed.
  - `release_tag` (`string`, default `''`): optional tag name (e.g., `v1.2.3`); defaults to `v<version>` parsed from [`VERSION`](VERSION). When `release_tag` is left empty, CI queries the GitHub Releases API and stops with an error if a **published** non-draft release already exists for that tag so manual reruns never un-publish a live release.
- **Automated Release Notes**: [`.github/scripts/generate_release_notes.py`](.github/scripts/generate_release_notes.py) combines exact version highlights from [`CHANGELOG.md`](CHANGELOG.md) (without falling back to `[Unreleased]`), Conventional-Commit grouped `git log` entries since the previous `v*` tag, a `Full Changelog` compare link, and a Downloads & Checksums asset guide, while keeping the release in `draft: true` for review before publishing.

**Android release signing**: GitHub Actions signs with `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD` from repository secrets when configured, and falls back to a cached debug keystore when none of those secrets are set (if only some secrets are set, CI stops with an error). Use the same signing key for all permanent updates. Each new workflow run gets a higher Android `versionCode`; for a local release build, set `ANDROID_VERSION_CODE` higher than the version you want to update.

---

### 👤 Author

**E.MKH** (`esmail-mkh`)

- GitHub: [https://github.com/esmail-mkh](https://github.com/esmail-mkh)
- Telegram: [https://t.me/EsMailMKH](https://t.me/EsMailMKH)
- Support & Donate (Iranian Card · Visa · PayPal · Crypto): [https://daramet.com/esmailmkh](https://daramet.com/esmailmkh)

---

## 🇮🇷 فارسی

### ✨ معرفی کوما

<p align="center">
  <img src="docs/koma-banner-fa.webp" alt="بنر معرفی برنامه کوما (Koma)" width="100%" />
</p>

**کوما (Koma)** (نسخه `1.2.3`، شناسه `com.esmailmkh.koma`) یک مانگاخوان، وبتون‌خوان، کمیک‌خوان و PDFخوان آفلاین و پرسرعت است که با **Go 1.26**، **Wails v3.1.0**، **React 19**، **TypeScript** و **Tailwind CSS v3** توسعه یافته است.

کوما با تمرکز بر سرعت، تمرکز و خواندن طولانی‌مدت روی دسکتاپ و اندروید طراحی شده است. تصاویر، آرشیوها و فایل‌های PDF بدون استخراج فایل موقت روی حافظه ذخیره‌سازی، مستقیماً از رم و دیسک استریم می‌شوند و امکاناتی مانند چیدمان پیوسته `0px` وبتون، اسکرول خودکار نرم، فیلترهای محافظ چشم، طراحی شیشه‌ای (Glassmorphism) در پوسته‌های تاریک، `AMOLED` و روشن، و رابط کاربری دوزبانه فارسی (راست‌به‌چپ با فونت آفلاین `Vazirmatn`) و انگلیسی را در اختیار شما می‌گذارد.

---

### 🚀 امکانات و ویژگی‌ها

#### 📦 فرمت‌های پشتیبانی‌شده و باز کردن فایل‌ها
- **تصاویر**: `.png`، `.jpg`، `.jpeg`، `.webp`، `.gif`، `.bmp`، `.avif`
- **آرشیوها و تفکیک چندچپتری**: `.cbz`، `.zip`، `.cbr`، `.rar`، `.cb7`، `.7z` با تشخیص فرمت از روی Magic Bytes (`RAR4`/`RAR5`، `7z` و `ZIP` حتی در صورت نام‌گذاری اشتباه پسوند)، تفکیک خودکار پوشه‌های چندچپتری در همه فرمت‌های آرشیو (`internal/reader/source.go` و `internal/reader/zip_chapters.go`) و ثبت فایل‌های مرتبط سیستمی برای `.cbz`، `.cbr` و `.cb7`
- **پشتیبانی بومی از PDF**: باز کردن و استریم فایل‌های `.pdf` (`internal/reader/pdf.go` و `frontend/src/pdf/pdfEngine.ts`) همراه با تشخیص فایل‌های رمزگذاری‌شده، ساخت خودکار تصویر جلد صفحه اول و باز کردن مستقیم با برنامه / مرورگر SAF در اندروید (`application/pdf`)
- **پوشه‌ها و مجموعه‌چپترهای تودرتو**: باز کردن مستقیم پوشه تصاویر یک چپتر یا باز کردن پوشه اصلی یک مجموعه که شامل زیرپوشه‌ها و/یا فایل‌های آرشیو چپترها است (با پشتیبانی از Symlink و حذف خودکار فایل‌های اضافه سیستم‌عامل مانند `__MACOSX`، `._*`، `.DS_Store`، `Thumbs.db` و `desktop.ini`)
- **کشیدن و رها کردن (Drag & Drop) و کتابخانه اندروید**: رها کردن پوشه، آرشیو، PDF یا تصاویر در هر نقطه از پنجره دسکتاپ، انتخاب از طریق پنجره استاندارد سیستم (`Ctrl + O` و `Ctrl + Shift + O`) یا مرور پوشه‌های پین‌شده در مرورگر اختصاصی کتابخانه SAF اندروید (`AndroidLibraryModal`)

#### ⚡ معماری سریع بدون فایل موقت (Zero-Temp-Disk)
- **استریم مستقیم HTTP و PDF بازه‌ای**: صفحات تصویر از مسیر `/manga-media/{chapterId}/{pageIndex}` و فایل‌های PDF از `/manga-media/{chapterId}/pdf` و بازه‌های `512 KB` در مسیر `/manga-media/{chapterId}/pdf-chunk/{begin}/{length}` (`main.go`، `internal/reader/media.go` و `internal/reader/pdf.go`) با هدرهای `ETag` و `Cache-Control: public, max-age=3600` و تشخیص نوع تصویر از روی بایت‌های اولیه (شامل `AVIF`) سرو می‌شوند؛ بدون سربار Base64 در IPC و **بدون نوشتن هیچ تصویر موقتی روی دیسک**
- **کش هوشمند ۳۸۴ مگابایتی در رم و مدیریت حافظه**: کش محدود ۳۸۴ مگابایتی (`DefaultCacheBudgetBytes` در `internal/reader/cache.go`) به تفکیک هر چپتر مدیریت می‌شود و با بستن چپتر بلافاصله آزاد می‌گردد؛ همراه با پاک‌سازی خودکار فایل‌های موقت ایمپورت (`internal/reader/temp_cleanup.go`) و بخش مشاهده و پاک‌سازی کش رم، فایل موقت و جلدهای `220×330` در تنظیمات (`GetStorageStats`، `ClearCache`، `internal/reader/covers.go`)
- **استریم تک‌مرحله‌ای آرشیوهای Solid**:
  - **RAR / CBR (`internal/reader/rar_stream.go`)**: دسترسی تصادفی سریع برای آرشیوهای عادی و یک گذر پس‌زمینه قابل لغو برای آرشیوهای Solid RAR با همگام‌سازی سطح صفحه
  - **7z / CB7 (`internal/reader/source.go` و `internal/reader/engine.go`)**: تشخیص آرشیوهای Solid و استخراج ترتیبی بر اساس جریان آرشیو همراه با جلوگیری از پردازش تکراری درخواست‌های هم‌زمان (`singleflight`)
- **تشخیص ابعاد تصویر فقط از هدر**: خواندن طول و عرض تصاویر با `image.DecodeConfig` (`internal/reader/dimensions.go`) بدون دیکد کامل پیکسل‌ها — بررسی سریع `12` صفحه نخست در بازه زمانی `20ms` (با `4` پردازشگر هم‌زمان) و ادامه بررسی سایر صفحات در پس‌زمینه برای جلوگیری از پرش اسکرول در حالت وبتون
- **پیش‌بارگذاری هوشمند و رندر کاشی‌کاری‌شده PDF**: بک‌اند `6` صفحه بعدی و `3` صفحه ابتدایی چپتر بعدی را آماده می‌کند و فرانت‌اند (`frontend/src/hooks/useImagePreloader.ts` و `frontend/src/pdf/pdfEngine.ts`) تا `72` تصویر دیکدشده (`img.decode()`) را برای `6` صفحه پیش‌رو و `2` صفحه قبلی نگه می‌دارد و صفحات بلند وبتون در PDF را با کاشی‌های عمودی تمام‌عرض (`12288px` دسکتاپ / `4096px` موبایل)، کدگذاری سریع JPEG و صف اولویت‌دار صفحهٔ قابل مشاهده رندر می‌کند (همراه با بهینه‌سازی CSS `content-visibility: auto`)
- **مرتب‌سازی عددی هوشمند با پشتیبانی از اعداد فارسی**: توابع `NaturalLess` و `NaturalPathLess` (`internal/reader/sort.go`) نام فایل‌ها و پوشه‌ها را به‌صورت طبیعی (`ch2` پیش از `ch10`) و با پشتیبانی کامل از ارقام انگلیسی (`0–9`)، فارسی (`۰–۹`) و عربی (`٠–٩`) مرتب می‌کنند

#### 📚 کتابخانه، وضعیت خواندن، صف چپترها و تاریخچه
- **بخش کتابخانه (Library) و جلد خودکار از صفحه اول**: افزودن یک‌باره پوشه‌های کتابخانه (`libraryRoots` از طریق `LibraryView`، صفحه خوش‌آمد، نوار عنوان و تب کتابخانه در سایدبار با میانبر `L`) برای مرور سری‌ها، پوشه‌های چپتر، آرشیوها (`.cbz`/`.zip`/`.cbr`/`.rar`/`.cb7`/`.7z`) و فایل‌های `.pdf` همراه با نوار مسیر، جستجو، فیلترهای نوع/وضعیت/نشان‌شده، مرتب‌سازی و دکمه «باز کردن همه چپترها». کوما به‌صورت خودکار **صفحه اول** هر کمیک، آرشیو، پوشه، سری و PDF را استخراج و کش (`covers/` با ابعاد `220×330`) کرده و به‌عنوان تصویر جلد در کتابخانه، تاریخچه، چپترهای باز و هم‌جوار و موارد منطبق در کتابخانه SAF اندروید نمایش می‌دهد
- **وضعیت خواندن چپتر و سری (`ReadingStatus`)**: پیگیری وضعیت مطالعه در ۵ حالت (`خوانده‌نشده`، `در حال خواندن`، `خوانده‌شده`، `در صف مطالعه`، `رهاشده`) با ارتقای خودکار حین مطالعه (بدون بازنویسی وضعیت‌های دستی `رهاشده` و `خوانده‌شده`)، بازنشانی صفحه با انتخاب `خوانده‌نشده`، اولویت نگهداری در تاریخچه و منوها، نشانگرها و فیلترهای وضعیت در نمای کتابخانه دسکتاپ (`LibraryView`)، سایدبار (`SidebarDrawer`) و کتابخانه اندروید (`AndroidLibraryModal`)
- **صف چندچپتری و بازگردانی بستن (Undo)**: باز کردن هم‌زمان چندین فایل، آرشیو، PDF یا پوشه، جستجو در چپترها، مشاهده تعداد صفحات، نوع منبع و درصد پیشرفت خواندن، با دکمه بستن تکی (`×`) همراه با اعلان `4.5` ثانیه‌ای «بازگردانی»، `بستن بقیه` و `بستن همه`
- **شناسایی خودکار چپترهای هم‌جوار (`DiscoverSiblings`)**: یافتن خودکار چپترهای موجود در همان پوشه در نسخه دسکتاپ (قابل تنظیم در بخش تنظیمات) همراه با نشان وضعیت، خوانده‌شده و درصد پیشرفت
- **تاریخچه، قفسه پوستری، پشتیبان‌گیری و بازگشت هوشمند SAF**: ذخیره خودکار تا `200` چپتر اخیر در `history.json` (با اولویت حفظ موارد نشان‌شده و وضعیت‌دار)، بازگشت دقیق به آخرین صفحه و نسبت اسکرول (`scrollRatio`)، کارت برجسته «ادامه آخرین مطالعه» و قفسه پوستری `2:3` در صفحه اصلی، جستجو و فیلتر `نشان‌شده‌ها`، حذف تکی و تأیید دومرحله‌ای پاک‌سازی، **پشتیبان‌گیری و بازیابی کامل JSON** (با حالت‌های ادغام/جایگزینی در دسکتاپ و ذخیره SAF در اندروید) و بازیابی خودکار مبدا SAF در اندروید (`AssociateSAFSource`) برای فایل‌های موقت پاک‌شده

#### 📖 تجربه خواندن و شخصی‌سازی
- **پروفایل تنظیمات اختصاصی هر سری (`profiles.json`)**: ذخیره و اعمال خودکار حالت مطالعه، جهت ورق‌زدن، تناسب تصویر، زوم، تک‌صفحه‌بودن جلد و فیلترهای محافظ چشم به‌تفکیک هر سری یا کمیک بدون تغییر تنظیمات عمومی، همراه با کلید فعال/غیرفعال‌سازی و بازنشانی تک‌کلیکی پروفایل در بخش تنظیمات (`SettingsDrawer`)
- **۳ حالت نمایش و پیش‌تنظیم‌های سریع**:
  - **وبتون پیوسته (Webtoon)**: نمایش عمودی با فاصله پیش‌فرض `0px` (قابل تنظیم از `0` تا `40px`)، حداکثر عرض قابل تنظیم (`480px` تا `1800px` یا `تمام عرض`) و ژست کشیدن انتهای چپتر برای رفتن به چپتر بعدی (`Pull-to-Next`)
  - **تک‌صفحه‌ای (Single)**: نمایش متمرکز تک‌صفحه‌ای با نواحی کلیک/لمس راست‌چین و چپ‌چین (`28%` کناری صفحه) و ورق‌زدن لمسی افقی (Swipe)
  - **دوصفحه‌ای (Double)**: نمایش کتابی با تشخیص هوشمند صفحات عریض (`width > height * 1.15`)، گزینه `نمایش تکی صفحه جلد اول`، ورق‌زدن افقی و انتخاب جهت `چپ به راست (LTR)` یا `راست به چپ (مانگا RTL)`
  - **پیش‌تنظیم و بازنشانی**: اعمال یک‌لمسی حالت‌های `وبتون / مانهوا`، `مانگا (RTL)` و `کمیک (LTR)` و دکمه بازنشانی همه تنظیمات به پیش‌فرض
- **بزرگ‌نمایی و حفظ موقعیت اسکرول**: حالت‌های `تطبیق با عرض` (پیش‌فرض)، `تطبیق با ارتفاع`، `اندازه واقعی ۱۰۰٪` و `دلخواه` (`25%` تا `300%`) همراه با حفظ دقیق نقطه کانونی خواندن، زوم با `Ctrl + اسکرول ماوس`، **بزرگ‌نمایی با دو بار ضربه (Double-Tap Zoom)** و **بزرگ‌نمایی دو انگشتی لمسی (Pinch-to-Zoom)** در موبایل
- **اسکرول خودکار نرم (rAF Auto-Scroll)**: حرکت پیوسته و روان در حالت وبتون با سرعت قابل تنظیم (`20` تا `600 px/s` و پیش‌تنظیم‌های `0.5×`، `1×`، `2×` و `3×`)، توقف خودکار با اسکرول دستی، لمس یا کلیک وسط، و امکان `رفتن خودکار به چپتر بعدی در انتهای چپتر`
- **فیلترهای محافظ چشم**: تنظیم لحظه‌ای روشنایی (`50%–150%`)، کنتراست (`50%–150%`)، گرمای رنگ / کاغذ گرم (`0%–80%`)، حالت سیاه‌وسفید، معکوس‌سازی رنگ‌ها و بازنشانی سریع
- **نوار بندانگشتی، پیش‌نمایش اسلایدر و حالت تمام‌صفحه (Zen)**: نوار افقی پیش‌نمایش صفحات (`T`)، اسلایدر پایین همراه با **کارت پیش‌نمایش زنده صفحه** حین کشیدن، دکمه‌های سریع تغییر حالت مطالعه و جهت `RTL/LTR`، پنجره پرش به صفحه، نمایش اختیاری شماره صفحه روی تصاویر، کارت پایان چپتر و حالت تمام‌صفحه با پنهان شدن خودکار کنترل‌ها (`F` / `F11`)

#### 🎨 رابط کاربری دسکتاپ و موبایل
- **نوار عنوان اختصاصی و تغییر اندازهٔ پنجره تا `240×320`**: پنجره پیش‌فرض `1360×860` با قابلیت کوچک‌سازی تا `240×320`، ذخیره اندازه و وضعیت پنجره، حاشیه `6px` برای تغییر اندازه بدون تداخل با اسکرول‌بار RTL/LTR، تطبیق خودکار نوار ابزار پایین (`ResizeObserver`)، محافظت از ناحیه کلیک دکمه‌های پنجره و غیرفعال‌سازی کامل کنترل‌های HUD هنگام پنهان‌بودن (`pointer-events: none` / `inert`)
- **طراحی واکنش‌گرا و امکانات اختصاصی اندروید**: هدر کپسولی شیشه‌ای و نوار ابزار دو ردیفه، منوهای کشویی (`Drawer`) با سوایپ دوطرفه لبه صفحه برای باز و بسته کردن سایدبار و تنظیمات، مخفی‌سازی ابزارها با لمس وسط صفحه، تمام‌صفحه واقعی (`Immersive`) همراه با کپسول اختیاری ساعت و درصد باتری (`showStatusOverlay`)، روشن ماندن صفحه حین مطالعه (`KeepScreenOn`)، ورق‌زدن با دکمه‌های صدا، قفل چرخش صفحه (`خودکار` / `عمودی` / `افقی`)، باز کردن مستقیم فایل از تلگرام و برنامه‌های دیگر (`OpenIntentActivity`) و رعایت حاشیه ناچ (`safe-area-inset`)
- **پوسته‌ها، طراحی شیشه‌ای و تایپوگرافی آفلاین**: پوسته‌های **تاریک**، تمام‌مشکی **AMOLED** و **روشن** همراه با رابط کاربری شیشه‌ای (`Glassmorphism` قابل فعال/غیرفعال‌سازی، سازگار با Chrome 74+)، زبان **فارسی (RTL)** و **انگلیسی (LTR)** با فونت‌های توکار و آفلاین `Vazirmatn`، `Plus Jakarta Sans` و `JetBrains Mono` و انیمیشن‌های نرم مطابق `prefers-reduced-motion`

---

### 💻 پلتفرم‌های پشتیبانی‌شده و نیازمندی‌های اندروید

| پلتفرم | معماری / هدف | خروجی‌های انتشار | پیش‌نیازها و نکات |
| :--- | :--- | :--- | :--- |
| **ویندوز (Windows)** | `amd64` | `Koma-<tag>.exe` و `Koma-<tag>-windows-amd64.zip` | ویندوز 10/11 (دارای WebView2)؛ ساخت بدون نیاز به CGO |
| **لینوکس (Linux)** | `amd64` | `Koma-<tag>-linux-amd64.tar.gz`، `.deb`، `.rpm` | نیازمند **GTK4** و **WebKitGTK 6.0** (`libgtk-4-1` و `libwebkitgtk-6.0-4` یا `gtk4` و `webkitgtk6.0`) |
| **مک‌اواس (macOS)** | یونیورسال (`arm64` + `amd64`) | `Koma.app` (`Koma-<tag>-macos-universal.zip`) | macOS **12.0 Monterey** یا جدیدتر (`LSMinimumSystemVersion: 12.0.0`) |
| **اندروید (Android)** | یونیورسال (`arm64-v8a` + `x86_64`) | `Koma-<tag>.apk` (`com.esmailmkh.koma`) | `minSdk 21` (اندروید 5.0+) · `targetSdk 36` |

> [!NOTE]
> **نکات مهم نسخه اندروید**: اگرچه کمینه نسخه پشتیبانی‌شده `minSdk 21` (اندروید 5.0 به بالا) است، برای بهترین عملکرد در نمایش تصاویر `WebP`/`AVIF` و رندر روان رابط کاربری، **اندروید 8.0 به بالا با System WebView به‌روز** پیشنهاد می‌شود. در اندروید انتخاب فایل از طریق فایل‌پیکر سیستمی اندروید (`باز کردن تصاویر` / `آرشیوها` / `PDF`) و مرورگر کتابخانه چندپوشه‌ای SAF انجام می‌شود و قابلیت‌های مخصوص دسکتاپ مانند انتخاب پوشه مستقیم، شناسایی پوشه‌های هم‌جوار و باز کردن پوشه داده به‌طور خودکار غیرفعال هستند.

---

### 💾 مسیر ذخیره اطلاعات

کوما **هیچ صفحه مانگایی را روی دسکتاپ استخراج نمی‌کند**. فقط فایل‌های سبک تنظیمات، تاریخچه و پروفایل‌ها (`settings.json`، `history.json` و `profiles.json` به‌صورت اتمیک در `internal/storage/store.go` همراه با امکان خروجی و بازیابی فایل پشتیبان JSON از بخش تنظیمات) و تصاویر بندانگشتی کش‌شده جلدها (`220×330` در پوشه `covers/`) در مسیر داده برنامه ذخیره می‌شوند:

| پلتفرم | مسیر ذخیره داده‌ها | توضیحات |
| :--- | :--- | :--- |
| **ویندوز** | `%USERPROFILE%\Documents\EMKH_Apps\Koma\` | دریافت از طریق `FOLDERID_Documents`؛ انتقال خودکار داده‌های نسخه قدیمی `EMKH_Apps\MangaReader` در صورت وجود |
| **لینوکس** | `$XDG_CONFIG_HOME/EMKH_Apps/Koma/` *(در صورت مسیر مطلق)*<br />در غیر این صورت `~/Documents/EMKH_Apps/Koma/` | در صورت نبود، بازگشت به `os.UserConfigDir()` |
| **مک‌اواس** | `~/Documents/EMKH_Apps/Koma/` *(در صورت وجود `~/Documents`)*<br />در غیر این صورت `~/Library/Application Support/EMKH_Apps/Koma/` | در صورت نبود، بازگشت به `os.UserConfigDir()` |
| **اندروید** | `<حافظه داخلی خصوصی برنامه>/EMKH_Apps/Koma/` | از طریق `Context.getFilesDir()` در اندروید |

---

### ⌨️ میانبرهای صفحه‌کلید، ماوس و لمس

#### ناوبری و جابه‌جایی
| میانبر | عملکرد |
| :--- | :--- |
| `←` / `→` یا `A` / `D` | صفحه قبلی / بعدی *(در حالت تک‌صفحه‌ای و دوصفحه‌ای به‌طور خودکار با جهت RTL مانگا هماهنگ می‌شود)* |
| `↑` / `↓` یا `W` / `S` | اسکرول نرم (`±220px`) در حالت وبتون · صفحه قبلی / بعدی در حالت تک‌صفحه‌ای و دوصفحه‌ای |
| `PageUp` / `PageDown` | اسکرول سریع (`±640px`) در حالت وبتون · صفحه قبلی / بعدی در حالت تک‌صفحه‌ای و دوصفحه‌ای |
| `[` / `]` | چپتر قبلی / بعدی (در صف چپترهای باز و هم‌جوار) |
| `Space` | شروع یا توقف اسکرول خودکار در وبتون · صفحه بعدی در حالت صفحه‌ای (`Shift + Space` = صفحه قبلی) |

#### بزرگ‌نمایی و حالت نمایش
| میانبر | عملکرد |
| :--- | :--- |
| `+` (`=`) / `-` | بزرگ‌نمایی / کوچک‌نمایی (`±15%`) |
| `0` | بازگردانی بزرگ‌نمایی (`تطبیق با عرض`، `100%`) |
| `Ctrl + اسکرول ماوس` *(یا `Cmd + Wheel`)* | بزرگ‌نمایی نرم (`±10%` در هر حرکت) |
| `1` / `2` / `3` | تغییر حالت خواندن: `وبتون پیوسته` / `تک‌صفحه‌ای` / `دوصفحه‌ای` |

#### محیط کار و فایل‌ها
| میانبر | عملکرد |
| :--- | :--- |
| `B` | نشانه‌گذاری یا حذف نشان چپتر فعلی |
| `L` | باز و بسته کردن بخش کتابخانه |
| `M` | باز و بسته کردن نوار کناری چپترها، کتابخانه و تاریخچه |
| `T` | باز و بسته کردن نوار بندانگشتی صفحات |
| `G` | باز و بسته کردن پنل تنظیمات خواندن |
| `F` یا `F11` | ورود/خروج از حالت تمام‌صفحه بدون حاشیه (Zen) *(دسکتاپ)* |
| `Ctrl + O` *(یا `Cmd + O`)* | باز کردن تصاویر یا آرشیوهای کمیک |
| `Ctrl + Shift + O` *(یا `Cmd + Shift + O`)* | باز کردن پوشه مانگا *(دسکتاپ)* |
| `?` | نمایش پنجره راهنمای میانبرها |
| `Esc` | بستن پنجره فعال، تنظیمات، نوار بندانگشتی یا منوی موبایل، خروج از تمام‌صفحه یا بستن چپتر فعال |

#### تعاملات ماوس و لمس
| حرکت | عملکرد |
| :--- | :--- |
| **کلیک در لبه‌های چپ و راست** | در حالت تک‌صفحه‌ای و دوصفحه‌ای، کلیک در `28%` کناری صفحه ورق می‌زند (هماهنگ با LTR/RTL) |
| **لمس یا کلیک در مرکز صفحه** | نمایش/مخفی کردن نوار ابزار در موبایل یا حالت تمام‌صفحه |
| **دابل‌تپ روی صفحه (Double-Tap)** | بزرگ‌نمایی سریع در نقطه لمس *(موبایل / لمسی)* |
| **سوایپ افقی (Swipe)** | ورق‌زدن در حالت تک‌صفحه و دوصفحه، یا باز و بسته کردن سایدبار و تنظیمات با کشیدن لبه‌های صفحه |
| **کشیدن انتهای وبتون (Pull-to-Next)** | کشیدن به بالا در انتهای حالت وبتون برای رفتن به چپتر بعدی |
| **دکمه‌های فیزیکی صدا** *(اندروید)* | ورق‌زدن یا اسکرول صفحات با کلیدهای ولوم *(قابل تنظیم در بخش تنظیمات)* |
| **دابل‌کلیک روی نوار عنوان** | بزرگ‌نمایی / بازگردانی اندازه پنجره *(دسکتاپ)* |
| **بزرگ‌نمایی دو انگشتی (Pinch)** | زوم لمسی (`25%` تا `300%`) همراه با حفظ موقعیت خواندن |
| **کشیدن و رها کردن (Drag & Drop)** | باز کردن فوری پوشه، آرشیو، فایل PDF یا تصاویر در دسکتاپ |

---

### 🧱 پشته فناوری و معماری پروژه

| بخش | فناوری / کتابخانه | نقش در برنامه |
| :--- | :--- | :--- |
| **هسته و پوسته بومی** | Go `1.26.0` · Wails `v3.1.0` (`@wailsio/runtime 3.1.0`) | چرخه عمر برنامه روی دسکتاپ و اندروید، دیالوگ فایل، Drag & Drop و میدل‌ویر استریم مدیا |
| **موتور آرشیوها** | `archive/zip` · `rardecode/v2 v2.4.6` · `sevenzip v1.6.5` | خواندن مستقیم و استریم تک‌گذره آرشیوهای ZIP/CBZ، RAR/CBR و 7z/CB7 |
| **موتور PDF** | پردازشگر و استریمر بومی Go (`internal/reader/pdf.go`) · `pdfjs-dist 4.10.38` | استریم بازه‌ای `512 KB` PDF و رندر کاشی‌کاری‌شده با وضوح متناسب در مرورگر |
| **تشخیص ابعاد تصویر** | `image` (`gif`, `jpeg`, `png`) · `golang.org/x/image v0.48.0` (`bmp`, `webp`) | خواندن ابعاد تصویر فقط از هدر بدون نیاز به دیکد کامل تصویر |
| **رابط کاربری** | React `19.1.0` · TypeScript `5.6+` · Tailwind CSS `3.4.19` · Vite `7.0+` · `lucide-react` | رندر صفحات سازگار با Chrome 74+، منوهای شیشه‌ای، نوار ابزار شناور و رابط کاربری دوزبانه |
| **فونت‌های توکار آفلاین** | `@fontsource/plus-jakarta-sans` · `@fontsource/vazirmatn` · `@fontsource/jetbrains-mono` | تایپوگرافی کاملاً آفلاین برای فارسی، انگلیسی و اعداد مونو |
| **سیستم ساخت** | `wails3` (`Taskfile.yml`, `build/*/Taskfile.yml`) · Gradle `9.2.1` / AGP `9.0.1` | بسته‌بندی خودکار برای ۴ سیستم‌عامل و ساخت APK/AAB اندروید |

<details>
<summary>📁 ساختار فایل‌ها و پوشه‌های پروژه</summary>

```text
.
├── .github/
│   ├── workflows/build.yml            # پایپ‌لاین CI/CD برای ۴ سیستم‌عامل و پیش‌نویس انتشار گیت‌هاب
│   └── scripts/
│       ├── generate_release_notes.py  # اسکریپت خودکار تولید توضیحات انتشار از CHANGELOG.md و git
│       └── test_generate_release_notes.py # تست‌های واحد اسکریپت تولید توضیحات انتشار
├── docs/                              # بنرهای معرفی دوزبانه در README (انگلیسی و فارسی)
├── scripts/
│   └── bump_version.py                # اسکریپت همگام‌سازی و بررسی یکپارچه شماره نسخه از VERSION
├── AGENTS.md                          # راهنمای نسخه‌گذاری و بررسی‌های ساخت/تست
├── CHANGELOG.md                       # تاریخچه تغییرات نسخه‌ها (Keep a Changelog)
├── VERSION                            # مرجع واحد شماره نسخه برنامه
├── main.go                            # راه‌اندازی Wails v3، میدل‌ویر /manga-media/ و هوک‌های پنجره
├── service.go                         # سرویس KomaService متصل به فرانت‌اند، دیالوگ‌ها و اطلاعات پلتفرم
├── Taskfile.yml                       # تسک‌فایل اصلی Wails v3
├── go.mod                             # وابستگی‌های ماژول Go 1.26.0
├── internal/
│   ├── models/types.go                # مدل‌های داده و تنظیمات پیش‌فرض
│   ├── reader/
│   │   ├── cache.go                   # کش LRU مبتنی بر رم با سقف ۳۸۴ مگابایت
│   │   ├── covers.go                  # استخراج در لحظه و کش صفحه اول به‌عنوان جلد (220x330 JPEG)
│   │   ├── dimensions.go              # خواندن ابعاد از هدر فایل‌های تصویر
│   │   ├── engine.go                  # باز کردن چپترها، چپترهای هم‌جوار، پیش‌بارگذاری و بررسی ابعاد
│   │   ├── formats.go                 # بررسی فرمت‌های تصویر/آرشیو/PDF، فیلتر فایل‌های زائد و MIME
│   │   ├── library.go                 # اسکنر چندپوشه‌ای کتابخانه برای سری‌ها، چپترها، آرشیوها و PDFها
│   │   ├── media.go                   # هندلر استریم HTTP برای صفحات، جلدها و بازه‌های libpdf
│   │   ├── pdf.go                     # پردازشگر، اسکنر درخت صفحات و استریمر ۶۴ کیلوبایتی PDF در Go
│   │   ├── rar_stream.go              # مدیریت استریم آرشیوهای RAR/CBR عادی و Solid
│   │   ├── sort.go                    # مرتب‌سازی عددی طبیعی با پشتیبانی از ارقام فارسی و عربی
│   │   ├── source.go                  # آداپتورهای دیسک، ZIP، 7z و RAR + تشخیص بایت جادویی
│   │   ├── temp_cleanup.go            # پاک‌سازی خودکار فایل‌های موقت غیرفعال wails-picker و SAF
│   │   └── zip_chapters.go            # تفکیک چپترهای چندگانه و پوشه‌های تودرتو درون فایل‌های ZIP، RAR و 7z
│   └── storage/
│       ├── store.go                   # ذخیره‌سازی اتمیک settings.json، history.json و profiles.json + Backup/Restore
│       ├── documents_windows.go       # مسیریابی FOLDERID_Documents در ویندوز
│       ├── documents_other.go         # مسیریابی لینوکس و مک‌اواس
│       └── documents_android.go       # مسیریابی حافظه داخلی اختصاصی اندروید
├── frontend/
│   ├── package.json                   # پکیج‌های React 19، Tailwind CSS v3، PDF.js، Vite 7 و Fontsource
│   └── src/
│       ├── App.tsx                    # مدیریت وضعیت برنامه، میانبرها، حالت Zen و کنترل رویدادهای پنجره
│       ├── style.css                  # توکن‌های رنگ روشن/تاریک/AMOLED، قوانین RTL/LTR و طراحی شیشه‌ای
│       ├── api/wailsBridge.ts         # پل ارتباطی با Wails v3 و حالت پیش‌نمایش مرورگر
│       ├── pdf/pdfEngine.ts           # موتور رندر کانواس کاشی‌کاری‌شده PDF.js و کش صفحات
│       ├── components/                # TitleBar، LibraryView، CoverThumb، ReadingStatusControl، کشوها، HUD و مودال‌ها
│       ├── hooks/                     # هوک‌های پیش‌بارگذاری، جلد PDF، اسکرول خودکار، میانبرها و سوایپ
│       └── i18n/                      # ترجمه‌های کامل انگلیسی (en.ts) و فارسی (fa.ts)
└── build/
    ├── config.yml                     # تنظیمات پروژه Wails v3 و فایل‌های مرتبط (.cbz/.cbr/.cb7)
    ├── appicon.png                    # آیکون برنامه
    ├── Taskfile.yml                   # تسک‌های مشترک ساخت فرانت‌اند، بایندینگ و آیکون
    ├── windows/                       # تنظیمات آیکون، مانیفست و بسته‌بندی NSIS/MSIX ویندوز
    ├── linux/                         # فایل .desktop و پیکربندی AppImage / .deb / .rpm
    ├── darwin/                        # پیکربندی باندل یونیورسال macOS و DMG
    └── android/                       # پروژه Gradle (compileSdk 36، minSdk 21) و ساخت کتابخانه NDK
```

</details>

---

### 🛠️ اجرا و ساخت از سورس (Build from Source)

#### پیش‌نیازهای مشترک
- **Go** نسخه `1.26` یا بالاتر
- **Node.js** نسخه `22` یا بالاتر (به همراه `npm`)
- نصب ابزار **Wails v3 CLI** نسخه `v3.1.0`:
  ```bash
  go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0
  ```
- نصب وابستگی‌های فرانت‌اند:
  ```bash
  cd frontend && npm ci && cd ..
  ```

#### اجرای حالت توسعه و تست‌ها
```bash
# اجرای تست‌های واحد و بررسی کد Go
go test -v -count=1 ./internal/...
go vet ./...

# اجرای برنامه در حالت توسعه (Vite روی پورت 9245)
wails3 dev
```

#### دستورات ساخت برای هر سیستم‌عامل

##### ویندوز (`amd64`)
- نیازمند **WebView2 Runtime** (به‌طور پیش‌فرض در ویندوز 10 و 11 نصب است).
```powershell
wails3 build
# خروجی: bin/Koma.exe
```

##### لینوکس (`amd64` — باینری، `.deb` و `.rpm`)
- نصب کتابخانه‌های **GTK4** و **WebKitGTK 6.0** (در اوبونتو 24.04+ / دبیان 13+):
```bash
sudo apt-get update
sudo apt-get install -y --no-install-recommends \
  build-essential \
  pkg-config \
  libgtk-4-dev \
  libwebkitgtk-6.0-dev

wails3 build
wails3 task linux:generate:deb
wails3 task linux:generate:rpm
# خروجی‌ها: bin/Koma، bin/Koma.deb و bin/Koma.rpm
```

##### مک‌اواس (`Universal arm64 + amd64`)
- نیازمند **Xcode Command Line Tools** (حداقل هدف macOS `12.0`):
```bash
wails3 task darwin:package:universal
# خروجی: bin/Koma.app (باینری یونیورسال برای Apple Silicon و Intel)
```

##### اندروید (`APK یونیورسال: arm64-v8a + x86_64`)
- قابل ساخت روی لینوکس یا مک‌اواس با **JDK 21** (لازم برای AGP `9.0.1` و Gradle `9.2.1`)، **Android SDK 36** (`platform-tools`، `platforms;android-36`، `build-tools;36.0.0`) و **Android NDK `29.0.14206865`**:
```bash
export ANDROID_HOME="$HOME/Android/Sdk"
export ANDROID_NDK_HOME="$ANDROID_HOME/ndk/29.0.14206865"

wails3 task android:package:fat
# خروجی: bin/Koma.apk (دارای کتابخانه‌های بومی arm64-v8a و x86_64)
```

> [!TIP]
> برای ساخت تک‌معماری `arm64` از `wails3 task android:package` و برای خروجی AAB از `wails3 task android:bundle:fat` استفاده کنید. در صورت تنظیم متغیرهای محیطی `ANDROID_KEYSTORE_FILE`، `ANDROID_KEYSTORE_PASSWORD`، `ANDROID_KEY_ALIAS` و `ANDROID_KEY_PASSWORD` خروجی با کلید اصلی امضا می‌شود و در غیر این صورت برای تست با کلید دیباگ امضا خواهد شد.

---

### ⚙️ یکپارچه‌سازی مداوم و پیش‌نویس انتشار (GitHub Actions CI/CD)

گردش کار [`.github/workflows/build.yml`](.github/workflows/build.yml) فقط به‌صورت دستی از مسیر **Actions → Build and Release → Run workflow** اجرا می‌شود. هر چهار پلتفرم را تست و بسته‌بندی می‌کند و می‌تواند پیش‌نویس انتشار بسازد:

| جاب (Job) | اجراکننده | بررسی‌ها و خروجی‌ها |
| :--- | :--- | :--- |
| `prepare` | `ubuntu-latest` | اجرای `bump_version.py --check` و `test_generate_release_notes.py`، تعیین `tag` (`v<version>`) از `release_tag` یا [`VERSION`](VERSION) و محافظت از انتشارهای نهایی‌شده |
| `build-windows` | `windows-latest` | اجرای `go test` و `go vet`، ساخت `Koma-<tag>.exe` و `Koma-<tag>-windows-amd64.zip` |
| `build-linux` | `ubuntu-24.04` | نصب GTK4 و WebKitGTK 6.0، اجرای تست‌ها، تولید `Koma-<tag>-linux-amd64.tar.gz`، `.deb` و `.rpm` |
| `build-macos` | `macos-latest` | اجرای تست‌ها، ساخت باندل یونیورسال با بررسی `lipo` و `codesign`، تولید `Koma-<tag>-macos-universal.zip` |
| `build-android` | `ubuntu-24.04` | تنظیم JDK 21 + SDK 36 + NDK `29.0.14206865`، بررسی وجود هر دو ABI در `Koma-<tag>.apk` و `go vet` اندروید |
| `release` (`Create Draft GitHub Release`) | `ubuntu-latest` | در صورت فعال بودن `create_draft_release` و پس از موفقیت هر ۴ جاب اجرا می‌شود؛ `SHA256SUMS.txt` و توضیحات انتشار را می‌سازد و **پیش‌نویس انتشار** (`draft: true`) را ثبت یا به‌روزرسانی می‌کند |

**جزئیات پیش‌نویس انتشار و تولید خودکار توضیحات**:
- **گزینه‌های اجرای دستی (`workflow_dispatch`)**:
  - `create_draft_release` (بولی، پیش‌فرض `true`): پس از موفقیت هر ۴ ساخت، یک پیش‌نویس انتشار (Draft Release) در گیت‌هاب ایجاد یا به‌روزرسانی می‌کند.
  - `release_tag` (`رشته`، پیش‌فرض خالی `''`): نام تگ دلخواه (مثلاً `v1.2.3`)؛ در صورت خالی بودن به‌طور خودکار از `v<version>` در [`VERSION`](VERSION) خوانده می‌شود. اگر `release_tag` خالی باشد و از قبل یک انتشار نهایی‌شده (غیرپیش‌نویس) برای آن تگ وجود داشته باشد، جاب با خطا متوقف می‌شود تا اجرای دستی باعث بازگشت نسخه منتشرشده به حالت پیش‌نویس نشود.
- **تولید خودکار توضیحات نسخه**: اسکریپت [`.github/scripts/generate_release_notes.py`](.github/scripts/generate_release_notes.py) بخش دقیق نسخه از [`CHANGELOG.md`](CHANGELOG.md) (بدون بازگشت به `[Unreleased]`)، کامیت‌های دسته‌بندی‌شده از تگ قبلی تا `HEAD`، لینک مقایسه تغییرات و راهنمای فایل‌های دانلود و چک‌سام‌ها را آماده کرده و در پیش‌نویس (`draft: true`) قرار می‌دهد تا پیش از انتشار نهایی بررسی شود.

**امضای نسخهٔ انتشار اندروید**: گیت‌هاب اکشنز در صورت تنظیم سکرت‌های `ANDROID_KEYSTORE_BASE64`، `ANDROID_KEYSTORE_PASSWORD`، `ANDROID_KEY_ALIAS` و `ANDROID_KEY_PASSWORD` در مخزن از کلید اصلی شما استفاده می‌کند و اگر هیچ‌کدام تنظیم نشده باشند، به‌صورت خودکار از کلید دیباگ (همراه با کش گیت‌هاب اکشنز) استفاده می‌کند (در صورت ناقص بودن سکرت‌ها، بیلد با خطا متوقف می‌شود). برای پایداری دائمی امضا در همهٔ به‌روزرسانی‌ها از یک keystore ثابت استفاده کنید. هر اجرای جدید گردش کار `versionCode` بالاتری می‌گیرد؛ برای ساخت نسخهٔ انتشار به‌صورت محلی، `ANDROID_VERSION_CODE` را بالاتر از شمارهٔ نسخه‌ای که می‌خواهید به‌روزرسانی کنید تنظیم کنید.

---

### 👤 سازنده و توسعه‌دهنده

**E.MKH** (`esmail-mkh`)

- گیت‌هاب: [https://github.com/esmail-mkh](https://github.com/esmail-mkh)
- تلگرام: [https://t.me/EsMailMKH](https://t.me/EsMailMKH)
- حمایت مالی از توسعه (درگاه ریالی شتاب · ویزا · پی‌پال · کریپتو): [https://daramet.com/esmailmkh](https://daramet.com/esmailmkh)

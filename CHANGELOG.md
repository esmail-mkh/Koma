# Changelog

All notable changes to **Koma** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.1.0] - 2026-12-01

### Added
- **Glassmorphism UI & Edge-to-Edge Android Framing**: Added progressive Glassmorphism surface tokens (`.glass-panel`, `.glass-bar`, `.glass-card`, `.mr-ambient-aura`) across Light, Dark, and AMOLED themes with Chrome 74+ fallbacks and a toggleable `glassmorphism` setting, plus translucent edge-to-edge system bars and automatic Android `WindowInsets` (`--koma-safe-top`/`bottom`) injection.
- **AMOLED Theme, Quick Presets & Reader Controls**: Added pure-black `AMOLED` theme, 1-tap Reading Presets (`Webtoon`, `Manga RTL`, `Comic LTR`), third `Double-Tap Zoom`, horizontal touch swipe paging (`Single`/`Double`), and Android hardware volume-key paging.
- **Chapter Covers, Continue Spotlight & Cache Manager**: Generated `220x330` JPEG chapter cover thumbnails (`/manga-media/cover/{id}.jpg`), added featured **Continue Reading** Spotlight card, chapter/history search filters, sibling chapter read/progress badges, per-entry history deletion, cancelable opening/imports (`open-progress`), and RAM/Temp/Cover cache inspection & clearing (`GetStorageStats`, `ClearCache`).
- **Native Android SAF Library Browser & Back Navigation**: Added multi-root Android SAF folder browser (`AndroidLibraryModal` + `KomaLibraryManager.java`) with breadcrumbs, search, and cancelable progress bars, plus `OnBackPressedCallback` Back navigation, `KeepScreenOn`, and true Immersive mode.

### Changed
- **Mobile Navigation Chrome & Floating HUD**: Redesigned the mobile `TitleBar` into a sleek floating glass capsule during reading with centered chapter/page readout, larger `40px` touch targets, an Overflow (`⋯`) menu with theme/language switchers, and a 2-row mobile `FloatingHud` with improved `ThumbnailDrawer` spacing.
- **CI Release Flow & APK Version Alignment**: Bumped all platform manifests and app version metadata to `1.1.0`, wired `ANDROID_VERSION_NAME` into Gradle, and made manual `workflow_dispatch` runs skip draft release creation (while keeping platform builds enabled) if an already-published tag is resolved from defaults.

### 🇮🇷 فارسی

#### ✨ امکانات جدید
- **طراحی شیشه‌ای (Glassmorphism) و نمایشگر سراسری Edge-to-Edge در اندروید**: اضافه شدن سیستم طراحی شیشه‌ای در سه تم روشن، تاریک و `AMOLED` همراه با سازگاری کامل برای WebView اندروید ۱۰ (`Chrome 74+`)، کلید فعال/غیرفعال‌سازی در تنظیمات، نوارهای سیستم نیمه‌شفاف و تزریق خودکار حاشیه‌های ایمن `WindowInsets` در اندروید.
- **تم AMOLED، پیش‌تنظیم‌های سریع و ژست‌های لمسی پیشرفته**: افزوده شدن پوستهٔ تمام‌مشکی `AMOLED`، پیش‌تنظیم‌های سریع (`وبتون`، `مانگا RTL`، `کمیک LTR`)، بزرگ‌نمایی با دو بار ضربه (Double-Tap Zoom)، ورق‌زدن افقی لمسی و ورق‌زدن با دکمه‌های فیزیکی صدا در اندروید.
- **تامبنیل جلد، کارت ادامهٔ مطالعه و مدیریت حافظه**: ساخت خودکار تصویر جلد چپترها (`220x330` JPEG)، کارت برجستهٔ «ادامهٔ آخرین مطالعه»، جستجو در چپترها و تاریخچه، نمایش وضعیت خوانده‌شده/پیشرفت چپترهای هم‌جوار، حذف تکی از تاریخچه، بارگذاری قابل‌لغو و مشاهده/پاکسازی کش رم، کش موقت و جلدها.
- **مرورگر کتابخانهٔ اختصاصی اندروید و ناوبری Back**: جایگزینی دیالوگ قدیمی اندروید با مرورگر درون‌برنامه‌ای چندپوشه‌ای SAF، مدیریت دکمهٔ و ژست Back بومی (`OnBackPressedCallback`)، روشن ماندن صفحه حین مطالعه و تمام‌صفحهٔ واقعی (Immersive).

#### 🔄 تغییرات
- **بازطراحی هدر و نوار ابزار موبایل**: تبدیل نوار بالای موبایل هنگام مطالعه به کپسول شیشه‌ای شناور همراه با نمایشگر عنوان و صفحه در مرکز، دکمه‌های لمسی بزرگ‌تر، منوی جمع‌وجور `⋯` و نوار کنترل دو ردیفهٔ پایین صفحه با فاصلهٔ استاندارد بالای کشوی بندانگشتی‌ها.
- **ارتقای نسخه به ۱.۱.۰ و بهبود جریان انتشار CI**: هم‌سان‌سازی نسخهٔ `1.1.0` در تمامی پلتفرم‌ها و اپلیکیشن اندروید، همراه با جلوگیری بدون خطا از بازنویسی انتشارهای منتشرشده در اجراهای دستی GitHub Actions.

## [1.0.0] - 2026-12-01

### Added
- **Wails v3.1.0 Desktop & Android Runtime**: Migrated Koma to Wails `v3.1.0` (`@wailsio/runtime`, Go `1.26.0`, React `19.1.0`, Tailwind CSS `3.4.19`) with unified `Taskfile.yml` / `build/config.yml` orchestration across Windows (`amd64`), Linux (`amd64` binary, `.deb`, `.rpm` via GTK4 / WebKitGTK 6.0), macOS Universal (`arm64` + `amd64`, macOS `12.0+`), and Android Universal (`arm64-v8a` + `x86_64`, `minSdk 21` / `targetSdk 36`).
- **Zero-Temp-Disk Media Streaming & RAM LRU Cache**: Direct `/manga-media/{chapterId}/{pageIndex}` HTTP streaming with `ETag`, `Cache-Control`, and magic-byte MIME detection (including AVIF), backed by a `384 MiB` byte-bounded RAM-only LRU cache (`DefaultCacheBudgetBytes`) tracked per chapter, header-only dimension probing (`image.DecodeConfig`), and predictive backend/frontend (`img.decode()`, 72-image handle cache) preloading.
- **Archives, Solid Streams, Multi-Chapter ZIPs & Series Queue**: Native reading for `.cbz`/`.zip`, `.cbr`/`.rar`, `.cb7`/`.7z`, folders, multi-chapter folders inside `.zip` archives, and nested series directories with single-pass cancelable background streaming for solid RAR (`rardecode/v2`), sequential `singleflight` warming for solid 7z (`sevenzip`), OS junk filtering (`__MACOSX`, `._*`, `.DS_Store`, `Thumbs.db`, `desktop.ini`), `.cbz`/`.cbr`/`.cb7` desktop file associations, and Unicode/Persian/Arabic-Indic natural sorting.
- **Reader Modes, Pinch-to-Zoom, Auto-Scroll & Eye-Care Filters**: Webtoon continuous mode, Single Page, and Double Spread (auto wide-page solo, cover solo toggle, LTR/RTL manga direction); focal scroll anchoring across zoom/layout changes; two-finger touch pinch-to-zoom (`25%–300%`) and `Ctrl + Wheel`; `requestAnimationFrame` auto-scroll (`20–600 px/s`) with auto-pause on manual input; Brightness, Contrast, Warm Paper Tint, Grayscale, and Invert filters; thumbnail strip drawer, page jump popover, Zen fullscreen, and smooth animations respecting `prefers-reduced-motion`.
- **Bilingual English (`LTR`) / Persian (`RTL`) Interface & Android UX**: Complete EN/FA UI with bundled offline `Plus Jakarta Sans`, `Vazirmatn`, and `JetBrains Mono` fonts, Light & Dark themes, responsive mobile drawers, sidebar edge-swipe gestures, tap-to-hide HUD, `safe-area-inset` padding, native Android SAF library browser, and Android system "Open With" (`ACTION_VIEW`) / Share (`ACTION_SEND`) archive opening.
- **4-OS GitHub Actions CI & Draft Release Pipeline**: Automated multi-platform builds and verification (`go test`, `go vet`, `lipo`/`codesign`, dual-ABI APK checks, `apksigner verify`), versioned CI build/release artifact names (`Koma-<tag>.*`), incremental CI `versionCode`, release keystore signing with cached debug keystore fallback, `SHA256SUMS.txt` generation, and bilingual Draft GitHub Releases with automated changelog and commit notes.

### Changed
- **App Identity & Storage Migration**: Renamed application to **Koma** (`com.esmailmkh.koma`) with high-contrast manga emblem icons and atomic `settings.json` / `history.json` persistence (up to `200` history entries prioritizing bookmarks) under `Documents\EMKH_Apps\Koma` (Windows `FOLDERID_Documents`), `$XDG_CONFIG_HOME` / `~/Documents` (Linux), `~/Documents` / `~/Library/Application Support` (macOS), and `Context.getFilesDir()` (Android), automatically migrating data from legacy `Documents\EMKH_Apps\MangaReader` non-destructively.
- **Persian Reader Terminology**: Refined Persian UI copy to use natural reader terms (`خواندن` and `چپتر`).

### Fixed
- **Seamless Webtoon Stitching**: Defaulted Webtoon page gap to `0px` and eliminated subpixel seams between consecutive vertical pages.
- **Frameless Titlebar Hitboxes**: Prevented `:active` scaling from shrinking button hitboxes and guarded against Wails frameless resize-border interception so Minimize, Maximize/Restore, and Close respond cleanly across full edges and corners.
- **Android 10 WebView Compatibility**: Switched CSS compilation to Chrome 74+ compatible output (`Tailwind CSS v3`, `--koma-vh` viewport fallback, `[dir="ltr"]`/`[dir="rtl"]` physical offsets, and ES2019 JS transpilation) so layout, drawers, and buttons render cleanly on older Android WebViews.

### 🇮🇷 فارسی

#### ✨ امکانات جدید
- **موتور دسکتاپ و اندروید مبتنی بر Wails v3.1.0**: مهاجرت کامل کوما به `Wails v3.1.0` (`@wailsio/runtime`، Go `1.26.0`، React `19.1.0`، Tailwind CSS `3.4.19`) همراه با پیکربندی یکپارچهٔ `Taskfile.yml` / `build/config.yml` برای ویندوز (`amd64`)، لینوکس (باینری `amd64` و بسته‌های `.deb` و `.rpm` با GTK4 / WebKitGTK 6.0)، مک‌اواس یونیورسال (`arm64` + `amd64`، نسخهٔ `12.0+`) و اندروید یونیورسال (`arm64-v8a` + `x86_64`، `minSdk 21` / `targetSdk 36`).
- **استریم بدون فایل موقت و کش هوشمند LRU در رم**: استریم مستقیم صفحات از مسیر `/manga-media/{chapterId}/{pageIndex}` با پشتیبانی از `ETag`، `Cache-Control` و تشخیص دقیق نوع تصویر با Magic Bytes (از جمله `AVIF`)، کش محدودشده در رم با سقف `384 MiB` (`DefaultCacheBudgetBytes`) به تفکیک هر چپتر، خواندن ابعاد صرفاً از هدر تصاویر (`image.DecodeConfig`) و پیش‌بارگذاری هوشمند سمت بک‌اند و فرانت‌اند (`img.decode()` و کش ۷۲ هندل تصویر).
- **آرشیوها، استریم Solid، چپترهای تو در تو در ZIP و صف سری‌ها**: خواندن مستقیم فرمت‌های `.cbz`/`.zip`، `.cbr`/`.rar`، `.cb7`/`.7z`، پوشه‌ها، پوشه‌های چپتر درون فایل‌های `.zip` و دایرکتوری‌های سری؛ استریم تک‌گذره و قابل لغو در پس‌زمینه برای آرشیوهای Solid RAR (`rardecode/v2`)، گرم‌کردن متوالی `singleflight` برای Solid 7z (`sevenzip`)، فیلتر فایل‌های زاید سیستم‌عامل (`__MACOSX`، `._*`، `.DS_Store`، `Thumbs.db`، `desktop.ini`)، ثبت پسوند `.cbz`/`.cbr`/`.cb7` در دسکتاپ و مرتب‌سازی طبیعی یونیکد با پشتیبانی از اعداد فارسی و عربی.
- **حالت‌های مطالعه، زوم لمسی، اسکرول خودکار و فیلترهای محافظ چشم**: حالت پیوستهٔ وبتون، تک‌صفحه‌ای و دوصفحه‌ای (تشخیص خودکار صفحات عریض، گزینهٔ تک‌صفحه بودن جلد و جهت خواندن LTR/RTL)؛ حفظ دقیق نقطهٔ کانونی اسکرول هنگام تغییر زوم یا چیدمان؛ زوم دو انگشتی لمسی (`25%–300%`) و `Ctrl + Wheel`؛ اسکرول خودکار نرم با `requestAnimationFrame` (`20–600 px/s`) و توقف موقت هنگام اسکرول دستی؛ فیلترهای روشنایی، کنتراست، ته‌رنگ گرم کاغذ، سیاه‌وسفید و معکوس رنگ؛ کشوی بندانگشتی‌ها، پاپ‌آور پرش سریع به صفحه، تمام‌صفحهٔ بدون مزاحمت (Zen) و انیمیشن‌های سازگار با `prefers-reduced-motion`.
- **رابط کاربری دوزبانه فارسی (`RTL`) / انگلیسی (`LTR`) و تجربهٔ موبایل اندروید**: رابط کاربری کامل فارسی و انگلیسی همراه با فونت‌های آفلاین `Plus Jakarta Sans`، `Vazirmatn` و `JetBrains Mono`، تم روشن و تاریک، کشوهای واکنش‌گرا در موبایل، ژست کشیدن لبهٔ صفحه برای باز کردن سایدبار، لمس صفحه برای مخفی‌کردن HUD، فاصله‌گذاری ایمن `safe-area-inset`، مرورگر کتابخانهٔ SAF اندروید و باز کردن مستقیم آرشیوها از منوی «Open with» (`ACTION_VIEW`) و «Share» (`ACTION_SEND`) اندروید.
- **پایپ‌لاین ساخت ۴ سیستم‌عامل و پیش‌نویس انتشار در GitHub Actions**: ساخت و راستی‌آزمایی خودکار روی هر چهار سیستم‌عامل (`go test`، `go vet`، بررسی `lipo`/`codesign`، بررسی هر دو ABI و `apksigner verify` در APK)، نام‌گذاری نسخه‌دار خروجی‌ها و فایل‌های انتشار (`Koma-<tag>.*`)، افزایش خودکار `versionCode` اندروید در هر اجرا، امضا با کلید اصلی انتشار یا کلید دیباگ کش‌شده در نبود سکرت‌ها، تولید `SHA256SUMS.txt` و ایجاد پیش‌نویس انتشار دوزبانه همراه با یادداشت‌های خودکار نسخه.

#### 🔄 تغییرات
- **هویت برنامه و انتقال داده‌های قدیمی**: تغییر نام برنامه به **کوما (Koma)** (`com.esmailmkh.koma`) با آیکون اختصاصی، ذخیره‌سازی اتمی `settings.json` و `history.json` (تا ۲۰۰ مورد تاریخچه با اولویت‌دادن به بوکمارک‌ها) در مسیر `Documents\EMKH_Apps\Koma` در ویندوز (`FOLDERID_Documents`)، `$XDG_CONFIG_HOME` / `~/Documents` در لینوکس، `~/Documents` / `~/Library/Application Support` در مک‌اواس و `Context.getFilesDir()` در اندروید همراه با انتقال خودکار و بدون حذف داده‌ها از مسیر قدیمی `Documents\EMKH_Apps\MangaReader`.
- **اصلاح واژگان فارسی خواننده**: استفاده از اصطلاحات طبیعی‌تر و روان `خواندن` و `چپتر` در سراسر رابط کاربری فارسی.

#### 🐛 رفع باگ‌ها
- **اتصال بی‌درز صفحات وبتون**: تنظیم فاصلهٔ پیش‌فرض وبتون روی `0px` و حذف درزهای زیرپیکسلی بین صفحات متوالی.
- **اصلاح محدودهٔ کلیک دکمه‌های نوار عنوان**: جلوگیری از کوچک‌شدن ناحیهٔ کلیک در حالت `:active` و تداخل حاشیهٔ تغییر اندازهٔ پنجرهٔ بدون قاب Wails، تا دکمه‌های Minimize، Maximize/Restore و Close در تمام لبه‌ها و گوشه‌ها به‌درستی عمل کنند.
- **سازگاری کامل با WebView اندروید ۱۰**: تنظیم خروجی CSS و JS فرانت‌اند برای Chrome 74 به بالا (`Tailwind CSS v3`، مقدار جایگزین `vh` برای `dvh`، کلاس‌های فیزیکی `[dir="ltr"]`/`[dir="rtl"]` و ترنسپایل ES2019) تا استایل‌ها و دکمه‌ها روی نسخه‌های قدیمی‌تر WebView اندروید ۱۰ بدون نقص نمایش داده شوند.

[Unreleased]: https://github.com/esmail-mkh/Koma/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/esmail-mkh/Koma/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/esmail-mkh/Koma/releases/tag/v1.0.0

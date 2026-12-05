# Changelog

All notable changes to **Koma** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.2.3] - 2026-12-05

### Added
- **Chapter & Series Reading Status (`unread`, `reading`, `completed`, `plan`, `dropped`)**: Added explicit and auto-inferred reading statuses persisted in `history.json` (`SetReadingStatus`, `EffectiveReadingStatus`, `autoAdvanceReadingStatus`) that advance `unread`/`plan`/`reading` items automatically as you read without overriding manual `dropped` or `completed` states, reset progress to page `0` when marked `unread`, prioritize status-tagged items in history retention, and add quick status menus, status pills, and filter chips (`StatusMenuButton`, `StatusPill`) across `LibraryView`, `SidebarDrawer`, and `AndroidLibraryModal`.
- **Per-Series Reader Profiles (`profiles.json`, `SeriesProfile`)**: Added automatic per-series reader configuration profiles (storing `readerMode`, `readingDirection`, `fitMode`, `zoom`, `coverOffset`, and eye-care `filters` per series/standalone path key in `profiles.json`), automatically attaching saved preferences when switching between series while keeping global settings untouched, along with a toggle (`perSeriesProfiles`) and 1-click Reset Profile control in `SettingsDrawer`.
- **Full Backup & Restore (`ExportBackup` / `ImportBackup`)**: Added versioned JSON backup export and import covering settings, library roots, reading history, bookmarks, reading statuses, and per-series profiles via native desktop Save/Open dialogs (`ExportBackupDialog`, `ImportBackupDialog`) and Android Storage Access Framework saving (`MainActivity.exportBackupFile`), supporting both **Merge** and **Replace** restore modes in `SettingsDrawer`.

### Changed
- **Single-Source Version Management (`VERSION` + `scripts/bump_version.py`)**: Centralized the application version in `VERSION` (embedded via `//go:embed VERSION` in `service.go`, injected via `__APP_VERSION__` in `frontend/vite.config.ts`, read by `build/android/app/build.gradle` and `.github/workflows/build.yml`) and added `scripts/bump_version.py` (`--patch`/`--minor`/`--major`/`--sync`/`--check`) to keep all platform manifests (`build/config.yml`, macOS `Info*.plist`, Linux `nfpm.yaml`, Windows `info.json`/MSIX/NSIS/manifest, `README.md`, and `CHANGELOG.md`) synchronized; bumped the release version from `1.2.2` to `1.2.3` (Android fallback `versionCode` `4` → `5`).

### Fixed
- **Android Auto-Scroll Stopping on HUD Toggle Tap**: Replaced immediate `touchstart` cancellation in `useAutoScroll` (`frontend/src/hooks/useAutoScroll.ts`) with touch-movement tracking (`TOUCH_SCROLL_SLOP_PX = 12`) so tapping the reader to hide or show the HUD on Android keeps auto-scroll running while manual touch drags/scrolls still interrupt it, and scoped the `pointerdown` scrollbar edge check to `mouse` pointers (handling both RTL and LTR scrollbars) so edge taps on touch screens do not stop auto-scroll.

### 🇮🇷 فارسی

#### ✨ امکانات جدید
- **وضعیت خواندن چپتر و سری (`ReadingStatus`)**: افزودن ۵ وضعیت خواندن (`خوانده‌نشده`، `در حال خواندن`، `خوانده‌شده`، `در صف مطالعه`، `رهاشده`) با ذخیره پایدار و همگام‌سازی خودکار حین مطالعه (`SetReadingStatus` / `autoAdvanceReadingStatus`) بدون بازنویسی وضعیت‌های دستی `رهاشده` و `خوانده‌شده`، صفر شدن صفحه با انتخاب `خوانده‌نشده`، اولویت نگهداری در تاریخچه و افزودن منوی انتخاب وضعیت، نشانگر وضعیت و فیلترهای وضعیت در نمای کتابخانه دسکتاپ (`LibraryView`)، سایدبار (`SidebarDrawer`) و کتابخانه اندروید (`AndroidLibraryModal`).
- **پروفایل تنظیمات اختصاصی هر سری (`profiles.json`)**: ذخیره و اعمال خودکار تنظیمات خواندن اختصاصی برای هر مانگا/کمیک (شامل حالت مطالعه، جهت ورق‌زدن، تناسب تصویر، زوم، تک‌صفحه‌بودن جلد و فیلترهای محافظ چشم) هنگام جابه‌جایی بین سری‌ها بدون تغییر تنظیمات عمومی، همراه با کلید فعال/غیرفعال‌سازی و دکمه بازنشانی پروفایل سری فعال در تنظیمات (`SettingsDrawer`).
- **پشتیبان‌گیری و بازیابی کامل داده‌ها (`Backup & Restore`)**: افزودن خروجی و بازیابی فایل پشتیبان JSON شامل تنظیمات، پوشه‌های کتابخانه، تاریخچه، نشانک‌ها، وضعیت‌های خواندن و پروفایل سری‌ها روی دسکتاپ (دیالوگ‌های بومی ذخیره و بازکردن فایل) و اندروید (`ACTION_CREATE_DOCUMENT` در SAF) با دو حالت **ادغام (Merge)** و **جایگزینی (Replace)**.

#### 🔄 تغییرات
- **مدیریت متمرکز شماره نسخه (`VERSION` و `scripts/bump_version.py`)**: متمرکزسازی نسخه برنامه در فایل `VERSION` (خوانده‌شده به‌صورت خودکار توسط `service.go` با `go:embed`، `frontend/vite.config.ts`، Gradle اندروید و گردش کار GitHub Actions) و افزودن اسکریپت `scripts/bump_version.py` برای همگام‌سازی و بررسی خودکار تمامی فایل‌های نسخه و بسته‌بندی پلتفرم‌ها؛ ارتقای نسخه برنامه از `1.2.2` به `1.2.3` (و `versionCode` پیش‌فرض اندروید از `4` به `5`) برای انتشار.

#### 🐛 رفع باگ‌ها
- **جلوگیری از توقف اسکرول خودکار هنگام مخفی‌کردن HUD در اندروید**: جایگزینی توقف فوری روی `touchstart` در `useAutoScroll` (`frontend/src/hooks/useAutoScroll.ts`) با تشخیص جابه‌جایی واقعی لمس (`> 12px`) تا تپ برای مخفی یا نمایش دادن HUD روی اندروید باعث قطع اسکرول خودکار نشود و اسکرول دستی کاربر همچنان آن را متوقف کند؛ همچنین بررسی ناحیه اسکرول‌بار در `pointerdown` به اشاره ماوس (در هر دو حالت RTL و LTR) محدود شد تا تپ نزدیک لبه صفحه در موبایل باعث توقف نشود.

## [1.2.2] - 2026-12-03

### Added
- **My Library Browser (`LibraryView`)**: Added a persistent multi-root comic & manga library browser (`internal/reader/library.go`, persisted `libraryRoots` in `settings.json`, `ScanLibrary`, `AddLibraryRootDialog`/`AddLibraryRoot`/`RemoveLibraryRoot`) supporting series folders, chapter folders, archives (`.cbz`/`.zip`/`.cbr`/`.rar`/`.cb7`/`.7z`), and `.pdf` files with root chips, root-boundary validation, breadcrumb navigation, search, status filters (`All`, `Comics`, `Series`, `Unread`, `Bookmarked`), natural/recent sorting, `Open All Chapters`, a `WelcomeScreen` library shelf preview, a dedicated `SidebarDrawer` Library tab, a `TitleBar` Library button, and the `L` keyboard shortcut.
- **Automatic First-Page Comic Cover Thumbnails**: Added on-demand first-page extraction and `220×330` JPEG cover caching (`internal/reader/covers.go` with `singleflight` deduplication, disk folders and series first chapters, `koma-zip://` sub-chapters, ZIP/RAR/7z including page-0 RAR/7z extraction on resumed chapters, `/manga-media/cover/{id}.jpg`, live `cover-ready` events, and `libpdf-` PDF.js page-1 thumbnail generation via `usePdfLibraryCovers`) so every comic, archive, folder, series, and PDF displays its first page as a poster cover across the Library, History, Open Chapters, Neighbor Chapters, and matched `AndroidLibraryModal` entries.
- **Close Active Chapter on `Esc`**: Pressing `Escape` blurs focused editable inputs first when no overlay is open, dismisses active popovers, modals, or drawers, exits fullscreen, and otherwise closes the active chapter (resetting `thumbnailsOpen` when closing active or all chapters and returning to Library/Welcome when no chapters remain), with `ShortcutsModal` and English/Persian translations updated.
- **Narrow Desktop Window Resizing (`240×320`)**: Lowered minimum desktop window size and persisted geometry bounds from `960×640`/`640×480` to `240×320` (`main.go`, `internal/storage/store.go`), added a `6px` workspace edge gutter when unmaximized and non-fullscreen so RTL/LTR scrollbars do not block edge resizing, kept `TitleBar`, `AboutModal`, `ShortcutsModal`, `WelcomeScreen`, and `ReaderViewport` layout clamps responsive down to `240px`, synced `isMaximized` after exiting fullscreen, and adapted `FloatingHud` via `ResizeObserver` to stay single-row on regular desktop widths and switch smoothly to a compact pill on narrow windows.

### Changed
- **Version `1.2.2` Release & GitHub Actions Preparation**: Bumped application and platform versions from `1.2.1` to `1.2.2` (and Android `versionCode` from `3` to `4`) across `service.go`, `wailsBridge.ts`, `build/config.yml`, `build/android/app/build.gradle`, `build/darwin/Info*.plist`, `build/linux/nfpm/nfpm.yaml`, Windows manifests/NSIS/MSIX, and updated the `release_tag` default hint in `.github/workflows/build.yml`.
- **README & Maintainer Attribution Updates (`1d12ca5`–`HEAD`)**: Updated `README.md` with maintainer attribution (`E.MKH`) and the Support & Donate link (`https://daramet.com/esmailmkh`), aligned version references to `v1.2.2`, and documented narrow desktop resizing, magic-byte archive detection and multi-chapter splitting, chunked tiled PDF rendering, hidden HUD pointer protection, `Esc` chapter closing, the Library browser (`L`), and automatic first-page cover extraction.

### Fixed
- **Hidden Floating HUD & Overlay Header Click-Through Prevention**: Fixed conflicting `pointer-events-auto` class precedence in `FloatingHud`, applied `inert`, `aria-hidden`, and `visibility: hidden` (`visible`/`invisible`) to hidden `FloatingHud` controls and hidden `TitleBar` overlay headers, cleared focused elements and scrub-drag state on hide, and closed open `FloatingHud` popovers and `TitleBar` menus (`Open` / `More`) cleanly on `Escape` or hide.
- **Tall Webtoon PDF Full-Width Tiled Rendering & Speedups**: Replaced single-canvas downscaling under a `2800px` cap with seamless vertical PDF tiling (`12288px`/`24M px` desktop, `4096px`/`8M px` mobile, up to `32` tiles per page, `1440px` tall-webtoon render width cap) in `pdfEngine.ts` and `PdfPageImage`, switched PDF streaming to `512 KB` chunks (`/manga-media/{chapterId}/pdf-chunk/{begin}/{length}`), doubled rendered PDF RAM cache (`48 MiB` → `96 MiB`), switched to faster JPEG canvas encoding with concurrent render slots (`3` desktop / `2` mobile) and a prioritized high/low visible-page queue, and narrowed initial prefetch (`aheadCount = 1`) for tall Webtoon PDFs.
- **Archive Magic-Byte Detection & Multi-Chapter Splitting**: Sniffed `RAR4`, `RAR5`, `7z`, and `ZIP` magic bytes before falling back to file extensions (`internal/reader/source.go`) so misnamed archives (such as RAR-as-CBZ or ZIP-as-CBR) open reliably, generalized multi-folder chapter splitting (`internal/reader/zip_chapters.go`) across `.zip`/`.cbz`, `.rar`/`.cbr`, and `.7z`/`.cb7` with shared ref-counted handle cleanup (`refCountedClose`), and added unit tests.
- **Cached `PageImage` Load State Reset**: Prevented `PageImage` (`ReaderViewport.tsx`) from resetting already-loaded cached pages back to the `'loading'` state on remount when `page.url` has not changed.

### 🇮🇷 فارسی

#### ✨ امکانات جدید
- **بخش کتابخانه (Library)**: افزودن مرورگر چندپوشه‌ای کتابخانه روی دسکتاپ (`internal/reader/library.go`، ذخیره پایدار `libraryRoots` در `settings.json`، توابع `ScanLibrary` و مدیریت پوشه‌های ریشه) با پشتیبانی از پوشه سری‌ها، پوشه‌های چپتر، آرشیوها (`.cbz`/`.zip`/`.cbr`/`.rar`/`.cb7`/`.7z`) و فایل‌های `.pdf` همراه با اعتبارسنجی محدوده پوشه‌های ریشه، نوار مسیر (Breadcrumb)، جستجو، فیلترهای `همه / کمیک‌ها / سری‌ها / خوانده‌نشده / نشان‌شده`، مرتب‌سازی طبیعی و اخیر، دکمه «باز کردن همه چپترها»، پیش‌نمایش کتابخانه در صفحه خوش‌آمد، تب اختصاصی کتابخانه در سایدبار، دکمه نوار عنوان و میانبر `L`.
- **استخراج خودکار صفحه اول کمیک‌ها به‌عنوان تصویر جلد**: تولید و کش در لحظه صفحه اول کمیک‌ها (`220×330` JPEG در `internal/reader/covers.go` با جلوگیری از پردازش تکراری `singleflight`، استخراج از پوشه‌ها و چپتر اول سری‌ها، زیرچپترهای `koma-zip://`، آرشیوهای ZIP/RAR/7z حتی هنگام ادامه مطالعه RAR/7z از صفحات میانی، مسیر `/manga-media/cover/{id}.jpg`، رویداد `cover-ready` و رندر صفحه اول PDF با `usePdfLibraryCovers`) برای نمایش پوستر جلد در کارت‌های کتابخانه، تاریخچه، چپترهای باز، چپترهای هم‌جوار و موارد منطبق در کتابخانه SAF اندروید.
- **بستن چپتر فعال با کلید `Esc`**: فشردن کلید `Escape` در نبود مودال یا کشو، ابتدا ورودی متنی فوکوس‌شده را خارج می‌کند، پاپ‌آورها/مودال‌ها/کشوها را می‌بندد، از تمام‌صفحه خارج می‌شود و در ادامه چپتر فعال را می‌بندد (همراه با بستن نوار بندانگشتی هنگام بستن چپتر فعال یا همه چپترها و بازگشت به کتابخانه/صفحه خوش‌آمد)، به‌همراه به‌روزرسانی راهنمای میانبرها و ترجمه‌های فارسی و انگلیسی.
- **پشتیبانی از کوچک‌سازی پنجره دسکتاپ تا `240×320`**: کاهش حداقل ابعاد پنجره و هندسه ذخیره‌شده از `960×640`/`640×480` به `240×320` (`main.go` و `internal/storage/store.go`)، افزودن حاشیه `6px` به فضای کار در حالت غیرتمام‌صفحه/غیربزرگ‌نمایی برای جلوگیری از مسدود شدن لبه‌های تغییر اندازه توسط اسکرول‌بار RTL/LTR، همگام‌سازی وضعیت `isMaximized` پس از خروج از تمام‌صفحه، واکنش‌گرا کردن `TitleBar`، مودال‌ها (`AboutModal`، `ShortcutsModal`)، `WelcomeScreen` و محدوده‌های چیدمان `ReaderViewport` تا عرض `240px` و تطبیق خودکار `FloatingHud` با `ResizeObserver`.

#### 🔄 تغییرات
- **آماده‌سازی نسخه `1.2.2` و گردش کار GitHub Actions**: ارتقای شماره نسخه برنامه و تمام پلتفرم‌ها از `1.2.1` به `1.2.2` (و `versionCode` اندروید از `3` به `4`) در `service.go`، `wailsBridge.ts`، `build/config.yml`، Gradle اندروید، `Info*.plist` مک‌اواس، `nfpm.yaml` لینوکس و فایل‌های مانیفست/NSIS/MSIX ویندوز، به‌همراه به‌روزرسانی پیش‌فرض `release_tag` در `.github/workflows/build.yml`.
- **به‌روزرسانی مستندات `README.md` و اطلاعات سازنده (`1d12ca5` تا آخر)**: افزودن نام سازنده (`E.MKH`) و لینک حمایت مالی (`https://daramet.com/esmailmkh`)، همگام‌سازی نسخه به `v1.2.2` و مستندسازی قابلیت‌های کوچک‌سازی پنجره تا `240×320`، تشخیص فرمت با Magic Bytes و تفکیک آرشیوهای چندچپتری، رندر کاشی‌کاری‌شده PDF، محافظت کلیک کنترل‌های مخفی HUD، بستن چپتر با `Esc`، بخش کتابخانه (`L`) و جلد خودکار صفحه اول.

#### 🐛 رفع باگ‌ها
- **جلوگیری از کلیک‌خوردن دکمه‌های مخفی HUD پایین صفحه و هدرهای شناور**: رفع تداخل کلاس `pointer-events-auto` با `pointer-events-none` در `FloatingHud`، افزودن `inert`، `aria-hidden` و `visibility: hidden` (`visible`/`invisible`) هم به `FloatingHud` و هم به هدرهای شناور `TitleBar` هنگام پنهان‌شدن، پاک‌کردن فوکوس و وضعیت اسکرول اسلایدر هنگام مخفی شدن و بستن خودکار منوها و پاپ‌آورها (`Open` / `More` و پاپ‌آورهای HUD) با `Esc` یا پنهان‌شدن نوار.
- **رندر تمام‌عرض صفحات بلند وبتون در PDF و افزایش سرعت بارگذاری**: جایگزینی کوچک‌سازی تک‌کانواس زیر سقف `2800px` با کاشی‌کاری عمودی بی‌درز صفحات بلند PDF (`12288px`/`24M px` دسکتاپ و `4096px`/`8M px` موبایل، حداکثر `32` کاشی در صفحه و سقف عرض `1440px` برای وبتون بلند) در `pdfEngine.ts` و `PdfPageImage`، استریم بازه‌های `512 KB` در مسیر `/manga-media/{chapterId}/pdf-chunk/{begin}/{length}`، دو برابر کردن کش رم PDF (`48 MiB` ← `96 MiB`)، کدگذاری سریع JPEG با صف اولویت‌دار (`3` پردازشگر دسکتاپ / `2` موبایل) و کاهش پنجره پیش‌بارگذاری صفحات بلند (`aheadCount = 1`).
- **تشخیص فرمت آرشیوها با Magic Bytes و تفکیک چندچپتری**: تشخیص امضای بایت‌های `RAR4`، `RAR5`، `7z` و `ZIP` پیش از پسوند فایل در `internal/reader/source.go` (برای باز کردن صحیح آرشیوهای با پسوند اشتباه مانند RAR با پسوند CBZ یا بالعکس)، تعمیم تفکیک چندچپتری پوشه‌ها در همه فرمت‌های `.zip`/`.cbz`، `.rar`/`.cbr` و `.7z`/`.cb7` با آزادسازی امن هندل‌های مشترک (`refCountedClose`) و افزودن تست‌های واحد.
- **رفع ریست‌شدن وضعیت صفحات کش‌شده در `PageImage`**: جلوگیری از بازگشت تصاویر از پیش بارگذاری‌شده به حالت لودینگ هنگام اجرای مجدد افکت مانت وقتی آدرس `page.url` تغییر نکرده است.

## [1.2.1] - 2026-12-01

### Added
- **Android Status Overlay Toggle (`showStatusOverlay`)**: Added a toggle under Android behavior settings to show the immersive clock and battery percentage pill when HUD controls are hidden; disabled by default so clean reading stays unobstructed unless turned on by the user.

### Changed
- **RTL Formatting in Automated Release Notes**: Wrapped the Persian section of generated GitHub Release notes inside `<div dir="rtl">` with right-aligned download table columns (`---:`), while isolating terminal checksum blocks in `<div dir="ltr">`.

### Fixed
- **Mobile Auto-Scroll Speed Popover Clipping**: Anchored the mobile auto-scroll speed popover centered cleanly above the full two-row `FloatingHud` (`w-72 max-w-full`, compatible with Android 10 Chrome 74+ WebView) instead of off-center buttons, preventing horizontal cutoff in both RTL and LTR and auto-closing popovers when hiding the HUD.
- **Android Drawer Outward Swipe-to-Close**: Bound `useDrawerCloseSwipe` across the full overlay wrappers (drawer surface and dimmed backdrop) of `SidebarDrawer` and `SettingsDrawer`, locked inner scrollable lists to vertical panning (`touchAction: pan-y`, `overflow-x-hidden`), and handled horizontal close recovery across `touchcancel` events.

### 🇮🇷 فارسی

#### ✨ امکانات جدید
- **کلید تنظیم نمایش ساعت و باتری در اندروید (`showStatusOverlay`)**: کپسول نمایش ساعت و درصد باتری به‌صورت پیش‌فرض خاموش شد و کلید روشن/خاموش کردن آن (هنگام مخفی شدن ابزارها) به بخش تنظیمات رفتار برنامه در اندروید اضافه گردید.

#### 🔄 تغییرات
- **راست‌چین‌سازی بخش فارسی یادداشت‌های انتشار GitHub**: بخش فارسی در فایل یادداشت‌های انتشار خودکار گیتهاب درون بلوک استاندارد `<div dir="rtl">` و جدول دانلود راست‌چین (`---:`) قرار گرفت و بلوک دستورات ترمینال چپ‌به‌راست (`<div dir="ltr">`) حفظ شد.

#### 🐛 رفع باگ‌ها
- **رفع بریده‌شدن پنل تنظیم سرعت اسکرول خودکار در اندروید**: پنل تنظیم سرعت در نمای موبایل به‌صورت وسط‌چین بالای کل نوار دو ردیفه HUD (`w-72 max-w-full` سازگار با WebView اندروید ۱۰) قرار گرفت تا در هیچ عرض صفحه و زبانی (`RTL/LTR`) از کادر بیرون نزند و با مخفی شدن نوار، خودکار بسته شود.
- **رفع باگ بسته نشدن سایدبار و تنظیمات با سوایپ معکوس در اندروید**: اتصال ژست سوایپ بستن به کل کانتینر کشوها و بک‌دراپ در `SidebarDrawer` و `SettingsDrawer`، قفل اسکرول افقی لیست‌های داخلی روی `touchAction: pan-y` / `overflow-x-hidden` و بازیابی سوایپ در رویداد `touchcancel` برای بسته شدن سریع و روان کشوها.

## [1.2.0] - 2026-12-01

### Added
- **Native PDF Reading & Streaming Engine**: Added pure-Go PDF parsing and 64 KB range streaming (`/manga-media/{chapterId}/pdf`), combined with PDF.js range-transport canvas rendering, DPR-aware scaling, WebP thumbnail/viewport caching, automatic cover generation, password-protected PDF detection, and Android Open With / SAF support (`application/pdf`).
- **Live Scrubber Preview, Quick HUD Toggles & Pull-to-Next Chapter**: Added live page thumbnail preview popups above the `FloatingHud` slider while scrubbing (for both image chapters and PDFs), quick reader mode cycle (`Webtoon` → `Single` → `Double`) and `RTL`/`LTR` buttons in `FloatingHud`, Webtoon bottom overscroll **Pull-to-Next Chapter** gesture, Android screen orientation lock (`Auto` / `Portrait` / `Landscape`), and a translucent clock + battery percentage status pill in Android immersive fullscreen mode.
- **SAF Origin Recovery & Library Progress Indicators**: Persisted Android SAF source metadata (`safTreeUri`, `safDocId`, `safName`, `safIsDir`) so cleaned temporary imports automatically re-import from their original SAF folder while preserving page progress, bookmarks, and cover art (`AssociateSAFSource`); added read/progress badges and progress bars directly inside `AndroidLibraryModal`.
- **Poster Cover Shelf, Undo Toast, Settings Reset & Support Card**: Upgraded Recent Reads on `WelcomeScreen` into a portrait `2:3` poster shelf grid, added a `4.5s` deferred-close Undo toast when closing chapters from `SidebarDrawer`, added a "Reset All Settings to Defaults" button in `SettingsDrawer`, and integrated a bilingual **Support & Donate** card (`https://daramet.com/esmailmkh` — Iranian Shetab cards, Visa, PayPal, and Crypto) in `AboutModal` with triggers in `WelcomeScreen` and `TitleBar`.

### Changed
- **Version 1.2.0 Release & GitHub Actions Verification**: Bumped all app and platform manifests (Windows, Linux, macOS, Android) to `1.2.0` and added release-notes unit test verification (`test_generate_release_notes.py`) in the `prepare` CI job before multi-OS builds start.

### Fixed
- **Android "Open With" Minimize/Relaunch & Auto Temp Cache Cleanup**: Isolated external `ACTION_VIEW`/`ACTION_SEND` launches in `OpenIntentActivity` (`noHistory` + `excludeFromRecents`) and guarded warm relaunches in Go/Java (`mobileMainStarted`, `WailsBridge.releaseActivity`), automatically purging inactive chapter RAM caches and unused `wails-picker`/`koma-library` temp files on chapter switch, close, return-to-library, exit, and cold startup while marking cleaned non-SAF temp history entries with one-click cleanup instead of raw file errors.
- **RTL Sidebar HUD Alignment & Smooth Android Dual-Edge Swipes**: Scoped `FloatingHud`, `ThumbnailDrawer`, and the Zen banner inside the active reader pane so opening the Persian (`RTL`) right sidebar smoothly shifts and centers controls without overlap; separated Start/End edge swipes (opening Sidebar vs Settings respectively), added drawer close swipes, and locked unzoomed viewports (`touchAction: pan-y` + `overflow-x-hidden`) to eliminate accidental horizontal page shifting and `touchcancel` swipe stutters on Android.

### 🇮🇷 فارسی

#### ✨ امکانات جدید
- **پشتیبانی کامل و بومی از خواندن فایل‌های PDF**: پیاده‌سازی موتور پردازش و استریم بازه‌ای ۶۴ کیلوبایتی PDF در Go (`/manga-media/{chapterId}/pdf`) همراه با رندر PDF.js، کش تنبل و وضوح متناسب با DPR در قالب WebP، ساخت خودکار کاور صفحه اول، تشخیص فایل‌های PDF رمزگذاری‌شده و پشتیبانی کامل در اندروید (باز کردن با برنامه و مرورگر SAF).
- **پیش‌نمایش زنده اسلایدر، دکمه‌های سریع HUD و ژست چپتر بعدی**: نمایش کارت پیش‌نمایش صفحه حین کشیدن اسلایدر پایین (`FloatingHud`) برای تصاویر و PDF، دکمه‌های تغییر سریع حالت مطالعه (`وبتون ← تک‌صفحه ← دوصفحه`) و جهت ورق‌زدن (`RTL/LTR`) در نوار ابزار، ژست کشیدن انتهای وبتون برای رفتن به چپتر بعدی، قفل چرخش صفحه در تنظیمات اندروید (`خودکار` / `عمودی` / `افقی`) و کپسول ساعت و درصد باتری در حالت تمام‌صفحه واقعی اندروید.
- **بازگشت هوشمند تاریخچه SAF و نمایشگر پیشرفت کتابخانه**: ذخیره مشخصات مبدا فایل‌های کتابخانه اندروید (`safTreeUri`, `safDocId`) تا حتی پس از پاک‌شدن فایل موقت، چپتر به‌طور خودکار دوباره ایمپورت شده و صفحه آخر، بوکمارک و کاور آن حفظ شود؛ همراه با نمایش نوار پیشرفت و نشان «خوانده‌شده» در مرورگر کتابخانه اندروید (`AndroidLibraryModal`).
- **قفسه پوستری، بازگردانی بستن چپتر، بازنشانی تنظیمات و کارت حمایت مالی**: تبدیل بخش «خوانده‌های اخیر» صفحه اصلی به چیدمان پوستری (`2:3`)، افزودن اعلان «بازگردانی» (`Undo`) ۴.۵ ثانیه‌ای هنگام بستن چپتر، دکمه بازنشانی کامل تنظیمات به پیش‌فرض و کارت **حمایت مالی** دوزبانه (`https://daramet.com/esmailmkh` با پشتیبانی از درگاه ریالی شتاب، ویزا، پی‌پال و کریپتو) در پنجره درباره و نوار بالا/فوتر صفحه اصلی.

#### 🔄 تغییرات
- **ارتقای نسخه به ۱.۲.۰ و بررسی خودکار یادداشت انتشار در CI**: هم‌سان‌سازی نسخه `1.2.0` در تمامی پلتفرم‌ها و افزودن تست خودکار تولید یادداشت‌های انتشار (`test_generate_release_notes.py`) در مرحله `prepare` گردش کار GitHub Actions پیش از شروع بیلد ۴ سیستم‌عامل.

#### 🐛 رفع باگ‌ها
- **اصلاح باگ مینیمایز شدن «باز کردن با برنامه» (Open With) و پاکسازی خودکار کش موقت**: جداسازی اینتنت‌های ورودی خارجی در `OpenIntentActivity` و رفع مشکل کرش/غیب‌شدن برنامه هنگام باز کردن فایل از تلگرام یا برنامه‌های دیگر؛ به همراه پاک‌سازی خودکار کش رم و فایل‌های موقت `wails-picker` / `koma-library` پس از اتمام یا تعویض چپتر، خروج و شروع مجدد و نمایش پیام مناسب با امکان حذف تکی برای فایل‌های موقت پاک‌شده.
- **رفع تداخل نوار شناور با سایدبار راست فارسی و سوایپ روان دوطرفه در اندروید**: محدود کردن جایگذاری `FloatingHud`، `ThumbnailDrawer` و بنر Zen به فضای فعال مطالعه تا هنگام باز شدن سایدبار راست در زبان فارسی به‌درستی جابه‌جا و وسط‌چین شوند؛ تفکیک سوایپ لبه‌های چپ و راست (باز کردن سایدبار از یک سمت و تنظیمات از سمت مقابل به همراه سوایپ بستن) و قفل اسکرول افقی غیرضروری در حالت‌های بدون زوم (`touchAction: pan-y` و `overflow-x-hidden`) برای جلوگیری از تکان خوردن افقی تصاویر و گیر کردن سوایپ روی اندروید.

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

[Unreleased]: https://github.com/esmail-mkh/Koma/compare/v1.2.3...HEAD
[1.2.3]: https://github.com/esmail-mkh/Koma/compare/v1.2.2...v1.2.3
[1.2.2]: https://github.com/esmail-mkh/Koma/compare/v1.2.1...v1.2.2
[1.2.1]: https://github.com/esmail-mkh/Koma/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/esmail-mkh/Koma/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/esmail-mkh/Koma/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/esmail-mkh/Koma/releases/tag/v1.0.0

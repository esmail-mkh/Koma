package main

import (
	"context"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"manga-reader/internal/models"
	"manga-reader/internal/reader"
	"manga-reader/internal/storage"

	"github.com/wailsapp/wails/v3/pkg/application"
)

//go:embed VERSION
var embeddedAppVersion string

const (
	appName        = "Koma"
	appAuthor      = "E.MKH"
	appGithubURL   = "https://github.com/esmail-mkh"
	appTelegramURL = "https://t.me/EsMailMKH"
	appDonateURL   = "https://daramet.com/esmailmkh"
)

var appVersion = strings.TrimSpace(embeddedAppVersion)

// KomaService exposes the backend API bound to the Wails v3 frontend.
type KomaService struct {
	ctx        context.Context
	store      *storage.Store
	engine     *reader.Engine
	openMu     sync.Mutex
	openCancel context.CancelFunc
}

// NewKomaService creates a new KomaService backed by the default storage directory.
func NewKomaService() *KomaService {
	store, err := storage.NewDefaultStore()
	if err != nil {
		fallbackDir := filepath.Join(os.TempDir(), "EMKH_Apps", "Koma")
		store, _ = storage.NewStore(fallbackDir)
	}
	return NewKomaServiceWithStore(store)
}

func resolveManagedTempRoots() []string {
	var candidates []string
	addCacheBase := func(base string) {
		trimmed := strings.TrimSpace(base)
		if trimmed == "" {
			return
		}
		candidates = append(candidates,
			filepath.Join(trimmed, "wails-picker"),
			filepath.Join(trimmed, "koma-library"),
		)
	}

	if isMobileRuntime() {
		if docsDir, err := storage.ResolveDocumentsDir(); err == nil && strings.TrimSpace(docsDir) != "" {
			// On Android, ResolveDocumentsDir() returns Context.getFilesDir();
			// Context.getCacheDir() sits beside it as "<appRoot>/cache".
			addCacheBase(filepath.Join(filepath.Dir(docsDir), "cache"))
		}
	}
	if cacheDir, err := os.UserCacheDir(); err == nil {
		addCacheBase(cacheDir)
	}
	addCacheBase(os.TempDir())
	return candidates
}

// NewKomaServiceWithStore creates a new KomaService backed by the supplied store.
func NewKomaServiceWithStore(store *storage.Store) *KomaService {
	engine := reader.NewEngine(store, reader.DefaultCacheBudgetBytes)
	engine.SetManagedTempRoots(resolveManagedTempRoots())
	engine.SetProgressCallback(func(ev models.OpenProgressEvent) {
		if app := application.Get(); app != nil {
			app.Event.Emit("open-progress", ev)
		}
	})
	engine.SetCoverReadyCallback(func(chapterPath, coverID string) {
		if app := application.Get(); app != nil {
			app.Event.Emit("cover-ready", models.CoverReadyEvent{
				Path:     chapterPath,
				CoverID:  coverID,
				CoverURL: reader.CoverURLForID(coverID),
			})
		}
	})
	return &KomaService{
		store:  store,
		engine: engine,
	}
}

// ServiceStartup implements application.ServiceStartup.
func (s *KomaService) ServiceStartup(ctx context.Context, _ application.ServiceOptions) error {
	s.ctx = ctx
	return nil
}

// ServiceShutdown implements application.ServiceShutdown.
func (s *KomaService) ServiceShutdown() error {
	if s.engine != nil {
		s.engine.Close()
	}
	return nil
}

// mediaHandler streams chapter page images at /manga-media/{chapterId}/{pageIndex}.
func (s *KomaService) mediaHandler() http.Handler {
	if s.engine != nil {
		return s.engine.MediaHandler()
	}
	return http.NotFoundHandler()
}

func isMobileRuntime() bool {
	return runtime.GOOS == "android" || runtime.GOOS == "ios"
}

// saveWindowGeometry persists window size and maximized state before shutdown.
func (s *KomaService) saveWindowGeometry(win application.Window) {
	if isMobileRuntime() || s.store == nil || win == nil {
		return
	}
	w, h := win.Size()
	maximized := win.IsMaximised()
	_ = s.store.UpdateWindowGeometry(w, h, maximized)
}

// handleDroppedPaths opens dropped filesystem paths and emits "files-dropped".
func (s *KomaService) handleDroppedPaths(paths []string) {
	if len(paths) == 0 {
		return
	}
	copied := make([]string, 0, len(paths))
	for _, p := range paths {
		if strings.TrimSpace(p) != "" {
			copied = append(copied, p)
		}
	}
	if len(copied) == 0 {
		return
	}
	go func(dropPaths []string) {
		result, err := s.OpenPaths(dropPaths)
		if err != nil {
			result = &models.OpenResult{
				Chapters: []models.ChapterSummary{},
				Errors:   []string{err.Error()},
			}
		}
		if app := application.Get(); app != nil && result != nil {
			app.Event.Emit("files-dropped", result)
		}
	}(copied)
}

// GetPlatformInfo returns current OS and platform capability flags.
func (s *KomaService) GetPlatformInfo() models.PlatformInfo {
	isMobile := isMobileRuntime()
	return models.PlatformInfo{
		OS:                runtime.GOOS,
		IsMobile:          isMobile,
		CanPickFolder:     !isMobile || runtime.GOOS == "android",
		CanOpenDataFolder: !isMobile,
	}
}

// GetSettings returns the current reader and window settings.
func (s *KomaService) GetSettings() models.ReaderSettings {
	if s.store == nil {
		return models.DefaultReaderSettings()
	}
	return s.store.GetSettings()
}

// SaveSettings persists reader and window settings.
func (s *KomaService) SaveSettings(settings models.ReaderSettings) error {
	if s.store == nil {
		return errors.New("storage unavailable")
	}
	return s.store.SaveSettings(settings)
}

// GetAppInfo returns application metadata and local data directory info.
func (s *KomaService) GetAppInfo() models.AppInfo {
	dataDir := ""
	if s.store != nil {
		dataDir = s.store.DataDir()
	}
	return models.AppInfo{
		Name:        appName,
		Version:     appVersion,
		DataDir:     dataDir,
		GithubURL:   appGithubURL,
		TelegramURL: appTelegramURL,
		DonateURL:   appDonateURL,
		Author:      appAuthor,
	}
}

// GetHistory returns persisted reading history entries, annotating unavailable
// temporary staged paths whose cache files are no longer on disk.
func (s *KomaService) GetHistory() []models.HistoryEntry {
	if s.store == nil {
		return []models.HistoryEntry{}
	}
	entries := s.store.GetHistory()
	for i := range entries {
		p := strings.ToLower(filepath.ToSlash(filepath.Clean(entries[i].Path)))
		isStaging := entries[i].Ephemeral ||
			strings.Contains(p, "/wails-picker/") ||
			strings.Contains(p, "/koma-library/")
		if !isStaging {
			continue
		}
		if entries[i].SafTreeUri == "" {
			entries[i].Ephemeral = true
		}
		if s.engine != nil && s.engine.HasOpenPath(entries[i].Path) {
			continue
		}
		if _, err := os.Stat(entries[i].Path); errors.Is(err, os.ErrNotExist) {
			entries[i].Missing = true
		}
	}
	if s.engine != nil {
		entries = s.engine.EnrichHistoryCovers(entries)
	}
	return entries
}

// SetHistorySourceMeta associates an Android SAF tree/document origin with an imported path.
func (s *KomaService) SetHistorySourceMeta(path, treeUri, docId, name string, isDir bool) error {
	if s.store == nil {
		return errors.New("storage unavailable")
	}
	return s.store.AssociateSAFSource(path, treeUri, docId, name, isDir)
}

// UpdateProgress records reading progress for a chapter path.
func (s *KomaService) UpdateProgress(path, title, sourceType string, page, totalPages int, scrollRatio float64) error {
	if s.store == nil {
		return errors.New("storage unavailable")
	}
	return s.store.UpdateProgress(path, title, sourceType, page, totalPages, scrollRatio)
}

// ToggleBookmark toggles bookmark status for a chapter path.
func (s *KomaService) ToggleBookmark(path, title, sourceType string, page, totalPages int) (bool, error) {
	if s.store == nil {
		return false, errors.New("storage unavailable")
	}
	return s.store.ToggleBookmark(path, title, sourceType, page, totalPages)
}

// SetReadingStatus sets or clears an explicit reading status for a chapter or series path.
func (s *KomaService) SetReadingStatus(path, title, sourceType, status string) (string, error) {
	if s.store == nil {
		return "", errors.New("storage unavailable")
	}
	return s.store.SetReadingStatus(path, title, sourceType, status)
}

// DeleteHistoryEntry removes a single reading history entry and its cached cover thumbnail.
func (s *KomaService) DeleteHistoryEntry(path string) error {
	if s.store == nil {
		return errors.New("storage unavailable")
	}
	return s.store.DeleteHistoryEntry(path)
}

// ClearHistory clears reading history.
func (s *KomaService) ClearHistory() error {
	if s.store == nil {
		return errors.New("storage unavailable")
	}
	return s.store.ClearHistory()
}

// GetSeriesProfile returns a saved per-series reader profile if present.
func (s *KomaService) GetSeriesProfile(key string) (*models.SeriesProfile, error) {
	if s.store == nil {
		return nil, nil
	}
	p, ok := s.store.GetSeriesProfile(key)
	if !ok {
		return nil, nil
	}
	return &p, nil
}

// SaveSeriesProfile validates and persists a per-series reader profile.
func (s *KomaService) SaveSeriesProfile(profile models.SeriesProfile) error {
	if s.store == nil {
		return errors.New("storage unavailable")
	}
	return s.store.SaveSeriesProfile(profile)
}

// DeleteSeriesProfile deletes a saved per-series reader profile.
func (s *KomaService) DeleteSeriesProfile(key string) error {
	if s.store == nil {
		return errors.New("storage unavailable")
	}
	return s.store.DeleteSeriesProfile(key)
}

// ExportBackupJSON serializes settings, reading history, and per-series profiles as formatted JSON.
func (s *KomaService) ExportBackupJSON() (string, error) {
	if s.store == nil {
		return "", errors.New("storage unavailable")
	}
	payload := s.store.ExportBackup(appVersion)
	raw, err := json.MarshalIndent(payload, "", "  ")
	if err != nil {
		return "", fmt.Errorf("encode backup json: %w", err)
	}
	return string(append(raw, '\n')), nil
}

// ImportBackupJSON restores settings, reading history, and per-series profiles from JSON.
func (s *KomaService) ImportBackupJSON(rawJSON string, mode string) (*models.BackupImportResult, error) {
	if s.store == nil {
		return nil, errors.New("storage unavailable")
	}
	trimmed := strings.TrimSpace(rawJSON)
	if trimmed == "" {
		return nil, errors.New("backup file is empty")
	}
	var payload models.BackupPayload
	if err := json.Unmarshal([]byte(trimmed), &payload); err != nil {
		return nil, fmt.Errorf("invalid backup json: %w", err)
	}
	res, err := s.store.ImportBackup(payload, mode)
	if err != nil {
		return nil, err
	}
	return &res, nil
}

// ExportBackupDialog opens a native save dialog on desktop and writes a Koma backup file.
func (s *KomaService) ExportBackupDialog() (string, error) {
	if isMobileRuntime() {
		return "", errors.New("desktop save dialog is unavailable on mobile")
	}
	raw, err := s.ExportBackupJSON()
	if err != nil {
		return "", err
	}
	app := application.Get()
	if app == nil {
		return "", errors.New("application not ready")
	}
	defaultName := fmt.Sprintf("koma-backup-%s.json", time.Now().Format("2006-01-02"))
	dlg := app.Dialog.SaveFile().
		SetMessage("Export Koma Backup").
		SetFilename(defaultName).
		AddFilter("Koma Backup (*.json)", "*.json")
	if win := app.Window.Current(); win != nil {
		dlg.AttachToWindow(win)
	}
	targetPath, err := dlg.PromptForSingleSelection()
	if err != nil || strings.TrimSpace(targetPath) == "" {
		return "", nil
	}
	if !strings.EqualFold(filepath.Ext(targetPath), ".json") {
		targetPath += ".json"
	}
	if err := os.WriteFile(targetPath, []byte(raw), 0o644); err != nil {
		return "", fmt.Errorf("write backup file: %w", err)
	}
	return targetPath, nil
}

// ImportBackupDialog opens a native file picker on desktop and imports a Koma backup file.
func (s *KomaService) ImportBackupDialog(mode string) (*models.BackupImportResult, error) {
	if isMobileRuntime() {
		return nil, errors.New("desktop open dialog is unavailable on mobile")
	}
	app := application.Get()
	if app == nil {
		return nil, errors.New("application not ready")
	}
	dlg := app.Dialog.OpenFile().
		SetTitle("Import Koma Backup").
		CanChooseFiles(true).
		AddFilter("Koma Backup (*.json)", "*.json")
	if win := app.Window.Current(); win != nil {
		dlg.AttachToWindow(win)
	}
	selectedPath, err := dlg.PromptForSingleSelection()
	if err != nil || strings.TrimSpace(selectedPath) == "" {
		return nil, nil
	}
	raw, err := os.ReadFile(selectedPath)
	if err != nil {
		return nil, fmt.Errorf("read backup file: %w", err)
	}
	return s.ImportBackupJSON(string(raw), mode)
}

// GetStorageStats returns current RAM page cache and disk cover cache statistics.
func (s *KomaService) GetStorageStats() models.StorageStats {
	stats := models.StorageStats{}
	if s.engine != nil {
		stats.CachePages, stats.CacheBytes = s.engine.CacheStats()
	}
	if s.store != nil {
		stats.CoversBytes = s.store.CoversSizeBytes()
	}
	return stats
}

// ClearCache clears the in-memory page cache (keeping active chapter handles valid).
func (s *KomaService) ClearCache() error {
	if s.engine != nil {
		s.engine.ClearMemoryCache()
	}
	return nil
}

func (s *KomaService) openMultiFileDialog(app *application.App, dlg *application.OpenFileDialogStruct) (*models.OpenResult, error) {
	if win := app.Window.Current(); win != nil {
		dlg.AttachToWindow(win)
	}
	paths, err := dlg.PromptForMultipleSelection()
	if err != nil || len(paths) == 0 {
		return nil, nil
	}
	return s.OpenPaths(paths)
}

// OpenImageFilesDialog opens a multi-file picker for image files.
func (s *KomaService) OpenImageFilesDialog() (*models.OpenResult, error) {
	app := application.Get()
	if app == nil {
		return nil, errors.New("application not ready")
	}
	dlg := app.Dialog.OpenFile().
		SetTitle("Open Manga Images").
		CanChooseFiles(true).
		AddFilter("Images (*.png, *.jpg, *.jpeg, *.webp, *.gif, *.bmp, *.avif)", "*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp;*.avif")
	return s.openMultiFileDialog(app, dlg)
}

// OpenArchivesDialog opens a multi-file picker for archive/comic files.
func (s *KomaService) OpenArchivesDialog() (*models.OpenResult, error) {
	app := application.Get()
	if app == nil {
		return nil, errors.New("application not ready")
	}
	dlg := app.Dialog.OpenFile().
		SetTitle("Open Comic Archives").
		CanChooseFiles(true).
		AddFilter("Comic Archives (*.cbz, *.zip, *.cbr, *.rar, *.cb7, *.7z)", "*.cbz;*.zip;*.cbr;*.rar;*.cb7;*.7z")
	return s.openMultiFileDialog(app, dlg)
}

// OpenPDFDialog opens a multi-file picker for PDF documents.
func (s *KomaService) OpenPDFDialog() (*models.OpenResult, error) {
	app := application.Get()
	if app == nil {
		return nil, errors.New("application not ready")
	}
	dlg := app.Dialog.OpenFile().
		SetTitle("Open PDF Documents").
		CanChooseFiles(true).
		AddFilter("PDF Documents (*.pdf)", "*.pdf")
	return s.openMultiFileDialog(app, dlg)
}

// OpenFolderDialog opens a folder picker or the Android library browser.
func (s *KomaService) OpenFolderDialog() (*models.OpenResult, error) {
	if isMobileRuntime() && runtime.GOOS != "android" {
		return nil, errors.New("folder selection is not supported on mobile platforms")
	}
	app := application.Get()
	if app == nil {
		return nil, errors.New("application not ready")
	}
	dlg := app.Dialog.OpenFile().SetTitle("Open Manga Folder")
	if runtime.GOOS == "android" {
		// The Android activity handles single selections in its library browser.
		dlg.CanChooseFiles(true)
	} else {
		dlg.CanChooseDirectories(true).CanChooseFiles(false)
	}
	if win := app.Window.Current(); win != nil {
		dlg.AttachToWindow(win)
	}
	path, err := dlg.PromptForSingleSelection()
	if err != nil || strings.TrimSpace(path) == "" {
		return nil, nil
	}
	return s.OpenPaths([]string{path})
}

// OpenAnyFilesDialog opens a file picker for images, archives, or PDF files.
func (s *KomaService) OpenAnyFilesDialog() (*models.OpenResult, error) {
	app := application.Get()
	if app == nil {
		return nil, errors.New("application not ready")
	}
	dlg := app.Dialog.OpenFile().
		SetTitle("Open Manga, Comic & PDF Files").
		CanChooseFiles(true).
		AddFilter("All Supported Files (*.cbz, *.zip, *.cbr, *.rar, *.cb7, *.7z, *.pdf, Images)", "*.cbz;*.zip;*.cbr;*.rar;*.cb7;*.7z;*.pdf;*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp;*.avif").
		AddFilter("Comic Archives (*.cbz, *.zip, *.cbr, *.rar, *.cb7, *.7z)", "*.cbz;*.zip;*.cbr;*.rar;*.cb7;*.7z").
		AddFilter("PDF Documents (*.pdf)", "*.pdf").
		AddFilter("Images (*.png, *.jpg, *.jpeg, *.webp, *.gif, *.bmp, *.avif)", "*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp;*.avif")
	return s.openMultiFileDialog(app, dlg)
}

// CancelOpen requests cancellation of an in-flight OpenPaths operation.
func (s *KomaService) CancelOpen() {
	s.openMu.Lock()
	cancel := s.openCancel
	s.openMu.Unlock()
	if cancel != nil {
		cancel()
	}
}

// OpenPaths opens files or folders directly from dropped or CLI paths.
func (s *KomaService) OpenPaths(paths []string) (*models.OpenResult, error) {
	if s.engine == nil {
		return nil, errors.New("reader engine unavailable")
	}

	parentCtx := s.ctx
	if parentCtx == nil {
		parentCtx = context.Background()
	}
	ctx, cancel := context.WithCancel(parentCtx)

	s.openMu.Lock()
	if s.openCancel != nil {
		s.openCancel()
	}
	s.openCancel = cancel
	s.openMu.Unlock()

	defer func() {
		cancel()
		s.openMu.Lock()
		s.openCancel = nil
		s.openMu.Unlock()
	}()

	res, err := s.engine.OpenPathsWithContext(ctx, paths)
	if errors.Is(err, context.Canceled) {
		return res, nil
	}
	return res, err
}

// ActivateChapter switches the active chapter and returns its pages and siblings.
func (s *KomaService) ActivateChapter(chapterId string) (*models.ChapterContent, error) {
	if s.engine == nil {
		return nil, errors.New("reader engine unavailable")
	}
	return s.engine.ActivateChapter(chapterId)
}

// OpenSiblingChapter opens an adjacent chapter by path.
func (s *KomaService) OpenSiblingChapter(path string) (*models.OpenResult, error) {
	if s.engine == nil {
		return nil, errors.New("reader engine unavailable")
	}
	return s.engine.OpenSiblingChapter(path)
}

// CloseChapter removes a loaded chapter by ID.
func (s *KomaService) CloseChapter(chapterId string) error {
	if s.engine == nil {
		return nil
	}
	return s.engine.CloseChapter(chapterId)
}

// CloseAllChapters clears all loaded chapters.
func (s *KomaService) CloseAllChapters() error {
	if s.engine == nil {
		return nil
	}
	return s.engine.CloseAllChapters()
}

// PrefetchChapter warms the page cache for a chapter.
func (s *KomaService) PrefetchChapter(chapterId string) {
	if s.engine != nil {
		s.engine.PrefetchChapter(chapterId)
	}
}

// PrefetchPages warms the page cache for a range of pages.
func (s *KomaService) PrefetchPages(chapterId string, fromPage int, count int) {
	if s.engine != nil {
		s.engine.PrefetchPages(chapterId, fromPage, count)
	}
}

// SetPDFMetadata stores PDF page count and dimensions probed by the frontend PDF renderer.
func (s *KomaService) SetPDFMetadata(chapterId string, dims []models.PageDimension) error {
	if s.engine == nil {
		return nil
	}
	return s.engine.SetPDFMetadata(chapterId, dims)
}

// SaveChapterCover stores a cover thumbnail decoded from base64 image data if none is cached yet.
func (s *KomaService) SaveChapterCover(path string, imageDataBase64 string) error {
	if s.engine == nil || strings.TrimSpace(path) == "" || strings.TrimSpace(imageDataBase64) == "" {
		return nil
	}
	rawStr := strings.TrimSpace(imageDataBase64)
	if idx := strings.Index(rawStr, ";base64,"); idx >= 0 {
		rawStr = rawStr[idx+len(";base64,"):]
	}
	raw, err := base64.StdEncoding.DecodeString(rawStr)
	if err != nil {
		return err
	}
	return s.engine.SaveChapterCoverFromBytes(path, raw)
}

// AddLibraryRootDialog opens a directory picker and appends the chosen folder to settings.LibraryRoots.
func (s *KomaService) AddLibraryRootDialog() ([]string, error) {
	if isMobileRuntime() {
		return nil, errors.New("desktop library picker is unavailable on mobile")
	}
	if s.store == nil {
		return nil, errors.New("storage unavailable")
	}
	app := application.Get()
	if app == nil {
		return nil, errors.New("application not ready")
	}
	dlg := app.Dialog.OpenFile().
		SetTitle("Add Folder to Library").
		CanChooseDirectories(true).
		CanChooseFiles(false)
	if win := app.Window.Current(); win != nil {
		dlg.AttachToWindow(win)
	}
	selected, err := dlg.PromptForSingleSelection()
	if err != nil || strings.TrimSpace(selected) == "" {
		return s.store.GetSettings().LibraryRoots, nil
	}
	return s.AddLibraryRoot(selected)
}

// AddLibraryRoot validates dirPath and persists it in settings.LibraryRoots.
func (s *KomaService) AddLibraryRoot(dirPath string) ([]string, error) {
	if s.store == nil {
		return nil, errors.New("storage unavailable")
	}
	clean := filepath.Clean(strings.TrimSpace(dirPath))
	if clean == "" {
		return s.store.GetSettings().LibraryRoots, nil
	}
	info, err := os.Stat(clean)
	if err != nil || !info.IsDir() {
		return nil, errors.New("selected path is not an accessible directory")
	}
	return s.store.AddLibraryRoot(clean)
}

// RemoveLibraryRoot removes rootPath from settings.LibraryRoots.
func (s *KomaService) RemoveLibraryRoot(rootPath string) ([]string, error) {
	if s.store == nil {
		return nil, errors.New("storage unavailable")
	}
	return s.store.RemoveLibraryRoot(rootPath)
}

// ScanLibrary inspects configured library folders (or a subfolder within them) with first-page cover metadata.
func (s *KomaService) ScanLibrary(dirPath string) (*models.LibraryScanResult, error) {
	if s.store == nil || s.engine == nil {
		return &models.LibraryScanResult{
			Roots:   []string{},
			Entries: []models.LibraryEntry{},
			Errors:  []string{},
		}, nil
	}
	roots := s.store.GetSettings().LibraryRoots
	return s.engine.ScanLibrary(roots, dirPath)
}

func currentWindow() application.Window {
	app := application.Get()
	if app == nil {
		return nil
	}
	if win := app.Window.Current(); win != nil {
		return win
	}
	windows := app.Window.GetAll()
	if len(windows) > 0 {
		return windows[0]
	}
	return nil
}

// WindowMinimise minimizes the application window.
func (s *KomaService) WindowMinimise() {
	if isMobileRuntime() {
		return
	}
	if win := currentWindow(); win != nil {
		win.Minimise()
	}
}

// WindowToggleMaximise toggles between maximized and restored window states.
func (s *KomaService) WindowToggleMaximise() {
	if isMobileRuntime() {
		return
	}
	if win := currentWindow(); win != nil {
		win.ToggleMaximise()
	}
}

// WindowClose closes the application window.
func (s *KomaService) WindowClose() {
	if isMobileRuntime() {
		return
	}
	if win := currentWindow(); win != nil {
		s.saveWindowGeometry(win)
		win.Close()
		return
	}
	if app := application.Get(); app != nil {
		app.Quit()
	}
}

// WindowIsMaximised reports whether the window is currently maximized.
func (s *KomaService) WindowIsMaximised() bool {
	if isMobileRuntime() {
		return false
	}
	if win := currentWindow(); win != nil {
		return win.IsMaximised()
	}
	return false
}

// WindowToggleFullscreen toggles fullscreen mode and returns the resulting state.
func (s *KomaService) WindowToggleFullscreen() bool {
	if isMobileRuntime() {
		return false
	}
	win := currentWindow()
	if win == nil {
		return false
	}
	if win.IsFullscreen() {
		win.UnFullscreen()
		return false
	}
	win.Fullscreen()
	return true
}

// OpenExternalURL opens a URL in the system default browser.
func (s *KomaService) OpenExternalURL(url string) {
	trimmed := strings.TrimSpace(url)
	if !strings.HasPrefix(trimmed, "https://") && !strings.HasPrefix(trimmed, "http://") {
		return
	}
	if isMobileRuntime() {
		application.Mobile.OpenURL(trimmed)
		return
	}
	if app := application.Get(); app != nil {
		_ = app.Browser.OpenURL(trimmed)
	}
}

// OpenDataFolder opens the application data directory in the OS file manager.
func (s *KomaService) OpenDataFolder() error {
	if isMobileRuntime() {
		return errors.New("opening data folder is not supported on mobile platforms")
	}
	var dir string
	if s.store != nil {
		dir = s.store.DataDir()
	}
	if dir == "" {
		resolved, err := storage.ResolveDataDir()
		if err != nil {
			return err
		}
		dir = resolved
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	switch runtime.GOOS {
	case "windows":
		return exec.Command("explorer.exe", dir).Start()
	case "darwin":
		return exec.Command("open", dir).Start()
	default:
		return exec.Command("xdg-open", dir).Start()
	}
}

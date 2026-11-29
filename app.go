package main

import (
	"context"
	"errors"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"

	"manga-reader/internal/models"
	"manga-reader/internal/reader"
	"manga-reader/internal/storage"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

const (
	appName        = "MangaReader"
	appVersion     = "1.0.0"
	appAuthor      = "Esmaeil MKH"
	appGithubURL   = "https://github.com/esmail-mkh"
	appTelegramURL = "https://t.me/EsMailMKH"
)

// App exposes the backend API bound to the Wails frontend.
type App struct {
	ctx      context.Context
	store    *storage.Store
	engine   *reader.Engine
	dropOnce sync.Once
}

// NewApp creates a new App instance backed by the default Windows Documents storage directory.
func NewApp() *App {
	store, err := storage.NewDefaultStore()
	if err != nil {
		fallbackDir := filepath.Join(os.TempDir(), "EMKH_Apps", "MangaReader")
		store, _ = storage.NewStore(fallbackDir)
	}
	return NewAppWithStore(store)
}

// NewAppWithStore creates a new App instance backed by the supplied store.
func NewAppWithStore(store *storage.Store) *App {
	return &App{
		store:  store,
		engine: reader.NewEngine(store, reader.DefaultCacheBudgetBytes),
	}
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx

	settings := a.GetSettings()
	if settings.WindowWidth >= 640 && settings.WindowHeight >= 480 {
		runtime.WindowSetSize(ctx, settings.WindowWidth, settings.WindowHeight)
	}
	if settings.WindowMaximized {
		runtime.WindowMaximise(ctx)
	}

	a.registerFileDrop(ctx)
}

func (a *App) domReady(ctx context.Context) {
	a.ctx = ctx
	a.registerFileDrop(ctx)
}

func (a *App) registerFileDrop(ctx context.Context) {
	if ctx == nil {
		return
	}
	a.dropOnce.Do(func() {
		runtime.OnFileDrop(ctx, func(_ int, _ int, paths []string) {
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
				result, err := a.OpenPaths(dropPaths)
				if err != nil {
					result = &models.OpenResult{
						Chapters: []models.ChapterSummary{},
						Errors:   []string{err.Error()},
					}
				}
				if a.ctx != nil && result != nil {
					runtime.EventsEmit(a.ctx, "files-dropped", result)
				}
			}(copied)
		})
	})
}

func (a *App) beforeClose(ctx context.Context) (prevent bool) {
	if a.store != nil && ctx != nil {
		w, h := runtime.WindowGetSize(ctx)
		maximized := runtime.WindowIsMaximised(ctx)
		_ = a.store.UpdateWindowGeometry(w, h, maximized)
	}
	if a.engine != nil {
		a.engine.Close()
	}
	return false
}

// mediaHandler streams chapter page images at /manga-media/{chapterId}/{pageIndex}.
func (a *App) mediaHandler() http.Handler {
	if a.engine != nil {
		return a.engine.MediaHandler()
	}
	return http.NotFoundHandler()
}

// GetSettings returns the current reader and window settings.
func (a *App) GetSettings() models.ReaderSettings {
	if a.store == nil {
		return models.DefaultReaderSettings()
	}
	return a.store.GetSettings()
}

// SaveSettings persists reader and window settings.
func (a *App) SaveSettings(settings models.ReaderSettings) error {
	if a.store == nil {
		return errors.New("storage unavailable")
	}
	return a.store.SaveSettings(settings)
}

// GetAppInfo returns application metadata and local data directory info.
func (a *App) GetAppInfo() models.AppInfo {
	dataDir := ""
	if a.store != nil {
		dataDir = a.store.DataDir()
	}
	return models.AppInfo{
		Name:        appName,
		Version:     appVersion,
		DataDir:     dataDir,
		GithubURL:   appGithubURL,
		TelegramURL: appTelegramURL,
		Author:      appAuthor,
	}
}

// GetHistory returns persisted reading history entries.
func (a *App) GetHistory() []models.HistoryEntry {
	if a.store == nil {
		return []models.HistoryEntry{}
	}
	return a.store.GetHistory()
}

// UpdateProgress records reading progress for a chapter path.
func (a *App) UpdateProgress(path, title, sourceType string, page, totalPages int, scrollRatio float64) error {
	if a.store == nil {
		return errors.New("storage unavailable")
	}
	return a.store.UpdateProgress(path, title, sourceType, page, totalPages, scrollRatio)
}

// ToggleBookmark toggles bookmark status for a chapter path.
func (a *App) ToggleBookmark(path, title, sourceType string, page, totalPages int) (bool, error) {
	if a.store == nil {
		return false, errors.New("storage unavailable")
	}
	return a.store.ToggleBookmark(path, title, sourceType, page, totalPages)
}

// ClearHistory clears reading history.
func (a *App) ClearHistory() error {
	if a.store == nil {
		return errors.New("storage unavailable")
	}
	return a.store.ClearHistory()
}

// OpenImageFilesDialog opens a multi-file picker for image files.
func (a *App) OpenImageFilesDialog() (*models.OpenResult, error) {
	if a.ctx == nil {
		return nil, errors.New("application window not ready")
	}
	paths, err := runtime.OpenMultipleFilesDialog(a.ctx, runtime.OpenDialogOptions{
		Title: "Open Manga Images",
		Filters: []runtime.FileFilter{
			{
				DisplayName: "Images (*.png, *.jpg, *.jpeg, *.webp, *.gif, *.bmp, *.avif)",
				Pattern:     "*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp;*.avif",
			},
		},
	})
	if err != nil || len(paths) == 0 {
		return nil, err
	}
	return a.OpenPaths(paths)
}

// OpenArchivesDialog opens a multi-file picker for archive/comic files.
func (a *App) OpenArchivesDialog() (*models.OpenResult, error) {
	if a.ctx == nil {
		return nil, errors.New("application window not ready")
	}
	paths, err := runtime.OpenMultipleFilesDialog(a.ctx, runtime.OpenDialogOptions{
		Title: "Open Comic Archives",
		Filters: []runtime.FileFilter{
			{
				DisplayName: "Comic Archives (*.cbz, *.zip, *.cbr, *.rar, *.cb7, *.7z)",
				Pattern:     "*.cbz;*.zip;*.cbr;*.rar;*.cb7;*.7z",
			},
		},
	})
	if err != nil || len(paths) == 0 {
		return nil, err
	}
	return a.OpenPaths(paths)
}

// OpenFolderDialog opens a folder picker for a chapter or series directory.
func (a *App) OpenFolderDialog() (*models.OpenResult, error) {
	if a.ctx == nil {
		return nil, errors.New("application window not ready")
	}
	dir, err := runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{
		Title: "Open Manga Folder",
	})
	if err != nil || strings.TrimSpace(dir) == "" {
		return nil, err
	}
	return a.OpenPaths([]string{dir})
}

// OpenAnyFilesDialog opens a file picker for images or archives.
func (a *App) OpenAnyFilesDialog() (*models.OpenResult, error) {
	if a.ctx == nil {
		return nil, errors.New("application window not ready")
	}
	paths, err := runtime.OpenMultipleFilesDialog(a.ctx, runtime.OpenDialogOptions{
		Title: "Open Manga Files or Archives",
		Filters: []runtime.FileFilter{
			{
				DisplayName: "Manga & Comic Files (*.cbz, *.zip, *.cbr, *.rar, *.cb7, *.7z, Images)",
				Pattern:     "*.cbz;*.zip;*.cbr;*.rar;*.cb7;*.7z;*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp;*.avif",
			},
			{
				DisplayName: "Comic Archives (*.cbz, *.zip, *.cbr, *.rar, *.cb7, *.7z)",
				Pattern:     "*.cbz;*.zip;*.cbr;*.rar;*.cb7;*.7z",
			},
			{
				DisplayName: "Images (*.png, *.jpg, *.jpeg, *.webp, *.gif, *.bmp, *.avif)",
				Pattern:     "*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp;*.avif",
			},
		},
	})
	if err != nil || len(paths) == 0 {
		return nil, err
	}
	return a.OpenPaths(paths)
}

// OpenPaths opens files or folders directly from dropped or CLI paths.
func (a *App) OpenPaths(paths []string) (*models.OpenResult, error) {
	if a.engine == nil {
		return nil, errors.New("reader engine unavailable")
	}
	return a.engine.OpenPaths(paths)
}

// ActivateChapter switches the active chapter and returns its pages and siblings.
func (a *App) ActivateChapter(chapterId string) (*models.ChapterContent, error) {
	if a.engine == nil {
		return nil, errors.New("reader engine unavailable")
	}
	return a.engine.ActivateChapter(chapterId)
}

// OpenSiblingChapter opens an adjacent chapter by path.
func (a *App) OpenSiblingChapter(path string) (*models.OpenResult, error) {
	if a.engine == nil {
		return nil, errors.New("reader engine unavailable")
	}
	return a.engine.OpenSiblingChapter(path)
}

// CloseChapter removes a loaded chapter by ID.
func (a *App) CloseChapter(chapterId string) error {
	if a.engine == nil {
		return nil
	}
	return a.engine.CloseChapter(chapterId)
}

// CloseAllChapters clears all loaded chapters.
func (a *App) CloseAllChapters() error {
	if a.engine == nil {
		return nil
	}
	return a.engine.CloseAllChapters()
}

// PrefetchChapter warms the page cache for a chapter.
func (a *App) PrefetchChapter(chapterId string) {
	if a.engine != nil {
		a.engine.PrefetchChapter(chapterId)
	}
}

// PrefetchPages warms the page cache for a range of pages.
func (a *App) PrefetchPages(chapterId string, fromPage int, count int) {
	if a.engine != nil {
		a.engine.PrefetchPages(chapterId, fromPage, count)
	}
}

// WindowMinimise minimizes the application window.
func (a *App) WindowMinimise() {
	if a.ctx != nil {
		runtime.WindowMinimise(a.ctx)
	}
}

// WindowToggleMaximise toggles between maximized and restored window states.
func (a *App) WindowToggleMaximise() {
	if a.ctx != nil {
		runtime.WindowToggleMaximise(a.ctx)
	}
}

// WindowClose closes the application window.
func (a *App) WindowClose() {
	if a.ctx != nil {
		runtime.Quit(a.ctx)
	}
}

// WindowIsMaximised reports whether the window is currently maximized.
func (a *App) WindowIsMaximised() bool {
	if a.ctx == nil {
		return false
	}
	return runtime.WindowIsMaximised(a.ctx)
}

// WindowToggleFullscreen toggles fullscreen mode and returns the resulting state.
func (a *App) WindowToggleFullscreen() bool {
	if a.ctx == nil {
		return false
	}
	if runtime.WindowIsFullscreen(a.ctx) {
		runtime.WindowUnfullscreen(a.ctx)
		return false
	}
	runtime.WindowFullscreen(a.ctx)
	return true
}

// OpenExternalURL opens a URL in the system default browser.
func (a *App) OpenExternalURL(url string) {
	if a.ctx == nil {
		return
	}
	trimmed := strings.TrimSpace(url)
	if strings.HasPrefix(trimmed, "https://") || strings.HasPrefix(trimmed, "http://") {
		runtime.BrowserOpenURL(a.ctx, trimmed)
	}
}

// OpenDataFolder opens the application data directory in Windows Explorer.
func (a *App) OpenDataFolder() error {
	var dir string
	if a.store != nil {
		dir = a.store.DataDir()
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
	return exec.Command("explorer.exe", dir).Start()
}

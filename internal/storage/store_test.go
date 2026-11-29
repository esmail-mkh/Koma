package storage

import (
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestResolveDataDir(t *testing.T) {
	dir, err := ResolveDataDir()
	if err != nil {
		t.Fatalf("ResolveDataDir returned error: %v", err)
	}
	expectedSuffix := filepath.Join("EMKH_Apps", "MangaReader")
	if !strings.HasSuffix(dir, expectedSuffix) {
		t.Fatalf("expected dataDir %q to end with %q", dir, expectedSuffix)
	}
}

func TestSettingsDefaultsAndAtomicPersistence(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "EMKH_Apps", "MangaReader")
	store, err := NewStore(dir)
	if err != nil {
		t.Fatalf("NewStore failed: %v", err)
	}

	if _, err := os.Stat(dir); err != nil {
		t.Fatalf("expected data directory to exist: %v", err)
	}

	def := store.GetSettings()
	if def.AutoScrollSpeed != 140 {
		t.Fatalf("expected default AutoScrollSpeed 140, got %v", def.AutoScrollSpeed)
	}
	if def.ReadingDirection != "rtl" {
		t.Fatalf("expected default ReadingDirection rtl, got %q", def.ReadingDirection)
	}
	if def.Language != "en" || def.Theme != "dark" || def.FitMode != "width" || def.ReaderMode != "webtoon" {
		t.Fatalf("unexpected default settings: %+v", def)
	}
	if def.Zoom != 100 || def.PageGap != 8 || def.MaxContentWidth != 960 {
		t.Fatalf("unexpected default numeric settings: %+v", def)
	}
	if !def.AutoDiscoverSiblings || def.AutoNextChapter || !def.ShowPageNumbers || !def.SidebarOpen {
		t.Fatalf("unexpected default boolean settings: %+v", def)
	}
	if def.Filters.Brightness != 100 || def.Filters.Contrast != 100 || def.Filters.Warmth != 0 {
		t.Fatalf("unexpected default filters: %+v", def.Filters)
	}

	custom := def
	custom.Language = "fa"
	custom.Theme = "light"
	custom.PageGap = 0
	custom.AutoScrollSpeed = 220
	custom.WindowWidth = 1440
	custom.WindowHeight = 900
	custom.WindowMaximized = false
	custom.Filters.Warmth = 35

	if err := store.SaveSettings(custom); err != nil {
		t.Fatalf("SaveSettings failed: %v", err)
	}

	// Verify no temporary files were left behind by atomic write.
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("ReadDir failed: %v", err)
	}
	for _, entry := range entries {
		if strings.Contains(entry.Name(), ".tmp-") {
			t.Fatalf("found leftover temp file %q", entry.Name())
		}
	}

	// Simulate window maximizing on close: should keep restored dimensions (1440x900).
	if err := store.UpdateWindowGeometry(1920, 1080, true); err != nil {
		t.Fatalf("UpdateWindowGeometry failed: %v", err)
	}

	reloaded, err := NewStore(dir)
	if err != nil {
		t.Fatalf("reload NewStore failed: %v", err)
	}
	got := reloaded.GetSettings()
	if got.Language != "fa" || got.Theme != "light" || got.PageGap != 0 || got.AutoScrollSpeed != 220 {
		t.Fatalf("reloaded settings mismatch: %+v", got)
	}
	if got.WindowWidth != 1440 || got.WindowHeight != 900 || !got.WindowMaximized {
		t.Fatalf("expected restored 1440x900 + maximized=true, got %dx%d maximized=%v", got.WindowWidth, got.WindowHeight, got.WindowMaximized)
	}
}

func TestHistoryPersistenceBookmarksAndCap(t *testing.T) {
	dir := t.TempDir()
	store, err := NewStore(dir)
	if err != nil {
		t.Fatalf("NewStore failed: %v", err)
	}
	store.SetMaxHistoryForTest(10)

	// Add 4 bookmarked entries first (oldest timestamps).
	for i := 0; i < 4; i++ {
		p := filepath.Join(dir, "manga", "bookmarked_"+string(rune('a'+i))+".cbz")
		if _, err := store.ToggleBookmark(p, "Bookmarked", "archive", i, 20); err != nil {
			t.Fatalf("ToggleBookmark failed: %v", err)
		}
		time.Sleep(2 * time.Millisecond)
	}

	// Add 12 regular entries to exceed cap of 10.
	for i := 0; i < 12; i++ {
		p := filepath.Join(dir, "manga", "regular_"+string(rune('a'+i))+".cbz")
		if err := store.UpdateProgress(p, "Regular", "archive", i, 30, 0.5); err != nil {
			t.Fatalf("UpdateProgress failed: %v", err)
		}
		time.Sleep(2 * time.Millisecond)
	}

	hist := store.GetHistory()
	if len(hist) != 10 {
		t.Fatalf("expected capped history length 10, got %d", len(hist))
	}

	bookmarkedCount := 0
	for _, entry := range hist {
		if entry.Bookmarked {
			bookmarkedCount++
		}
		if _, err := time.Parse(time.RFC3339, entry.UpdatedAt); err != nil {
			t.Fatalf("expected RFC3339 UpdatedAt, got %q: %v", entry.UpdatedAt, err)
		}
	}
	if bookmarkedCount != 4 {
		t.Fatalf("expected all 4 bookmarked entries preserved after cap, got %d", bookmarkedCount)
	}

	// UpdateProgress on a bookmarked path preserves its bookmark and updates page/ratio.
	target := filepath.Join(dir, "manga", "bookmarked_a.cbz")
	if err := store.UpdateProgress(target, "Bookmarked A", "archive", 12, 20, 0.75); err != nil {
		t.Fatalf("UpdateProgress failed: %v", err)
	}
	lastPage, ratio, ok := store.LookupProgress(target)
	if !ok || lastPage != 12 || ratio != 0.75 {
		t.Fatalf("LookupProgress mismatch: ok=%v page=%d ratio=%v", ok, lastPage, ratio)
	}

	// Verify reload from disk keeps bookmark true.
	reloaded, err := NewStore(dir)
	if err != nil {
		t.Fatalf("reload failed: %v", err)
	}
	foundBookmarked := false
	for _, entry := range reloaded.GetHistory() {
		if strings.EqualFold(entry.Path, target) {
			foundBookmarked = entry.Bookmarked && entry.LastPage == 12
		}
	}
	if !foundBookmarked {
		t.Fatalf("expected updated bookmarked entry persisted across reload")
	}

	if err := store.ClearHistory(); err != nil {
		t.Fatalf("ClearHistory failed: %v", err)
	}
	if got := store.GetHistory(); len(got) != 0 {
		t.Fatalf("expected empty history after ClearHistory, got %d", len(got))
	}
}

func TestStoreConcurrentAccess(t *testing.T) {
	store, err := NewStore(t.TempDir())
	if err != nil {
		t.Fatalf("NewStore failed: %v", err)
	}

	var wg sync.WaitGroup
	for i := 0; i < 16; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			p := filepath.Join("C:\\Manga", "ch", string(rune('a'+(idx%5)))+".cbz")
			_ = store.UpdateProgress(p, "Ch", "archive", idx, 50, 0.25)
			s := store.GetSettings()
			s.Zoom = float64(100 + idx)
			_ = store.SaveSettings(s)
		}(i)
	}
	wg.Wait()
}

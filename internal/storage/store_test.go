package storage

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"manga-reader/internal/models"
)

func TestResolveDataDir(t *testing.T) {
	dir, err := ResolveDataDir()
	if err != nil {
		t.Fatalf("ResolveDataDir returned error: %v", err)
	}
	expectedSuffix := filepath.Join("EMKH_Apps", "Koma")
	if !strings.HasSuffix(dir, expectedSuffix) {
		t.Fatalf("expected dataDir %q to end with %q", dir, expectedSuffix)
	}
}

func TestSettingsDefaultsAndAtomicPersistence(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "EMKH_Apps", "Koma")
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
	if def.Zoom != 100 || def.PageGap != 0 || def.MaxContentWidth != 960 {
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
	custom.PageGap = 12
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
	if got.Language != "fa" || got.Theme != "light" || got.PageGap != 12 || got.AutoScrollSpeed != 220 {
		t.Fatalf("reloaded settings mismatch: %+v", got)
	}
	if got.WindowWidth != 1440 || got.WindowHeight != 900 || !got.WindowMaximized {
		t.Fatalf("expected restored 1440x900 + maximized=true, got %dx%d maximized=%v", got.WindowWidth, got.WindowHeight, got.WindowMaximized)
	}

	// Narrow vertical strip geometry (down to 240x320) should be persisted and restored.
	if err := reloaded.UpdateWindowGeometry(280, 860, false); err != nil {
		t.Fatalf("UpdateWindowGeometry narrow failed: %v", err)
	}
	reloadedNarrow, err := NewStore(dir)
	if err != nil {
		t.Fatalf("reload narrow NewStore failed: %v", err)
	}
	gotNarrow := reloadedNarrow.GetSettings()
	if gotNarrow.WindowWidth != 280 || gotNarrow.WindowHeight != 860 || gotNarrow.WindowMaximized {
		t.Fatalf("expected restored 280x860 + maximized=false, got %dx%d maximized=%v", gotNarrow.WindowWidth, gotNarrow.WindowHeight, gotNarrow.WindowMaximized)
	}

	// Invalid sub-minimum geometry (< 240x320) should be ignored.
	if err := reloadedNarrow.UpdateWindowGeometry(120, 200, false); err != nil {
		t.Fatalf("UpdateWindowGeometry sub-min failed: %v", err)
	}
	if gotAfterInvalid := reloadedNarrow.GetSettings(); gotAfterInvalid.WindowWidth != 280 || gotAfterInvalid.WindowHeight != 860 {
		t.Fatalf("expected sub-min update to preserve 280x860, got %dx%d", gotAfterInvalid.WindowWidth, gotAfterInvalid.WindowHeight)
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

func TestLegacyMangaReaderMigration(t *testing.T) {
	root := t.TempDir()
	legacyDir := filepath.Join(root, "EMKH_Apps", "MangaReader")
	komaDir := filepath.Join(root, "EMKH_Apps", "Koma")

	legacyStore, err := NewStore(legacyDir)
	if err != nil {
		t.Fatalf("NewStore legacy failed: %v", err)
	}
	legacySettings := legacyStore.GetSettings()
	legacySettings.Language = "fa"
	legacySettings.Theme = "light"
	legacySettings.FitMode = "custom"
	legacySettings.Zoom = 65
	if err := legacyStore.SaveSettings(legacySettings); err != nil {
		t.Fatalf("SaveSettings legacy failed: %v", err)
	}
	chapterPath := filepath.Join(root, "manga", "ch01.cbz")
	if err := legacyStore.UpdateProgress(chapterPath, "Chapter 1", "archive", 5, 18, 0.42); err != nil {
		t.Fatalf("UpdateProgress legacy failed: %v", err)
	}
	if _, err := legacyStore.ToggleBookmark(chapterPath, "Chapter 1", "archive", 5, 18); err != nil {
		t.Fatalf("ToggleBookmark legacy failed: %v", err)
	}

	komaStore, err := NewStore(komaDir)
	if err != nil {
		t.Fatalf("NewStore koma failed: %v", err)
	}
	gotSettings := komaStore.GetSettings()
	if gotSettings.Language != "fa" || gotSettings.Theme != "light" || gotSettings.FitMode != "custom" || gotSettings.Zoom != 65 {
		t.Fatalf("expected migrated settings, got %+v", gotSettings)
	}
	gotHist := komaStore.GetHistory()
	if len(gotHist) != 1 || gotHist[0].LastPage != 5 || !gotHist[0].Bookmarked {
		t.Fatalf("expected migrated history entry, got %+v", gotHist)
	}

	// Legacy files must remain intact (non-destructive copy).
	if _, err := os.Stat(filepath.Join(legacyDir, settingsFileName)); err != nil {
		t.Fatalf("expected legacy settings.json preserved: %v", err)
	}
	if _, err := os.Stat(filepath.Join(legacyDir, historyFileName)); err != nil {
		t.Fatalf("expected legacy history.json preserved: %v", err)
	}

	// Once Koma has its own files (including cleared history), later reloads must not overwrite them.
	gotSettings.Zoom = 125
	if err := komaStore.SaveSettings(gotSettings); err != nil {
		t.Fatalf("SaveSettings koma failed: %v", err)
	}
	if err := komaStore.ClearHistory(); err != nil {
		t.Fatalf("ClearHistory koma failed: %v", err)
	}

	reloaded, err := NewStore(komaDir)
	if err != nil {
		t.Fatalf("reload NewStore koma failed: %v", err)
	}
	if reloaded.GetSettings().Zoom != 125 {
		t.Fatalf("expected Zoom=125 preserved after reload, got %v", reloaded.GetSettings().Zoom)
	}
	if len(reloaded.GetHistory()) != 0 {
		t.Fatalf("expected cleared history preserved after reload, got %d entries", len(reloaded.GetHistory()))
	}
}

func TestLegacyMigrationPartialNonOverwriting(t *testing.T) {
	root := t.TempDir()
	legacyDir := filepath.Join(root, "EMKH_Apps", "MangaReader")
	komaDir := filepath.Join(root, "EMKH_Apps", "Koma")

	legacyStore, err := NewStore(legacyDir)
	if err != nil {
		t.Fatalf("NewStore legacy failed: %v", err)
	}
	legacySettings := legacyStore.GetSettings()
	legacySettings.Zoom = 55
	if err := legacyStore.SaveSettings(legacySettings); err != nil {
		t.Fatalf("SaveSettings legacy failed: %v", err)
	}
	if err := legacyStore.UpdateProgress(filepath.Join(root, "ch02.cbz"), "Ch 2", "archive", 3, 12, 0.25); err != nil {
		t.Fatalf("UpdateProgress legacy failed: %v", err)
	}

	// Pre-seed only settings.json in Koma before history.json exists there.
	if err := os.MkdirAll(komaDir, 0o755); err != nil {
		t.Fatalf("MkdirAll koma failed: %v", err)
	}
	komaSeed := legacyStore.GetSettings()
	komaSeed.Zoom = 140
	if err := writeJSONAtomic(filepath.Join(komaDir, settingsFileName), komaSeed); err != nil {
		t.Fatalf("seed koma settings failed: %v", err)
	}

	komaStore, err := NewStore(komaDir)
	if err != nil {
		t.Fatalf("NewStore koma failed: %v", err)
	}
	if komaStore.GetSettings().Zoom != 140 {
		t.Fatalf("expected existing Koma settings preserved (Zoom=140), got %v", komaStore.GetSettings().Zoom)
	}
	if len(komaStore.GetHistory()) != 1 {
		t.Fatalf("expected missing history.json migrated, got %d entries", len(komaStore.GetHistory()))
	}
}

func TestAmoledThemeDeleteHistoryAndCoverHelpers(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "EMKH_Apps", "Koma")
	store, err := NewStore(dir)
	if err != nil {
		t.Fatalf("NewStore failed: %v", err)
	}

	s := store.GetSettings()
	if !s.KeepScreenOn || !s.VolumeKeyPaging || !s.ImmersiveMode || !s.Glassmorphism {
		t.Fatalf("expected KeepScreenOn, VolumeKeyPaging, ImmersiveMode, Glassmorphism defaults true: %+v", s)
	}

	s.Theme = "amoled"
	s.KeepScreenOn = false
	s.Glassmorphism = false
	if err := store.SaveSettings(s); err != nil {
		t.Fatalf("SaveSettings amoled failed: %v", err)
	}
	if store.GetSettings().Theme != "amoled" || store.GetSettings().KeepScreenOn || store.GetSettings().Glassmorphism {
		t.Fatalf("unexpected persisted amoled/keepScreenOn/glassmorphism settings: %+v", store.GetSettings())
	}

	// Verify legacy JSON without newer boolean fields preserves true defaults.
	legacyDir := filepath.Join(t.TempDir(), "EMKH_Apps", "Koma")
	if err := os.MkdirAll(legacyDir, 0o755); err != nil {
		t.Fatalf("MkdirAll legacyDir failed: %v", err)
	}
	if err := os.WriteFile(filepath.Join(legacyDir, settingsFileName), []byte(`{"language":"fa","theme":"dark"}`), 0o644); err != nil {
		t.Fatalf("WriteFile legacy settings failed: %v", err)
	}
	upgraded, err := NewStore(legacyDir)
	if err != nil {
		t.Fatalf("NewStore upgraded failed: %v", err)
	}
	if !upgraded.GetSettings().Glassmorphism || !upgraded.GetSettings().ImmersiveMode {
		t.Fatalf("expected missing booleans in legacy settings to default true: %+v", upgraded.GetSettings())
	}

	p1 := filepath.Join(t.TempDir(), "ch01.cbz")
	p2 := filepath.Join(t.TempDir(), "ch02.cbz")
	if err := store.UpdateProgress(p1, "Ch 1", "archive", 5, 10, 0.5); err != nil {
		t.Fatalf("UpdateProgress p1 failed: %v", err)
	}
	if err := store.UpdateProgress(p2, "Ch 2", "archive", 9, 10, 1.0); err != nil {
		t.Fatalf("UpdateProgress p2 failed: %v", err)
	}

	id1 := store.HistoryIDForPath(p1)
	if err := store.SaveCoverBytes(id1, []byte("fakejpeg")); err != nil {
		t.Fatalf("SaveCoverBytes failed: %v", err)
	}
	if !store.HasCover(id1) {
		t.Fatalf("expected HasCover true for %s", id1)
	}
	if store.CoversSizeBytes() <= 0 {
		t.Fatalf("expected positive CoversSizeBytes")
	}

	hist := store.GetHistory()
	foundCover := false
	for _, entry := range hist {
		if entry.ID == id1 && strings.Contains(entry.CoverURL, id1) {
			foundCover = true
		}
	}
	if !foundCover {
		t.Fatalf("expected CoverURL populated in GetHistory(): %+v", hist)
	}

	if err := store.DeleteHistoryEntry(p1); err != nil {
		t.Fatalf("DeleteHistoryEntry failed: %v", err)
	}
	if store.HasCover(id1) {
		t.Fatalf("expected deleted entry cover file removed")
	}
	if len(store.GetHistory()) != 1 {
		t.Fatalf("expected 1 remaining history entry, got %d", len(store.GetHistory()))
	}

	if _, err := store.CoverFilePath("../evil"); err == nil {
		t.Fatalf("expected traversal CoverFilePath rejected")
	}
}

func TestOrientationLockAndSAFSourcesMigration(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "data")
	store, err := NewStore(dir)
	if err != nil {
		t.Fatalf("NewStore failed: %v", err)
	}

	s := store.GetSettings()
	if s.OrientationLock != "auto" {
		t.Fatalf("expected default orientationLock 'auto', got %q", s.OrientationLock)
	}
	if s.ShowStatusOverlay {
		t.Fatalf("expected default showStatusOverlay false, got true")
	}
	s.OrientationLock = "portrait"
	s.ShowStatusOverlay = true
	_ = store.SaveSettings(s)
	saved := store.GetSettings()
	if saved.OrientationLock != "portrait" || !saved.ShowStatusOverlay {
		t.Fatalf("expected saved orientationLock 'portrait' and showStatusOverlay true, got %+v", saved)
	}
	s.OrientationLock = "invalid"
	_ = store.SaveSettings(s)
	if got := store.GetSettings().OrientationLock; got != "auto" {
		t.Fatalf("expected invalid orientationLock to reset to 'auto', got %q", got)
	}

	pickerPath := filepath.Join(dir, "cache", "wails-picker", "uuid-1", "Telegram.cbz")
	if err := store.UpdateProgress(pickerPath, "Telegram", "archive", 3, 12, 0.25); err != nil {
		t.Fatalf("UpdateProgress failed: %v", err)
	}
	if entry, ok := store.LookupEntry(pickerPath); !ok || !entry.Ephemeral {
		t.Fatalf("expected wails-picker history entry flagged Ephemeral, got %+v", entry)
	}

	oldSaf := filepath.Join(dir, "cache", "koma-library", "old-uuid", "Vol1.cbz")
	if err := store.UpdateProgress(oldSaf, "Vol1", "archive", 9, 20, 0.5); err != nil {
		t.Fatalf("UpdateProgress SAF failed: %v", err)
	}
	_, _ = store.ToggleBookmark(oldSaf, "Vol1", "archive", 9, 20)
	_ = store.SaveCoverBytes(store.HistoryIDForPath(oldSaf), []byte{0xFF, 0xD8, 0xFF, 0xD9})
	if err := store.AssociateSAFSource(oldSaf, "content://tree/1", "doc-1", "Vol1.cbz", false); err != nil {
		t.Fatalf("AssociateSAFSource old failed: %v", err)
	}

	newSaf := filepath.Join(dir, "cache", "koma-library", "new-uuid", "Vol1.cbz")
	if err := store.AssociateSAFSource(newSaf, "content://tree/1", "doc-1", "Vol1.cbz", false); err != nil {
		t.Fatalf("AssociateSAFSource migrate failed: %v", err)
	}

	migrated, ok := store.LookupEntry(newSaf)
	if !ok || migrated.LastPage != 9 || !migrated.Bookmarked || migrated.SafDocId != "doc-1" {
		t.Fatalf("expected migrated SAF entry with page 9 & bookmark, got ok=%v %+v", ok, migrated)
	}
	if _, stillOld := store.LookupEntry(oldSaf); stillOld {
		t.Fatalf("expected old UUID history entry removed after migration")
	}
	if !store.HasCover(migrated.ID) {
		t.Fatalf("expected cover thumbnail migrated to new ID")
	}
}

func TestLibraryRootsPersistenceAndDeduplication(t *testing.T) {
	dir := t.TempDir()
	store, err := NewStore(dir)
	if err != nil {
		t.Fatalf("NewStore failed: %v", err)
	}

	rootA := filepath.Join(dir, "Manga")
	rootB := filepath.Join(dir, "Comics")
	roots, err := store.AddLibraryRoot(rootA)
	if err != nil || len(roots) != 1 {
		t.Fatalf("AddLibraryRoot A failed: err=%v roots=%+v", err, roots)
	}
	roots, err = store.AddLibraryRoot(filepath.Join(dir, ".", "Manga"))
	if err != nil || len(roots) != 1 {
		t.Fatalf("expected duplicate root deduplicated, got err=%v roots=%+v", err, roots)
	}
	roots, err = store.AddLibraryRoot(rootB)
	if err != nil || len(roots) != 2 {
		t.Fatalf("AddLibraryRoot B failed: err=%v roots=%+v", err, roots)
	}

	reloaded, err := NewStore(dir)
	if err != nil {
		t.Fatalf("reload NewStore failed: %v", err)
	}
	got := reloaded.GetSettings().LibraryRoots
	if len(got) != 2 {
		t.Fatalf("expected 2 persisted library roots, got %+v", got)
	}
	got[0] = "mutated-copy"
	if reloaded.GetSettings().LibraryRoots[0] == "mutated-copy" {
		t.Fatalf("expected GetSettings to return defensive copy of LibraryRoots")
	}

	remaining, err := reloaded.RemoveLibraryRoot(rootA)
	if err != nil || len(remaining) != 1 || remaining[0] != filepath.Clean(rootB) {
		t.Fatalf("RemoveLibraryRoot failed: err=%v remaining=%+v", err, remaining)
	}
}

func TestSeriesProfilesPersistenceSanitizationAndDeletion(t *testing.T) {
	dir := t.TempDir()
	store, err := NewStore(dir)
	if err != nil {
		t.Fatalf("NewStore failed: %v", err)
	}

	if !store.GetSettings().PerSeriesProfiles {
		t.Fatalf("expected PerSeriesProfiles default true")
	}

	err = store.SaveSeriesProfile(models.SeriesProfile{
		Key:              "series:solo-leveling",
		Title:            "Solo Leveling",
		ReaderMode:       "invalid-mode",
		ReadingDirection: "ltr",
		FitMode:          "height",
		Zoom:             175,
		PageGap:          16,
		MaxContentWidth:  900,
		AutoScrollSpeed:  240,
		CoverOffset:      true,
		Filters: models.ImageFilters{
			Brightness: 110,
			Contrast:   105,
			Warmth:     20,
			Grayscale:  true,
		},
	})
	if err != nil {
		t.Fatalf("SaveSeriesProfile failed: %v", err)
	}

	reloaded, err := NewStore(dir)
	if err != nil {
		t.Fatalf("reload NewStore failed: %v", err)
	}
	got, ok := reloaded.GetSeriesProfile("series:solo-leveling")
	if !ok {
		t.Fatalf("expected persisted series profile")
	}
	if got.ReaderMode != "webtoon" || got.ReadingDirection != "ltr" || got.FitMode != "height" || !got.CoverOffset || !got.Filters.Grayscale {
		t.Fatalf("unexpected sanitized/persisted profile: %+v", got)
	}

	if err := reloaded.DeleteSeriesProfile("series:solo-leveling"); err != nil {
		t.Fatalf("DeleteSeriesProfile failed: %v", err)
	}
	if _, stillExists := reloaded.GetSeriesProfile("series:solo-leveling"); stillExists {
		t.Fatalf("expected series profile deleted")
	}
}

func TestBackupExportAndImportMergeOrReplace(t *testing.T) {
	srcDir := t.TempDir()
	src, err := NewStore(srcDir)
	if err != nil {
		t.Fatalf("NewStore src failed: %v", err)
	}

	s := src.GetSettings()
	s.Theme = "amoled"
	s.Language = "fa"
	s.LibraryRoots = []string{filepath.Join(srcDir, "MangaRoot")}
	if err := src.SaveSettings(s); err != nil {
		t.Fatalf("SaveSettings src failed: %v", err)
	}
	_ = src.UpdateProgress(filepath.Join(srcDir, "Ch01.cbz"), "Ch01", "archive", 5, 12, 0.4)
	_, _ = src.ToggleBookmark(filepath.Join(srcDir, "Ch01.cbz"), "Ch01", "archive", 5, 12)
	_ = src.SaveSeriesProfile(models.SeriesProfile{
		Key:              "archive:onepiece",
		Title:            "One Piece",
		ReaderMode:       "double",
		ReadingDirection: "rtl",
		FitMode:          "height",
		Zoom:             100,
		UpdatedAt:        "2026-12-05T10:00:00Z",
	})

	backup := src.ExportBackup("1.2.3")
	if backup.Format != BackupFormat || backup.Version != BackupSchemaVersion || len(backup.History) != 1 || len(backup.SeriesProfiles) != 1 {
		t.Fatalf("unexpected ExportBackup payload: %+v", backup)
	}

	dstDir := t.TempDir()
	dst, err := NewStore(dstDir)
	if err != nil {
		t.Fatalf("NewStore dst failed: %v", err)
	}
	dstSettings := dst.GetSettings()
	dstSettings.Theme = "light"
	dstSettings.LibraryRoots = []string{filepath.Join(dstDir, "ExistingRoot")}
	_ = dst.SaveSettings(dstSettings)
	_ = dst.UpdateProgress(filepath.Join(dstDir, "Local.cbz"), "Local", "archive", 2, 10, 0.2)

	// Invalid format should fail cleanly without mutating dst.
	if _, err := dst.ImportBackup(models.BackupPayload{Format: "wrong", Version: 1}, "merge"); err == nil {
		t.Fatalf("expected invalid backup format error")
	}

	// Merge mode preserves local theme, unions library roots, merges history & profiles.
	mergeRes, err := dst.ImportBackup(backup, "merge")
	if err != nil {
		t.Fatalf("ImportBackup merge failed: %v", err)
	}
	if mergeRes.Settings.Theme != "light" || len(mergeRes.Settings.LibraryRoots) != 2 {
		t.Fatalf("expected merge to keep theme 'light' and union 2 roots, got %+v", mergeRes.Settings)
	}
	if mergeRes.HistoryCount != 2 || mergeRes.ProfilesCount != 1 {
		t.Fatalf("expected 2 merged history entries and 1 profile, got %+v", mergeRes)
	}

	// Replace mode overwrites settings, history, and profiles from backup.
	replaceRes, err := dst.ImportBackup(backup, "replace")
	if err != nil {
		t.Fatalf("ImportBackup replace failed: %v", err)
	}
	if replaceRes.Settings.Theme != "amoled" || replaceRes.Settings.Language != "fa" || replaceRes.HistoryCount != 1 {
		t.Fatalf("expected replace to restore src settings and 1 history entry, got %+v", replaceRes)
	}
}

func TestReadingStatusPersistenceAutoAdvanceAndCap(t *testing.T) {
	store, err := NewStore(t.TempDir())
	if err != nil {
		t.Fatalf("NewStore failed: %v", err)
	}

	chapterPath := filepath.Join(t.TempDir(), "Chapter 05.cbz")

	// 1. Explicit "plan" status can be set before any pages are read.
	norm, err := store.SetReadingStatus(chapterPath, "Chapter 05", "archive", "  PLAN ")
	if err != nil || norm != "plan" {
		t.Fatalf("expected SetReadingStatus to normalize to 'plan', got norm=%q err=%v", norm, err)
	}
	if got := store.GetHistory(); len(got) != 1 || got[0].ReadingStatus != "plan" {
		t.Fatalf("expected history entry with status 'plan', got %+v", got)
	}

	// 2. Progress updates auto-advance "plan" -> "reading" and then -> "completed".
	if err := store.UpdateProgress(chapterPath, "Chapter 05", "archive", 3, 10, 0.3); err != nil {
		t.Fatalf("UpdateProgress reading failed: %v", err)
	}
	if entry, ok := store.LookupEntry(chapterPath); !ok || EffectiveReadingStatus(entry) != "reading" {
		t.Fatalf("expected auto-advance to 'reading', got ok=%v entry=%+v", ok, entry)
	}
	if err := store.UpdateProgress(chapterPath, "Chapter 05", "archive", 9, 10, 0.98); err != nil {
		t.Fatalf("UpdateProgress completed failed: %v", err)
	}
	if entry, ok := store.LookupEntry(chapterPath); !ok || EffectiveReadingStatus(entry) != "completed" {
		t.Fatalf("expected auto-advance to 'completed', got ok=%v entry=%+v", ok, entry)
	}

	// 3. Explicit "dropped" stays dropped even when opening/updating progress.
	if _, err := store.SetReadingStatus(chapterPath, "Chapter 05", "archive", "dropped"); err != nil {
		t.Fatalf("SetReadingStatus dropped failed: %v", err)
	}
	if err := store.UpdateProgress(chapterPath, "Chapter 05", "archive", 9, 10, 0.99); err != nil {
		t.Fatalf("UpdateProgress while dropped failed: %v", err)
	}
	if entry, ok := store.LookupEntry(chapterPath); !ok || entry.ReadingStatus != "dropped" {
		t.Fatalf("expected 'dropped' status not to be overwritten by progress, got ok=%v entry=%+v", ok, entry)
	}

	// 4. Setting "unread" resets progress counters back to page 0.
	if _, err := store.SetReadingStatus(chapterPath, "Chapter 05", "archive", "unread"); err != nil {
		t.Fatalf("SetReadingStatus unread failed: %v", err)
	}
	if entry, ok := store.LookupEntry(chapterPath); !ok || entry.ReadingStatus != "unread" || entry.LastPage != 0 || entry.ScrollRatio != 0 {
		t.Fatalf("expected 'unread' to reset page/scroll progress, got ok=%v entry=%+v", ok, entry)
	}

	// 5. Status-tagged entries are retained by sortAndCapHistory past maxHistory limit.
	store.SetMaxHistoryForTest(4)
	if _, err := store.SetReadingStatus(chapterPath, "Chapter 05", "archive", "plan"); err != nil {
		t.Fatalf("SetReadingStatus plan failed: %v", err)
	}
	extraDir := t.TempDir()
	for i := 0; i < 6; i++ {
		p := filepath.Join(extraDir, fmt.Sprintf("Extra_%03d.cbz", i))
		if err := store.UpdateProgress(p, fmt.Sprintf("Extra %03d", i), "archive", 1, 10, 0.1); err != nil {
			t.Fatalf("UpdateProgress extra %d failed: %v", i, err)
		}
	}
	if _, ok := store.LookupEntry(chapterPath); !ok {
		t.Fatalf("expected explicitly tagged status entry to be prioritized past maxHistory cap")
	}

	// 6. Invalid status is rejected.
	if _, err := store.SetReadingStatus(chapterPath, "Chapter 05", "archive", "invalid-status"); err == nil {
		t.Fatalf("expected error for invalid reading status")
	}
}

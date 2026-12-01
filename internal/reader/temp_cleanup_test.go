package reader

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestActivateChapterEvictsPreviousRAMCacheAndCleanupTempStaging(t *testing.T) {
	engine, _ := newTestEngine(t)

	root := t.TempDir()
	pickerRoot := filepath.Join(root, "wails-picker")
	libRoot := filepath.Join(root, "koma-library")
	userRoot := filepath.Join(root, "UserManga")
	engine.SetManagedTempRoots([]string{pickerRoot, libRoot})

	// 1. Staged Telegram / picker ZIPs inside unique UUID sessions
	ch1Zip := filepath.Join(pickerRoot, "uuid-1", "Ch01.cbz")
	ch2Zip := filepath.Join(pickerRoot, "uuid-2", "Ch02.cbz")
	createTestZipArchive(t, ch1Zip, map[string][]byte{
		"01.webp": makeWebPBytes(600, 900),
		"02.webp": makeWebPBytes(600, 900),
	})
	createTestZipArchive(t, ch2Zip, map[string][]byte{
		"01.webp": makeWebPBytes(600, 900),
	})

	// 2. Staged SAF series folder sharing one session UUID with two subfolders
	libChA := filepath.Join(libRoot, "uuid-lib", "Series", "ChA", "01.webp")
	libChB := filepath.Join(libRoot, "uuid-lib", "Series", "ChB", "01.webp")
	writeFile(t, libChA, makeWebPBytes(500, 700))
	writeFile(t, libChB, makeWebPBytes(500, 700))

	// 3. Permanent user-library file outside managed temp roots
	permZip := filepath.Join(userRoot, "KeepMe.cbz")
	createTestZipArchive(t, permZip, map[string][]byte{
		"01.webp": makeWebPBytes(600, 900),
	})

	res, err := engine.OpenPaths([]string{ch1Zip, ch2Zip, permZip})
	if err != nil || res.Active == nil || len(res.Chapters) != 3 {
		t.Fatalf("failed to open initial chapters: %v, %+v", err, res)
	}
	ch1ID := res.Chapters[0].ID
	ch2ID := res.Chapters[1].ID
	permID := res.Chapters[2].ID

	// Warm RAM cache for ch1 synchronously through MediaHandler
	rec := httptest.NewRecorder()
	engine.MediaHandler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, res.Active.Pages[0].URL, nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("expected HTTP 200 serving ch1 page 0, got %d", rec.Code)
	}
	_, bytesBefore := engine.CacheStats()
	if bytesBefore == 0 {
		t.Fatalf("expected RAM cache populated for active ch1")
	}

	// Switching active chapter to ch2 must evict ch1 from RAM automatically
	if _, err := engine.ActivateChapter(ch2ID); err != nil {
		t.Fatalf("ActivateChapter ch2 failed: %v", err)
	}
	if _, ok := engine.cache.Get(pageCacheKey(ch1ID, 0)); ok {
		t.Fatalf("expected ch1 page cache entry to be evicted after switching to ch2")
	}

	// Closing ch1 must delete staged ch1.cbz and its empty uuid-1 parent, leaving ch2 & KeepMe intact
	if err := engine.CloseChapter(ch1ID); err != nil {
		t.Fatalf("CloseChapter ch1 failed: %v", err)
	}
	if _, err := os.Stat(filepath.Join(pickerRoot, "uuid-1")); !os.IsNotExist(err) {
		t.Fatalf("expected staged session dir uuid-1 removed after closing ch1, got err=%v", err)
	}
	if _, err := os.Stat(ch2Zip); err != nil {
		t.Fatalf("expected ch2 staged archive to still exist: %v", err)
	}

	// Closing permanent user chapter must NEVER delete KeepMe.cbz
	if err := engine.CloseChapter(permID); err != nil {
		t.Fatalf("CloseChapter perm failed: %v", err)
	}
	if _, err := os.Stat(permZip); err != nil {
		t.Fatalf("permanent file outside managed temp roots must NOT be deleted: %v", err)
	}

	// Opening SAF series folder with two subchapters in one session dir
	libRes, err := engine.OpenPaths([]string{filepath.Join(libRoot, "uuid-lib", "Series")})
	if err != nil || len(libRes.Chapters) < 2 {
		t.Fatalf("failed to open lib series folder: %v, %+v", err, libRes)
	}
	var chAID string
	for _, c := range libRes.Chapters {
		if c.Title == "ChA" {
			chAID = c.ID
		}
	}
	if chAID == "" {
		t.Fatalf("expected ChA in loaded chapters")
	}

	// Closing ChA must remove ChA only and keep ChB intact
	if err := engine.CloseChapter(chAID); err != nil {
		t.Fatalf("CloseChapter ChA failed: %v", err)
	}
	if _, err := os.Stat(filepath.Join(libRoot, "uuid-lib", "Series", "ChA")); !os.IsNotExist(err) {
		t.Fatalf("expected ChA temp folder removed, err=%v", err)
	}
	if _, err := os.Stat(libChB); err != nil {
		t.Fatalf("expected ChB to remain intact while open: %v", err)
	}

	// CloseAllChapters clears all remaining managed temp files, empty subdirs, and RAM cache
	if err := engine.CloseAllChapters(); err != nil {
		t.Fatalf("CloseAllChapters failed: %v", err)
	}
	if pages, bytes := engine.CacheStats(); pages != 0 || bytes != 0 {
		t.Fatalf("expected 0 RAM cache after CloseAllChapters, got pages=%d bytes=%d", pages, bytes)
	}
	for _, leftover := range []string{
		filepath.Join(pickerRoot, "uuid-2"),
		filepath.Join(libRoot, "uuid-lib"),
	} {
		if _, err := os.Stat(leftover); !os.IsNotExist(err) {
			t.Fatalf("expected %s cleaned up on CloseAllChapters, err=%v", leftover, err)
		}
	}
	// Root containers themselves stay intact
	if _, err := os.Stat(pickerRoot); err != nil {
		t.Fatalf("expected pickerRoot container itself preserved: %v", err)
	}
}

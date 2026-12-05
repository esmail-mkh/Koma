package reader

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/binary"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"manga-reader/internal/models"
	"manga-reader/internal/storage"
)

// makeWebPBytes produces a valid RIFF/WEBP VP8L container with exact width/height header.
func makeWebPBytes(width, height int) []byte {
	wMinus1 := uint32(width - 1)
	hMinus1 := uint32(height - 1)
	packed := (wMinus1 & 0x3FFF) | ((hMinus1 & 0x3FFF) << 14)

	vp8l := make([]byte, 6)
	vp8l[0] = 0x2f
	binary.LittleEndian.PutUint32(vp8l[1:5], packed)
	vp8l[5] = 0x00 // pad byte for even RIFF chunk alignment

	var buf bytes.Buffer
	buf.WriteString("RIFF")
	_ = binary.Write(&buf, binary.LittleEndian, uint32(4+8+len(vp8l)))
	buf.WriteString("WEBP")
	buf.WriteString("VP8L")
	_ = binary.Write(&buf, binary.LittleEndian, uint32(len(vp8l)))
	buf.Write(vp8l)
	return buf.Bytes()
}

func makePNGBytes(t *testing.T, width, height int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, width, height))
	img.Set(0, 0, color.RGBA{R: 255, G: 100, B: 50, A: 255})
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("png.Encode failed: %v", err)
	}
	return buf.Bytes()
}

func writeFile(t *testing.T, path string, data []byte) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("MkdirAll failed: %v", err)
	}
	if err := os.WriteFile(path, data, 0o644); err != nil {
		t.Fatalf("WriteFile %q failed: %v", path, err)
	}
}

func createTestZipArchive(t *testing.T, archivePath string, entries map[string][]byte) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(archivePath), 0o755); err != nil {
		t.Fatalf("MkdirAll failed: %v", err)
	}
	f, err := os.Create(archivePath)
	if err != nil {
		t.Fatalf("Create %q failed: %v", archivePath, err)
	}
	zw := zip.NewWriter(f)
	for name, content := range entries {
		w, err := zw.Create(name)
		if err != nil {
			_ = zw.Close()
			_ = f.Close()
			t.Fatalf("zip Create %q failed: %v", name, err)
		}
		if _, err := w.Write(content); err != nil {
			_ = zw.Close()
			_ = f.Close()
			t.Fatalf("zip Write %q failed: %v", name, err)
		}
	}
	if err := zw.Close(); err != nil {
		_ = f.Close()
		t.Fatalf("zip Close failed: %v", err)
	}
	if err := f.Close(); err != nil {
		t.Fatalf("file Close failed: %v", err)
	}
}

func newTestEngine(t *testing.T) (*Engine, *storage.Store) {
	t.Helper()
	store, err := storage.NewStore(filepath.Join(t.TempDir(), "data"))
	if err != nil {
		t.Fatalf("NewStore failed: %v", err)
	}
	engine := NewEngine(store, 64*1024*1024)
	t.Cleanup(engine.Close)
	return engine, store
}

func TestOpenLooseImagesGroupingAndDedup(t *testing.T) {
	engine, _ := newTestEngine(t)
	root := t.TempDir()

	dirA := filepath.Join(root, "BatchA")
	dirB := filepath.Join(root, "BatchB")

	pA10 := filepath.Join(dirA, "page_10.webp")
	pA2 := filepath.Join(dirA, "page_2.webp")
	pB1 := filepath.Join(dirB, "cover.webp")

	writeFile(t, pA10, makeWebPBytes(800, 1200))
	writeFile(t, pA2, makeWebPBytes(720, 1080))
	writeFile(t, pB1, makeWebPBytes(500, 700))

	res, err := engine.OpenPaths([]string{pA10, pB1, pA2})
	if err != nil {
		t.Fatalf("OpenPaths failed: %v", err)
	}
	if len(res.Errors) != 0 {
		t.Fatalf("unexpected errors: %v", res.Errors)
	}
	if len(res.Chapters) != 2 {
		t.Fatalf("expected 2 grouped chapters, got %d", len(res.Chapters))
	}
	if res.Chapters[0].SourceType != "images" || res.Chapters[0].PageCount != 2 {
		t.Fatalf("expected BatchA images chapter with 2 pages, got %+v", res.Chapters[0])
	}
	if res.Active == nil || len(res.Active.Pages) != 2 {
		t.Fatalf("expected active chapter with 2 pages, got %+v", res.Active)
	}
	if res.Active.Pages[0].Name != "page_2.webp" || res.Active.Pages[1].Name != "page_10.webp" {
		t.Fatalf("expected natural-sorted pages, got %+v", res.Active.Pages)
	}
	if res.Active.Pages[0].Width != 720 || res.Active.Pages[0].Height != 1080 {
		t.Fatalf("expected probed WebP dimensions 720x1080, got %dx%d", res.Active.Pages[0].Width, res.Active.Pages[0].Height)
	}

	// Re-opening the same paths should deduplicate and keep 2 chapters.
	res2, err := engine.OpenPaths([]string{pA10, pA2})
	if err != nil {
		t.Fatalf("OpenPaths dedup failed: %v", err)
	}
	if len(res2.Chapters) != 2 {
		t.Fatalf("expected deduplicated count 2, got %d", len(res2.Chapters))
	}
}

func TestOpenFolderSmartSubchaptersAndDirectImages(t *testing.T) {
	engine, _ := newTestEngine(t)
	root := t.TempDir()
	seriesDir := filepath.Join(root, "Solo Series")

	// Direct image in parent folder + two chapter subfolders + one child CBZ + empty folder.
	writeFile(t, filepath.Join(seriesDir, "00_cover.webp"), makeWebPBytes(600, 900))
	writeFile(t, filepath.Join(seriesDir, "Ch 1", "01.webp"), makeWebPBytes(800, 1200))
	writeFile(t, filepath.Join(seriesDir, "Ch 10", "01.webp"), makeWebPBytes(800, 1200))
	createTestZipArchive(t, filepath.Join(seriesDir, "Ch 2.cbz"), map[string][]byte{
		"001.webp": makeWebPBytes(800, 1200),
		"002.webp": makeWebPBytes(800, 1200),
	})
	if err := os.MkdirAll(filepath.Join(seriesDir, "Empty Dir"), 0o755); err != nil {
		t.Fatalf("MkdirAll failed: %v", err)
	}

	res, err := engine.OpenPaths([]string{seriesDir})
	if err != nil {
		t.Fatalf("OpenPaths failed: %v", err)
	}
	if len(res.Errors) != 0 {
		t.Fatalf("unexpected errors: %v", res.Errors)
	}
	// Expected order: direct images folder chapter, Ch 1, Ch 2, Ch 10.
	if len(res.Chapters) != 4 {
		t.Fatalf("expected 4 chapters (direct + 3 children), got %d: %+v", len(res.Chapters), res.Chapters)
	}
	if res.Chapters[1].Title != "Ch 1" || res.Chapters[2].Title != "Ch 2" || res.Chapters[3].Title != "Ch 10" {
		t.Fatalf("expected natural child order [Ch 1, Ch 2, Ch 10], got [%s, %s, %s]",
			res.Chapters[1].Title, res.Chapters[2].Title, res.Chapters[3].Title)
	}

	// Opening a single flat image folder should yield 1 folder chapter.
	flatDir := filepath.Join(root, "Flat Chapter")
	writeFile(t, filepath.Join(flatDir, "1.webp"), makeWebPBytes(400, 600))
	writeFile(t, filepath.Join(flatDir, "2.webp"), makeWebPBytes(400, 600))

	_ = engine.CloseAllChapters()
	flatRes, err := engine.OpenPaths([]string{flatDir})
	if err != nil {
		t.Fatalf("OpenPaths flat failed: %v", err)
	}
	if len(flatRes.Chapters) != 1 || flatRes.Chapters[0].SourceType != "folder" || flatRes.Chapters[0].PageCount != 2 {
		t.Fatalf("expected 1 flat folder chapter with 2 pages, got %+v", flatRes.Chapters)
	}
}

func TestSiblingDiscoveryAndOpenSiblingChapter(t *testing.T) {
	engine, store := newTestEngine(t)
	seriesDir := filepath.Join(t.TempDir(), "Manga")

	ch1Dir := filepath.Join(seriesDir, "Chapter 1")
	ch2Archive := filepath.Join(seriesDir, "Chapter 2.cbz")
	ch10Dir := filepath.Join(seriesDir, "Chapter 10")
	emptyDir := filepath.Join(seriesDir, "Ignored Empty")

	writeFile(t, filepath.Join(ch1Dir, "01.webp"), makeWebPBytes(800, 1200))
	createTestZipArchive(t, ch2Archive, map[string][]byte{"01.webp": makeWebPBytes(800, 1200)})
	writeFile(t, filepath.Join(ch10Dir, "01.webp"), makeWebPBytes(800, 1200))
	if err := os.MkdirAll(emptyDir, 0o755); err != nil {
		t.Fatalf("MkdirAll failed: %v", err)
	}
	writeFile(t, filepath.Join(seriesDir, "readme.txt"), []byte("ignore"))

	res, err := engine.OpenPaths([]string{ch1Dir})
	if err != nil {
		t.Fatalf("OpenPaths failed: %v", err)
	}
	if res.Active == nil {
		t.Fatalf("expected active chapter")
	}
	if len(res.Active.Siblings) != 3 {
		t.Fatalf("expected 3 siblings (Ch1, Ch2, Ch10), got %d: %+v", len(res.Active.Siblings), res.Active.Siblings)
	}
	if res.Active.Siblings[0].Title != "Chapter 1" || !res.Active.Siblings[0].IsCurrent {
		t.Fatalf("expected Chapter 1 to be sibling 0 and current: %+v", res.Active.Siblings[0])
	}
	if res.Active.Siblings[1].Title != "Chapter 2" || res.Active.Siblings[2].Title != "Chapter 10" {
		t.Fatalf("unexpected sibling order: %+v", res.Active.Siblings)
	}

	// Open sibling Chapter 2.cbz -> appends and activates it.
	sibRes, err := engine.OpenSiblingChapter(ch2Archive)
	if err != nil {
		t.Fatalf("OpenSiblingChapter failed: %v", err)
	}
	if len(sibRes.Chapters) != 2 {
		t.Fatalf("expected 2 open chapters after opening sibling, got %d", len(sibRes.Chapters))
	}
	if sibRes.Active == nil || sibRes.Active.Chapter.Title != "Chapter 2" {
		t.Fatalf("expected Chapter 2 active, got %+v", sibRes.Active)
	}
	if !sibRes.Active.Siblings[1].IsCurrent {
		t.Fatalf("expected Chapter 2 marked IsCurrent in siblings: %+v", sibRes.Active.Siblings)
	}

	// Calling OpenSiblingChapter again on Chapter 1 should activate without duplicating.
	sibRes2, err := engine.OpenSiblingChapter(ch1Dir)
	if err != nil {
		t.Fatalf("OpenSiblingChapter existing failed: %v", err)
	}
	if len(sibRes2.Chapters) != 2 || sibRes2.Active.Chapter.Title != "Chapter 1" {
		t.Fatalf("expected 2 chapters and Chapter 1 active, got len=%d active=%+v", len(sibRes2.Chapters), sibRes2.Active)
	}

	// Disabling AutoDiscoverSiblings suppresses siblings list.
	settings := store.GetSettings()
	settings.AutoDiscoverSiblings = false
	if err := store.SaveSettings(settings); err != nil {
		t.Fatalf("SaveSettings failed: %v", err)
	}
	contentNoSib, err := engine.ActivateChapter(sibRes2.Active.Chapter.ID)
	if err != nil {
		t.Fatalf("ActivateChapter failed: %v", err)
	}
	if len(contentNoSib.Siblings) != 0 {
		t.Fatalf("expected 0 siblings when AutoDiscoverSiblings=false, got %d", len(contentNoSib.Siblings))
	}
}

func TestZipExtractionMediaHandlerAndHistoryRestore(t *testing.T) {
	engine, store := newTestEngine(t)
	tmp := t.TempDir()

	cbzPath := filepath.Join(tmp, "Chapter_05.cbz")
	webpData := makeWebPBytes(900, 1400)
	pngData := makePNGBytes(t, 640, 480)

	createTestZipArchive(t, cbzPath, map[string][]byte{
		"__MACOSX/._001.webp":   []byte("junk"),
		"scans/.DS_Store":       []byte("junk"),
		"scans/page_10.png":     pngData,
		"scans/page_2.webp":     webpData,
		"scans/._page_2.webp":   []byte("appledouble"),
		"scans/page_1.webp":     webpData,
		"scans/readme.txt":      []byte("ignore"),
	})

	// Pre-populate reading progress for cbzPath.
	if err := store.UpdateProgress(cbzPath, "Chapter_05", "archive", 1, 3, 0.42); err != nil {
		t.Fatalf("UpdateProgress failed: %v", err)
	}

	res, err := engine.OpenPaths([]string{cbzPath})
	if err != nil {
		t.Fatalf("OpenPaths cbz failed: %v", err)
	}
	if res.Active == nil || len(res.Active.Pages) != 3 {
		t.Fatalf("expected 3 filtered pages in CBZ, got %+v", res.Active)
	}

	ch := res.Active.Chapter
	if ch.LastPage != 1 || ch.LastScrollRatio != 0.42 {
		t.Fatalf("expected restored LastPage=1 LastScrollRatio=0.42, got page=%d ratio=%v", ch.LastPage, ch.LastScrollRatio)
	}

	pages := res.Active.Pages
	if pages[0].Name != "page_1.webp" || pages[1].Name != "page_2.webp" || pages[2].Name != "page_10.png" {
		t.Fatalf("unexpected natural page order: %+v", pages)
	}
	if pages[0].Width != 900 || pages[0].Height != 1400 || pages[2].Width != 640 || pages[2].Height != 480 {
		t.Fatalf("unexpected probed dimensions: p0=%dx%d p2=%dx%d", pages[0].Width, pages[0].Height, pages[2].Width, pages[2].Height)
	}

	handler := engine.MediaHandler()

	// Test WebP streaming.
	req := httptest.NewRequest(http.MethodGet, pages[0].URL, nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected HTTP 200 for %s, got %d", pages[0].URL, rec.Code)
	}
	if got := rec.Header().Get("Content-Type"); got != "image/webp" {
		t.Fatalf("expected Content-Type image/webp, got %q", got)
	}
	if got := rec.Header().Get("Cache-Control"); got != "public, max-age=3600" {
		t.Fatalf("expected Cache-Control public, max-age=3600, got %q", got)
	}
	etag := rec.Header().Get("ETag")
	if etag == "" {
		t.Fatalf("expected ETag header to be set")
	}
	if !bytes.Equal(rec.Body.Bytes(), webpData) {
		t.Fatalf("served WebP bytes did not match archive payload")
	}

	// Test conditional 304 Not Modified via ETag.
	req304 := httptest.NewRequest(http.MethodGet, pages[0].URL, nil)
	req304.Header.Set("If-None-Match", etag)
	rec304 := httptest.NewRecorder()
	handler.ServeHTTP(rec304, req304)
	if rec304.Code != http.StatusNotModified {
		t.Fatalf("expected 304 Not Modified, got %d", rec304.Code)
	}

	// Test PNG page + HEAD request.
	reqPNG := httptest.NewRequest(http.MethodHead, pages[2].URL, nil)
	recPNG := httptest.NewRecorder()
	handler.ServeHTTP(recPNG, reqPNG)
	if recPNG.Code != http.StatusOK || recPNG.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("expected 200 image/png on HEAD, got %d %q", recPNG.Code, recPNG.Header().Get("Content-Type"))
	}
	if recPNG.Body.Len() != 0 {
		t.Fatalf("expected empty body on HEAD request")
	}

	// Test disk file serving via MediaHandler too.
	diskDir := filepath.Join(tmp, "DiskChapter")
	writeFile(t, filepath.Join(diskDir, "01.webp"), webpData)
	diskRes, err := engine.OpenPaths([]string{diskDir})
	if err != nil {
		t.Fatalf("OpenPaths disk failed: %v", err)
	}
	reqDisk := httptest.NewRequest(http.MethodGet, diskRes.Active.Pages[0].URL, nil)
	recDisk := httptest.NewRecorder()
	handler.ServeHTTP(recDisk, reqDisk)
	if recDisk.Code != http.StatusOK || recDisk.Header().Get("Content-Type") != "image/webp" || !bytes.Equal(recDisk.Body.Bytes(), webpData) {
		t.Fatalf("disk image serve mismatch: code=%d ct=%q len=%d", recDisk.Code, recDisk.Header().Get("Content-Type"), recDisk.Body.Len())
	}

	// Test 404 and 405 error handling.
	rec404 := httptest.NewRecorder()
	handler.ServeHTTP(rec404, httptest.NewRequest(http.MethodGet, fmt.Sprintf("/manga-media/%s/999", ch.ID), nil))
	if rec404.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for out-of-range page, got %d", rec404.Code)
	}
	rec405 := httptest.NewRecorder()
	handler.ServeHTTP(rec405, httptest.NewRequest(http.MethodPost, pages[0].URL, nil))
	if rec405.Code != http.StatusMethodNotAllowed {
		t.Fatalf("expected 405 for POST, got %d", rec405.Code)
	}

	// Verify CloseChapter evicts chapter cache and CloseAllChapters cleans up.
	if err := engine.CloseChapter(ch.ID); err != nil {
		t.Fatalf("CloseChapter failed: %v", err)
	}
	if cnt, _ := engine.CacheStats(); cnt != 0 {
		t.Fatalf("expected 0 cached items after closing CBZ chapter, got %d", cnt)
	}

	recClosed := httptest.NewRecorder()
	handler.ServeHTTP(recClosed, httptest.NewRequest(http.MethodGet, pages[0].URL, nil))
	if recClosed.Code != http.StatusNotFound {
		t.Fatalf("expected 404 after CloseChapter, got %d", recClosed.Code)
	}
}

func TestLargeChapterOpenActivateCloseSpeed(t *testing.T) {
	engine, _ := newTestEngine(t)
	cbzPath := filepath.Join(t.TempDir(), "Large_120_Pages.cbz")

	webpData := makeWebPBytes(1080, 1920)
	entries := make(map[string][]byte, 120)
	for i := 1; i <= 120; i++ {
		entries[fmt.Sprintf("page_%03d.webp", i)] = webpData
	}
	createTestZipArchive(t, cbzPath, entries)

	start := time.Now()
	res, err := engine.OpenPaths([]string{cbzPath})
	elapsed := time.Since(start)
	if err != nil {
		t.Fatalf("OpenPaths large CBZ failed: %v", err)
	}
	if res.Active == nil || len(res.Active.Pages) != 120 {
		t.Fatalf("expected 120 pages, got %+v", res.Active)
	}
	if elapsed > 500*time.Millisecond {
		t.Fatalf("expected fast open/activate (<500ms), took %v", elapsed)
	}

	switchStart := time.Now()
	content, err := engine.ActivateChapter(res.Active.Chapter.ID)
	switchElapsed := time.Since(switchStart)
	if err != nil {
		t.Fatalf("ActivateChapter failed: %v", err)
	}
	if content.LoadMs > 100 || switchElapsed > 200*time.Millisecond {
		t.Fatalf("expected fast ActivateChapter, loadMs=%d elapsed=%v", content.LoadMs, switchElapsed)
	}

	if err := engine.CloseAllChapters(); err != nil {
		t.Fatalf("CloseAllChapters failed: %v", err)
	}
}

func TestMixedDropsErrorResilienceAndPrefetch(t *testing.T) {
	engine, _ := newTestEngine(t)
	tmp := t.TempDir()

	looseImg := filepath.Join(tmp, "loose", "01.webp")
	writeFile(t, looseImg, makeWebPBytes(500, 800))

	cbzPath := filepath.Join(tmp, "vol1.cbz")
	entries := make(map[string][]byte, 10)
	for i := 1; i <= 10; i++ {
		entries[fmt.Sprintf("%02d.webp", i)] = makeWebPBytes(600, 900)
	}
	createTestZipArchive(t, cbzPath, entries)

	badZip := filepath.Join(tmp, "corrupt.cbz")
	writeFile(t, badZip, []byte("not-a-zip"))

	unsupported := filepath.Join(tmp, "notes.txt")
	writeFile(t, unsupported, []byte("hello"))

	missing := filepath.Join(tmp, "does-not-exist.cbz")

	res, err := engine.OpenPaths([]string{looseImg, badZip, unsupported, missing, cbzPath})
	if err != nil {
		t.Fatalf("OpenPaths failed: %v", err)
	}
	if len(res.Chapters) != 2 {
		t.Fatalf("expected 2 valid chapters opened despite bad inputs, got %d", len(res.Chapters))
	}
	if len(res.Errors) != 3 {
		t.Fatalf("expected 3 non-fatal errors (corrupt, unsupported, missing), got %d: %v", len(res.Errors), res.Errors)
	}

	// Activate CBZ and trigger PrefetchPages, then verify pages populate in LRU cache.
	cbzID := res.Chapters[1].ID
	if _, err := engine.ActivateChapter(cbzID); err != nil {
		t.Fatalf("ActivateChapter cbz failed: %v", err)
	}
	engine.PrefetchPages(cbzID, 0, 6)

	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		cnt, _ := engine.CacheStats()
		if cnt >= 6 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	cnt, _ := engine.CacheStats()
	if cnt < 6 {
		t.Fatalf("expected PrefetchPages to warm at least 6 pages in LRU cache, got %d", cnt)
	}
}

func TestWailsPickerSiblingsAndImageGrouping(t *testing.T) {
	engine, _ := newTestEngine(t)
	pickerRoot := filepath.Join(t.TempDir(), "wails-picker")

	ch1Path := filepath.Join(pickerRoot, "1001", "Chapter 1.cbz")
	ch2Path := filepath.Join(pickerRoot, "1002", "Chapter 2.cbz")
	siblingInSameNano := filepath.Join(pickerRoot, "1001", "RandomCache.cbz")

	createTestZipArchive(t, ch1Path, map[string][]byte{"01.webp": makeWebPBytes(600, 900)})
	createTestZipArchive(t, ch2Path, map[string][]byte{"01.webp": makeWebPBytes(600, 900)})
	createTestZipArchive(t, siblingInSameNano, map[string][]byte{"01.webp": makeWebPBytes(600, 900)})

	// Direct DiscoverSiblings must return empty for wails-picker directories/paths.
	if sibs := DiscoverSiblings(filepath.Dir(ch1Path), ch1Path); len(sibs) != 0 {
		t.Fatalf("expected 0 siblings for wails-picker subdir, got %+v", sibs)
	}
	if sibs := DiscoverSiblings(pickerRoot, ch1Path); len(sibs) != 0 {
		t.Fatalf("expected 0 siblings for wails-picker root, got %+v", sibs)
	}

	// Opening two archives from wails-picker keeps both chapters for Next/Prev without cache siblings.
	res, err := engine.OpenPaths([]string{ch1Path, ch2Path})
	if err != nil {
		t.Fatalf("OpenPaths wails-picker archives failed: %v", err)
	}
	if len(res.Chapters) != 2 {
		t.Fatalf("expected 2 chapters opened, got %d", len(res.Chapters))
	}
	if res.Active == nil || len(res.Active.Siblings) != 0 {
		t.Fatalf("expected 0 exposed siblings on wails-picker archive, got %+v", res.Active)
	}
	if res.Active.Chapter.ParentDir != "" {
		t.Fatalf("expected empty ParentDir on wails-picker archive, got %q", res.Active.Chapter.ParentDir)
	}

	// Multiple loose images picked on Android arrive in distinct <nano> subdirs and must group + sort by filename.
	img10 := filepath.Join(pickerRoot, "2001", "page_10.webp")
	img2 := filepath.Join(pickerRoot, "2002", "page_2.webp")
	img1 := filepath.Join(pickerRoot, "2003", "page_1.webp")
	writeFile(t, img10, makeWebPBytes(500, 800))
	writeFile(t, img2, makeWebPBytes(500, 800))
	writeFile(t, img1, makeWebPBytes(500, 800))

	imgRes, err := engine.OpenPaths([]string{img10, img2, img1})
	if err != nil {
		t.Fatalf("OpenPaths wails-picker images failed: %v", err)
	}
	if len(imgRes.Chapters) != 3 {
		t.Fatalf("expected 3 total chapters (2 archives + 1 grouped image batch), got %d", len(imgRes.Chapters))
	}
	if imgRes.Active == nil || imgRes.Active.Chapter.Title != "Selected Images" || len(imgRes.Active.Pages) != 3 {
		t.Fatalf("expected grouped 'Selected Images' chapter with 3 pages, got %+v", imgRes.Active)
	}
	if imgRes.Active.Pages[0].Name != "page_1.webp" || imgRes.Active.Pages[1].Name != "page_2.webp" || imgRes.Active.Pages[2].Name != "page_10.webp" {
		t.Fatalf("expected natural filename order, got %+v", imgRes.Active.Pages)
	}

	// A second separate image batch must not collide with the first batch.
	batch2A := filepath.Join(pickerRoot, "3001", "a.webp")
	batch2B := filepath.Join(pickerRoot, "3002", "b.webp")
	writeFile(t, batch2A, makeWebPBytes(500, 800))
	writeFile(t, batch2B, makeWebPBytes(500, 800))
	imgRes2, err := engine.OpenPaths([]string{batch2A, batch2B})
	if err != nil {
		t.Fatalf("OpenPaths second wails-picker image batch failed: %v", err)
	}
	if len(imgRes2.Chapters) != 4 {
		t.Fatalf("expected 4 total chapters after second image batch, got %d", len(imgRes2.Chapters))
	}
}

func TestCoverGenerationSiblingProgressAndCancelOpen(t *testing.T) {
	engine, store := newTestEngine(t)
	seriesDir := t.TempDir()

	ch1Dir := filepath.Join(seriesDir, "Ch01")
	ch2Dir := filepath.Join(seriesDir, "Ch02")
	writeFile(t, filepath.Join(ch1Dir, "001.png"), makePNGBytes(t, 440, 660))
	writeFile(t, filepath.Join(ch1Dir, "002.png"), makePNGBytes(t, 440, 660))
	writeFile(t, filepath.Join(ch2Dir, "001.png"), makePNGBytes(t, 440, 660))

	if err := store.UpdateProgress(ch1Dir, "Ch01", "folder", 1, 2, 1.0); err != nil {
		t.Fatalf("UpdateProgress failed: %v", err)
	}

	var events []models.OpenProgressEvent
	engine.SetProgressCallback(func(ev models.OpenProgressEvent) {
		events = append(events, ev)
	})

	res, err := engine.OpenPaths([]string{ch2Dir})
	if err != nil {
		t.Fatalf("OpenPaths ch2 failed: %v", err)
	}
	if len(events) == 0 || events[len(events)-1].Stage != "done" {
		t.Fatalf("expected progress events ending in done, got %+v", events)
	}
	if res.Active == nil || len(res.Active.Siblings) != 2 {
		t.Fatalf("expected 2 siblings, got %+v", res.Active)
	}
	if !res.Active.Siblings[0].Completed || res.Active.Siblings[0].TotalPages != 2 {
		t.Fatalf("expected Ch01 sibling marked Completed with TotalPages=2, got %+v", res.Active.Siblings[0])
	}

	coverID := store.HistoryIDForPath(ch2Dir)
	deadline := time.Now().Add(2 * time.Second)
	for !store.HasCover(coverID) && time.Now().Before(deadline) {
		time.Sleep(15 * time.Millisecond)
	}
	if !store.HasCover(coverID) {
		t.Fatalf("expected async cover generated for %s", ch2Dir)
	}

	// Serve cover via MediaHandler and reject invalid traversal IDs.
	handler := engine.MediaHandler()
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/manga-media/cover/"+coverID+".jpg", nil))
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != "image/jpeg" || rec.Body.Len() == 0 {
		t.Fatalf("expected 200 image/jpeg cover, got code=%d ct=%q len=%d", rec.Code, rec.Header().Get("Content-Type"), rec.Body.Len())
	}

	recBad := httptest.NewRecorder()
	handler.ServeHTTP(recBad, httptest.NewRequest(http.MethodGet, "/manga-media/cover/bad-id.jpg", nil))
	if recBad.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for invalid cover id, got %d", recBad.Code)
	}

	// Verify canceled context stops OpenPathsWithContext cleanly.
	canceledCtx, cancel := context.WithCancel(context.Background())
	cancel()
	_, err = engine.OpenPathsWithContext(canceledCtx, []string{ch1Dir})
	if !strings.Contains(fmt.Sprint(err), "canceled") {
		t.Fatalf("expected context canceled error, got %v", err)
	}
}

func TestPerSeriesIdentityAndProfileAttachment(t *testing.T) {
	engine, store := newTestEngine(t)
	tmp := t.TempDir()
	libRoot := filepath.Join(tmp, "Library")
	seriesDir := filepath.Join(libRoot, "Solo Leveling")
	ch1Dir := filepath.Join(seriesDir, "Chapter 01")
	ch2Dir := filepath.Join(seriesDir, "Chapter 02")
	standaloneCbz := filepath.Join(libRoot, "OneShot.cbz")

	webpData := makeWebPBytes(600, 900)
	writeFile(t, filepath.Join(ch1Dir, "01.webp"), webpData)
	writeFile(t, filepath.Join(ch2Dir, "01.webp"), webpData)
	createTestZipArchive(t, standaloneCbz, map[string][]byte{"01.webp": webpData})

	if _, err := store.AddLibraryRoot(libRoot); err != nil {
		t.Fatalf("AddLibraryRoot failed: %v", err)
	}

	res1, err := engine.OpenPaths([]string{ch1Dir})
	if err != nil || res1.Active == nil {
		t.Fatalf("open ch1 failed: err=%v res=%+v", err, res1)
	}
	res2, err := engine.OpenPaths([]string{ch2Dir})
	if err != nil || res2.Active == nil {
		t.Fatalf("open ch2 failed: err=%v res=%+v", err, res2)
	}
	if res1.Active.Chapter.SeriesKey == "" || res1.Active.Chapter.SeriesKey != res2.Active.Chapter.SeriesKey {
		t.Fatalf("expected ch1 and ch2 in series folder to share SeriesKey, got %q vs %q", res1.Active.Chapter.SeriesKey, res2.Active.Chapter.SeriesKey)
	}
	if res1.Active.Chapter.SeriesTitle != "Solo Leveling" {
		t.Fatalf("expected SeriesTitle 'Solo Leveling', got %q", res1.Active.Chapter.SeriesTitle)
	}

	if err := store.SaveSeriesProfile(models.SeriesProfile{
		Key:              res1.Active.Chapter.SeriesKey,
		Title:            "Solo Leveling",
		ReaderMode:       "double",
		ReadingDirection: "ltr",
		FitMode:          "height",
		Zoom:             100,
		CoverOffset:      true,
	}); err != nil {
		t.Fatalf("SaveSeriesProfile failed: %v", err)
	}

	activated, err := engine.ActivateChapter(res2.Active.Chapter.ID)
	if err != nil || activated.SeriesProfile == nil {
		t.Fatalf("expected ActivateChapter to attach SeriesProfile, err=%v content=%+v", err, activated)
	}
	if activated.SeriesProfile.ReaderMode != "double" || !activated.SeriesProfile.CoverOffset {
		t.Fatalf("unexpected attached SeriesProfile: %+v", activated.SeriesProfile)
	}

	soloRes, err := engine.OpenPaths([]string{standaloneCbz})
	if err != nil || soloRes.Active == nil {
		t.Fatalf("open standalone failed: err=%v", err)
	}
	if soloRes.Active.Chapter.SeriesKey == res1.Active.Chapter.SeriesKey || soloRes.Active.SeriesProfile != nil {
		t.Fatalf("expected standalone comic directly under root to have distinct SeriesKey and nil profile, got key=%q profile=%+v", soloRes.Active.Chapter.SeriesKey, soloRes.Active.SeriesProfile)
	}
}

package reader

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

func makeColoredPNGBytes(t *testing.T, w, h int, c color.RGBA) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.SetRGBA(x, y, c)
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("encode colored png: %v", err)
	}
	return buf.Bytes()
}

func TestScanLibraryAndFirstPageCoverExtraction(t *testing.T) {
	engine, store := newTestEngine(t)
	root := t.TempDir()
	outside := t.TempDir()

	// 1) Series folder with Ch 2 and Ch 10 (natural order must pick Ch 2 as first chapter cover).
	seriesDir := filepath.Join(root, "One Piece")
	writeFile(t, filepath.Join(seriesDir, "Ch 10", "001.png"), makeColoredPNGBytes(t, 200, 300, color.RGBA{0, 0, 255, 255}))
	writeFile(t, filepath.Join(seriesDir, "Ch 2", "001.png"), makeColoredPNGBytes(t, 200, 300, color.RGBA{220, 30, 30, 255}))
	writeFile(t, filepath.Join(seriesDir, "Ch 2", "002.png"), makeColoredPNGBytes(t, 200, 300, color.RGBA{20, 220, 20, 255}))

	// 2) Standalone single-chapter folder.
	folderComic := filepath.Join(root, "Short Story")
	writeFile(t, filepath.Join(folderComic, "001.png"), makeColoredPNGBytes(t, 180, 270, color.RGBA{240, 180, 20, 255}))
	writeFile(t, filepath.Join(folderComic, "002.png"), makeColoredPNGBytes(t, 180, 270, color.RGBA{30, 30, 30, 255}))

	// 3) CBZ comic where entry 002 appears first in zip order, but 001 is naturally page 1.
	cbzPath := filepath.Join(root, "Batman #01.cbz")
	createTestZipArchive(t, cbzPath, map[string][]byte{
		"002.png": makeColoredPNGBytes(t, 200, 300, color.RGBA{10, 10, 240, 255}),
		"001.png": makeColoredPNGBytes(t, 200, 300, color.RGBA{20, 220, 60, 255}),
	})

	// 4) Misnamed RAR saved as .cbr / .cbz to verify magic-byte cover extraction.
	rarPath := filepath.Join(root, "Daredevil #01.cbr")
	createTestRar4Archive(t, rarPath, map[string][]byte{
		"002.png": makeColoredPNGBytes(t, 160, 240, color.RGBA{50, 50, 50, 255}),
		"001.png": makeColoredPNGBytes(t, 160, 240, color.RGBA{200, 40, 180, 255}),
	})

	// 5) PDF comic.
	pdfPath := filepath.Join(root, "Volume 01.pdf")
	writeFile(t, pdfPath, buildClassicTestPDF([]struct {
		mediaBox string
		cropBox  string
		rotate   int
	}{{mediaBox: "[0 0 600 900]"}}))

	res, err := engine.ScanLibrary([]string{root}, "")
	if err != nil {
		t.Fatalf("ScanLibrary failed: %v", err)
	}
	if len(res.Entries) != 5 {
		t.Fatalf("expected 5 library entries, got %d: %+v", len(res.Entries), res.Entries)
	}

	byTitle := make(map[string]int, len(res.Entries))
	for i, entry := range res.Entries {
		byTitle[entry.Title] = i
	}

	seriesEntry := res.Entries[byTitle["One Piece"]]
	if seriesEntry.Kind != "series" || seriesEntry.ItemCount != 2 || !strings.HasPrefix(seriesEntry.CoverURL, "/manga-media/cover/") {
		t.Fatalf("unexpected series entry: %+v", seriesEntry)
	}

	cbzEntry := res.Entries[byTitle["Batman #01"]]
	if cbzEntry.Kind != "archive" || cbzEntry.Extension != ".cbz" || !strings.HasPrefix(cbzEntry.CoverURL, "/manga-media/cover/") {
		t.Fatalf("unexpected cbz entry: %+v", cbzEntry)
	}

	rarEntry := res.Entries[byTitle["Daredevil #01"]]
	if rarEntry.Kind != "archive" || rarEntry.Extension != ".cbr" || !strings.HasPrefix(rarEntry.CoverURL, "/manga-media/cover/") {
		t.Fatalf("unexpected rar entry: %+v", rarEntry)
	}

	pdfEntry := res.Entries[byTitle["Volume 01"]]
	if pdfEntry.Kind != "pdf" || !pdfEntry.NeedsPdfCover || pdfEntry.PdfID == "" {
		t.Fatalf("unexpected pdf entry: %+v", pdfEntry)
	}

	// On-demand HTTP cover endpoint extracts page 1 of Batman #01 (green) and caches it on disk.
	handler := engine.MediaHandler()
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, cbzEntry.CoverURL, nil))
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != "image/jpeg" {
		t.Fatalf("expected 200 JPEG cover for cbz, got code=%d ct=%q", rec.Code, rec.Header().Get("Content-Type"))
	}
	decoded, err := jpeg.Decode(bytes.NewReader(rec.Body.Bytes()))
	if err != nil {
		t.Fatalf("decode returned cover jpeg: %v", err)
	}
	r, g, b, _ := decoded.At(decoded.Bounds().Dx()/2, decoded.Bounds().Dy()/2).RGBA()
	if g <= r || g <= b {
		t.Fatalf("expected green first page thumbnail for Batman #01, got RGBA(%d,%d,%d)", r>>8, g>>8, b>>8)
	}
	if !store.HasCover(cbzEntry.ID) {
		t.Fatalf("expected cbz cover persisted to disk cache")
	}

	// RAR cover extracts page 1 (magenta) cleanly.
	recRar := httptest.NewRecorder()
	handler.ServeHTTP(recRar, httptest.NewRequest(http.MethodGet, rarEntry.CoverURL, nil))
	if recRar.Code != http.StatusOK || recRar.Header().Get("Content-Type") != "image/jpeg" {
		t.Fatalf("expected 200 JPEG cover for cbr, got code=%d ct=%q", recRar.Code, recRar.Header().Get("Content-Type"))
	}
	decodedRar, err := jpeg.Decode(bytes.NewReader(recRar.Body.Bytes()))
	if err != nil {
		t.Fatalf("decode rar cover jpeg: %v", err)
	}
	rr, rg, rb, _ := decodedRar.At(decodedRar.Bounds().Dx()/2, decodedRar.Bounds().Dy()/2).RGBA()
	if rr <= rg || rb <= rg {
		t.Fatalf("expected magenta first page thumbnail for Daredevil #01, got RGBA(%d,%d,%d)", rr>>8, rg>>8, rb>>8)
	}

	// Series cover resolves to Ch 2 (red) rather than Ch 10 (blue).
	recSeries := httptest.NewRecorder()
	handler.ServeHTTP(recSeries, httptest.NewRequest(http.MethodGet, seriesEntry.CoverURL, nil))
	if recSeries.Code != http.StatusOK {
		t.Fatalf("expected 200 cover for series, got %d", recSeries.Code)
	}
	decodedSeries, err := jpeg.Decode(bytes.NewReader(recSeries.Body.Bytes()))
	if err != nil {
		t.Fatalf("decode series cover jpeg: %v", err)
	}
	sr, sg, sb, _ := decodedSeries.At(decodedSeries.Bounds().Dx()/2, decodedSeries.Bounds().Dy()/2).RGBA()
	if sr <= sg || sr <= sb {
		t.Fatalf("expected red Ch 2 thumbnail for One Piece series, got RGBA(%d,%d,%d)", sr>>8, sg>>8, sb>>8)
	}

	// PDF chunk streaming for uncached library PDF covers works via libpdf-<id>.
	recPdf := httptest.NewRecorder()
	handler.ServeHTTP(recPdf, httptest.NewRequest(http.MethodGet, "/manga-media/libpdf-"+pdfEntry.PdfID+"/pdf-chunk/0/16", nil))
	if recPdf.Code != http.StatusOK || !bytes.Contains(recPdf.Body.Bytes(), []byte("%PDF-")) {
		t.Fatalf("expected libpdf chunk to return %%PDF header, got code=%d body=%q", recPdf.Code, recPdf.Body.String())
	}

	// Drilling into series folder lists Ch 2 and Ch 10 in natural order.
	subRes, err := engine.ScanLibrary([]string{root}, seriesDir)
	if err != nil || len(subRes.Entries) != 2 {
		t.Fatalf("expected 2 entries inside series dir, got err=%v entries=%+v", err, subRes.Entries)
	}
	if subRes.Entries[0].Title != "Ch 2" || subRes.Entries[1].Title != "Ch 10" {
		t.Fatalf("expected natural sort Ch 2 before Ch 10, got %q, %q", subRes.Entries[0].Title, subRes.Entries[1].Title)
	}

	// Scanning outside configured roots must fail.
	if _, err := engine.ScanLibrary([]string{root}, outside); err == nil {
		t.Fatalf("expected error scanning outside configured roots")
	}
}

func TestReadingStatusHydrationInLibraryAndReader(t *testing.T) {
	root := t.TempDir()
	engine, store := newTestEngine(t)
	defer engine.Close()
	seriesDir := filepath.Join(root, "Chainsaw Man")
	ch1 := filepath.Join(seriesDir, "Ch 01.cbz")
	ch2 := filepath.Join(seriesDir, "Ch 02.cbz")
	ch3 := filepath.Join(seriesDir, "Ch 03.cbz")
	pageImg := makeColoredPNGBytes(t, 120, 180, color.RGBA{100, 140, 200, 255})
	createTestZipArchive(t, ch1, map[string][]byte{"01.png": pageImg, "02.png": pageImg})
	createTestZipArchive(t, ch2, map[string][]byte{"01.png": pageImg, "02.png": pageImg})
	createTestZipArchive(t, ch3, map[string][]byte{"01.png": pageImg, "02.png": pageImg})

	if _, err := store.SetReadingStatus(ch1, "Ch 01", "archive", "completed"); err != nil {
		t.Fatalf("SetReadingStatus ch1: %v", err)
	}
	if _, err := store.SetReadingStatus(ch2, "Ch 02", "archive", "plan"); err != nil {
		t.Fatalf("SetReadingStatus ch2: %v", err)
	}
	if _, err := store.SetReadingStatus(ch3, "Ch 03", "archive", "dropped"); err != nil {
		t.Fatalf("SetReadingStatus ch3: %v", err)
	}

	scan, err := engine.ScanLibrary([]string{root}, seriesDir)
	if err != nil || len(scan.Entries) != 3 {
		t.Fatalf("ScanLibrary series failed: err=%v entries=%+v", err, scan.Entries)
	}
	statusByTitle := make(map[string]string, 3)
	completedByTitle := make(map[string]bool, 3)
	for _, entry := range scan.Entries {
		statusByTitle[entry.Title] = entry.ReadingStatus
		completedByTitle[entry.Title] = entry.Completed
	}
	if statusByTitle["Ch 01"] != "completed" || !completedByTitle["Ch 01"] {
		t.Fatalf("expected Ch 01 completed in library, got status=%q completed=%v", statusByTitle["Ch 01"], completedByTitle["Ch 01"])
	}
	if statusByTitle["Ch 02"] != "plan" || completedByTitle["Ch 02"] {
		t.Fatalf("expected Ch 02 plan in library, got status=%q completed=%v", statusByTitle["Ch 02"], completedByTitle["Ch 02"])
	}
	if statusByTitle["Ch 03"] != "dropped" || completedByTitle["Ch 03"] {
		t.Fatalf("expected Ch 03 dropped in library, got status=%q completed=%v", statusByTitle["Ch 03"], completedByTitle["Ch 03"])
	}

	openRes, err := engine.OpenPaths([]string{ch2})
	if err != nil || openRes.Active == nil {
		t.Fatalf("OpenPaths ch2 failed: err=%v res=%+v", err, openRes)
	}
	if openRes.Active.Chapter.ReadingStatus != "plan" {
		t.Fatalf("expected active chapter status 'plan', got %q", openRes.Active.Chapter.ReadingStatus)
	}
	sibStatuses := make(map[string]string, len(openRes.Active.Siblings))
	for _, sib := range openRes.Active.Siblings {
		sibStatuses[sib.Title] = sib.ReadingStatus
	}
	if sibStatuses["Ch 01"] != "completed" || sibStatuses["Ch 02"] != "plan" || sibStatuses["Ch 03"] != "dropped" {
		t.Fatalf("unexpected sibling statuses: %+v", sibStatuses)
	}
}

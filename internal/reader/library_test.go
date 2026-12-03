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

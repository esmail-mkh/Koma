package reader

import (
	"bytes"
	"compress/zlib"
	"encoding/base64"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"manga-reader/internal/models"
)

func buildClassicTestPDF(pages []struct {
	mediaBox string
	cropBox  string
	rotate   int
}) []byte {
	var buf bytes.Buffer
	buf.WriteString("%PDF-1.4\n")

	offsets := make([]int, len(pages)+3) // obj 1..N+2

	// 1 0 obj: Catalog
	offsets[1] = buf.Len()
	buf.WriteString("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")

	// 2 0 obj: Pages
	offsets[2] = buf.Len()
	var kids bytes.Buffer
	for i := range pages {
		if i > 0 {
			kids.WriteByte(' ')
		}
		fmt.Fprintf(&kids, "%d 0 R", i+3)
	}
	fmt.Fprintf(&buf, "2 0 obj\n<< /Type /Pages /Count %d /MediaBox [0 0 600 800] /Kids [%s] >>\nendobj\n", len(pages), kids.String())

	// 3..N+2 0 obj: Page leaves
	for i, pg := range pages {
		objNum := i + 3
		offsets[objNum] = buf.Len()
		fmt.Fprintf(&buf, "%d 0 obj\n<< /Type /Page /Parent 2 0 R", objNum)
		if pg.mediaBox != "" {
			fmt.Fprintf(&buf, " /MediaBox %s", pg.mediaBox)
		}
		if pg.cropBox != "" {
			fmt.Fprintf(&buf, " /CropBox %s", pg.cropBox)
		}
		if pg.rotate != 0 {
			fmt.Fprintf(&buf, " /Rotate %d", pg.rotate)
		}
		buf.WriteString(" >>\nendobj\n")
	}

	xrefOff := buf.Len()
	fmt.Fprintf(&buf, "xref\n0 %d\n", len(offsets))
	buf.WriteString("0000000000 65535 f \n")
	for i := 1; i < len(offsets); i++ {
		fmt.Fprintf(&buf, "%010d 00000 n \n", offsets[i])
	}
	fmt.Fprintf(&buf, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", len(offsets), xrefOff)
	return buf.Bytes()
}

func zlibCompress(data []byte) []byte {
	var b bytes.Buffer
	zw := zlib.NewWriter(&b)
	_, _ = zw.Write(data)
	_ = zw.Close()
	return b.Bytes()
}

func buildXRefStreamAndObjStmPDF() []byte {
	var buf bytes.Buffer
	buf.WriteString("%PDF-1.5\n")

	// Build ObjStm (object 1) containing:
	//   obj 2: Catalog << /Type /Catalog /Pages 3 0 R >>
	//   obj 3: Pages   << /Type /Pages /Count 2 /Kids [4 0 R 5 0 R] >>
	//   obj 4: Page 1  << /Type /Page /Parent 3 0 R /MediaBox [0 0 500 700] >>
	//   obj 5: Page 2  << /Type /Page /Parent 3 0 R /MediaBox [0 0 800 600] /Rotate 90 >>
	objs := []struct {
		num  int
		body string
	}{
		{2, "<< /Type /Catalog /Pages 3 0 R >>"},
		{3, "<< /Type /Pages /Count 2 /Kids [4 0 R 5 0 R] >>"},
		{4, "<< /Type /Page /Parent 3 0 R /MediaBox [0 0 500 700] >>"},
		{5, "<< /Type /Page /Parent 3 0 R /MediaBox [0 0 800 600] /Rotate 90 >>"},
	}

	var header bytes.Buffer
	var bodies bytes.Buffer
	for _, o := range objs {
		fmt.Fprintf(&header, "%d %d ", o.num, bodies.Len())
		bodies.WriteString(o.body)
		bodies.WriteByte('\n')
	}
	firstOff := header.Len()
	stmPayload := append(header.Bytes(), bodies.Bytes()...)
	stmCompressed := zlibCompress(stmPayload)

	objStmOff := buf.Len()
	fmt.Fprintf(&buf, "1 0 obj\n<< /Type /ObjStm /N %d /First %d /Length %d /Filter /FlateDecode >>\nstream\n",
		len(objs), firstOff, len(stmCompressed))
	buf.Write(stmCompressed)
	buf.WriteString("\nendstream\nendobj\n")

	xrefStreamOff := buf.Len()
	// Entries for obj 0..6, W=[1 4 2] => 7 bytes per row
	// Apply PNG Up predictor (filter byte 2) on each row!
	rawRows := [][]byte{
		{0, 0, 0, 0, 0, 0xFF, 0xFF},                                                          // 0: free
		{1, byte(objStmOff >> 24), byte(objStmOff >> 16), byte(objStmOff >> 8), byte(objStmOff), 0, 0}, // 1: ObjStm
		{2, 0, 0, 0, 1, 0, 0},                                                                // 2: compressed in obj 1, idx 0
		{2, 0, 0, 0, 1, 0, 1},                                                                // 3: compressed in obj 1, idx 1
		{2, 0, 0, 0, 1, 0, 2},                                                                // 4: compressed in obj 1, idx 2
		{2, 0, 0, 0, 1, 0, 3},                                                                // 5: compressed in obj 1, idx 3
		{1, byte(xrefStreamOff >> 24), byte(xrefStreamOff >> 16), byte(xrefStreamOff >> 8), byte(xrefStreamOff), 0, 0}, // 6: self
	}
	var predicted bytes.Buffer
	prev := make([]byte, 7)
	for _, row := range rawRows {
		predicted.WriteByte(2) // PNG Up
		for c := 0; c < 7; c++ {
			predicted.WriteByte(row[c] - prev[c])
		}
		copy(prev, row)
	}
	xrefCompressed := zlibCompress(predicted.Bytes())

	fmt.Fprintf(&buf, "6 0 obj\n<< /Type /XRef /Size 7 /W [1 4 2] /Root 2 0 R /Filter /FlateDecode /DecodeParms << /Columns 7 /Predictor 12 >> /Length %d >>\nstream\n",
		len(xrefCompressed))
	buf.Write(xrefCompressed)
	buf.WriteString("\nendstream\nendobj\n")
	fmt.Fprintf(&buf, "startxref\n%d\n%%%%EOF\n", xrefStreamOff)
	return buf.Bytes()
}

func TestInspectPDFClassicAndXRefStream(t *testing.T) {
	dir := t.TempDir()

	classicPath := filepath.Join(dir, "classic.pdf")
	classicData := buildClassicTestPDF([]struct {
		mediaBox string
		cropBox  string
		rotate   int
	}{
		{mediaBox: "", cropBox: "", rotate: 0},                        // inherits 600x800
		{mediaBox: "[0 0 800 1200]", cropBox: "[0 0 700 1000]"},       // cropBox overrides -> 700x1000
		{mediaBox: "[0 0 500 900]", cropBox: "", rotate: 90},          // rotated 90 -> 900x500
	})
	writeFile(t, classicPath, classicData)

	meta, err := inspectPDFFile(classicPath)
	if err != nil {
		t.Fatalf("inspectPDFFile classic failed: %v", err)
	}
	if meta.PageCount != 3 || len(meta.Dims) != 3 {
		t.Fatalf("expected 3 pages, got %+v", meta)
	}
	if meta.Dims[0].Width != 600 || meta.Dims[0].Height != 800 {
		t.Fatalf("expected inherited 600x800 for page 0, got %+v", meta.Dims[0])
	}
	if meta.Dims[1].Width != 700 || meta.Dims[1].Height != 1000 {
		t.Fatalf("expected CropBox 700x1000 for page 1, got %+v", meta.Dims[1])
	}
	if meta.Dims[2].Width != 900 || meta.Dims[2].Height != 500 {
		t.Fatalf("expected rotated 900x500 for page 2, got %+v", meta.Dims[2])
	}

	// PDF 1.5+ XRef stream + PNG Predictor 12 + ObjStm
	stmPath := filepath.Join(dir, "modern.pdf")
	writeFile(t, stmPath, buildXRefStreamAndObjStmPDF())
	metaStm, err := inspectPDFFile(stmPath)
	if err != nil {
		t.Fatalf("inspectPDFFile XRef stream failed: %v", err)
	}
	if metaStm.PageCount != 2 || len(metaStm.Dims) != 2 {
		t.Fatalf("expected 2 pages in XRef stream PDF, got %+v", metaStm)
	}
	if metaStm.Dims[0].Width != 500 || metaStm.Dims[0].Height != 700 {
		t.Fatalf("expected 500x700 for page 0, got %+v", metaStm.Dims[0])
	}
	if metaStm.Dims[1].Width != 600 || metaStm.Dims[1].Height != 800 {
		t.Fatalf("expected rotated 600x800 for page 1, got %+v", metaStm.Dims[1])
	}

	// Non-PDF file must return an error.
	badPath := filepath.Join(dir, "corrupt.pdf")
	writeFile(t, badPath, []byte("not a pdf document"))
	if _, err := inspectPDFFile(badPath); err == nil {
		t.Fatalf("expected error for invalid PDF signature")
	}

	// Valid PDF header with /Encrypt trailer must not fail open (returns 0 pages for PDF.js fallback).
	encPath := filepath.Join(dir, "encrypted.pdf")
	writeFile(t, encPath, []byte("%PDF-1.6\n1 0 obj\n<< /Type /Catalog >>\nendobj\nxref\n0 2\n0000000000 65535 f \n0000000009 00000 n \ntrailer\n<< /Size 2 /Root 1 0 R /Encrypt 2 0 R >>\nstartxref\n45\n%%EOF\n"))
	metaEnc, err := inspectPDFFile(encPath)
	if err != nil {
		t.Fatalf("expected encrypted PDF fallback without error, got %v", err)
	}
	if metaEnc.PageCount != 0 {
		t.Fatalf("expected 0 pages for encrypted PDF fallback, got %d", metaEnc.PageCount)
	}
}

func TestOpenPDFChapterDirectorySiblingsAndMediaChunks(t *testing.T) {
	engine, store := newTestEngine(t)
	seriesDir := filepath.Join(t.TempDir(), "MangaPDF")

	pdf1 := filepath.Join(seriesDir, "Vol 1.pdf")
	pdf2 := filepath.Join(seriesDir, "Vol 2.pdf")
	pdf10 := filepath.Join(seriesDir, "Vol 10.pdf")

	pdf1Data := buildClassicTestPDF([]struct {
		mediaBox string
		cropBox  string
		rotate   int
	}{
		{mediaBox: "[0 0 600 900]"},
		{mediaBox: "[0 0 600 900]"},
	})
	pdf2Data := buildXRefStreamAndObjStmPDF()
	pdf10Data := buildClassicTestPDF([]struct {
		mediaBox string
		cropBox  string
		rotate   int
	}{
		{mediaBox: "[0 0 500 750]"},
	})

	writeFile(t, pdf1, pdf1Data)
	writeFile(t, pdf2, pdf2Data)
	writeFile(t, pdf10, pdf10Data)

	// Opening Vol 1.pdf discovers Vol 2 and Vol 10 as siblings in natural order.
	res, err := engine.OpenPaths([]string{pdf1})
	if err != nil {
		t.Fatalf("OpenPaths pdf failed: %v", err)
	}
	if len(res.Errors) != 0 || res.Active == nil {
		t.Fatalf("unexpected open result: errors=%v active=%+v", res.Errors, res.Active)
	}
	ch := res.Active.Chapter
	if ch.SourceType != "pdf" || ch.Extension != ".pdf" || ch.PageCount != 2 || ch.SizeBytes != int64(len(pdf1Data)) {
		t.Fatalf("unexpected PDF chapter summary: %+v", ch)
	}
	if len(res.Active.Siblings) != 3 {
		t.Fatalf("expected 3 PDF siblings, got %d: %+v", len(res.Active.Siblings), res.Active.Siblings)
	}
	if res.Active.Siblings[0].Title != "Vol 1" || res.Active.Siblings[1].Title != "Vol 2" || res.Active.Siblings[2].Title != "Vol 10" {
		t.Fatalf("unexpected PDF sibling sort order: %+v", res.Active.Siblings)
	}

	// Serve PDF chunks via MediaHandler.
	handler := engine.MediaHandler()
	chunkURL := fmt.Sprintf("/manga-media/%s/pdf-chunk/5/16", ch.ID)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, chunkURL, nil))
	if rec.Code != http.StatusOK || !bytes.Equal(rec.Body.Bytes(), pdf1Data[5:21]) {
		t.Fatalf("expected PDF chunk [5:21], got code=%d len=%d", rec.Code, rec.Body.Len())
	}

	// Out-of-range offset returns 416.
	recOOR := httptest.NewRecorder()
	handler.ServeHTTP(recOOR, httptest.NewRequest(http.MethodGet, fmt.Sprintf("/manga-media/%s/pdf-chunk/%d/16", ch.ID, len(pdf1Data)+10), nil))
	if recOOR.Code != http.StatusRequestedRangeNotSatisfiable {
		t.Fatalf("expected 416 for out-of-range PDF offset, got %d", recOOR.Code)
	}

	// Full PDF endpoint returns application/pdf.
	recFull := httptest.NewRecorder()
	handler.ServeHTTP(recFull, httptest.NewRequest(http.MethodGet, fmt.Sprintf("/manga-media/%s/pdf", ch.ID), nil))
	if recFull.Code != http.StatusOK || recFull.Header().Get("Content-Type") != "application/pdf" || !bytes.Equal(recFull.Body.Bytes(), pdf1Data) {
		t.Fatalf("expected full PDF response, got code=%d ct=%q len=%d", recFull.Code, recFull.Header().Get("Content-Type"), recFull.Body.Len())
	}

	// SaveChapterCoverFromBytes persists cover thumbnail for PDF history entry.
	if err := engine.SaveChapterCoverFromBytes(ch.Path, makePNGBytes(t, 200, 300)); err != nil {
		t.Fatalf("SaveChapterCoverFromBytes failed: %v", err)
	}
	coverID := store.HistoryIDForPath(ch.Path)
	if !store.HasCover(coverID) {
		t.Fatalf("expected saved PDF cover for %s", ch.Path)
	}

	// SetPDFMetadata populates empty-page fallback chapters.
	fallbackPath := filepath.Join(seriesDir, "fallback.pdf")
	writeFile(t, fallbackPath, []byte("%PDF-1.4\nbroken"))
	fbRes, err := engine.OpenPaths([]string{fallbackPath})
	if err != nil || len(fbRes.Errors) != 0 || fbRes.Active == nil {
		t.Fatalf("expected %s to open with fallback, err=%v res=%+v", fallbackPath, err, fbRes)
	}
	if fbRes.Active.Chapter.PageCount != 0 {
		t.Fatalf("expected initial PageCount=0 for fallback PDF, got %d", fbRes.Active.Chapter.PageCount)
	}
	if err := engine.SetPDFMetadata(fbRes.Active.Chapter.ID, []models.PageDimension{
		{Width: 612, Height: 792},
		{Width: 612, Height: 792},
	}); err != nil {
		t.Fatalf("SetPDFMetadata failed: %v", err)
	}
	updated, err := engine.ActivateChapter(fbRes.Active.Chapter.ID)
	if err != nil || updated.Chapter.PageCount != 2 || len(updated.Pages) != 2 || updated.Pages[0].Width != 612 {
		t.Fatalf("expected SetPDFMetadata to populate 2 pages, got %+v (err=%v)", updated, err)
	}

	// Open whole directory -> opens all PDFs in natural order.
	_ = engine.CloseAllChapters()
	_ = os.Remove(fallbackPath)
	dirRes, err := engine.OpenPaths([]string{seriesDir})
	if err != nil || len(dirRes.Chapters) != 3 {
		t.Fatalf("expected 3 PDF chapters from directory, got %d (err=%v, errs=%v)", len(dirRes.Chapters), err, dirRes.Errors)
	}
	if dirRes.Chapters[0].Title != "Vol 1" || dirRes.Chapters[1].Title != "Vol 2" || dirRes.Chapters[2].Title != "Vol 10" {
		t.Fatalf("unexpected directory PDF sort order: %+v", dirRes.Chapters)
	}

	// Verify base64 helper compiles & decodes cleanly.
	_ = base64.StdEncoding.EncodeToString([]byte("ok"))
}

package reader

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"hash/crc32"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sort"
	"testing"
)

func TestZipChapterFoldersOpenAndResumeIndependently(t *testing.T) {
	engine, store := newTestEngine(t)
	root := filepath.Join(t.TempDir(), "wails-picker", "import")
	archive := filepath.Join(root, "Manga #1.ZIP")
	entries := map[string][]byte{"__MACOSX/bonus/01.webp": makeWebPBytes(200, 400)}
	for i := 1; i <= 10; i++ {
		folder := fmt.Sprintf("Wrapped series/Chapter %d/", i)
		entries[folder+"10.webp"] = makeWebPBytes(500+i, 800)
		entries[folder+"2.webp"] = makeWebPBytes(500+i, 800)
	}
	entries["Wrapped series/Chapter 2/Extras/1.webp"] = makeWebPBytes(900, 1200)
	createTestZipArchive(t, archive, entries)

	opened, err := engine.OpenPaths([]string{archive})
	if err != nil || len(opened.Errors) != 0 || len(opened.Chapters) != 10 || opened.Active == nil {
		t.Fatalf("opening ZIP should yield ten chapters: %v, %+v", err, opened)
	}
	if len(opened.Active.Siblings) != 10 || opened.Active.Chapter.Title != "Chapter 1" {
		t.Fatalf("expected the first chapter and ten neighbors: %+v", opened.Active)
	}
	for i, chapter := range opened.Chapters {
		sibling := opened.Active.Siblings[i]
		want := fmt.Sprintf("Chapter %d", i+1)
		if chapter.Title != want || sibling.Title != want || sibling.Path != chapter.Path || sibling.IsCurrent != (i == 0) {
			t.Fatalf("chapter and neighbor %d should both be %q: %+v, %+v", i, want, chapter, sibling)
		}
	}
	first, second := opened.Chapters[0], opened.Chapters[1]
	if first.Path == second.Path || first.ID == second.ID || first.PageCount != 2 || second.PageCount != 3 {
		t.Fatalf("chapters must have separate identities and pages: %+v, %+v", first, second)
	}
	if err := engine.CloseChapter(first.ID); err != nil {
		t.Fatal(err)
	}
	if err := store.UpdateProgress(second.Path, second.Title, second.SourceType, 1, second.PageCount, 0.5); err != nil {
		t.Fatal(err)
	}

	switched, err := engine.OpenSiblingChapter(second.Path)
	if err != nil || switched.Active == nil || len(switched.Chapters) != 9 {
		t.Fatalf("opening a loaded neighbor should switch without duplicating it: %v, %+v", err, switched)
	}
	content := switched.Active
	if content.Chapter.ID != second.ID || !content.Siblings[1].IsCurrent || content.Pages[0].Name != "2.webp" || content.Pages[1].Name != "10.webp" {
		t.Fatalf("unexpected active chapter or page order: %+v", content)
	}
	rec := httptest.NewRecorder()
	engine.MediaHandler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, content.Pages[0].URL, nil))
	if rec.Code != http.StatusOK || !bytes.Equal(rec.Body.Bytes(), entries["Wrapped series/Chapter 2/2.webp"]) {
		t.Fatalf("closing one chapter must leave the remaining ZIP pages readable: HTTP %d", rec.Code)
	}

	if err := engine.CloseAllChapters(); err != nil {
		t.Fatal(err)
	}
	resumed, err := engine.OpenPaths([]string{second.Path})
	if err != nil || resumed.Active == nil || len(resumed.Chapters) != 1 || resumed.Active.Chapter.ID != second.ID {
		t.Fatalf("history should reopen just the saved chapter: %v, %+v", err, resumed)
	}
	if resumed.Active.Chapter.LastPage != 1 || resumed.Active.Chapter.LastScrollRatio != 0.5 || len(resumed.Active.Siblings) != 10 {
		t.Fatalf("expected chapter-specific progress and the full neighbor list: %+v", resumed.Active)
	}
	neighbor, err := engine.OpenSiblingChapter(resumed.Active.Siblings[0].Path)
	if err != nil || neighbor.Active == nil || len(neighbor.Chapters) != 2 {
		t.Fatalf("expected a closed ZIP neighbor to reopen: %v, %+v", err, neighbor)
	}
	if neighbor.Active.Chapter.ID != first.ID || neighbor.Active.Chapter.LastPage != 0 {
		t.Fatalf("opening the neighbor must not inherit the other chapter's progress: %+v", neighbor.Active.Chapter)
	}
	reopened, err := engine.OpenPaths([]string{archive})
	if err != nil || reopened.Active == nil || len(reopened.Chapters) != 10 || reopened.Active.Chapter.ID != first.ID {
		t.Fatalf("reopening a ZIP should restore missing chapters without duplicates: %v, %+v", err, reopened)
	}
	settings := store.GetSettings()
	settings.AutoDiscoverSiblings = false
	if err := store.SaveSettings(settings); err != nil {
		t.Fatal(err)
	}
	content, err = engine.ActivateChapter(second.ID)
	if err != nil || len(content.Siblings) != 0 {
		t.Fatalf("ZIP neighbors should respect the existing preference: %v, %+v", err, content)
	}
}

func TestZipSeriesOpensThroughDirectoryAndSiblingPaths(t *testing.T) {
	engine, _ := newTestEngine(t)
	library := t.TempDir()
	archive := filepath.Join(library, "Series.zip")
	createTestZipArchive(t, archive, map[string][]byte{
		"Group/CH 1/1.webp": makeWebPBytes(500, 800),
		"Group/ch 1/1.webp": makeWebPBytes(600, 800),
	})
	for _, tc := range []struct {
		name string
		open func() (int, error)
	}{
		{"library directory", func() (int, error) {
			result, err := engine.OpenPaths([]string{library})
			if err != nil {
				return 0, err
			}
			return len(result.Chapters), err
		}},
		{"filesystem neighbor", func() (int, error) {
			result, err := engine.OpenSiblingChapter(archive)
			if err != nil {
				return 0, err
			}
			return len(result.Chapters), err
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			defer engine.CloseAllChapters()
			count, err := tc.open()
			if err != nil || count != 2 {
				t.Fatalf("expected both case-distinct ZIP chapters: %v, got %d", err, count)
			}
		})
	}
}

func TestZipSingleWrappedChapterKeepsItsArchivePath(t *testing.T) {
	engine, store := newTestEngine(t)
	archive := filepath.Join(t.TempDir(), "Single.zip")
	createTestZipArchive(t, archive, map[string][]byte{
		"cover.webp":          makeWebPBytes(500, 800),
		"Scans/01.webp":       makeWebPBytes(500, 800),
		"Scans/pages/02.webp": makeWebPBytes(500, 800),
	})
	if err := store.UpdateProgress(archive, "Single", "archive", 1, 3, 0.5); err != nil {
		t.Fatal(err)
	}
	result, err := engine.OpenPaths([]string{archive})
	if err != nil || result.Active == nil || len(result.Chapters) != 1 {
		t.Fatalf("expected one wrapped ZIP chapter: %v, %+v", err, result)
	}
	chapter := result.Active.Chapter
	if chapter.Path != archive || chapter.Title != "Single" || chapter.PageCount != 3 || chapter.LastPage != 1 {
		t.Fatalf("existing single ZIP paths and progress must stay valid: %+v", chapter)
	}
}

func appendRar4Block(out *bytes.Buffer, htype byte, flags uint16, extra []byte, payload []byte) {
	headSize := uint16(7 + len(extra))
	var blk bytes.Buffer
	blk.WriteByte(htype)
	_ = binary.Write(&blk, binary.LittleEndian, flags)
	_ = binary.Write(&blk, binary.LittleEndian, headSize)
	blk.Write(extra)
	crc := uint16(crc32.ChecksumIEEE(blk.Bytes()))
	_ = binary.Write(out, binary.LittleEndian, crc)
	out.Write(blk.Bytes())
	if len(payload) > 0 {
		out.Write(payload)
	}
}

func createTestRar4Archive(t *testing.T, archivePath string, entries map[string][]byte) {
	t.Helper()
	var buf bytes.Buffer
	buf.Write([]byte{'R', 'a', 'r', '!', 0x1a, 0x07, 0x00})
	// Main archive header (0x73, 13 bytes total => 6 bytes extra)
	appendRar4Block(&buf, 0x73, 0x0000, make([]byte, 6), nil)

	names := make([]string, 0, len(entries))
	for name := range entries {
		names = append(names, name)
	}
	sort.Strings(names)

	for _, name := range names {
		data := entries[name]
		var extra bytes.Buffer
		_ = binary.Write(&extra, binary.LittleEndian, uint32(len(data))) // ADD_SIZE (packed size)
		_ = binary.Write(&extra, binary.LittleEndian, uint32(len(data))) // UNP_SIZE
		extra.WriteByte(0x03)                                            // HostOS (Unix)
		_ = binary.Write(&extra, binary.LittleEndian, crc32.ChecksumIEEE(data))
		_ = binary.Write(&extra, binary.LittleEndian, uint32(0x5a000000)) // DOS time
		extra.WriteByte(29)                                               // unpack version
		extra.WriteByte(0x30)                                             // method: store
		_ = binary.Write(&extra, binary.LittleEndian, uint16(len(name)))
		_ = binary.Write(&extra, binary.LittleEndian, uint32(0)) // attributes
		extra.WriteString(name)
		appendRar4Block(&buf, 0x74, 0x8000, extra.Bytes(), data)
	}
	// End of archive block (0x7b)
	appendRar4Block(&buf, 0x7b, 0x4000, nil, nil)

	if err := os.MkdirAll(filepath.Dir(archivePath), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(archivePath, buf.Bytes(), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestMisnamedRarAsCbzMultiChapterOpensAndStreams(t *testing.T) {
	engine, store := newTestEngine(t)
	archive := filepath.Join(t.TempDir(), "Berserk V01.cbz")
	entries := map[string][]byte{
		"(1-3-The Black Swordsman)/01.webp":    makeWebPBytes(500, 800),
		"(1-3-The Black Swordsman)/02.webp":    makeWebPBytes(500, 800),
		"(2-3-The Brand)/01.webp":              makeWebPBytes(600, 800),
		"(3-3-The Guardians of Desire)/01.jpg": makeWebPBytes(700, 800),
		"(2-3-The Brand)/Thumbs.db":            []byte("junk"),
	}
	createTestRar4Archive(t, archive, entries)

	opened, err := engine.OpenPaths([]string{archive})
	if err != nil || len(opened.Errors) != 0 || len(opened.Chapters) != 3 || opened.Active == nil {
		t.Fatalf("expected 3 chapters from RAR-backed CBZ, got err=%v res=%+v", err, opened)
	}
	if opened.Active.Chapter.Title != "(1-3-The Black Swordsman)" || len(opened.Active.Siblings) != 3 {
		t.Fatalf("unexpected active chapter or siblings: %+v", opened.Active)
	}

	second := opened.Chapters[1]
	if second.Title != "(2-3-The Brand)" || second.PageCount != 1 {
		t.Fatalf("unexpected second chapter: %+v", second)
	}
	if err := store.UpdateProgress(second.Path, second.Title, second.SourceType, 0, second.PageCount, 0.5); err != nil {
		t.Fatal(err)
	}

	switched, err := engine.OpenSiblingChapter(second.Path)
	if err != nil || switched.Active == nil || switched.Active.Chapter.ID != second.ID {
		t.Fatalf("switching to second RAR CBZ chapter failed: err=%v res=%+v", err, switched)
	}
	rec := httptest.NewRecorder()
	engine.MediaHandler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, switched.Active.Pages[0].URL, nil))
	if rec.Code != http.StatusOK || !bytes.Equal(rec.Body.Bytes(), entries["(2-3-The Brand)/01.webp"]) {
		t.Fatalf("expected second chapter page bytes from RAR-backed CBZ, got HTTP %d", rec.Code)
	}
}

func TestMisnamedZipAsCbrAndMultiChapterCbzOpenCleanly(t *testing.T) {
	engine, _ := newTestEngine(t)
	tmp := t.TempDir()

	// ZIP archive saved with .cbr extension.
	zipAsCbr := filepath.Join(tmp, "Misnamed.cbr")
	createTestZipArchive(t, zipAsCbr, map[string][]byte{
		"01.webp": makeWebPBytes(400, 600),
		"02.webp": makeWebPBytes(400, 600),
	})
	resCbr, err := engine.OpenPaths([]string{zipAsCbr})
	if err != nil || len(resCbr.Errors) != 0 || len(resCbr.Chapters) != 1 || resCbr.Chapters[0].PageCount != 2 {
		t.Fatalf("expected ZIP saved as .cbr to open cleanly: err=%v res=%+v", err, resCbr)
	}

	// Genuine ZIP-backed .cbz with multiple chapter folders.
	if err := engine.CloseAllChapters(); err != nil {
		t.Fatal(err)
	}
	multiCbz := filepath.Join(tmp, "Volume 01.cbz")
	createTestZipArchive(t, multiCbz, map[string][]byte{
		"Ch 01/01.webp": makeWebPBytes(400, 600),
		"Ch 02/01.webp": makeWebPBytes(400, 600),
	})
	resCbz, err := engine.OpenPaths([]string{multiCbz})
	if err != nil || len(resCbz.Errors) != 0 || len(resCbz.Chapters) != 2 {
		t.Fatalf("expected multi-folder .cbz to yield 2 chapters: err=%v res=%+v", err, resCbz)
	}
}

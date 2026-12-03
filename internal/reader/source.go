package reader

import (
	"archive/zip"
	"bytes"
	"context"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"

	"manga-reader/internal/models"

	"github.com/bodgit/sevenzip"
	"github.com/nwaples/rardecode/v2"
)

type sourceKind int

const (
	kindDisk sourceKind = iota
	kindZip
	kindSevenZip
	kindRar
	kindPDF
)

type internalPage struct {
	index            int
	name             string
	url              string
	diskPath         string
	archiveEntryName string
	sizeBytes        int64
	modTime          time.Time
	width            int
	height           int

	zipFile *zip.File
	szFile  *sevenzip.File
	rarFile *rardecode.File
}

type inflightCall struct {
	done chan struct{}
	data []byte
	err  error
}

type sharedSevenZip struct {
	reader *sevenzip.ReadCloser
	mu     sync.Mutex
}

type loadedChapter struct {
	summary models.ChapterSummary
	kind    sourceKind

	mu    sync.RWMutex
	pages []internalPage

	releaseArchive func()
	zipSiblings    []models.SiblingChapter
	szHandle       *sharedSevenZip
	szSolid        bool
	szOrder        []int
	rarManager     *rarManager
	pdfPath        string
	pdfFile        *os.File
	pdfMu          sync.Mutex

	inflightMu sync.Mutex
	inflight   map[int]*inflightCall

	ctx    context.Context
	cancel context.CancelFunc
}

func (c *loadedChapter) close(cache *LRUCache) {
	if c.cancel != nil {
		c.cancel()
	}
	if c.rarManager != nil {
		c.rarManager.Close()
	}
	if c.releaseArchive != nil {
		c.releaseArchive()
	}
	if c.pdfFile != nil {
		c.pdfMu.Lock()
		_ = c.pdfFile.Close()
		c.pdfFile = nil
		c.pdfMu.Unlock()
	}
	if cache != nil {
		cache.DeleteChapter(c.summary.ID)
	}
}

func (c *loadedChapter) setDimensions(idx, width, height int) {
	if width <= 0 || height <= 0 {
		return
	}
	c.mu.Lock()
	if idx >= 0 && idx < len(c.pages) && c.pages[idx].width == 0 {
		c.pages[idx].width = width
		c.pages[idx].height = height
	}
	c.mu.Unlock()
}

func (c *loadedChapter) snapshotPages() []models.PageInfo {
	c.mu.RLock()
	defer c.mu.RUnlock()

	out := make([]models.PageInfo, len(c.pages))
	for i, pg := range c.pages {
		out[i] = models.PageInfo{
			Index:     pg.index,
			Name:      pg.name,
			URL:       pg.url,
			Width:     pg.width,
			Height:    pg.height,
			SizeBytes: pg.sizeBytes,
		}
	}
	return out
}

func (c *loadedChapter) summarySnapshot() models.ChapterSummary {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.summary
}

func (c *loadedChapter) pageAt(idx int) (internalPage, bool) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	if idx < 0 || idx >= len(c.pages) {
		return internalPage{}, false
	}
	return c.pages[idx], true
}

func pageCacheKey(chapterID string, pageIndex int) string {
	return fmt.Sprintf("%s:%d", chapterID, pageIndex)
}

func pageMediaURL(chapterID string, pageIndex int) string {
	return fmt.Sprintf("/manga-media/%s/%d", chapterID, pageIndex)
}

func openDiskChapter(parentCtx context.Context, chapterID, path, parentDir, title, sourceType, extension string, imagePaths []string) (*loadedChapter, error) {
	if len(imagePaths) == 0 {
		return nil, fmt.Errorf("no supported images found")
	}

	pages := make([]internalPage, 0, len(imagePaths))
	var totalBytes int64
	for i, imgPath := range imagePaths {
		var sz int64
		var mod time.Time
		if info, err := os.Stat(imgPath); err == nil {
			sz = info.Size()
			mod = info.ModTime()
			totalBytes += sz
		}
		pages = append(pages, internalPage{
			index:     i,
			name:      filepath.Base(imgPath),
			url:       pageMediaURL(chapterID, i),
			diskPath:  imgPath,
			sizeBytes: sz,
			modTime:   mod,
		})
	}

	ctx, cancel := context.WithCancel(parentCtx)
	return &loadedChapter{
		summary: models.ChapterSummary{
			ID:         chapterID,
			Title:      title,
			Path:       path,
			ParentDir:  parentDir,
			SourceType: sourceType,
			Extension:  extension,
			PageCount:  len(pages),
			SizeBytes:  totalBytes,
		},
		kind:     kindDisk,
		pages:    pages,
		inflight: make(map[int]*inflightCall),
		ctx:      ctx,
		cancel:   cancel,
	}, nil
}

// detectArchiveFormat sniffs the archive magic bytes (RAR, 7z, ZIP) and falls back to extension.
// This handles misnamed comic archives such as a RAR archive saved with a .cbz extension.
func detectArchiveFormat(archivePath, ext string) (sourceKind, error) {
	f, err := os.Open(archivePath)
	if err == nil {
		var hdr [16]byte
		n, _ := io.ReadFull(f, hdr[:])
		_ = f.Close()
		b := hdr[:n]
		switch {
		case bytes.HasPrefix(b, []byte{'R', 'a', 'r', '!', 0x1a, 0x07, 0x00}),
			bytes.HasPrefix(b, []byte{'R', 'a', 'r', '!', 0x1a, 0x07, 0x01, 0x00}):
			return kindRar, nil
		case bytes.HasPrefix(b, []byte{'7', 'z', 0xbc, 0xaf, 0x27, 0x1c}):
			return kindSevenZip, nil
		case bytes.HasPrefix(b, []byte{'P', 'K', 0x03, 0x04}),
			bytes.HasPrefix(b, []byte{'P', 'K', 0x05, 0x06}),
			bytes.HasPrefix(b, []byte{'P', 'K', 0x07, 0x08}):
			return kindZip, nil
		}
	}

	switch ext {
	case ".zip", ".cbz":
		return kindZip, nil
	case ".7z", ".cb7":
		return kindSevenZip, nil
	case ".rar", ".cbr":
		return kindRar, nil
	default:
		return 0, fmt.Errorf("unsupported archive format: %s", ext)
	}
}

func openArchiveChapters(parentCtx context.Context, cache *LRUCache, archivePath, parentDir string) ([]*loadedChapter, error) {
	var folder string
	if isZipChapterPath(archivePath) {
		var err error
		archivePath, folder, err = parseZipChapterPath(archivePath)
		if err != nil {
			return nil, err
		}
	}
	cleanPath := filepath.Clean(archivePath)
	ext := strings.ToLower(filepath.Ext(cleanPath))
	base := filepath.Base(cleanPath)
	title := strings.TrimSuffix(base, filepath.Ext(base))
	if title == "" {
		title = base
	}
	if parentDir == "" {
		parentDir = filepath.Dir(cleanPath)
	}
	if runtime.GOOS == "android" || isWailsPickerPath(cleanPath) {
		parentDir = ""
	}
	var fileSize int64
	if st, err := os.Stat(cleanPath); err == nil {
		fileSize = st.Size()
	}

	kind, err := detectArchiveFormat(cleanPath, ext)
	if err != nil {
		return nil, err
	}

	switch kind {
	case kindZip:
		return openZipChapters(parentCtx, cleanPath, parentDir, title, ext, folder, fileSize)
	case kindSevenZip:
		return openSevenZipChapters(parentCtx, cleanPath, parentDir, title, ext, folder, fileSize)
	case kindRar:
		return openRarChapters(parentCtx, cache, cleanPath, parentDir, title, ext, folder, fileSize)
	default:
		return nil, fmt.Errorf("unsupported archive format: %s", ext)
	}
}

type szEntry struct {
	file       *sevenzip.File
	archiveOrd int
}

func openSevenZipChapters(parentCtx context.Context, archivePath, parentDir, title, ext, selectedFolder string, archiveSize int64) ([]*loadedChapter, error) {
	szr, err := sevenzip.OpenReader(archivePath)
	if err != nil {
		return nil, fmt.Errorf("open 7z %q: %w", filepath.Base(archivePath), err)
	}

	var matched []szEntry
	streamCounts := make(map[int]int)
	for ord, f := range szr.File {
		if f.FileInfo().IsDir() || IsJunkPath(f.Name) || !IsSupportedImage(f.Name) {
			continue
		}
		matched = append(matched, szEntry{file: f, archiveOrd: ord})
		streamCounts[f.Stream]++
	}
	if len(matched) == 0 {
		_ = szr.Close()
		return nil, fmt.Errorf("no supported images found in %s", filepath.Base(archivePath))
	}

	isSolid := false
	for _, count := range streamCounts {
		if count > 1 {
			isSolid = true
			break
		}
	}
	handle := &sharedSevenZip{reader: szr}

	return splitArchiveChapters(
		archivePath,
		parentDir,
		title,
		ext,
		selectedFolder,
		matched,
		func(item szEntry) string { return item.file.Name },
		func(count int) func() {
			return refCountedClose(count, func() {
				handle.mu.Lock()
				if handle.reader != nil {
					_ = handle.reader.Close()
					handle.reader = nil
				}
				handle.mu.Unlock()
			})
		},
		func(chPath, chParentDir, chTitle string, items []szEntry, release func()) *loadedChapter {
			return newSevenZipChapter(parentCtx, chPath, chParentDir, chTitle, ext, archiveSize, handle, isSolid, items, release)
		},
	)
}

func newSevenZipChapter(parentCtx context.Context, chapterPath, parentDir, title, ext string, archiveSize int64, handle *sharedSevenZip, isSolid bool, matched []szEntry, release func()) *loadedChapter {
	sort.Slice(matched, func(i, j int) bool {
		return NaturalPathLess(matched[i].file.Name, matched[j].file.Name)
	})

	chapterID := makeChapterID("archive", chapterPath)
	pages := make([]internalPage, len(matched))
	type ordPair struct {
		pageIdx    int
		archiveOrd int
		stream     int
	}
	pairs := make([]ordPair, len(matched))
	for i, item := range matched {
		f := item.file
		pages[i] = internalPage{
			index:            i,
			name:             filepath.Base(strings.ReplaceAll(f.Name, "\\", "/")),
			url:              pageMediaURL(chapterID, i),
			archiveEntryName: f.Name,
			sizeBytes:        int64(f.UncompressedSize),
			modTime:          f.Modified,
			szFile:           f,
		}
		pairs[i] = ordPair{pageIdx: i, archiveOrd: item.archiveOrd, stream: f.Stream}
	}

	// Sequential archive stream order ensures solid 7z folders decompress in one pass.
	sort.Slice(pairs, func(i, j int) bool {
		if pairs[i].stream != pairs[j].stream {
			return pairs[i].stream < pairs[j].stream
		}
		return pairs[i].archiveOrd < pairs[j].archiveOrd
	})
	szOrder := make([]int, len(pairs))
	for i, p := range pairs {
		szOrder[i] = p.pageIdx
	}

	ctx, cancel := context.WithCancel(parentCtx)
	return &loadedChapter{
		summary: models.ChapterSummary{
			ID:         chapterID,
			Title:      title,
			Path:       chapterPath,
			ParentDir:  parentDir,
			SourceType: "archive",
			Extension:  ext,
			PageCount:  len(pages),
			SizeBytes:  archiveSize,
		},
		kind:           kindSevenZip,
		pages:          pages,
		releaseArchive: release,
		szHandle:       handle,
		szSolid:        isSolid,
		szOrder:        szOrder,
		inflight:       make(map[int]*inflightCall),
		ctx:            ctx,
		cancel:         cancel,
	}
}

func openRarChapters(parentCtx context.Context, cache *LRUCache, archivePath, parentDir, title, ext, selectedFolder string, archiveSize int64) ([]*loadedChapter, error) {
	files, err := rardecode.List(archivePath)
	if err != nil {
		return nil, fmt.Errorf("open rar %q: %w", filepath.Base(archivePath), err)
	}

	var matched []*rardecode.File
	for _, f := range files {
		if f.IsDir || IsJunkPath(f.Name) || !IsSupportedImage(f.Name) {
			continue
		}
		matched = append(matched, f)
	}
	if len(matched) == 0 {
		return nil, fmt.Errorf("no supported images found in %s", filepath.Base(archivePath))
	}

	return splitArchiveChapters(
		archivePath,
		parentDir,
		title,
		ext,
		selectedFolder,
		matched,
		func(f *rardecode.File) string { return f.Name },
		func(int) func() { return nil },
		func(chPath, chParentDir, chTitle string, items []*rardecode.File, _ func()) *loadedChapter {
			return newRarChapter(parentCtx, cache, archivePath, chPath, chParentDir, chTitle, ext, archiveSize, items)
		},
	)
}

func newRarChapter(parentCtx context.Context, cache *LRUCache, archivePath, chapterPath, parentDir, title, ext string, archiveSize int64, matched []*rardecode.File) *loadedChapter {
	sort.Slice(matched, func(i, j int) bool {
		return NaturalPathLess(matched[i].Name, matched[j].Name)
	})

	hasSolid := false
	for _, f := range matched {
		if f.Solid {
			hasSolid = true
			break
		}
	}

	chapterID := makeChapterID("archive", chapterPath)
	pages := make([]internalPage, len(matched))
	for i, f := range matched {
		pages[i] = internalPage{
			index:            i,
			name:             filepath.Base(strings.ReplaceAll(f.Name, "\\", "/")),
			url:              pageMediaURL(chapterID, i),
			archiveEntryName: f.Name,
			sizeBytes:        f.UnPackedSize,
			modTime:          f.ModificationTime,
			rarFile:          f,
		}
	}

	ctx, cancel := context.WithCancel(parentCtx)
	ch := &loadedChapter{
		summary: models.ChapterSummary{
			ID:         chapterID,
			Title:      title,
			Path:       chapterPath,
			ParentDir:  parentDir,
			SourceType: "archive",
			Extension:  ext,
			PageCount:  len(pages),
			SizeBytes:  archiveSize,
		},
		kind:     kindRar,
		pages:    pages,
		inflight: make(map[int]*inflightCall),
		ctx:      ctx,
		cancel:   cancel,
	}

	ch.rarManager = newRARManager(chapterID, archivePath, cache, pages, hasSolid, func(pageIdx int, data []byte) {
		if w, h, ok := DecodeImageDimensionsBytes(data); ok {
			ch.setDimensions(pageIdx, w, h)
		}
	})
	return ch
}

func (c *loadedChapter) readArchivePageBytes(ctx context.Context, cache *LRUCache, idx int) ([]byte, error) {
	pg, ok := c.pageAt(idx)
	if !ok {
		return nil, fmt.Errorf("page index %d out of range", idx)
	}

	key := pageCacheKey(c.summary.ID, idx)
	if data, found := cache.Get(key); found {
		if pg.width == 0 {
			if w, h, dimOK := DecodeImageDimensionsBytes(data); dimOK {
				c.setDimensions(idx, w, h)
			}
		}
		return data, nil
	}

	if c.kind == kindRar && c.rarManager != nil {
		return c.rarManager.ReadPage(ctx, c.ctx, idx)
	}

	// Singleflight deduplication per page index inside this chapter.
	c.inflightMu.Lock()
	if call, running := c.inflight[idx]; running {
		c.inflightMu.Unlock()
		select {
		case <-call.done:
			return call.data, call.err
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	call := &inflightCall{done: make(chan struct{})}
	c.inflight[idx] = call
	c.inflightMu.Unlock()

	data, err := c.extractPageUncached(pg)
	if err == nil {
		cache.Set(c.summary.ID, key, data)
		if w, h, dimOK := DecodeImageDimensionsBytes(data); dimOK {
			c.setDimensions(idx, w, h)
		}
	}

	call.data = data
	call.err = err
	close(call.done)

	c.inflightMu.Lock()
	delete(c.inflight, idx)
	c.inflightMu.Unlock()

	return data, err
}

func (c *loadedChapter) extractPageUncached(pg internalPage) ([]byte, error) {
	switch c.kind {
	case kindDisk:
		return os.ReadFile(pg.diskPath)
	case kindZip:
		if pg.zipFile == nil {
			return nil, fmt.Errorf("zip entry %d unavailable", pg.index)
		}
		rc, err := pg.zipFile.Open()
		if err != nil {
			return nil, fmt.Errorf("open zip entry %q: %w", pg.name, err)
		}
		defer rc.Close()
		return io.ReadAll(rc)
	case kindSevenZip:
		if pg.szFile == nil {
			return nil, fmt.Errorf("7z entry %d unavailable", pg.index)
		}
		if c.szHandle == nil {
			return nil, fmt.Errorf("7z archive closed")
		}
		c.szHandle.mu.Lock()
		defer c.szHandle.mu.Unlock()
		if c.szHandle.reader == nil {
			return nil, fmt.Errorf("7z archive closed")
		}
		rc, err := pg.szFile.Open()
		if err != nil {
			return nil, fmt.Errorf("open 7z entry %q: %w", pg.name, err)
		}
		data, readErr := io.ReadAll(rc)
		_ = rc.Close()
		return data, readErr
	default:
		return nil, fmt.Errorf("unsupported page source kind")
	}
}

func openPDFChapter(parentCtx context.Context, pdfPath, parentDir string) (*loadedChapter, error) {
	cleanPath := filepath.Clean(pdfPath)
	ext := strings.ToLower(filepath.Ext(cleanPath))
	base := filepath.Base(cleanPath)
	title := strings.TrimSuffix(base, filepath.Ext(base))
	if title == "" {
		title = base
	}
	if parentDir == "" {
		parentDir = filepath.Dir(cleanPath)
	}
	if runtime.GOOS == "android" || isWailsPickerPath(cleanPath) {
		parentDir = ""
	}

	st, err := os.Stat(cleanPath)
	if err != nil {
		return nil, fmt.Errorf("open pdf %q: %w", base, err)
	}
	fileSize := st.Size()

	meta, err := inspectPDFFile(cleanPath)
	if err != nil {
		return nil, err
	}

	f, err := os.Open(cleanPath)
	if err != nil {
		return nil, fmt.Errorf("open pdf %q: %w", base, err)
	}

	chapterID := makeChapterID("pdf", cleanPath)
	pages := make([]internalPage, meta.PageCount)
	for i := 0; i < meta.PageCount; i++ {
		var w, h int
		if i < len(meta.Dims) {
			w = meta.Dims[i].Width
			h = meta.Dims[i].Height
		}
		pages[i] = internalPage{
			index:   i,
			name:    fmt.Sprintf("Page %d", i+1),
			width:   w,
			height:  h,
			modTime: st.ModTime(),
		}
	}

	ctx, cancel := context.WithCancel(parentCtx)
	return &loadedChapter{
		summary: models.ChapterSummary{
			ID:         chapterID,
			Title:      title,
			Path:       cleanPath,
			ParentDir:  parentDir,
			SourceType: "pdf",
			Extension:  ext,
			PageCount:  len(pages),
			SizeBytes:  fileSize,
		},
		kind:     kindPDF,
		pages:    pages,
		pdfPath:  cleanPath,
		pdfFile:  f,
		inflight: make(map[int]*inflightCall),
		ctx:      ctx,
		cancel:   cancel,
	}, nil
}

func (c *loadedChapter) readPDFChunk(offset, length int64) ([]byte, error) {
	if c.kind != kindPDF {
		return nil, fmt.Errorf("chapter is not a PDF")
	}

	c.pdfMu.Lock()
	defer c.pdfMu.Unlock()
	if c.pdfFile == nil {
		return nil, fmt.Errorf("pdf file closed")
	}

	return readFileRangeAt(c.pdfFile, c.summary.SizeBytes, offset, length)
}

func readFileRangeAt(f *os.File, fileSize, offset, length int64) ([]byte, error) {
	if offset < 0 || length <= 0 {
		return nil, fmt.Errorf("invalid PDF chunk range")
	}
	if offset >= fileSize {
		return nil, io.EOF
	}
	if length > pdfMaxStreamChunkSize {
		length = pdfMaxStreamChunkSize
	}
	avail := fileSize - offset
	if length > avail {
		length = avail
	}

	buf := make([]byte, int(length))
	n, err := f.ReadAt(buf, offset)
	if err != nil && err != io.EOF {
		return nil, err
	}
	return buf[:n], nil
}

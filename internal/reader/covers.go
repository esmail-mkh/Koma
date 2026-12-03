package reader

import (
	"archive/zip"
	"bytes"
	"context"
	"errors"
	"fmt"
	"image"
	_ "image/gif"
	"image/jpeg"
	_ "image/png"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/bodgit/sevenzip"
	"github.com/nwaples/rardecode/v2"
	_ "golang.org/x/image/bmp"
	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp"
)

const (
	coverMaxSourceBytes = 24 << 20
	coverTargetWidth    = 220
	coverMaxHeight      = 330
	coverJPEGQuality    = 78
)

type coverInflightCall struct {
	done chan struct{}
	data []byte
	mime string
	ok   bool
}

// CoverURLForID returns the local HTTP endpoint URL for a cover identifier.
func CoverURLForID(coverID string) string {
	if coverID == "" {
		return ""
	}
	return "/manga-media/cover/" + coverID + ".jpg"
}

// SetCoverReadyCallback registers an optional callback fired whenever a cover thumbnail is saved.
func (e *Engine) SetCoverReadyCallback(fn func(chapterPath, coverID string)) {
	e.coverCallbackMu.Lock()
	e.coverReadyFn = fn
	e.coverCallbackMu.Unlock()
}

func (e *Engine) notifyCoverReady(chapterPath, coverID string) {
	e.coverCallbackMu.RLock()
	fn := e.coverReadyFn
	e.coverCallbackMu.RUnlock()
	if fn != nil && coverID != "" {
		fn(chapterPath, coverID)
	}
}

func (e *Engine) registerCoverTarget(coverID, targetPath string) {
	if coverID == "" || strings.TrimSpace(targetPath) == "" {
		return
	}
	e.coverTargetMu.Lock()
	e.coverTargets[coverID] = targetPath
	e.coverTargetMu.Unlock()
}

func (e *Engine) lookupCoverTarget(coverID string) string {
	e.coverTargetMu.RLock()
	p := e.coverTargets[coverID]
	e.coverTargetMu.RUnlock()
	return p
}

func (e *Engine) registerPDFTarget(pdfID, pdfPath string) {
	if pdfID == "" || strings.TrimSpace(pdfPath) == "" {
		return
	}
	e.coverTargetMu.Lock()
	e.pdfTargets[pdfID] = pdfPath
	e.coverTargetMu.Unlock()
}

func (e *Engine) lookupPDFTarget(pdfID string) string {
	e.coverTargetMu.RLock()
	p := e.pdfTargets[pdfID]
	e.coverTargetMu.RUnlock()
	return p
}

// encodeCoverThumbnail decodes supported image bytes and downscales into a compact JPEG thumbnail.
func encodeCoverThumbnail(data []byte) ([]byte, bool) {
	if len(data) == 0 || len(data) > coverMaxSourceBytes {
		return nil, false
	}

	src, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, false
	}

	bounds := src.Bounds()
	srcW := bounds.Dx()
	srcH := bounds.Dy()
	if srcW <= 0 || srcH <= 0 {
		return nil, false
	}

	dstImg := src
	if srcW > coverTargetWidth || srcH > coverMaxHeight {
		scaleW := float64(coverTargetWidth) / float64(srcW)
		scaleH := float64(coverMaxHeight) / float64(srcH)
		scale := scaleW
		if scaleH < scale {
			scale = scaleH
		}
		dstW := int(float64(srcW)*scale + 0.5)
		dstH := int(float64(srcH)*scale + 0.5)
		if dstW < 1 {
			dstW = 1
		}
		if dstH < 1 {
			dstH = 1
		}

		canvas := image.NewRGBA(image.Rect(0, 0, dstW, dstH))
		draw.BiLinear.Scale(canvas, canvas.Bounds(), src, bounds, draw.Over, nil)
		dstImg = canvas
	}

	var out bytes.Buffer
	if err := jpeg.Encode(&out, dstImg, &jpeg.Options{Quality: coverJPEGQuality}); err != nil {
		return nil, false
	}
	return out.Bytes(), true
}

func encodeOrPassCover(name string, raw []byte) ([]byte, string, bool) {
	if len(raw) == 0 || len(raw) > coverMaxSourceBytes {
		return nil, "", false
	}
	if thumb, ok := encodeCoverThumbnail(raw); ok {
		return thumb, "image/jpeg", true
	}
	if mime := DetectImageMIME(name, raw); mime == "image/avif" {
		return raw, mime, true
	}
	return nil, "", false
}

func (e *Engine) saveCoverFromBytesAsync(chapterPath string, data []byte) {
	if e.store == nil || len(data) == 0 || chapterPath == "" {
		return
	}
	id := e.store.HistoryIDForPath(chapterPath)
	if id == "" || e.store.HasCover(id) {
		return
	}

	select {
	case e.coverSem <- struct{}{}:
		go func() {
			defer func() { <-e.coverSem }()
			if e.baseCtx.Err() != nil || e.store.HasCover(id) {
				return
			}
			if thumb, ok := encodeCoverThumbnail(data); ok {
				if err := e.store.SaveCoverBytes(id, thumb); err == nil {
					e.notifyCoverReady(chapterPath, id)
				}
			}
		}()
	default:
	}
}

func (e *Engine) ensureCoverThumbnailAsync(ch *loadedChapter) {
	if e.store == nil || ch == nil || len(ch.pages) == 0 {
		return
	}
	id := e.store.HistoryIDForPath(ch.summary.Path)
	if id == "" || e.store.HasCover(id) {
		return
	}

	pg, ok := ch.pageAt(0)
	if !ok {
		return
	}

	if cached, hit := e.cache.Get(pageCacheKey(ch.summary.ID, 0)); hit {
		e.saveCoverFromBytesAsync(ch.summary.Path, cached)
		return
	}

	select {
	case e.coverSem <- struct{}{}:
		go func() {
			defer func() { <-e.coverSem }()
			if ch.ctx.Err() != nil || e.store.HasCover(id) {
				return
			}

			var raw []byte
			var name = pg.name
			switch {
			case ch.kind == kindDisk && pg.diskPath != "":
				data, err := readLimitedFile(pg.diskPath, coverMaxSourceBytes)
				if err == nil {
					raw = data
				}
			case ch.kind == kindZip:
				data, err := ch.readArchivePageBytes(ch.ctx, e.cache, 0)
				if err == nil {
					raw = data
				}
			case ch.kind == kindRar || ch.kind == kindSevenZip:
				data, entryName, err := extractFirstImageFromPath(ch.ctx, ch.summary.Path, 0)
				if err == nil {
					raw = data
					if entryName != "" {
						name = entryName
					}
				}
			}

			if thumb, mime, ok := encodeOrPassCover(name, raw); ok && mime == "image/jpeg" {
				if err := e.store.SaveCoverBytes(id, thumb); err == nil {
					e.notifyCoverReady(ch.summary.Path, id)
				}
			}
		}()
	default:
	}
}

// ResolveCoverBytes returns or extracts the cover thumbnail bytes for coverID on demand.
func (e *Engine) ResolveCoverBytes(ctx context.Context, coverID string) ([]byte, string, bool) {
	if e.store == nil || coverID == "" {
		return nil, "", false
	}

	if coverPath, err := e.store.CoverFilePath(coverID); err == nil {
		if data, readErr := os.ReadFile(coverPath); readErr == nil && len(data) > 0 {
			return data, "image/jpeg", true
		}
	}

	targetPath := e.lookupCoverTarget(coverID)
	if targetPath == "" {
		return nil, "", false
	}

	e.coverInflightMu.Lock()
	if call, ok := e.coverInflight[coverID]; ok {
		e.coverInflightMu.Unlock()
		select {
		case <-call.done:
			return call.data, call.mime, call.ok
		case <-ctx.Done():
			return nil, "", false
		}
	}
	call := &coverInflightCall{done: make(chan struct{})}
	e.coverInflight[coverID] = call
	e.coverInflightMu.Unlock()

	defer func() {
		close(call.done)
		e.coverInflightMu.Lock()
		delete(e.coverInflight, coverID)
		e.coverInflightMu.Unlock()
	}()

	select {
	case e.coverSem <- struct{}{}:
		defer func() { <-e.coverSem }()
	case <-ctx.Done():
		return nil, "", false
	}

	if coverPath, err := e.store.CoverFilePath(coverID); err == nil {
		if data, readErr := os.ReadFile(coverPath); readErr == nil && len(data) > 0 {
			call.data, call.mime, call.ok = data, "image/jpeg", true
			return call.data, call.mime, true
		}
	}

	raw, name, err := extractFirstImageFromPath(ctx, targetPath, 0)
	if err != nil {
		return nil, "", false
	}
	thumb, mime, ok := encodeOrPassCover(name, raw)
	if !ok {
		return nil, "", false
	}
	if mime == "image/jpeg" {
		if saveErr := e.store.SaveCoverBytes(coverID, thumb); saveErr == nil {
			e.notifyCoverReady(targetPath, coverID)
		}
	}
	call.data, call.mime, call.ok = thumb, mime, true
	return thumb, mime, true
}

// SaveChapterCoverFromBytes encodes and stores a cover thumbnail for chapterPath if none exists yet.
func (e *Engine) SaveChapterCoverFromBytes(chapterPath string, data []byte) error {
	if e.store == nil || chapterPath == "" || len(data) == 0 {
		return nil
	}
	if len(data) > coverMaxSourceBytes {
		return errors.New("cover image too large")
	}
	id := e.store.HistoryIDForPath(chapterPath)
	if id == "" || e.store.HasCover(id) {
		return nil
	}
	thumb, ok := encodeCoverThumbnail(data)
	if !ok {
		return errors.New("unsupported cover image data")
	}
	if err := e.store.SaveCoverBytes(id, thumb); err != nil {
		return err
	}
	e.notifyCoverReady(chapterPath, id)
	return nil
}

func readLimitedFile(path string, maxBytes int64) ([]byte, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return readLimitedReader(f, maxBytes)
}

func readLimitedReader(r io.Reader, maxBytes int64) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(r, maxBytes+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > maxBytes {
		return nil, errors.New("image exceeds max cover source size")
	}
	if len(data) == 0 {
		return nil, errors.New("empty image data")
	}
	return data, nil
}

func extractFirstImageFromPath(ctx context.Context, targetPath string, depth int) ([]byte, string, error) {
	if ctx.Err() != nil {
		return nil, "", ctx.Err()
	}
	if depth > 4 {
		return nil, "", errors.New("max cover recursion depth reached")
	}

	if isZipChapterPath(targetPath) {
		archivePath, folder, err := parseZipChapterPath(targetPath)
		if err != nil {
			return nil, "", err
		}
		return extractFirstImageFromArchive(ctx, filepath.Clean(archivePath), folder)
	}

	cleanPath := filepath.Clean(targetPath)
	info, err := os.Stat(cleanPath)
	if err != nil {
		return nil, "", err
	}

	if !info.IsDir() {
		if IsSupportedImage(cleanPath) {
			data, readErr := readLimitedFile(cleanPath, coverMaxSourceBytes)
			return data, filepath.Base(cleanPath), readErr
		}
		if IsSupportedArchive(cleanPath) {
			return extractFirstImageFromArchive(ctx, cleanPath, "")
		}
		return nil, "", fmt.Errorf("unsupported cover target: %s", filepath.Base(cleanPath))
	}

	entries, err := os.ReadDir(cleanPath)
	if err != nil {
		return nil, "", err
	}

	var directImages []string
	var childItems []string
	for _, entry := range entries {
		name := entry.Name()
		if IsJunkPath(name) {
			continue
		}
		fullPath := filepath.Join(cleanPath, name)
		isDir, isRegular := resolveEntryKind(entry, fullPath)
		if !isDir && isRegular && IsSupportedImage(name) {
			directImages = append(directImages, fullPath)
		} else if isDir || (isRegular && IsSupportedArchive(name)) {
			childItems = append(childItems, fullPath)
		}
	}

	if len(directImages) > 0 {
		sort.Slice(directImages, func(i, j int) bool {
			return NaturalPathLess(directImages[i], directImages[j])
		})
		for _, imgPath := range directImages {
			data, readErr := readLimitedFile(imgPath, coverMaxSourceBytes)
			if readErr == nil {
				return data, filepath.Base(imgPath), nil
			}
		}
	}

	sort.Slice(childItems, func(i, j int) bool {
		return NaturalPathLess(childItems[i], childItems[j])
	})
	for _, child := range childItems {
		if ctx.Err() != nil {
			return nil, "", ctx.Err()
		}
		data, name, subErr := extractFirstImageFromPath(ctx, child, depth+1)
		if subErr == nil && len(data) > 0 {
			return data, name, nil
		}
	}

	return nil, "", errors.New("no cover image found")
}

func selectFirstArchiveEntry[T any](items []T, selectedFolder string, nameOf func(T) string) (T, bool) {
	var zero T
	if len(items) == 0 {
		return zero, false
	}

	pool := items
	if selectedFolder != "" {
		groups, _ := groupArchiveChapterEntries(items, nameOf)
		if group := groups[selectedFolder]; len(group) > 0 {
			pool = group
		} else {
			return zero, false
		}
	}

	sort.Slice(pool, func(i, j int) bool {
		return NaturalPathLess(nameOf(pool[i]), nameOf(pool[j]))
	})
	return pool[0], true
}

func extractFirstImageFromArchive(ctx context.Context, archivePath, selectedFolder string) ([]byte, string, error) {
	if ctx.Err() != nil {
		return nil, "", ctx.Err()
	}
	ext := strings.ToLower(filepath.Ext(archivePath))
	kind, err := detectArchiveFormat(archivePath, ext)
	if err != nil {
		return nil, "", err
	}

	switch kind {
	case kindZip:
		zr, openErr := zip.OpenReader(archivePath)
		if openErr != nil {
			return nil, "", openErr
		}
		defer zr.Close()

		var images []*zip.File
		for _, f := range zr.File {
			name := strings.ReplaceAll(f.Name, "\\", "/")
			if f.Mode().IsRegular() && !strings.HasPrefix(name, "/") && !IsJunkPath(name) && IsSupportedImage(name) {
				images = append(images, f)
			}
		}
		first, ok := selectFirstArchiveEntry(images, selectedFolder, func(f *zip.File) string { return f.Name })
		if !ok {
			return nil, "", errors.New("no image in zip")
		}
		rc, rcErr := first.Open()
		if rcErr != nil {
			return nil, "", rcErr
		}
		data, readErr := readLimitedReader(rc, coverMaxSourceBytes)
		_ = rc.Close()
		return data, filepath.Base(strings.ReplaceAll(first.Name, "\\", "/")), readErr

	case kindSevenZip:
		szr, openErr := sevenzip.OpenReader(archivePath)
		if openErr != nil {
			return nil, "", openErr
		}
		defer szr.Close()

		var images []*sevenzip.File
		for _, f := range szr.File {
			if !f.FileInfo().IsDir() && !IsJunkPath(f.Name) && IsSupportedImage(f.Name) {
				images = append(images, f)
			}
		}
		first, ok := selectFirstArchiveEntry(images, selectedFolder, func(f *sevenzip.File) string { return f.Name })
		if !ok {
			return nil, "", errors.New("no image in 7z")
		}
		rc, rcErr := first.Open()
		if rcErr != nil {
			return nil, "", rcErr
		}
		data, readErr := readLimitedReader(rc, coverMaxSourceBytes)
		_ = rc.Close()
		return data, filepath.Base(strings.ReplaceAll(first.Name, "\\", "/")), readErr

	case kindRar:
		files, listErr := rardecode.List(archivePath)
		if listErr != nil {
			return nil, "", listErr
		}
		var images []*rardecode.File
		for _, f := range files {
			if !f.IsDir && !IsJunkPath(f.Name) && IsSupportedImage(f.Name) {
				images = append(images, f)
			}
		}
		first, ok := selectFirstArchiveEntry(images, selectedFolder, func(f *rardecode.File) string { return f.Name })
		if !ok {
			return nil, "", errors.New("no image in rar")
		}
		if !first.Solid {
			if rc, rcErr := first.Open(); rcErr == nil {
				data, readErr := readLimitedReader(rc, coverMaxSourceBytes)
				_ = rc.Close()
				if readErr == nil {
					return data, filepath.Base(strings.ReplaceAll(first.Name, "\\", "/")), nil
				}
			}
		}
		rr, openErr := rardecode.OpenReader(archivePath)
		if openErr != nil {
			return nil, "", openErr
		}
		defer rr.Close()
		for {
			if ctx.Err() != nil {
				return nil, "", ctx.Err()
			}
			hdr, nextErr := rr.Next()
			if nextErr != nil {
				return nil, "", nextErr
			}
			if !hdr.IsDir && hdr.Name == first.Name {
				data, readErr := readLimitedReader(rr, coverMaxSourceBytes)
				return data, filepath.Base(strings.ReplaceAll(first.Name, "\\", "/")), readErr
			}
		}
	}

	return nil, "", errors.New("unsupported archive format")
}

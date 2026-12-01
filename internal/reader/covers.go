package reader

import (
	"bytes"
	"errors"
	"image"
	_ "image/gif"
	"image/jpeg"
	_ "image/png"
	"io"
	"os"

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
				_ = e.store.SaveCoverBytes(id, thumb)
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

	// Solid archives trigger cover creation via MediaHandler once page 0 is decoded/served.
	if (ch.kind == kindRar || ch.kind == kindSevenZip) {
		if cached, hit := e.cache.Get(pageCacheKey(ch.summary.ID, 0)); hit {
			e.saveCoverFromBytesAsync(ch.summary.Path, cached)
		}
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
			if ch.kind == kindDisk && pg.diskPath != "" {
				f, err := os.Open(pg.diskPath)
				if err != nil {
					return
				}
				data, err := io.ReadAll(io.LimitReader(f, coverMaxSourceBytes+1))
				_ = f.Close()
				if err != nil || len(data) > coverMaxSourceBytes {
					return
				}
				raw = data
			} else if ch.kind == kindZip {
				data, err := ch.readArchivePageBytes(ch.ctx, e.cache, 0)
				if err != nil {
					return
				}
				raw = data
			}

			if thumb, encoded := encodeCoverThumbnail(raw); encoded {
				_ = e.store.SaveCoverBytes(id, thumb)
			}
		}()
	default:
	}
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
	return e.store.SaveCoverBytes(id, thumb)
}

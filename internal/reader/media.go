package reader

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
)

// MediaHandler returns an http.Handler serving chapter images at /manga-media/{chapterId}/{pageIndex}.
func (e *Engine) MediaHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}

		if !strings.HasPrefix(r.URL.Path, "/manga-media/") {
			http.NotFound(w, r)
			return
		}

		rel := strings.TrimPrefix(r.URL.Path, "/manga-media/")
		parts := strings.Split(rel, "/")
		if len(parts) == 4 && parts[1] == "pdf-chunk" && parts[0] != "" {
			e.servePDFChunk(w, r, parts[0], parts[2], parts[3])
			return
		}
		if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
			http.NotFound(w, r)
			return
		}

		if parts[0] == "cover" {
			e.serveCoverThumbnail(w, r, parts[1])
			return
		}

		chapterID := parts[0]
		if parts[1] == "pdf" {
			e.serveFullPDF(w, r, chapterID)
			return
		}

		pageIndex, err := strconv.Atoi(parts[1])
		if err != nil || pageIndex < 0 {
			http.NotFound(w, r)
			return
		}

		ch := e.getChapter(chapterID)
		if ch == nil || ch.kind == kindPDF {
			http.NotFound(w, r)
			return
		}

		pg, ok := ch.pageAt(pageIndex)
		if !ok {
			http.NotFound(w, r)
			return
		}

		etag := fmt.Sprintf(`"%s-%d-%d-%d"`, chapterID, pageIndex, pg.sizeBytes, pg.modTime.UnixNano())
		w.Header().Set("Cache-Control", "public, max-age=3600")
		w.Header().Set("ETag", etag)

		if ch.kind == kindDisk && pg.diskPath != "" {
			e.serveDiskImage(w, r, ch, pg)
			return
		}

		data, err := ch.readArchivePageBytes(r.Context(), e.cache, pageIndex)
		if err != nil {
			if r.Context().Err() != nil {
				return
			}
			http.Error(w, "failed to load image", http.StatusInternalServerError)
			return
		}

		if pageIndex == 0 {
			e.saveCoverFromBytesAsync(ch.summary.Path, data)
		}

		w.Header().Set("Content-Type", DetectImageMIME(pg.name, data))
		http.ServeContent(w, r, pg.name, pg.modTime, bytes.NewReader(data))
	})
}

func (e *Engine) serveCoverThumbnail(w http.ResponseWriter, r *http.Request, rawName string) {
	if e.store == nil {
		http.NotFound(w, r)
		return
	}
	id := strings.TrimSuffix(rawName, ".jpg")
	coverPath, err := e.store.CoverFilePath(id)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	if f, openErr := os.Open(coverPath); openErr == nil {
		defer f.Close()
		if stat, statErr := f.Stat(); statErr == nil && !stat.IsDir() {
			w.Header().Set("Cache-Control", "public, max-age=86400")
			w.Header().Set("Content-Type", "image/jpeg")
			http.ServeContent(w, r, id+".jpg", stat.ModTime(), f)
			return
		}
	}

	data, mime, ok := e.ResolveCoverBytes(r.Context(), id)
	if !ok || len(data) == 0 {
		http.NotFound(w, r)
		return
	}

	w.Header().Set("Cache-Control", "public, max-age=86400")
	w.Header().Set("Content-Type", mime)
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	if r.Method == http.MethodHead {
		w.WriteHeader(http.StatusOK)
		return
	}
	_, _ = w.Write(data)
}

func (e *Engine) serveDiskImage(w http.ResponseWriter, r *http.Request, ch *loadedChapter, pg internalPage) {
	f, err := os.Open(pg.diskPath)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()

	stat, err := f.Stat()
	if err != nil || stat.IsDir() {
		http.NotFound(w, r)
		return
	}

	var sniff [512]byte
	n, _ := io.ReadFull(f, sniff[:])
	if _, seekErr := f.Seek(0, io.SeekStart); seekErr != nil {
		http.Error(w, "failed to read image", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", DetectImageMIME(pg.name, sniff[:n]))
	http.ServeContent(w, r, pg.name, stat.ModTime(), f)
}

func (e *Engine) servePDFChunk(w http.ResponseWriter, r *http.Request, chapterID, rawOffset, rawLength string) {
	offset, errOff := strconv.ParseInt(rawOffset, 10, 64)
	length, errLen := strconv.ParseInt(rawLength, 10, 64)
	if errOff != nil || errLen != nil || offset < 0 || length <= 0 {
		http.Error(w, "invalid PDF byte range", http.StatusBadRequest)
		return
	}

	var data []byte
	var err error
	if strings.HasPrefix(chapterID, "libpdf-") {
		pdfID := strings.TrimPrefix(chapterID, "libpdf-")
		pdfPath := e.lookupPDFTarget(pdfID)
		if pdfPath == "" {
			http.NotFound(w, r)
			return
		}
		f, openErr := os.Open(pdfPath)
		if openErr != nil {
			http.NotFound(w, r)
			return
		}
		defer f.Close()
		st, statErr := f.Stat()
		if statErr != nil || st.IsDir() {
			http.NotFound(w, r)
			return
		}
		if offset >= st.Size() {
			http.Error(w, "range not satisfiable", http.StatusRequestedRangeNotSatisfiable)
			return
		}
		data, err = readFileRangeAt(f, st.Size(), offset, length)
	} else {
		ch := e.getChapter(chapterID)
		if ch == nil || ch.kind != kindPDF {
			http.NotFound(w, r)
			return
		}
		if offset >= ch.summary.SizeBytes {
			http.Error(w, "range not satisfiable", http.StatusRequestedRangeNotSatisfiable)
			return
		}
		data, err = ch.readPDFChunk(offset, length)
	}

	if err != nil {
		http.Error(w, "failed to read PDF chunk", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Cache-Control", "public, max-age=3600")
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	if r.Method == http.MethodHead {
		w.WriteHeader(http.StatusOK)
		return
	}
	_, _ = w.Write(data)
}

func (e *Engine) serveFullPDF(w http.ResponseWriter, r *http.Request, chapterID string) {
	ch := e.getChapter(chapterID)
	if ch == nil || ch.kind != kindPDF || ch.pdfPath == "" {
		http.NotFound(w, r)
		return
	}

	f, err := os.Open(ch.pdfPath)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()

	stat, err := f.Stat()
	if err != nil || stat.IsDir() {
		http.NotFound(w, r)
		return
	}

	w.Header().Set("Cache-Control", "public, max-age=3600")
	w.Header().Set("Content-Type", "application/pdf")
	http.ServeContent(w, r, ch.summary.Title+".pdf", stat.ModTime(), f)
}

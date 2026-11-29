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
		if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
			http.NotFound(w, r)
			return
		}

		chapterID := parts[0]
		pageIndex, err := strconv.Atoi(parts[1])
		if err != nil || pageIndex < 0 {
			http.NotFound(w, r)
			return
		}

		ch := e.getChapter(chapterID)
		if ch == nil {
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

		w.Header().Set("Content-Type", DetectImageMIME(pg.name, data))
		http.ServeContent(w, r, pg.name, pg.modTime, bytes.NewReader(data))
	})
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

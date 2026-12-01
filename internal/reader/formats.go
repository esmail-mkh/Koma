package reader

import (
	"bytes"
	"net/http"
	"path/filepath"
	"strings"
)

var supportedImageExts = map[string]string{
	".png":  "image/png",
	".jpg":  "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	".gif":  "image/gif",
	".bmp":  "image/bmp",
	".avif": "image/avif",
}

var supportedArchiveExts = map[string]struct{}{
	".zip": {},
	".cbz": {},
	".rar": {},
	".cbr": {},
	".7z":  {},
	".cb7": {},
}

var supportedPDFExts = map[string]struct{}{
	".pdf": {},
}

// IsSupportedImage reports whether the filename has a supported image extension.
func IsSupportedImage(name string) bool {
	ext := strings.ToLower(filepath.Ext(name))
	_, ok := supportedImageExts[ext]
	return ok
}

// IsSupportedArchive reports whether the filename has a supported archive extension.
func IsSupportedArchive(name string) bool {
	ext := strings.ToLower(filepath.Ext(name))
	_, ok := supportedArchiveExts[ext]
	return ok
}

// IsSupportedPDF reports whether the filename has a supported PDF extension.
func IsSupportedPDF(name string) bool {
	ext := strings.ToLower(filepath.Ext(name))
	_, ok := supportedPDFExts[ext]
	return ok
}

// IsJunkPath filters OS metadata files and macOS resource fork directories.
func IsJunkPath(relPath string) bool {
	normalized := strings.ReplaceAll(strings.TrimSpace(relPath), "\\", "/")
	normalized = strings.Trim(normalized, "/")
	if normalized == "" {
		return true
	}

	parts := strings.Split(normalized, "/")
	for _, part := range parts {
		if part == "" || part == "." || part == ".." {
			return true
		}
		if strings.EqualFold(part, "__MACOSX") {
			return true
		}
	}

	base := parts[len(parts)-1]
	if strings.HasPrefix(base, "._") {
		return true
	}

	switch strings.ToLower(base) {
	case ".ds_store", "thumbs.db", "desktop.ini":
		return true
	}
	return false
}

// DetectImageMIME determines an accurate image Content-Type using magic bytes and extension fallback.
func DetectImageMIME(name string, header []byte) string {
	if isAVIFHeader(header) {
		return "image/avif"
	}

	if len(header) > 0 {
		sample := header
		if len(sample) > 512 {
			sample = sample[:512]
		}
		sniffed := http.DetectContentType(sample)
		if strings.HasPrefix(sniffed, "image/") {
			return sniffed
		}
	}

	ext := strings.ToLower(filepath.Ext(name))
	if mime, ok := supportedImageExts[ext]; ok {
		return mime
	}
	if len(header) > 0 {
		return http.DetectContentType(header)
	}
	return "application/octet-stream"
}

func isAVIFHeader(header []byte) bool {
	if len(header) < 12 {
		return false
	}
	if !bytes.Equal(header[4:8], []byte("ftyp")) {
		return false
	}
	brand := header[8:12]
	if bytes.Equal(brand, []byte("avif")) || bytes.Equal(brand, []byte("avis")) {
		return true
	}
	// Check compatible brands if present in ftyp box.
	limit := len(header)
	if limit > 64 {
		limit = 64
	}
	for i := 16; i+4 <= limit; i += 4 {
		comp := header[i : i+4]
		if bytes.Equal(comp, []byte("avif")) || bytes.Equal(comp, []byte("avis")) {
			return true
		}
	}
	return false
}

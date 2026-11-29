package reader

import (
	"bytes"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"os"

	_ "golang.org/x/image/bmp"
	_ "golang.org/x/image/webp"
)

// DecodeImageDimensions decodes only image header metadata (width and height) without decoding pixels.
func DecodeImageDimensions(r io.Reader) (width, height int, ok bool) {
	cfg, _, err := image.DecodeConfig(r)
	if err != nil || cfg.Width <= 0 || cfg.Height <= 0 {
		return 0, 0, false
	}
	return cfg.Width, cfg.Height, true
}

// DecodeImageDimensionsBytes decodes image dimensions from an in-memory byte slice.
func DecodeImageDimensionsBytes(data []byte) (width, height int, ok bool) {
	if len(data) == 0 {
		return 0, 0, false
	}
	return DecodeImageDimensions(bytes.NewReader(data))
}

// DecodeImageDimensionsFile opens a file on disk and reads only enough bytes to decode dimensions.
func DecodeImageDimensionsFile(path string) (width, height int, ok bool) {
	f, err := os.Open(path)
	if err != nil {
		return 0, 0, false
	}
	defer f.Close()
	return DecodeImageDimensions(f)
}

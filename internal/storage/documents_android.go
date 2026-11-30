//go:build android

package storage

import (
	"os"
	"strings"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// ResolveDocumentsDir resolves Android's private internal files directory via
// Wails Mobile.StoragePath() (Context.getFilesDir()), falling back to
// os.UserConfigDir() and os.TempDir() when running outside the Android runtime.
func ResolveDocumentsDir() (string, error) {
	if dir := strings.TrimSpace(application.Mobile.StoragePath()); dir != "" {
		return dir, nil
	}
	if dir, err := os.UserConfigDir(); err == nil && strings.TrimSpace(dir) != "" {
		return dir, nil
	}
	return os.TempDir(), nil
}

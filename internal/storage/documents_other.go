//go:build !windows && !android

package storage

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

// ResolveDocumentsDir locates the per-platform base directory for application data.
// On Linux, $XDG_CONFIG_HOME is preferred when set, falling back to ~/Documents,
// os.UserConfigDir(), and os.TempDir(). On macOS, ~/Documents is used when present,
// falling back to ~/Library/Application Support, os.UserConfigDir(), and os.TempDir().
func ResolveDocumentsDir() (string, error) {
	if runtime.GOOS == "darwin" {
		return resolveDarwinBaseDir()
	}
	return resolveUnixBaseDir()
}

func resolveUnixBaseDir() (string, error) {
	if xdg := strings.TrimSpace(os.Getenv("XDG_CONFIG_HOME")); xdg != "" && filepath.IsAbs(xdg) {
		return xdg, nil
	}
	if home, err := os.UserHomeDir(); err == nil && strings.TrimSpace(home) != "" {
		return filepath.Join(home, "Documents"), nil
	}
	if cfg, err := os.UserConfigDir(); err == nil && strings.TrimSpace(cfg) != "" {
		return cfg, nil
	}
	return os.TempDir(), nil
}

func resolveDarwinBaseDir() (string, error) {
	if home, err := os.UserHomeDir(); err == nil && strings.TrimSpace(home) != "" {
		docs := filepath.Join(home, "Documents")
		if info, statErr := os.Stat(docs); statErr == nil && info.IsDir() {
			return docs, nil
		}
		appSupport := filepath.Join(home, "Library", "Application Support")
		if info, statErr := os.Stat(appSupport); statErr == nil && info.IsDir() {
			return appSupport, nil
		}
		return docs, nil
	}
	if cfg, err := os.UserConfigDir(); err == nil && strings.TrimSpace(cfg) != "" {
		return cfg, nil
	}
	return os.TempDir(), nil
}

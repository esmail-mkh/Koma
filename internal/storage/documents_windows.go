//go:build windows

package storage

import (
	"os"
	"path/filepath"
	"strings"

	"golang.org/x/sys/windows"
)

// ResolveDocumentsDir locates the Windows Documents folder via SHGetKnownFolderPath,
// falling back to %USERPROFILE%\Documents if the shell lookup fails.
func ResolveDocumentsDir() (string, error) {
	if dir, err := windows.KnownFolderPath(windows.FOLDERID_Documents, windows.KF_FLAG_CREATE); err == nil {
		if trimmed := strings.TrimSpace(dir); trimmed != "" {
			return trimmed, nil
		}
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, "Documents"), nil
}

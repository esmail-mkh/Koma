//go:build !windows

package storage

import (
	"os"
	"path/filepath"
)

// ResolveDocumentsDir locates the user's Documents directory.
func ResolveDocumentsDir() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, "Documents"), nil
}

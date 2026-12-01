package reader

import (
	"os"
	"path/filepath"
	"strings"
)

// SetManagedTempRoots configures directories containing disposable staged
// chapter files (e.g. Android wails-picker and koma-library cache folders) that
// the engine automatically deletes once no open chapter references them.
func (e *Engine) SetManagedTempRoots(roots []string) {
	cleaned := make([]string, 0, len(roots))
	seen := make(map[string]struct{}, len(roots))
	for _, r := range roots {
		trimmed := strings.TrimSpace(r)
		if trimmed == "" {
			continue
		}
		abs := filepath.Clean(trimmed)
		if resolved, err := filepath.Abs(abs); err == nil {
			abs = resolved
		}
		key := normalizeKey(abs)
		if key == "" {
			continue
		}
		if _, exists := seen[key]; exists {
			continue
		}
		seen[key] = struct{}{}
		cleaned = append(cleaned, abs)
	}

	e.tempMu.Lock()
	e.managedTempRoots = cleaned
	e.tempMu.Unlock()
}

func (e *Engine) managedTempRootsSnapshot() []string {
	e.tempMu.RLock()
	defer e.tempMu.RUnlock()
	if len(e.managedTempRoots) == 0 {
		return nil
	}
	out := make([]string, len(e.managedTempRoots))
	copy(out, e.managedTempRoots)
	return out
}

func chapterFilesystemPaths(ch *loadedChapter) []string {
	if ch == nil {
		return nil
	}
	seen := make(map[string]struct{})
	var paths []string
	add := func(raw string) {
		trimmed := strings.TrimSpace(raw)
		if trimmed == "" {
			return
		}
		if isZipChapterPath(trimmed) {
			if arch, _, err := parseZipChapterPath(trimmed); err == nil {
				trimmed = arch
			} else {
				return
			}
		}
		if strings.Contains(trimmed, "://") {
			return
		}
		clean := filepath.Clean(trimmed)
		if abs, err := filepath.Abs(clean); err == nil {
			clean = abs
		}
		key := normalizeKey(clean)
		if _, exists := seen[key]; exists {
			return
		}
		seen[key] = struct{}{}
		paths = append(paths, clean)
	}

	add(ch.summary.Path)
	add(ch.pdfPath)
	if ch.rarManager != nil {
		add(ch.rarManager.archivePath)
	}
	if ch.kind == kindDisk {
		ch.mu.RLock()
		for _, pg := range ch.pages {
			add(pg.diskPath)
		}
		ch.mu.RUnlock()
	}
	return paths
}

// HasOpenPath reports whether any currently open chapter references targetPath.
func (e *Engine) HasOpenPath(targetPath string) bool {
	cleanTarget := filepath.Clean(strings.TrimSpace(targetPath))
	if cleanTarget == "" {
		return false
	}
	if abs, err := filepath.Abs(cleanTarget); err == nil {
		cleanTarget = abs
	}
	e.mu.RLock()
	defer e.mu.RUnlock()
	for _, ch := range e.chapters {
		if chapterReferencesPath(ch, cleanTarget) {
			return true
		}
	}
	return false
}

func isStrictlyWithinRoot(path, root string) bool {
	rel, err := filepath.Rel(root, path)
	if err != nil {
		return false
	}
	if rel == "." || rel == "" {
		return false
	}
	return rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

func isSameOrWithin(candidate, target string) bool {
	if normalizeKey(candidate) == normalizeKey(target) {
		return true
	}
	return isStrictlyWithinRoot(candidate, target)
}

func matchingManagedRoot(path string, roots []string) (string, bool) {
	for _, root := range roots {
		if isStrictlyWithinRoot(path, root) {
			return root, true
		}
	}
	return "", false
}

func chapterReferencesPath(ch *loadedChapter, cleanTarget string) bool {
	for _, p := range chapterFilesystemPaths(ch) {
		if isSameOrWithin(p, cleanTarget) {
			return true
		}
	}
	return false
}

func (e *Engine) cleanupTempTargetsIfUnused(targets []string) {
	if len(targets) == 0 {
		return
	}
	roots := e.managedTempRootsSnapshot()
	if len(roots) == 0 {
		return
	}

	e.mu.RLock()
	remaining := make([]*loadedChapter, 0, len(e.chapters))
	for _, ch := range e.chapters {
		remaining = append(remaining, ch)
	}
	e.mu.RUnlock()

	for _, target := range targets {
		matchedRoot, ok := matchingManagedRoot(target, roots)
		if !ok {
			continue
		}

		inUse := false
		for _, rem := range remaining {
			if chapterReferencesPath(rem, target) {
				inUse = true
				break
			}
		}
		if inUse {
			continue
		}

		_ = os.RemoveAll(target)

		// Prune now-empty session subdirs (e.g. wails-picker/<uuid>) without removing the root itself.
		parent := filepath.Dir(target)
		for isStrictlyWithinRoot(parent, matchedRoot) {
			entries, err := os.ReadDir(parent)
			if err != nil || len(entries) > 0 {
				break
			}
			if removeErr := os.Remove(parent); removeErr != nil {
				break
			}
			parent = filepath.Dir(parent)
		}
	}
}

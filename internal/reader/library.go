package reader

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"time"

	"manga-reader/internal/models"
	"manga-reader/internal/storage"
)

const maxLibraryInspectDepth = 3

// ScanLibrary inspects configured library root directories (or a specific sub-folder within them)
// and returns naturally-sorted comic, PDF, chapter-folder, and series entries with first-page cover metadata.
func (e *Engine) ScanLibrary(roots []string, dirPath string) (*models.LibraryScanResult, error) {
	cleanRoots := make([]string, 0, len(roots))
	seen := make(map[string]struct{}, len(roots))
	for _, r := range roots {
		trimmed := strings.TrimSpace(r)
		if trimmed == "" {
			continue
		}
		clean := filepath.Clean(trimmed)
		key := normalizeKey(clean)
		if _, dup := seen[key]; dup {
			continue
		}
		seen[key] = struct{}{}
		cleanRoots = append(cleanRoots, clean)
	}

	res := &models.LibraryScanResult{
		Roots:   cleanRoots,
		Current: "",
		Entries: []models.LibraryEntry{},
		Errors:  []string{},
	}

	if len(cleanRoots) == 0 {
		return res, nil
	}

	trimmedDir := strings.TrimSpace(dirPath)
	if trimmedDir != "" {
		cleanTarget := filepath.Clean(trimmedDir)
		ownerRoot := findOwningRoot(cleanTarget, cleanRoots)
		if ownerRoot == "" {
			return res, fmt.Errorf("folder %q is outside configured library roots", cleanTarget)
		}
		res.Current = cleanTarget
		entries, err := e.scanLibraryDirectory(cleanTarget, ownerRoot)
		if err != nil {
			res.Errors = append(res.Errors, err.Error())
		} else {
			res.Entries = entries
		}
		return res, nil
	}

	var combined []models.LibraryEntry
	entrySeen := make(map[string]struct{})
	for _, root := range cleanRoots {
		entries, err := e.scanLibraryDirectory(root, root)
		if err != nil {
			res.Errors = append(res.Errors, fmt.Sprintf("%s: %v", filepath.Base(root), err))
			continue
		}
		for _, item := range entries {
			k := normalizeKey(item.Path)
			if _, dup := entrySeen[k]; dup {
				continue
			}
			entrySeen[k] = struct{}{}
			combined = append(combined, item)
		}
	}

	sortLibraryEntries(combined)
	res.Entries = combined
	return res, nil
}

func findOwningRoot(targetPath string, roots []string) string {
	normTarget := normalizeKey(targetPath)
	sep := string(filepath.Separator)
	if runtime.GOOS == "windows" {
		sep = `\`
	}
	for _, root := range roots {
		normRoot := normalizeKey(root)
		if normTarget == normRoot {
			return root
		}
		prefix := normRoot
		if !strings.HasSuffix(prefix, sep) {
			prefix += sep
		}
		if strings.HasPrefix(normTarget, prefix) {
			return root
		}
	}
	return ""
}

func (e *Engine) scanLibraryDirectory(dirPath, rootPath string) ([]models.LibraryEntry, error) {
	dirEntries, err := os.ReadDir(dirPath)
	if err != nil {
		return nil, err
	}

	items := make([]models.LibraryEntry, 0, len(dirEntries))
	for _, entry := range dirEntries {
		name := entry.Name()
		if IsJunkPath(name) {
			continue
		}
		fullPath := filepath.Join(dirPath, name)
		isDir, isRegular := resolveEntryKind(entry, fullPath)
		info, statErr := entry.Info()
		if isDir || (entry.Type()&os.ModeSymlink != 0) {
			if fullInfo, err := os.Stat(fullPath); err == nil {
				info = fullInfo
				statErr = nil
			}
		}

		var modAt string
		var sizeBytes int64
		if statErr == nil && info != nil {
			modAt = info.ModTime().UTC().Format(time.RFC3339)
			if !isDir {
				sizeBytes = info.Size()
			}
		}

		if isDir {
			subCount, hasSubItems, directImages := classifyLibraryDir(fullPath)
			if hasSubItems {
				libItem := models.LibraryEntry{
					ID:         e.pathID(fullPath),
					Title:      name,
					Path:       fullPath,
					RootPath:   rootPath,
					Kind:       "series",
					ItemCount:  subCount,
					ModifiedAt: modAt,
				}
				e.attachSeriesCover(&libItem, fullPath)
				e.hydrateLibraryHistory(&libItem)
				items = append(items, libItem)
			} else if directImages > 0 {
				libItem := models.LibraryEntry{
					ID:         e.pathID(fullPath),
					Title:      name,
					Path:       fullPath,
					RootPath:   rootPath,
					Kind:       "folder",
					TotalPages: directImages,
					ModifiedAt: modAt,
				}
				coverID := libItem.ID
				e.registerCoverTarget(coverID, fullPath)
				libItem.CoverURL = CoverURLForID(coverID)
				e.hydrateLibraryHistory(&libItem)
				items = append(items, libItem)
			}
			continue
		}

		if !isRegular {
			continue
		}

		if IsSupportedArchive(name) {
			ext := strings.ToLower(filepath.Ext(name))
			title := stripFilenameExtension(name)
			libItem := models.LibraryEntry{
				ID:         e.pathID(fullPath),
				Title:      title,
				Path:       fullPath,
				RootPath:   rootPath,
				Kind:       "archive",
				Extension:  ext,
				SizeBytes:  sizeBytes,
				ModifiedAt: modAt,
			}
			e.registerCoverTarget(libItem.ID, fullPath)
			libItem.CoverURL = CoverURLForID(libItem.ID)
			e.hydrateLibraryHistory(&libItem)
			items = append(items, libItem)
		} else if IsSupportedPDF(name) {
			title := stripFilenameExtension(name)
			libItem := models.LibraryEntry{
				ID:         e.pathID(fullPath),
				Title:      title,
				Path:       fullPath,
				RootPath:   rootPath,
				Kind:       "pdf",
				Extension:  ".pdf",
				SizeBytes:  sizeBytes,
				ModifiedAt: modAt,
			}
			if e.store != nil && e.store.HasCover(libItem.ID) {
				libItem.CoverURL = CoverURLForID(libItem.ID)
			} else {
				e.registerPDFTarget(libItem.ID, fullPath)
				libItem.NeedsPdfCover = true
				libItem.PdfID = libItem.ID
				libItem.CoverTarget = fullPath
			}
			e.hydrateLibraryHistory(&libItem)
			items = append(items, libItem)
		}
	}

	sortLibraryEntries(items)
	return items, nil
}

func (e *Engine) pathID(p string) string {
	if e.store != nil {
		if id := e.store.HistoryIDForPath(p); id != "" {
			return id
		}
	}
	return makeChapterID("lib", p)
}

func (e *Engine) attachSeriesCover(item *models.LibraryEntry, seriesDir string) {
	coverPath, isPDF, pdfSize := resolveFirstLibraryCoverSource(seriesDir, 0)
	if coverPath == "" {
		return
	}
	coverID := e.pathID(coverPath)
	if coverID == "" {
		return
	}
	if isPDF {
		if e.store != nil && e.store.HasCover(coverID) {
			item.CoverURL = CoverURLForID(coverID)
		} else {
			e.registerPDFTarget(coverID, coverPath)
			item.NeedsPdfCover = true
			item.PdfID = coverID
			item.CoverTarget = coverPath
			item.SizeBytes = pdfSize
		}
		return
	}
	e.registerCoverTarget(coverID, coverPath)
	item.CoverURL = CoverURLForID(coverID)
}

func (e *Engine) hydrateLibraryHistory(item *models.LibraryEntry) {
	if e.store == nil {
		return
	}
	hist, ok := e.store.LookupEntry(item.Path)
	if !ok {
		return
	}
	item.LastPage = hist.LastPage
	if hist.TotalPages > 0 {
		item.TotalPages = hist.TotalPages
	}
	item.Bookmarked = hist.Bookmarked
	status := storage.EffectiveReadingStatus(hist)
	item.ReadingStatus = status
	item.Completed = status == "completed"
}

func stripFilenameExtension(name string) string {
	title := strings.TrimSuffix(name, filepath.Ext(name))
	if title == "" {
		return name
	}
	return title
}

func classifyLibraryDir(dirPath string) (subItemCount int, hasSubItems bool, directImageCount int) {
	entries, err := os.ReadDir(dirPath)
	if err != nil {
		return 0, false, 0
	}

	for _, entry := range entries {
		name := entry.Name()
		if IsJunkPath(name) {
			continue
		}
		fullPath := filepath.Join(dirPath, name)
		isDir, isRegular := resolveEntryKind(entry, fullPath)
		if isDir {
			if dirHasPlayableContent(fullPath, 0) {
				subItemCount++
			}
			continue
		}
		if !isRegular {
			continue
		}
		if IsSupportedArchive(name) || IsSupportedPDF(name) {
			subItemCount++
		} else if IsSupportedImage(name) {
			directImageCount++
		}
	}
	return subItemCount, subItemCount > 0, directImageCount
}

func dirHasPlayableContent(dirPath string, depth int) bool {
	if depth > maxLibraryInspectDepth {
		return false
	}
	entries, err := os.ReadDir(dirPath)
	if err != nil {
		return false
	}
	var subDirs []string
	for _, entry := range entries {
		name := entry.Name()
		if IsJunkPath(name) {
			continue
		}
		fullPath := filepath.Join(dirPath, name)
		isDir, isRegular := resolveEntryKind(entry, fullPath)
		if isDir {
			subDirs = append(subDirs, fullPath)
			continue
		}
		if isRegular && (IsSupportedImage(name) || IsSupportedArchive(name) || IsSupportedPDF(name)) {
			return true
		}
	}
	for _, sub := range subDirs {
		if dirHasPlayableContent(sub, depth+1) {
			return true
		}
	}
	return false
}

func resolveFirstLibraryCoverSource(dirPath string, depth int) (targetPath string, isPDF bool, pdfSize int64) {
	if depth > maxLibraryInspectDepth {
		return "", false, 0
	}
	entries, err := os.ReadDir(dirPath)
	if err != nil {
		return "", false, 0
	}

	type childNode struct {
		name     string
		fullPath string
		isDir    bool
		isPDF    bool
		pdfSize  int64
	}
	var hasDirectImage bool
	var children []childNode

	for _, entry := range entries {
		name := entry.Name()
		if IsJunkPath(name) {
			continue
		}
		fullPath := filepath.Join(dirPath, name)
		isDir, isRegular := resolveEntryKind(entry, fullPath)
		if isDir {
			children = append(children, childNode{name: name, fullPath: fullPath, isDir: true})
			continue
		}
		if !isRegular {
			continue
		}
		if IsSupportedImage(name) {
			hasDirectImage = true
		} else if IsSupportedArchive(name) {
			children = append(children, childNode{name: name, fullPath: fullPath})
		} else if IsSupportedPDF(name) {
			var sz int64
			if st, stErr := os.Stat(fullPath); stErr == nil {
				sz = st.Size()
			}
			children = append(children, childNode{name: name, fullPath: fullPath, isPDF: true, pdfSize: sz})
		}
	}

	if hasDirectImage && len(children) == 0 {
		return dirPath, false, 0
	}

	sort.Slice(children, func(i, j int) bool {
		if NaturalLess(children[i].name, children[j].name) {
			return true
		}
		if NaturalLess(children[j].name, children[i].name) {
			return false
		}
		return children[i].fullPath < children[j].fullPath
	})

	for _, child := range children {
		if child.isDir {
			if p, pIsPDF, pSz := resolveFirstLibraryCoverSource(child.fullPath, depth+1); p != "" {
				return p, pIsPDF, pSz
			}
			continue
		}
		if child.isPDF {
			return child.fullPath, true, child.pdfSize
		}
		return child.fullPath, false, 0
	}

	if hasDirectImage {
		return dirPath, false, 0
	}
	return "", false, 0
}

func sortLibraryEntries(items []models.LibraryEntry) {
	sort.Slice(items, func(i, j int) bool {
		if NaturalLess(items[i].Title, items[j].Title) {
			return true
		}
		if NaturalLess(items[j].Title, items[i].Title) {
			return false
		}
		return NaturalPathLess(items[i].Path, items[j].Path)
	})
}

package reader

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"manga-reader/internal/models"
	"manga-reader/internal/storage"
)

const (
	syncDimWindowSize        = 12
	syncDimTimeout           = 20 * time.Millisecond
	dimWorkerCount           = 4
	prefetchPageWindow       = 6
	neighborWarmPages        = 3
	wailsPickerImageGroupKey = "__wails_picker_images__"
)

// Engine manages open chapters, sibling discovery, prefetching, caching, and HTTP media serving.
type Engine struct {
	store *storage.Store
	cache *LRUCache

	mu              sync.RWMutex
	chapters        map[string]*loadedChapter
	order           []string
	activeChapterID string

	probeSem        chan struct{}
	prefetchSem     chan struct{}
	coverSem        chan struct{}
	coverTargetMu   sync.RWMutex
	coverTargets    map[string]string
	pdfTargets      map[string]string
	coverInflightMu sync.Mutex
	coverInflight   map[string]*coverInflightCall
	coverCallbackMu sync.RWMutex
	coverReadyFn    func(chapterPath, coverID string)
	tempMu           sync.RWMutex
	managedTempRoots []string
	progressMu  sync.RWMutex
	progressFn  func(models.OpenProgressEvent)
	baseCtx     context.Context
	baseCancel  context.CancelFunc
}

// NewEngine creates a reader Engine backed by the given storage.Store and cache budget.
func NewEngine(store *storage.Store, cacheBudgetBytes int64) *Engine {
	ctx, cancel := context.WithCancel(context.Background())
	return &Engine{
		store:         store,
		cache:         NewLRUCache(cacheBudgetBytes),
		chapters:      make(map[string]*loadedChapter),
		order:         []string{},
		probeSem:      make(chan struct{}, dimWorkerCount),
		prefetchSem:   make(chan struct{}, 4),
		coverSem:      make(chan struct{}, 3),
		coverTargets:  make(map[string]string),
		pdfTargets:    make(map[string]string),
		coverInflight: make(map[string]*coverInflightCall),
		baseCtx:       ctx,
		baseCancel:    cancel,
	}
}

// SetProgressCallback registers an optional callback for open/scan progress updates.
func (e *Engine) SetProgressCallback(fn func(models.OpenProgressEvent)) {
	e.progressMu.Lock()
	e.progressFn = fn
	e.progressMu.Unlock()
}

func (e *Engine) emitProgress(ev models.OpenProgressEvent) {
	e.progressMu.RLock()
	fn := e.progressFn
	e.progressMu.RUnlock()
	if fn != nil {
		fn(ev)
	}
}

// ClearMemoryCache clears all cached pages from RAM without closing open chapters.
func (e *Engine) ClearMemoryCache() {
	if e.cache != nil {
		e.cache.Clear()
	}
}

// CacheStats returns the current page count and byte size inside the shared LRU cache.
func (e *Engine) CacheStats() (int, int64) {
	return e.cache.Stats()
}

// Close releases all loaded chapters, background goroutines, and cached page memory.
func (e *Engine) Close() {
	_ = e.CloseAllChapters()
	e.baseCancel()
}

// OpenPaths inspects files/folders/archives, opens chapters smoothly, restores progress, and activates the target chapter.
func (e *Engine) OpenPaths(paths []string) (*models.OpenResult, error) {
	return e.OpenPathsWithContext(e.baseCtx, paths)
}

// OpenPathsWithContext inspects paths with cancellation and progress updates.
func (e *Engine) OpenPathsWithContext(ctx context.Context, paths []string) (*models.OpenResult, error) {
	if ctx == nil {
		ctx = e.baseCtx
	}
	result := &models.OpenResult{
		Chapters: []models.ChapterSummary{},
		Errors:   []string{},
	}

	if len(paths) == 0 {
		result.Chapters = e.listChapterSummaries()
		if activeID := e.getActiveID(); activeID != "" {
			if content, err := e.ActivateChapter(activeID); err == nil {
				result.Active = content
			}
		}
		return result, nil
	}

	type targetKind int
	const (
		targetDir targetKind = iota
		targetArchive
		targetPDF
		targetImageGroup
	)
	type openItem struct {
		kind   targetKind
		path   string
		dirKey string
		images []string
	}

	seenInput := make(map[string]struct{}, len(paths))
	imageGroups := make(map[string][]string)
	imageGroupOrder := make(map[string]int)
	var items []openItem

	for _, raw := range paths {
		if ctx.Err() != nil {
			return &models.OpenResult{Chapters: e.listChapterSummaries(), Errors: []string{}}, context.Canceled
		}
		trimmed := strings.TrimSpace(raw)
		if trimmed == "" {
			continue
		}
		cleanPath := trimmed
		if !isZipChapterPath(trimmed) {
			cleanPath = filepath.Clean(trimmed)
		}
		key := normalizeKey(cleanPath)
		if _, dup := seenInput[key]; dup {
			continue
		}
		seenInput[key] = struct{}{}
		if isZipChapterPath(cleanPath) {
			items = append(items, openItem{kind: targetArchive, path: cleanPath})
			continue
		}

		info, err := os.Stat(cleanPath)
		if err != nil {
			result.Errors = append(result.Errors, fmt.Sprintf("cannot access %s: %v", filepath.Base(cleanPath), err))
			continue
		}

		if info.IsDir() {
			items = append(items, openItem{kind: targetDir, path: cleanPath})
			continue
		}

		if IsSupportedArchive(cleanPath) {
			items = append(items, openItem{kind: targetArchive, path: cleanPath})
			continue
		}

		if IsSupportedPDF(cleanPath) {
			items = append(items, openItem{kind: targetPDF, path: cleanPath})
			continue
		}

		if IsSupportedImage(cleanPath) {
			dir := filepath.Dir(cleanPath)
			dirKey := normalizeKey(dir)
			if isWailsPickerPath(cleanPath) {
				dir = wailsPickerRootDir(cleanPath)
				dirKey = wailsPickerImageGroupKey
			}
			if _, exists := imageGroupOrder[dirKey]; !exists {
				imageGroupOrder[dirKey] = len(items)
				items = append(items, openItem{kind: targetImageGroup, path: dir, dirKey: dirKey})
			}
			imageGroups[dirKey] = append(imageGroups[dirKey], cleanPath)
			continue
		}

		result.Errors = append(result.Errors, fmt.Sprintf("unsupported file type: %s", filepath.Base(cleanPath)))
	}

	var firstTargetID string
	var newlyOpened []*loadedChapter

	registerOrActivate := func(ch *loadedChapter, err error) {
		if err != nil {
			result.Errors = append(result.Errors, err.Error())
			return
		}
		if ch == nil {
			return
		}
		added, actualID := e.addOrDedupChapter(ch)
		if firstTargetID == "" {
			firstTargetID = actualID
		}
		if added {
			newlyOpened = append(newlyOpened, ch)
		}
	}

	totalItems := len(items)
	for itemIdx, item := range items {
		if ctx.Err() != nil {
			e.emitProgress(models.OpenProgressEvent{Stage: "done", Current: itemIdx, Total: totalItems, Label: ""})
			return &models.OpenResult{Chapters: e.listChapterSummaries(), Errors: []string{}}, context.Canceled
		}
		itemLabel := filepath.Base(item.path)
		if itemLabel == "." || itemLabel == "" {
			itemLabel = item.path
		}
		stage := "scan"
		if item.kind == targetArchive || item.kind == targetPDF {
			stage = "archive"
		}
		e.emitProgress(models.OpenProgressEvent{
			Stage:   stage,
			Current: itemIdx,
			Total:   totalItems,
			Label:   itemLabel,
		})

		switch item.kind {
		case targetArchive:
			if existingID := e.findExistingBySourceAndPath("archive", item.path); existingID != "" {
				if firstTargetID == "" {
					firstTargetID = existingID
				}
				continue
			}
			chapters, err := openArchiveChapters(e.baseCtx, e.cache, item.path, "")
			if err != nil {
				result.Errors = append(result.Errors, err.Error())
				continue
			}
			for _, ch := range chapters {
				registerOrActivate(ch, nil)
			}

		case targetPDF:
			if existingID := e.findExistingBySourceAndPath("pdf", item.path); existingID != "" {
				if firstTargetID == "" {
					firstTargetID = existingID
				}
				continue
			}
			ch, err := openPDFChapter(e.baseCtx, item.path, "")
			registerOrActivate(ch, err)

		case targetImageGroup:
			imgs := imageGroups[item.dirKey]
			if item.dirKey == wailsPickerImageGroupKey {
				// Android SAF copies each picked file into a separate <nano> subdir;
				// sort by original filename rather than the arbitrary cache timestamp.
				sort.Slice(imgs, func(i, j int) bool {
					bi, bj := filepath.Base(imgs[i]), filepath.Base(imgs[j])
					if NaturalLess(bi, bj) {
						return true
					}
					if NaturalLess(bj, bi) {
						return false
					}
					return NaturalPathLess(imgs[i], imgs[j])
				})
			} else {
				sort.Slice(imgs, func(i, j int) bool {
					return NaturalPathLess(imgs[i], imgs[j])
				})
			}
			ch, err := e.buildLooseImagesChapter(item.path, imgs)
			registerOrActivate(ch, err)

		case targetDir:
			opened, errs := e.openDirectorySmart(item.path)
			result.Errors = append(result.Errors, errs...)
			for _, ch := range opened {
				registerOrActivate(ch, nil)
			}
		}
	}

	e.emitProgress(models.OpenProgressEvent{Stage: "done", Current: totalItems, Total: totalItems, Label: ""})

	// Start dimension probing in background for newly added folder/zip chapters.
	for _, ch := range newlyOpened {
		e.startBackgroundDimensionProbe(ch)
	}

	if ctx.Err() != nil {
		return &models.OpenResult{Chapters: e.listChapterSummaries(), Errors: []string{}}, context.Canceled
	}

	if firstTargetID != "" {
		content, err := e.ActivateChapter(firstTargetID)
		if err != nil {
			result.Errors = append(result.Errors, err.Error())
		} else {
			result.Active = content
		}
	} else if activeID := e.getActiveID(); activeID != "" {
		if content, err := e.ActivateChapter(activeID); err == nil {
			result.Active = content
		}
	}

	result.Chapters = e.listChapterSummaries()
	return result, nil
}

func (e *Engine) buildLooseImagesChapter(parentDir string, sortedImgs []string) (*loadedChapter, error) {
	if len(sortedImgs) == 0 {
		return nil, errors.New("no supported images selected")
	}

	normImgs := make([]string, len(sortedImgs))
	for i, img := range sortedImgs {
		normImgs[i] = normalizeKey(img)
	}
	id := makeChapterID("images", normalizeKey(parentDir)+"|"+strings.Join(normImgs, "|"))

	var path, title, ext string
	if len(sortedImgs) == 1 {
		path = sortedImgs[0]
		base := filepath.Base(sortedImgs[0])
		ext = strings.ToLower(filepath.Ext(base))
		title = strings.TrimSuffix(base, filepath.Ext(base))
		if title == "" {
			title = base
		}
	} else if isWailsPickerPath(sortedImgs[0]) {
		// Use the first file's unique <nano> dir as the chapter path so distinct
		// Android image-picker batches get independent history entries.
		path = filepath.Dir(sortedImgs[0])
		title = "Selected Images"
	} else {
		path = parentDir
		title = filepath.Base(parentDir)
		if title == "" || title == "." || title == string(filepath.Separator) {
			title = "Images"
		}
	}

	return openDiskChapter(e.baseCtx, id, path, "", title, "images", ext, sortedImgs)
}

func (e *Engine) openDirectorySmart(dirPath string) ([]*loadedChapter, []string) {
	cleanDir := filepath.Clean(dirPath)
	entries, err := os.ReadDir(cleanDir)
	if err != nil {
		return nil, []string{fmt.Sprintf("cannot read folder %s: %v", filepath.Base(cleanDir), err)}
	}

	type childTarget struct {
		name      string
		fullPath  string
		isDir     bool
		isArchive bool
		isPDF     bool
	}

	var directImages []string
	var children []childTarget

	for _, entry := range entries {
		name := entry.Name()
		if IsJunkPath(name) {
			continue
		}
		fullPath := filepath.Join(cleanDir, name)
		isDir, isRegular := resolveEntryKind(entry, fullPath)

		if isDir {
			if dirHasDirectImage(fullPath) {
				children = append(children, childTarget{
					name:     name,
					fullPath: fullPath,
					isDir:    true,
				})
			}
			continue
		}
		if !isRegular {
			continue
		}

		if IsSupportedArchive(name) {
			children = append(children, childTarget{
				name:      name,
				fullPath:  fullPath,
				isArchive: true,
			})
		} else if IsSupportedPDF(name) {
			children = append(children, childTarget{
				name:     name,
				fullPath: fullPath,
				isPDF:    true,
			})
		} else if IsSupportedImage(name) {
			directImages = append(directImages, fullPath)
		}
	}

	sort.Slice(directImages, func(i, j int) bool {
		return NaturalPathLess(directImages[i], directImages[j])
	})
	sort.Slice(children, func(i, j int) bool {
		if NaturalLess(children[i].name, children[j].name) {
			return true
		}
		if NaturalLess(children[j].name, children[i].name) {
			return false
		}
		return children[i].fullPath < children[j].fullPath
	})

	var opened []*loadedChapter
	var errs []string

	if len(children) > 0 {
		// Include direct images inside the parent folder as a chapter if present alongside child chapters.
		if len(directImages) > 0 {
			if ch, err := e.openSingleFolderImages(cleanDir, filepath.Dir(cleanDir), directImages); err != nil {
				errs = append(errs, err.Error())
			} else {
				opened = append(opened, ch)
			}
		}

		for _, child := range children {
			if child.isDir {
				if existingID := e.findExistingBySourceAndPath("folder", child.fullPath); existingID != "" {
					if existing := e.getChapter(existingID); existing != nil {
						opened = append(opened, existing)
						continue
					}
				}
				ch, err := e.openFolderChapter(child.fullPath, cleanDir)
				if err != nil {
					errs = append(errs, err.Error())
				} else {
					opened = append(opened, ch)
				}
			} else if child.isArchive {
				if existingID := e.findExistingBySourceAndPath("archive", child.fullPath); existingID != "" {
					if existing := e.getChapter(existingID); existing != nil {
						opened = append(opened, existing)
						continue
					}
				}
				chapters, err := openArchiveChapters(e.baseCtx, e.cache, child.fullPath, cleanDir)
				if err != nil {
					errs = append(errs, err.Error())
				} else {
					opened = append(opened, chapters...)
				}
			} else if child.isPDF {
				if existingID := e.findExistingBySourceAndPath("pdf", child.fullPath); existingID != "" {
					if existing := e.getChapter(existingID); existing != nil {
						opened = append(opened, existing)
						continue
					}
				}
				ch, err := openPDFChapter(e.baseCtx, child.fullPath, cleanDir)
				if err != nil {
					errs = append(errs, err.Error())
				} else {
					opened = append(opened, ch)
				}
			}
		}
		return opened, errs
	}

	if len(directImages) > 0 {
		if existingID := e.findExistingBySourceAndPath("folder", cleanDir); existingID != "" {
			if existing := e.getChapter(existingID); existing != nil {
				return []*loadedChapter{existing}, nil
			}
		}
		ch, err := e.openSingleFolderImages(cleanDir, filepath.Dir(cleanDir), directImages)
		if err != nil {
			return nil, []string{err.Error()}
		}
		return []*loadedChapter{ch}, nil
	}

	return nil, []string{fmt.Sprintf("no supported images or chapters found in folder: %s", filepath.Base(cleanDir))}
}

func (e *Engine) openFolderChapter(dirPath, parentDir string) (*loadedChapter, error) {
	cleanDir := filepath.Clean(dirPath)
	entries, err := os.ReadDir(cleanDir)
	if err != nil {
		return nil, fmt.Errorf("cannot read folder %s: %v", filepath.Base(cleanDir), err)
	}
	var imgs []string
	for _, entry := range entries {
		name := entry.Name()
		if IsJunkPath(name) {
			continue
		}
		fullPath := filepath.Join(cleanDir, name)
		isDir, isRegular := resolveEntryKind(entry, fullPath)
		if !isDir && isRegular && IsSupportedImage(name) {
			imgs = append(imgs, fullPath)
		}
	}
	sort.Slice(imgs, func(i, j int) bool {
		return NaturalPathLess(imgs[i], imgs[j])
	})
	return e.openSingleFolderImages(cleanDir, parentDir, imgs)
}

func (e *Engine) openSingleFolderImages(dirPath, parentDir string, sortedImages []string) (*loadedChapter, error) {
	id := makeChapterID("folder", dirPath)
	title := filepath.Base(dirPath)
	if title == "" || title == "." || title == string(filepath.Separator) {
		title = dirPath
	}
	if parentDir == dirPath {
		parentDir = ""
	}
	return openDiskChapter(e.baseCtx, id, dirPath, parentDir, title, "folder", "", sortedImages)
}

// ActivateChapter switches the active chapter, attaches restored progress and siblings,
// probes the initial page dimension window quickly, and triggers predictive prefetching.
func (e *Engine) ActivateChapter(chapterID string) (*models.ChapterContent, error) {
	start := time.Now()

	ch := e.getChapter(chapterID)
	if ch == nil {
		return nil, fmt.Errorf("chapter not found: %s", chapterID)
	}

	e.mu.Lock()
	prevActiveID := e.activeChapterID
	e.activeChapterID = chapterID
	e.mu.Unlock()

	if prevActiveID != "" && prevActiveID != chapterID && e.cache != nil {
		e.cache.DeleteChapter(prevActiveID)
	}

	summary := e.hydrateSummary(ch.summarySnapshot())
	startIdx := summary.LastPage
	if startIdx < 0 {
		startIdx = 0
	}
	if summary.PageCount > 0 && startIdx >= summary.PageCount {
		startIdx = summary.PageCount - 1
	}

	// Probe dimensions synchronously for the immediate viewport window within a tight latency budget.
	e.probeInitialWindow(ch, startIdx)

	// Warm page 0 cover thumbnail asynchronously for history cards.
	e.ensureCoverThumbnailAsync(ch)

	// Start RAR sequential stream if needed and warm upcoming pages + adjacent chapter.
	if ch.kind == kindRar && ch.rarManager != nil {
		ch.rarManager.StartBackground(ch.ctx)
	} else {
		e.PrefetchPages(chapterID, startIdx, prefetchPageWindow)
	}

	if nextID := e.findNextChapterID(chapterID); nextID != "" {
		e.PrefetchChapter(nextID)
	}

	siblings := e.discoverSiblingsForChapter(ch)

	var seriesProfile *models.SeriesProfile
	if e.store != nil && summary.SeriesKey != "" && e.store.GetSettings().PerSeriesProfiles {
		if p, ok := e.store.GetSeriesProfile(summary.SeriesKey); ok {
			pCopy := p
			seriesProfile = &pCopy
		}
	}

	return &models.ChapterContent{
		Chapter:       summary,
		Pages:         ch.snapshotPages(),
		Siblings:      siblings,
		LoadMs:        time.Since(start).Milliseconds(),
		SeriesProfile: seriesProfile,
	}, nil
}

// OpenSiblingChapter activates a sibling chapter if already open, or loads, appends, and activates it.
func (e *Engine) OpenSiblingChapter(path string) (*models.OpenResult, error) {
	trimmed := strings.TrimSpace(path)
	if trimmed == "" {
		return nil, errors.New("sibling chapter path cannot be empty")
	}
	if isZipChapterPath(trimmed) {
		return e.OpenPaths([]string{trimmed})
	}
	cleanPath := filepath.Clean(trimmed)

	// Check if already open (folder or archive).
	if existingID := e.findExistingByPath(cleanPath); existingID != "" {
		content, err := e.ActivateChapter(existingID)
		errs := []string{}
		if err != nil {
			errs = append(errs, err.Error())
		}
		return &models.OpenResult{
			Chapters: e.listChapterSummaries(),
			Active:   content,
			Errors:   errs,
		}, nil
	}

	info, err := os.Stat(cleanPath)
	if err != nil {
		return &models.OpenResult{
			Chapters: e.listChapterSummaries(),
			Errors:   []string{fmt.Sprintf("cannot open %s: %v", filepath.Base(cleanPath), err)},
		}, nil
	}

	if !info.IsDir() {
		return e.OpenPaths([]string{cleanPath})
	}
	ch, err := e.openFolderChapter(cleanPath, filepath.Dir(cleanPath))

	if err != nil {
		return &models.OpenResult{
			Chapters: e.listChapterSummaries(),
			Errors:   []string{err.Error()},
		}, nil
	}

	added, actualID := e.addOrDedupChapter(ch)
	if added {
		e.startBackgroundDimensionProbe(ch)
	}

	content, actErr := e.ActivateChapter(actualID)
	errs := []string{}
	if actErr != nil {
		errs = append(errs, actErr.Error())
	}
	return &models.OpenResult{
		Chapters: e.listChapterSummaries(),
		Active:   content,
		Errors:   errs,
	}, nil
}

// CloseChapter removes a chapter from open chapters and frees its resources and cache entries.
func (e *Engine) CloseChapter(chapterID string) error {
	e.mu.Lock()
	ch, exists := e.chapters[chapterID]
	if !exists {
		e.mu.Unlock()
		return nil
	}

	delete(e.chapters, chapterID)
	closedIdx := -1
	newOrder := make([]string, 0, len(e.order)-1)
	for i, id := range e.order {
		if id == chapterID {
			closedIdx = i
			continue
		}
		newOrder = append(newOrder, id)
	}
	e.order = newOrder

	if e.activeChapterID == chapterID {
		e.activeChapterID = ""
		if len(newOrder) > 0 {
			nextIdx := closedIdx
			if nextIdx >= len(newOrder) {
				nextIdx = len(newOrder) - 1
			}
			if nextIdx < 0 {
				nextIdx = 0
			}
			e.activeChapterID = newOrder[nextIdx]
		}
	}
	e.mu.Unlock()

	targets := chapterFilesystemPaths(ch)
	ch.close(e.cache)
	e.cleanupTempTargetsIfUnused(targets)
	return nil
}

// CloseAllChapters closes every loaded chapter and clears the page cache.
func (e *Engine) CloseAllChapters() error {
	e.mu.Lock()
	all := make([]*loadedChapter, 0, len(e.chapters))
	for _, ch := range e.chapters {
		all = append(all, ch)
	}
	e.chapters = make(map[string]*loadedChapter)
	e.order = []string{}
	e.activeChapterID = ""
	e.mu.Unlock()

	var allTargets []string
	for _, ch := range all {
		allTargets = append(allTargets, chapterFilesystemPaths(ch)...)
		ch.close(nil)
	}
	e.cache.Clear()
	e.cleanupTempTargetsIfUnused(allTargets)
	return nil
}

// PrefetchChapter warms the first few pages (and archive stream if applicable) for chapterID.
func (e *Engine) PrefetchChapter(chapterID string) {
	ch := e.getChapter(chapterID)
	if ch == nil {
		return
	}
	if ch.kind == kindRar && ch.rarManager != nil {
		ch.rarManager.StartBackground(ch.ctx)
		return
	}
	if ch.kind == kindPDF {
		return
	}
	summary := e.hydrateSummary(ch.summarySnapshot())
	start := summary.LastPage
	if start < 0 || start >= len(ch.pages) {
		start = 0
	}
	e.PrefetchPages(chapterID, start, neighborWarmPages)
}

// PrefetchPages warms cache and image dimensions for a slice of pages in background.
func (e *Engine) PrefetchPages(chapterID string, fromPage int, count int) {
	ch := e.getChapter(chapterID)
	if ch == nil || len(ch.pages) == 0 {
		return
	}
	if fromPage < 0 {
		fromPage = 0
	}
	if count <= 0 {
		count = prefetchPageWindow
	}
	if count > 24 {
		count = 24
	}
	if fromPage >= len(ch.pages) {
		return
	}
	end := fromPage + count
	if end > len(ch.pages) {
		end = len(ch.pages)
	}

	if ch.kind == kindRar && ch.rarManager != nil {
		ch.rarManager.StartBackground(ch.ctx)
		return
	}
	if ch.kind == kindPDF {
		return
	}

	select {
	case e.prefetchSem <- struct{}{}:
		go func() {
			defer func() { <-e.prefetchSem }()
			if ch.kind == kindSevenZip && ch.szSolid {
				e.warmSolidSevenZip(ch)
				return
			}
			for i := fromPage; i < end; i++ {
				if ch.ctx.Err() != nil {
					return
				}
				pg, ok := ch.pageAt(i)
				if !ok {
					continue
				}
				if ch.kind == kindDisk {
					if pg.width == 0 {
						if w, h, dimOK := DecodeImageDimensionsFile(pg.diskPath); dimOK {
							ch.setDimensions(i, w, h)
						}
					}
					continue
				}
				_, _ = ch.readArchivePageBytes(ch.ctx, e.cache, i)
			}
		}()
	default:
		// Prefetch queue saturated; skip redundant prefetch cleanly.
	}
}

func (e *Engine) warmSolidSevenZip(ch *loadedChapter) {
	for _, idx := range ch.szOrder {
		if ch.ctx.Err() != nil {
			return
		}
		if _, cached := e.cache.Get(pageCacheKey(ch.summary.ID, idx)); cached {
			continue
		}
		_, _ = ch.readArchivePageBytes(ch.ctx, e.cache, idx)
	}
}

func (e *Engine) probeInitialWindow(ch *loadedChapter, centerPage int) {
	if ch.kind != kindDisk && ch.kind != kindZip {
		return
	}
	total := len(ch.pages)
	if total == 0 {
		return
	}

	start := centerPage - 2
	if start < 0 {
		start = 0
	}
	end := start + syncDimWindowSize
	if end > total {
		end = total
	}

	var indices []int
	for i := start; i < end; i++ {
		pg, ok := ch.pageAt(i)
		if ok && pg.width == 0 {
			indices = append(indices, i)
		}
	}
	if len(indices) == 0 {
		return
	}

	done := make(chan struct{})
	go func() {
		defer close(done)
		var wg sync.WaitGroup
		jobs := make(chan int, len(indices))
		for _, idx := range indices {
			jobs <- idx
		}
		close(jobs)

		workers := dimWorkerCount
		if len(indices) < workers {
			workers = len(indices)
		}
		for w := 0; w < workers; w++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				for idx := range jobs {
					if ch.ctx.Err() != nil {
						return
					}
					e.probeSinglePageDimension(ch, idx)
				}
			}()
		}
		wg.Wait()
	}()

	timer := time.NewTimer(syncDimTimeout)
	defer timer.Stop()
	select {
	case <-done:
	case <-timer.C:
	case <-ch.ctx.Done():
	}
}

func (e *Engine) startBackgroundDimensionProbe(ch *loadedChapter) {
	if ch.kind != kindDisk && ch.kind != kindZip {
		return
	}
	go func() {
		total := len(ch.pages)
		if total == 0 {
			return
		}
		jobs := make(chan int, total)
		for i := 0; i < total; i++ {
			jobs <- i
		}
		close(jobs)

		var wg sync.WaitGroup
		workers := 2
		for w := 0; w < workers; w++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				for idx := range jobs {
					if ch.ctx.Err() != nil {
						return
					}
					pg, ok := ch.pageAt(idx)
					if !ok || pg.width > 0 {
						continue
					}
					select {
					case e.probeSem <- struct{}{}:
						e.probeSinglePageDimension(ch, idx)
						<-e.probeSem
					case <-ch.ctx.Done():
						return
					}
				}
			}()
		}
		wg.Wait()
	}()
}

func (e *Engine) probeSinglePageDimension(ch *loadedChapter, idx int) {
	pg, ok := ch.pageAt(idx)
	if !ok || pg.width > 0 {
		return
	}

	switch ch.kind {
	case kindDisk:
		if w, h, dimOK := DecodeImageDimensionsFile(pg.diskPath); dimOK {
			ch.setDimensions(idx, w, h)
		}
	case kindZip:
		if pg.zipFile == nil {
			return
		}
		rc, err := pg.zipFile.Open()
		if err != nil {
			return
		}
		w, h, dimOK := DecodeImageDimensions(rc)
		_ = rc.Close()
		if dimOK {
			ch.setDimensions(idx, w, h)
		}
	}
}

func (e *Engine) discoverSiblingsForChapter(ch *loadedChapter) []models.SiblingChapter {
	if e.store != nil && !e.store.GetSettings().AutoDiscoverSiblings {
		return []models.SiblingChapter{}
	}
	summary := ch.summary
	var siblings []models.SiblingChapter
	if len(ch.zipSiblings) > 0 {
		siblings = slices.Clone(ch.zipSiblings)
		for i := range siblings {
			siblings[i].IsCurrent = siblings[i].Path == summary.Path
		}
	} else if summary.ParentDir == "" || runtime.GOOS == "android" || isWailsPickerPath(summary.Path) || isWailsPickerPath(summary.ParentDir) {
		return []models.SiblingChapter{}
	} else if summary.SourceType != "folder" && summary.SourceType != "archive" && summary.SourceType != "pdf" {
		return []models.SiblingChapter{}
	} else {
		siblings = DiscoverSiblings(summary.ParentDir, summary.Path)
	}

	if e.store != nil {
		for i := range siblings {
			if entry, ok := e.store.LookupEntry(siblings[i].Path); ok {
				siblings[i].LastPage = entry.LastPage
				siblings[i].TotalPages = entry.TotalPages
				status := storage.EffectiveReadingStatus(entry)
				siblings[i].ReadingStatus = status
				siblings[i].Completed = status == "completed"
			}
			if coverID := e.store.HistoryIDForPath(siblings[i].Path); coverID != "" {
				if siblings[i].SourceType != "pdf" {
					e.registerCoverTarget(coverID, siblings[i].Path)
					siblings[i].CoverURL = CoverURLForID(coverID)
				} else if e.store.HasCover(coverID) {
					siblings[i].CoverURL = CoverURLForID(coverID)
				}
			}
		}
	}
	return siblings
}

// DiscoverSiblings scans parentDir for sibling archives and sibling folders containing >= 1 image.
func DiscoverSiblings(parentDir, activePath string) []models.SiblingChapter {
	if strings.TrimSpace(parentDir) == "" || runtime.GOOS == "android" || isWailsPickerPath(parentDir) || isWailsPickerPath(activePath) {
		return []models.SiblingChapter{}
	}
	entries, err := os.ReadDir(parentDir)
	if err != nil {
		return []models.SiblingChapter{}
	}

	type candidate struct {
		path       string
		title      string
		sourceType string
		extension  string
	}
	var cands []candidate

	for _, entry := range entries {
		name := entry.Name()
		if IsJunkPath(name) {
			continue
		}
		fullPath := filepath.Join(parentDir, name)
		isDir, isRegular := resolveEntryKind(entry, fullPath)

		if isDir {
			if dirHasDirectImage(fullPath) {
				cands = append(cands, candidate{
					path:       fullPath,
					title:      name,
					sourceType: "folder",
				})
			}
			continue
		}
		if isRegular && IsSupportedArchive(name) {
			ext := strings.ToLower(filepath.Ext(name))
			title := strings.TrimSuffix(name, filepath.Ext(name))
			if title == "" {
				title = name
			}
			cands = append(cands, candidate{
				path:       fullPath,
				title:      title,
				sourceType: "archive",
				extension:  ext,
			})
		} else if isRegular && IsSupportedPDF(name) {
			ext := strings.ToLower(filepath.Ext(name))
			title := strings.TrimSuffix(name, filepath.Ext(name))
			if title == "" {
				title = name
			}
			cands = append(cands, candidate{
				path:       fullPath,
				title:      title,
				sourceType: "pdf",
				extension:  ext,
			})
		}
	}

	sort.Slice(cands, func(i, j int) bool {
		if NaturalLess(cands[i].title, cands[j].title) {
			return true
		}
		if NaturalLess(cands[j].title, cands[i].title) {
			return false
		}
		return NaturalLess(cands[i].path, cands[j].path)
	})

	activeKey := normalizeKey(activePath)
	out := make([]models.SiblingChapter, len(cands))
	for i, c := range cands {
		out[i] = models.SiblingChapter{
			Path:       c.path,
			Title:      c.title,
			SourceType: c.sourceType,
			Extension:  c.extension,
			IsCurrent:  normalizeKey(c.path) == activeKey,
			Index:      i,
		}
	}
	return out
}

func (e *Engine) addOrDedupChapter(ch *loadedChapter) (added bool, actualID string) {
	e.mu.Lock()
	defer e.mu.Unlock()

	if existing, exists := e.chapters[ch.summary.ID]; exists {
		if existing != ch {
			ch.close(nil)
		}
		return false, ch.summary.ID
	}

	if ch.summary.SourceType == "folder" || ch.summary.SourceType == "archive" || ch.summary.SourceType == "pdf" {
		targetKey := normalizeKey(ch.summary.Path)
		for _, id := range e.order {
			existing := e.chapters[id]
			if existing != nil && existing.summary.SourceType == ch.summary.SourceType && normalizeKey(existing.summary.Path) == targetKey {
				if existing != ch {
					ch.close(nil)
				}
				return false, id
			}
		}
	}

	e.chapters[ch.summary.ID] = ch
	e.order = append(e.order, ch.summary.ID)
	return true, ch.summary.ID
}

func (e *Engine) findExistingBySourceAndPath(sourceType, path string) string {
	key := normalizeKey(path)
	e.mu.RLock()
	defer e.mu.RUnlock()

	for _, id := range e.order {
		ch := e.chapters[id]
		if ch != nil && ch.summary.SourceType == sourceType && normalizeKey(ch.summary.Path) == key {
			return id
		}
	}
	return ""
}

func (e *Engine) findExistingByPath(path string) string {
	key := normalizeKey(path)
	e.mu.RLock()
	defer e.mu.RUnlock()

	for _, id := range e.order {
		ch := e.chapters[id]
		if ch != nil && normalizeKey(ch.summary.Path) == key {
			return id
		}
	}
	return ""
}

func (e *Engine) getChapter(chapterID string) *loadedChapter {
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.chapters[chapterID]
}

func (e *Engine) getActiveID() string {
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.activeChapterID
}

func (e *Engine) findNextChapterID(chapterID string) string {
	e.mu.RLock()
	defer e.mu.RUnlock()
	for i, id := range e.order {
		if id == chapterID && i+1 < len(e.order) {
			return e.order[i+1]
		}
	}
	return ""
}

func (e *Engine) listChapterSummaries() []models.ChapterSummary {
	e.mu.RLock()
	ids := make([]string, len(e.order))
	copy(ids, e.order)
	chaps := make([]*loadedChapter, 0, len(ids))
	for _, id := range ids {
		if ch := e.chapters[id]; ch != nil {
			chaps = append(chaps, ch)
		}
	}
	e.mu.RUnlock()

	out := make([]models.ChapterSummary, 0, len(chaps))
	for _, ch := range chaps {
		out = append(out, e.hydrateSummary(ch.summarySnapshot()))
	}
	return out
}

func (e *Engine) hydrateSummary(s models.ChapterSummary) models.ChapterSummary {
	if e.store != nil {
		if entry, ok := e.store.LookupEntry(s.Path); ok {
			lastPage := entry.LastPage
			if s.PageCount > 0 && lastPage >= s.PageCount {
				lastPage = s.PageCount - 1
			}
			if lastPage < 0 {
				lastPage = 0
			}
			s.LastPage = lastPage
			s.LastScrollRatio = entry.ScrollRatio
			s.ReadingStatus = storage.EffectiveReadingStatus(entry)
		}
		if coverID := e.store.HistoryIDForPath(s.Path); coverID != "" {
			if s.SourceType != "pdf" {
				e.registerCoverTarget(coverID, s.Path)
				s.CoverURL = CoverURLForID(coverID)
			} else if e.store.HasCover(coverID) {
				s.CoverURL = CoverURLForID(coverID)
			}
		}
	}
	s.SeriesKey, s.SeriesTitle = e.resolveSeriesIdentity(s)
	return s
}

func (e *Engine) resolveSeriesIdentity(s models.ChapterSummary) (string, string) {
	if isZipChapterPath(s.Path) {
		if archivePath, _, err := parseZipChapterPath(s.Path); err == nil && archivePath != "" {
			return "archive:" + normalizeKey(archivePath), stripFilenameExtension(filepath.Base(archivePath))
		}
	}

	if e.store != nil {
		if entry, ok := e.store.LookupEntry(s.Path); ok && entry.SafTreeUri != "" && entry.SafDocId != "" {
			if key, title, resolved := resolveSAFSeriesIdentity(entry); resolved {
				return key, title
			}
		}
	}

	slashed := strings.ToLower(filepath.ToSlash(s.Path))
	if isWailsPickerPath(s.Path) || strings.Contains(slashed, "/koma-library/") {
		return "android-file:" + strings.ToLower(filepath.Base(s.Path)), s.Title
	}

	if s.ParentDir != "" {
		var libraryRoots []string
		if e.store != nil {
			libraryRoots = e.store.GetSettings().LibraryRoots
		}
		if ownerRoot := findOwningRoot(s.ParentDir, libraryRoots); ownerRoot != "" &&
			normalizeKey(s.ParentDir) != normalizeKey(ownerRoot) {
			return "series:" + normalizeKey(s.ParentDir), filepath.Base(s.ParentDir)
		}
		if s.SourceType == "folder" && !isGenericSeriesParent(s.ParentDir, libraryRoots) {
			return "series:" + normalizeKey(s.ParentDir), filepath.Base(s.ParentDir)
		}
	}

	return "item:" + normalizeKey(s.Path), s.Title
}

func resolveSAFSeriesIdentity(entry models.HistoryEntry) (string, string, bool) {
	slash := strings.LastIndex(entry.SafDocId, "/")
	if slash <= 0 {
		return "saf-item:" + entry.SafTreeUri + "|" + entry.SafDocId, entry.Title, true
	}
	parentDocID := entry.SafDocId[:slash]
	rootDocID := extractSAFTreeDocID(entry.SafTreeUri)
	if rootDocID != "" && parentDocID != rootDocID {
		title := filepath.Base(parentDocID)
		if colon := strings.LastIndex(title, ":"); colon >= 0 && colon+1 < len(title) {
			title = title[colon+1:]
		}
		return "saf-series:" + entry.SafTreeUri + "|" + parentDocID, title, true
	}
	return "saf-item:" + entry.SafTreeUri + "|" + entry.SafDocId, entry.Title, true
}

func extractSAFTreeDocID(treeURI string) string {
	idx := strings.Index(treeURI, "/tree/")
	if idx < 0 {
		return ""
	}
	rest := treeURI[idx+len("/tree/"):]
	if next := strings.IndexAny(rest, "/?#"); next >= 0 {
		rest = rest[:next]
	}
	decoded, err := url.PathUnescape(rest)
	if err != nil {
		return rest
	}
	return decoded
}

func isGenericSeriesParent(parentDir string, libraryRoots []string) bool {
	if strings.TrimSpace(parentDir) == "" {
		return true
	}
	if owner := findOwningRoot(parentDir, libraryRoots); owner != "" &&
		normalizeKey(parentDir) == normalizeKey(owner) {
		return true
	}
	clean := filepath.Clean(parentDir)
	if filepath.Dir(clean) == clean {
		return true
	}
	if home, err := os.UserHomeDir(); err == nil && home != "" && normalizeKey(clean) == normalizeKey(home) {
		return true
	}
	switch strings.ToLower(filepath.Base(clean)) {
	case "downloads", "desktop", "documents", "pictures", "home":
		return true
	}
	return false
}

// EnrichHistoryCovers registers extractable local non-PDF history paths so missing covers resolve on demand.
func (e *Engine) EnrichHistoryCovers(entries []models.HistoryEntry) []models.HistoryEntry {
	if e.store == nil || len(entries) == 0 {
		return entries
	}
	for i := range entries {
		if entries[i].CoverURL != "" || entries[i].Missing || entries[i].Ephemeral || entries[i].SourceType == "pdf" {
			continue
		}
		target := entries[i].Path
		if isZipChapterPath(target) {
			archivePath, _, err := parseZipChapterPath(target)
			if err != nil {
				continue
			}
			if _, statErr := os.Stat(archivePath); statErr != nil {
				continue
			}
		} else if _, statErr := os.Stat(target); statErr != nil {
			continue
		}
		id := entries[i].ID
		if id == "" {
			id = e.store.HistoryIDForPath(target)
			entries[i].ID = id
		}
		if id != "" {
			e.registerCoverTarget(id, target)
			entries[i].CoverURL = CoverURLForID(id)
		}
	}
	return entries
}

func dirHasDirectImage(dirPath string) bool {
	f, err := os.Open(dirPath)
	if err != nil {
		return false
	}
	defer f.Close()

	// Stream directory entries in small chunks and return immediately on first image.
	for {
		entries, err := f.ReadDir(64)
		for _, entry := range entries {
			name := entry.Name()
			if IsJunkPath(name) {
				continue
			}
			fullPath := filepath.Join(dirPath, name)
			isDir, isRegular := resolveEntryKind(entry, fullPath)
			if !isDir && isRegular && IsSupportedImage(name) {
				return true
			}
		}
		if err != nil {
			break
		}
	}
	return false
}

func resolveEntryKind(entry os.DirEntry, fullPath string) (isDir, isRegular bool) {
	if entry.IsDir() {
		return true, false
	}
	if entry.Type().IsRegular() {
		return false, true
	}
	if entry.Type()&os.ModeSymlink != 0 {
		if info, err := os.Stat(fullPath); err == nil {
			if info.IsDir() {
				return true, false
			}
			return false, info.Mode().IsRegular()
		}
	}
	return false, false
}

func normalizeKey(p string) string {
	cleaned := strings.TrimSpace(p)
	if !isZipChapterPath(cleaned) {
		cleaned = filepath.Clean(cleaned)
	}
	if runtime.GOOS == "windows" {
		return strings.ToLower(cleaned)
	}
	return cleaned
}

func isWailsPickerPath(p string) bool {
	trimmed := strings.TrimSpace(p)
	if trimmed == "" {
		return false
	}
	slashed := strings.ToLower(filepath.ToSlash(filepath.Clean(trimmed)))
	for _, seg := range strings.Split(slashed, "/") {
		if seg == "wails-picker" {
			return true
		}
	}
	return false
}

func wailsPickerRootDir(p string) string {
	dir := filepath.Dir(filepath.Clean(p))
	for dir != "" && dir != "." && dir != string(filepath.Separator) && dir != filepath.VolumeName(dir)+string(filepath.Separator) {
		if strings.EqualFold(filepath.Base(dir), "wails-picker") {
			return dir
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			break
		}
		dir = parent
	}
	return filepath.Dir(filepath.Clean(p))
}

// SetPDFMetadata populates page count and/or page dimensions for an open PDF chapter.
func (e *Engine) SetPDFMetadata(chapterID string, dims []models.PageDimension) error {
	ch := e.getChapter(chapterID)
	if ch == nil || ch.kind != kindPDF {
		return nil
	}
	if len(dims) == 0 {
		return nil
	}

	ch.mu.Lock()
	defer ch.mu.Unlock()

	if len(ch.pages) == 0 {
		pages := make([]internalPage, len(dims))
		for i, d := range dims {
			w, h := d.Width, d.Height
			if w < 0 || h < 0 {
				w, h = 0, 0
			}
			pages[i] = internalPage{
				index:  i,
				name:   fmt.Sprintf("Page %d", i+1),
				width:  w,
				height: h,
			}
		}
		ch.pages = pages
		ch.summary.PageCount = len(pages)
		return nil
	}

	if len(dims) == len(ch.pages) {
		for i, d := range dims {
			if ch.pages[i].width == 0 && d.Width > 0 && d.Height > 0 {
				ch.pages[i].width = d.Width
				ch.pages[i].height = d.Height
			}
		}
	}
	return nil
}

func makeChapterID(kind, key string) string {
	sum := sha256.Sum256([]byte(kind + "|" + normalizeKey(key)))
	return hex.EncodeToString(sum[:8])
}

package storage

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"

	"manga-reader/internal/models"
)

const (
	// DefaultMaxHistoryEntries bounds persisted reading history size.
	DefaultMaxHistoryEntries = 200
	appCompanyDir            = "EMKH_Apps"
	appDataDirName           = "Koma"
	legacyAppDataDirName     = "MangaReader"
	settingsFileName         = "settings.json"
	historyFileName          = "history.json"
	coversDirName            = "covers"
)

// Store manages atomic JSON persistence for settings and reading history.
type Store struct {
	mu         sync.RWMutex
	dataDir    string
	maxHistory int
	settings   models.ReaderSettings
	history    []models.HistoryEntry
}

// ResolveDataDir resolves Documents/EMKH_Apps/Koma.
func ResolveDataDir() (string, error) {
	docsDir, err := ResolveDocumentsDir()
	if err != nil {
		return "", fmt.Errorf("resolve documents dir: %w", err)
	}
	return filepath.Join(docsDir, appCompanyDir, appDataDirName), nil
}

// NewDefaultStore initializes a Store in the OS Documents/EMKH_Apps/Koma directory.
func NewDefaultStore() (*Store, error) {
	dir, err := ResolveDataDir()
	if err != nil {
		return nil, err
	}
	return NewStore(dir)
}

// NewStore initializes a Store backed by the given directory, creating it if needed.
func NewStore(dataDir string) (*Store, error) {
	if strings.TrimSpace(dataDir) == "" {
		return nil, errors.New("dataDir cannot be empty")
	}
	cleanDir := filepath.Clean(dataDir)
	if err := os.MkdirAll(cleanDir, 0o755); err != nil {
		return nil, fmt.Errorf("create data dir %q: %w", cleanDir, err)
	}
	if filepath.Base(cleanDir) == appDataDirName {
		legacyDir := filepath.Join(filepath.Dir(cleanDir), legacyAppDataDirName)
		migrateLegacyDataDir(legacyDir, cleanDir)
	}

	s := &Store{
		dataDir:    cleanDir,
		maxHistory: DefaultMaxHistoryEntries,
		settings:   models.DefaultReaderSettings(),
		history:    []models.HistoryEntry{},
	}

	if err := s.loadSettingsFromDisk(); err != nil {
		return nil, err
	}
	if err := s.loadHistoryFromDisk(); err != nil {
		return nil, err
	}
	return s, nil
}

// DataDir returns the resolved persistence directory.
func (s *Store) DataDir() string {
	return s.dataDir
}

// SetMaxHistoryForTest overrides the maximum number of retained history entries.
func (s *Store) SetMaxHistoryForTest(limit int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if limit > 0 {
		s.maxHistory = limit
	}
}

// GetSettings returns a copy of the current reader settings.
func (s *Store) GetSettings() models.ReaderSettings {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := s.settings
	if s.settings.LibraryRoots != nil {
		out.LibraryRoots = append([]string{}, s.settings.LibraryRoots...)
	} else {
		out.LibraryRoots = []string{}
	}
	return out
}

// SaveSettings normalizes and atomically persists reader settings.
func (s *Store) SaveSettings(settings models.ReaderSettings) error {
	normalized := sanitizeSettings(settings)

	s.mu.Lock()
	defer s.mu.Unlock()

	if err := writeJSONAtomic(s.settingsPath(), normalized); err != nil {
		return err
	}
	s.settings = normalized
	return nil
}

// UpdateWindowGeometry updates saved window size and maximized state atomically.
func (s *Store) UpdateWindowGeometry(width, height int, maximized bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	updated := s.settings
	if !maximized && width >= 240 && height >= 320 {
		updated.WindowWidth = width
		updated.WindowHeight = height
	}
	updated.WindowMaximized = maximized
	updated = sanitizeSettings(updated)

	if err := writeJSONAtomic(s.settingsPath(), updated); err != nil {
		return err
	}
	s.settings = updated
	return nil
}

// AddLibraryRoot persists rootPath in settings.LibraryRoots if not already present.
func (s *Store) AddLibraryRoot(rootPath string) ([]string, error) {
	clean := cleanPathValue(rootPath)
	key := normalizePathKey(clean)
	if key == "" {
		return s.GetSettings().LibraryRoots, nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	updated := s.settings
	roots := append([]string{}, updated.LibraryRoots...)
	exists := false
	for _, r := range roots {
		if normalizePathKey(r) == key {
			exists = true
			break
		}
	}
	if !exists {
		roots = append(roots, clean)
	}
	updated.LibraryRoots = roots
	updated = sanitizeSettings(updated)

	if err := writeJSONAtomic(s.settingsPath(), updated); err != nil {
		return nil, err
	}
	s.settings = updated
	return append([]string{}, s.settings.LibraryRoots...), nil
}

// RemoveLibraryRoot removes rootPath from settings.LibraryRoots atomically.
func (s *Store) RemoveLibraryRoot(rootPath string) ([]string, error) {
	key := normalizePathKey(rootPath)
	if key == "" {
		return s.GetSettings().LibraryRoots, nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	updated := s.settings
	filtered := make([]string, 0, len(updated.LibraryRoots))
	for _, r := range updated.LibraryRoots {
		if normalizePathKey(r) != key {
			filtered = append(filtered, r)
		}
	}
	updated.LibraryRoots = filtered
	updated = sanitizeSettings(updated)

	if err := writeJSONAtomic(s.settingsPath(), updated); err != nil {
		return nil, err
	}
	s.settings = updated
	return append([]string{}, s.settings.LibraryRoots...), nil
}

// GetHistory returns a defensive copy of reading history sorted newest-first.
func (s *Store) GetHistory() []models.HistoryEntry {
	s.mu.RLock()
	out := make([]models.HistoryEntry, len(s.history))
	copy(out, s.history)
	s.mu.RUnlock()

	for i := range out {
		id := out[i].ID
		if id == "" {
			id = hashPathID(normalizePathKey(out[i].Path))
			out[i].ID = id
		}
		if s.HasCover(id) {
			out[i].CoverURL = "/manga-media/cover/" + id + ".jpg"
		}
	}
	return out
}

// LookupEntry retrieves the persisted history record for a path if present.
func (s *Store) LookupEntry(path string) (models.HistoryEntry, bool) {
	key := normalizePathKey(path)
	if key == "" {
		return models.HistoryEntry{}, false
	}

	s.mu.RLock()
	defer s.mu.RUnlock()

	for _, entry := range s.history {
		if normalizePathKey(entry.Path) == key {
			return entry, true
		}
	}
	return models.HistoryEntry{}, false
}

// LookupProgress retrieves the saved page and scroll ratio for a path.
func (s *Store) LookupProgress(path string) (lastPage int, scrollRatio float64, found bool) {
	entry, ok := s.LookupEntry(path)
	if !ok {
		return 0, 0, false
	}
	return entry.LastPage, entry.ScrollRatio, true
}

// UpdateProgress records reading progress for a chapter path and persists history atomically.
func (s *Store) UpdateProgress(path, title, sourceType string, page, totalPages int, scrollRatio float64) error {
	cleanPath := cleanPathValue(path)
	key := normalizePathKey(cleanPath)
	if key == "" {
		return nil
	}

	if page < 0 {
		page = 0
	}
	if totalPages < 0 {
		totalPages = 0
	}
	if totalPages > 0 && page >= totalPages {
		page = totalPages - 1
	}
	if scrollRatio < 0 {
		scrollRatio = 0
	} else if scrollRatio > 1 {
		scrollRatio = 1
	}

	now := time.Now().UTC().Format(time.RFC3339)

	s.mu.Lock()
	defer s.mu.Unlock()

	updated := make([]models.HistoryEntry, len(s.history))
	copy(updated, s.history)

	idx := findHistoryIndex(updated, key)
	if idx >= 0 {
		entry := updated[idx]
		entry.Path = cleanPath
		if strings.TrimSpace(title) != "" {
			entry.Title = title
		}
		if strings.TrimSpace(sourceType) != "" {
			entry.SourceType = sourceType
		}
		entry.LastPage = page
		if totalPages > 0 {
			entry.TotalPages = totalPages
		}
		entry.ScrollRatio = scrollRatio
		entry.UpdatedAt = now
		if isWailsPickerPath(cleanPath) {
			entry.Ephemeral = true
		}
		updated[idx] = entry
	} else {
		if strings.TrimSpace(title) == "" {
			title = filepath.Base(cleanPath)
		}
		updated = append(updated, models.HistoryEntry{
			ID:          hashPathID(key),
			Title:       title,
			Path:        cleanPath,
			SourceType:  sourceType,
			LastPage:    page,
			TotalPages:  totalPages,
			ScrollRatio: scrollRatio,
			UpdatedAt:   now,
			Bookmarked:  false,
			Ephemeral:   isWailsPickerPath(cleanPath),
		})
	}

	capped := sortAndCapHistory(updated, s.maxHistory)
	if err := writeJSONAtomic(s.historyPath(), capped); err != nil {
		return err
	}
	s.history = capped
	return nil
}

// ToggleBookmark toggles the bookmarked state for a chapter path and persists history atomically.
func (s *Store) ToggleBookmark(path, title, sourceType string, page, totalPages int) (bool, error) {
	cleanPath := cleanPathValue(path)
	key := normalizePathKey(cleanPath)
	if key == "" {
		return false, errors.New("path cannot be empty")
	}

	if page < 0 {
		page = 0
	}
	if totalPages < 0 {
		totalPages = 0
	}
	if totalPages > 0 && page >= totalPages {
		page = totalPages - 1
	}

	now := time.Now().UTC().Format(time.RFC3339)

	s.mu.Lock()
	defer s.mu.Unlock()

	updated := make([]models.HistoryEntry, len(s.history))
	copy(updated, s.history)

	var newState bool
	idx := findHistoryIndex(updated, key)
	if idx >= 0 {
		entry := updated[idx]
		entry.Path = cleanPath
		if strings.TrimSpace(title) != "" {
			entry.Title = title
		}
		if strings.TrimSpace(sourceType) != "" {
			entry.SourceType = sourceType
		}
		if page >= 0 {
			entry.LastPage = page
		}
		if totalPages > 0 {
			entry.TotalPages = totalPages
		}
		entry.Bookmarked = !entry.Bookmarked
		entry.UpdatedAt = now
		if isWailsPickerPath(cleanPath) {
			entry.Ephemeral = true
		}
		newState = entry.Bookmarked
		updated[idx] = entry
	} else {
		if strings.TrimSpace(title) == "" {
			title = filepath.Base(cleanPath)
		}
		newState = true
		updated = append(updated, models.HistoryEntry{
			ID:         hashPathID(key),
			Title:      title,
			Path:       cleanPath,
			SourceType: sourceType,
			LastPage:   page,
			TotalPages: totalPages,
			UpdatedAt:  now,
			Bookmarked: true,
			Ephemeral:  isWailsPickerPath(cleanPath),
		})
	}

	capped := sortAndCapHistory(updated, s.maxHistory)
	if err := writeJSONAtomic(s.historyPath(), capped); err != nil {
		return false, err
	}
	s.history = capped
	return newState, nil
}

// DeleteHistoryEntry removes a single persisted history entry by path and cleans its cover thumbnail.
func (s *Store) DeleteHistoryEntry(path string) error {
	key := normalizePathKey(path)
	if key == "" {
		return nil
	}

	s.mu.Lock()
	var removedIDs []string
	kept := make([]models.HistoryEntry, 0, len(s.history))
	for _, entry := range s.history {
		if normalizePathKey(entry.Path) == key {
			if entry.ID != "" {
				removedIDs = append(removedIDs, entry.ID)
			}
			continue
		}
		kept = append(kept, entry)
	}
	if len(kept) == len(s.history) {
		s.mu.Unlock()
		return nil
	}

	if err := writeJSONAtomic(s.historyPath(), kept); err != nil {
		s.mu.Unlock()
		return err
	}
	s.history = kept
	s.mu.Unlock()

	if id := hashPathID(key); id != "" {
		removedIDs = append(removedIDs, id)
	}
	for _, id := range removedIDs {
		if coverPath, err := s.CoverFilePath(id); err == nil {
			_ = os.Remove(coverPath)
		}
	}
	return nil
}

// ClearHistory removes all persisted history entries and cached cover thumbnails atomically.
func (s *Store) ClearHistory() error {
	s.mu.Lock()
	empty := []models.HistoryEntry{}
	if err := writeJSONAtomic(s.historyPath(), empty); err != nil {
		s.mu.Unlock()
		return err
	}
	s.history = empty
	s.mu.Unlock()

	_ = s.ClearCovers()
	return nil
}

// HistoryIDForPath returns the deterministic history/cover identifier for a path.
func (s *Store) HistoryIDForPath(path string) string {
	key := normalizePathKey(path)
	if key == "" {
		return ""
	}
	return hashPathID(key)
}

func isValidCoverID(id string) bool {
	if len(id) != 16 {
		return false
	}
	for i := 0; i < len(id); i++ {
		c := id[i]
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')) {
			return false
		}
	}
	return true
}

// CoverFilePath returns the filesystem path for a cached JPEG cover thumbnail.
func (s *Store) CoverFilePath(historyID string) (string, error) {
	if !isValidCoverID(historyID) {
		return "", errors.New("invalid cover identifier")
	}
	return filepath.Join(s.dataDir, coversDirName, historyID+".jpg"), nil
}

// HasCover reports whether a cached cover thumbnail exists on disk.
func (s *Store) HasCover(historyID string) bool {
	p, err := s.CoverFilePath(historyID)
	if err != nil {
		return false
	}
	info, err := os.Stat(p)
	return err == nil && !info.IsDir() && info.Size() > 0
}

// SaveCoverBytes atomically persists a cover JPEG thumbnail for historyID.
func (s *Store) SaveCoverBytes(historyID string, jpegBytes []byte) error {
	if len(jpegBytes) == 0 {
		return nil
	}
	p, err := s.CoverFilePath(historyID)
	if err != nil {
		return err
	}
	return writeFileAtomic(p, jpegBytes)
}

// CoversSizeBytes returns the total byte size of cached cover thumbnails on disk.
func (s *Store) CoversSizeBytes() int64 {
	dir := filepath.Join(s.dataDir, coversDirName)
	entries, err := os.ReadDir(dir)
	if err != nil {
		return 0
	}
	var total int64
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		if info, statErr := entry.Info(); statErr == nil {
			total += info.Size()
		}
	}
	return total
}

// ClearCovers removes all cached cover thumbnails from disk.
func (s *Store) ClearCovers() error {
	return os.RemoveAll(filepath.Join(s.dataDir, coversDirName))
}

func (s *Store) settingsPath() string {
	return filepath.Join(s.dataDir, settingsFileName)
}

func (s *Store) historyPath() string {
	return filepath.Join(s.dataDir, historyFileName)
}

func (s *Store) loadSettingsFromDisk() error {
	raw, err := os.ReadFile(s.settingsPath())
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			s.settings = models.DefaultReaderSettings()
			return nil
		}
		return fmt.Errorf("read settings: %w", err)
	}

	loaded := models.DefaultReaderSettings()
	if len(strings.TrimSpace(string(raw))) == 0 {
		s.settings = loaded
		return nil
	}
	if err := json.Unmarshal(raw, &loaded); err != nil {
		// Fall back safely to defaults on corrupt user file without crashing startup.
		s.settings = models.DefaultReaderSettings()
		return nil
	}
	s.settings = sanitizeSettings(loaded)
	return nil
}

func (s *Store) loadHistoryFromDisk() error {
	raw, err := os.ReadFile(s.historyPath())
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			s.history = []models.HistoryEntry{}
			return nil
		}
		return fmt.Errorf("read history: %w", err)
	}
	if len(strings.TrimSpace(string(raw))) == 0 {
		s.history = []models.HistoryEntry{}
		return nil
	}

	var entries []models.HistoryEntry
	if err := json.Unmarshal(raw, &entries); err != nil {
		s.history = []models.HistoryEntry{}
		return nil
	}
	s.history = sortAndCapHistory(entries, s.maxHistory)
	return nil
}

func sanitizeSettings(in models.ReaderSettings) models.ReaderSettings {
	def := models.DefaultReaderSettings()

	switch in.Language {
	case "en", "fa":
	default:
		in.Language = def.Language
	}

	switch in.Theme {
	case "dark", "light", "amoled":
	default:
		in.Theme = def.Theme
	}

	switch in.FitMode {
	case "width", "height", "original", "custom":
	default:
		in.FitMode = def.FitMode
	}

	switch in.ReaderMode {
	case "webtoon", "single", "double":
	default:
		in.ReaderMode = def.ReaderMode
	}

	switch in.ReadingDirection {
	case "ltr", "rtl":
	default:
		in.ReadingDirection = def.ReadingDirection
	}

	switch in.OrientationLock {
	case "auto", "portrait", "landscape":
	default:
		in.OrientationLock = def.OrientationLock
	}

	if in.Zoom <= 0 {
		in.Zoom = def.Zoom
	} else if in.Zoom < 10 {
		in.Zoom = 10
	} else if in.Zoom > 500 {
		in.Zoom = 500
	}

	if in.PageGap < 0 {
		in.PageGap = 0
	} else if in.PageGap > 200 {
		in.PageGap = 200
	}

	if in.MaxContentWidth <= 0 {
		in.MaxContentWidth = def.MaxContentWidth
	} else if in.MaxContentWidth < 320 {
		in.MaxContentWidth = 320
	} else if in.MaxContentWidth > 4000 {
		in.MaxContentWidth = 4000
	}

	if in.AutoScrollSpeed <= 0 {
		in.AutoScrollSpeed = def.AutoScrollSpeed
	} else if in.AutoScrollSpeed < 20 {
		in.AutoScrollSpeed = 20
	} else if in.AutoScrollSpeed > 2000 {
		in.AutoScrollSpeed = 2000
	}

	if in.Filters.Brightness <= 0 {
		in.Filters.Brightness = def.Filters.Brightness
	} else if in.Filters.Brightness > 300 {
		in.Filters.Brightness = 300
	}
	if in.Filters.Contrast <= 0 {
		in.Filters.Contrast = def.Filters.Contrast
	} else if in.Filters.Contrast > 300 {
		in.Filters.Contrast = 300
	}
	if in.Filters.Warmth < 0 {
		in.Filters.Warmth = 0
	} else if in.Filters.Warmth > 100 {
		in.Filters.Warmth = 100
	}

	if in.WindowWidth < 240 {
		in.WindowWidth = def.WindowWidth
	}
	if in.WindowHeight < 320 {
		in.WindowHeight = def.WindowHeight
	}

	seenRoots := make(map[string]struct{}, len(in.LibraryRoots))
	cleanRoots := make([]string, 0, len(in.LibraryRoots))
	for _, rawRoot := range in.LibraryRoots {
		cleaned := cleanPathValue(rawRoot)
		key := normalizePathKey(cleaned)
		if key == "" {
			continue
		}
		if _, dup := seenRoots[key]; dup {
			continue
		}
		seenRoots[key] = struct{}{}
		cleanRoots = append(cleanRoots, cleaned)
	}
	in.LibraryRoots = cleanRoots

	return in
}

func sortAndCapHistory(entries []models.HistoryEntry, maxEntries int) []models.HistoryEntry {
	if len(entries) == 0 {
		return []models.HistoryEntry{}
	}

	// Deduplicate by normalized path, preserving the newest/bookmarked record.
	dedup := make(map[string]models.HistoryEntry, len(entries))
	for _, entry := range entries {
		key := normalizePathKey(entry.Path)
		if key == "" {
			continue
		}
		if entry.ID == "" {
			entry.ID = hashPathID(key)
		}
		if existing, exists := dedup[key]; exists {
			if existing.Bookmarked {
				entry.Bookmarked = true
			}
			if parseTime(existing.UpdatedAt).After(parseTime(entry.UpdatedAt)) {
				existing.Bookmarked = existing.Bookmarked || entry.Bookmarked
				dedup[key] = existing
				continue
			}
		}
		dedup[key] = entry
	}

	list := make([]models.HistoryEntry, 0, len(dedup))
	for _, entry := range dedup {
		list = append(list, entry)
	}

	sortHistoryNewestFirst(list)

	if maxEntries <= 0 || len(list) <= maxEntries {
		return list
	}

	// Preserve bookmarked entries first, then fill remaining slots with newest reads.
	bookmarked := make([]models.HistoryEntry, 0, len(list))
	regular := make([]models.HistoryEntry, 0, len(list))
	for _, entry := range list {
		if entry.Bookmarked {
			bookmarked = append(bookmarked, entry)
		} else {
			regular = append(regular, entry)
		}
	}

	var kept []models.HistoryEntry
	if len(bookmarked) >= maxEntries {
		kept = append(kept, bookmarked[:maxEntries]...)
	} else {
		kept = append(kept, bookmarked...)
		rem := maxEntries - len(bookmarked)
		if rem > len(regular) {
			rem = len(regular)
		}
		kept = append(kept, regular[:rem]...)
	}

	sortHistoryNewestFirst(kept)
	return kept
}

func sortHistoryNewestFirst(list []models.HistoryEntry) {
	sort.SliceStable(list, func(i, j int) bool {
		ti := parseTime(list[i].UpdatedAt)
		tj := parseTime(list[j].UpdatedAt)
		if !ti.Equal(tj) {
			return ti.After(tj)
		}
		return list[i].Path < list[j].Path
	})
}

func parseTime(raw string) time.Time {
	if raw == "" {
		return time.Time{}
	}
	if t, err := time.Parse(time.RFC3339Nano, raw); err == nil {
		return t
	}
	if t, err := time.Parse(time.RFC3339, raw); err == nil {
		return t
	}
	return time.Time{}
}

func findHistoryIndex(entries []models.HistoryEntry, key string) int {
	for i, entry := range entries {
		if normalizePathKey(entry.Path) == key {
			return i
		}
	}
	return -1
}

func isWailsPickerPath(p string) bool {
	slashed := strings.ToLower(filepath.ToSlash(filepath.Clean(p)))
	return strings.Contains(slashed, "/wails-picker/")
}

// AssociateSAFSource binds Android SAF origin metadata to path and migrates
// any previous entry sharing the same (treeUri, docId) so resuming re-imported
// chapters preserves page progress, bookmark, and cover thumbnail seamlessly.
func (s *Store) AssociateSAFSource(path, treeUri, docId, name string, isDir bool) error {
	cleanPath := cleanPathValue(path)
	key := normalizePathKey(cleanPath)
	treeUri = strings.TrimSpace(treeUri)
	docId = strings.TrimSpace(docId)
	if key == "" || treeUri == "" || docId == "" {
		return nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	updated := make([]models.HistoryEntry, len(s.history))
	copy(updated, s.history)

	oldIdx := -1
	for i, entry := range updated {
		if entry.SafTreeUri == treeUri && entry.SafDocId == docId {
			oldIdx = i
			break
		}
	}

	newID := hashPathID(key)
	newIdx := findHistoryIndex(updated, key)
	if oldIdx >= 0 && oldIdx != newIdx {
		oldEntry := updated[oldIdx]
		if oldEntry.ID != "" && oldEntry.ID != newID && s.HasCover(oldEntry.ID) && !s.HasCover(newID) {
			if srcCover, err := s.CoverFilePath(oldEntry.ID); err == nil {
				if dstCover, err := s.CoverFilePath(newID); err == nil {
					_ = os.MkdirAll(filepath.Dir(dstCover), 0o755)
					_ = os.Rename(srcCover, dstCover)
				}
			}
		}
		if newIdx >= 0 {
			updated[newIdx].SafTreeUri = treeUri
			updated[newIdx].SafDocId = docId
			updated[newIdx].SafName = name
			updated[newIdx].SafIsDir = isDir
			updated[newIdx].Ephemeral = false
			if updated[newIdx].LastPage == 0 && oldEntry.LastPage > 0 {
				updated[newIdx].LastPage = oldEntry.LastPage
				updated[newIdx].ScrollRatio = oldEntry.ScrollRatio
			}
			if oldEntry.Bookmarked {
				updated[newIdx].Bookmarked = true
			}
			if updated[newIdx].CoverURL == "" {
				updated[newIdx].CoverURL = "/manga-media/cover/" + newID + ".jpg"
			}
		} else {
			migrated := oldEntry
			migrated.ID = newID
			migrated.Path = cleanPath
			migrated.SafTreeUri = treeUri
			migrated.SafDocId = docId
			migrated.SafName = name
			migrated.SafIsDir = isDir
			migrated.Ephemeral = false
			if s.HasCover(newID) {
				migrated.CoverURL = "/manga-media/cover/" + newID + ".jpg"
			}
			updated = append(updated, migrated)
		}
		updated = append(updated[:oldIdx], updated[oldIdx+1:]...)
	} else if newIdx >= 0 {
		updated[newIdx].SafTreeUri = treeUri
		updated[newIdx].SafDocId = docId
		updated[newIdx].SafName = name
		updated[newIdx].SafIsDir = isDir
		updated[newIdx].Ephemeral = false
	} else {
		title := strings.TrimSpace(name)
		if title == "" {
			title = filepath.Base(cleanPath)
		} else if !isDir {
			if dot := strings.LastIndex(title, "."); dot > 0 {
				title = title[:dot]
			}
		}
		srcType := "archive"
		if isDir {
			srcType = "folder"
		} else if strings.EqualFold(filepath.Ext(name), ".pdf") {
			srcType = "pdf"
		}
		updated = append(updated, models.HistoryEntry{
			ID:         hashPathID(key),
			Title:      title,
			Path:       cleanPath,
			SourceType: srcType,
			UpdatedAt:  time.Now().UTC().Format(time.RFC3339),
			SafTreeUri: treeUri,
			SafDocId:   docId,
			SafName:    name,
			SafIsDir:   isDir,
		})
	}

	capped := sortAndCapHistory(updated, s.maxHistory)
	if err := writeJSONAtomic(s.historyPath(), capped); err != nil {
		return err
	}
	s.history = capped
	return nil
}

func cleanPathValue(p string) string {
	trimmed := strings.TrimSpace(p)
	if trimmed == "" {
		return ""
	}
	// Preserve virtual URIs if ever passed, clean filesystem paths.
	if strings.Contains(trimmed, "://") {
		return trimmed
	}
	return filepath.Clean(trimmed)
}

func normalizePathKey(p string) string {
	cleaned := cleanPathValue(p)
	if cleaned == "" {
		return ""
	}
	if runtime.GOOS == "windows" {
		return strings.ToLower(cleaned)
	}
	return cleaned
}

func hashPathID(key string) string {
	sum := sha256.Sum256([]byte(key))
	return hex.EncodeToString(sum[:8])
}

// migrateLegacyDataDir non-destructively copies settings and history files from
// the legacy MangaReader data directory when they do not yet exist in targetDir.
func migrateLegacyDataDir(legacyDir, targetDir string) {
	info, err := os.Stat(legacyDir)
	if err != nil || !info.IsDir() {
		return
	}

	for _, name := range []string{settingsFileName, historyFileName} {
		dst := filepath.Join(targetDir, name)
		if _, err := os.Stat(dst); err == nil {
			continue
		} else if !errors.Is(err, os.ErrNotExist) {
			continue
		}

		src := filepath.Join(legacyDir, name)
		srcInfo, err := os.Stat(src)
		if err != nil || srcInfo.IsDir() {
			continue
		}

		data, err := os.ReadFile(src)
		if err != nil {
			continue
		}
		_ = writeFileAtomic(dst, data)
	}
}

func writeJSONAtomic(targetPath string, value any) error {
	payload, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return fmt.Errorf("marshal json: %w", err)
	}
	payload = append(payload, '\n')
	return writeFileAtomic(targetPath, payload)
}

func writeFileAtomic(targetPath string, payload []byte) error {
	dir := filepath.Dir(targetPath)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("ensure dir %q: %w", dir, err)
	}

	tmpFile, err := os.CreateTemp(dir, filepath.Base(targetPath)+".tmp-*")
	if err != nil {
		return fmt.Errorf("create temp file: %w", err)
	}
	tmpPath := tmpFile.Name()

	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()

	if _, err := tmpFile.Write(payload); err != nil {
		_ = tmpFile.Close()
		return fmt.Errorf("write temp file: %w", err)
	}
	if err := tmpFile.Sync(); err != nil {
		_ = tmpFile.Close()
		return fmt.Errorf("sync temp file: %w", err)
	}
	if err := tmpFile.Close(); err != nil {
		return fmt.Errorf("close temp file: %w", err)
	}

	if err := os.Rename(tmpPath, targetPath); err != nil {
		return fmt.Errorf("rename temp file to %q: %w", targetPath, err)
	}

	cleanup = false
	return nil
}

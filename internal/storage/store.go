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
	// DefaultMaxSeriesProfiles bounds persisted per-series reader profiles.
	DefaultMaxSeriesProfiles = 500
	// BackupFormat identifies serialized Koma backup snapshots.
	BackupFormat = "koma-backup"
	// BackupSchemaVersion is the current backup JSON schema version.
	BackupSchemaVersion = 1

	appCompanyDir        = "EMKH_Apps"
	appDataDirName       = "Koma"
	legacyAppDataDirName = "MangaReader"
	settingsFileName     = "settings.json"
	historyFileName      = "history.json"
	profilesFileName     = "profiles.json"
	coversDirName        = "covers"
)

// Store manages atomic JSON persistence for settings, reading history, and per-series profiles.
type Store struct {
	mu          sync.RWMutex
	dataDir     string
	maxHistory  int
	maxProfiles int
	settings    models.ReaderSettings
	history     []models.HistoryEntry
	profiles    map[string]models.SeriesProfile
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
		dataDir:     cleanDir,
		maxHistory:  DefaultMaxHistoryEntries,
		maxProfiles: DefaultMaxSeriesProfiles,
		settings:    models.DefaultReaderSettings(),
		history:     []models.HistoryEntry{},
		profiles:    make(map[string]models.SeriesProfile),
	}

	if err := s.loadSettingsFromDisk(); err != nil {
		return nil, err
	}
	if err := s.loadHistoryFromDisk(); err != nil {
		return nil, err
	}
	if err := s.loadProfilesFromDisk(); err != nil {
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
		out[i].ReadingStatus = EffectiveReadingStatus(out[i])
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
		entry.ReadingStatus = autoAdvanceReadingStatus(entry.ReadingStatus, page, totalPages, scrollRatio)
		updated[idx] = entry
	} else {
		if strings.TrimSpace(title) == "" {
			title = filepath.Base(cleanPath)
		}
		updated = append(updated, models.HistoryEntry{
			ID:            hashPathID(key),
			Title:         title,
			Path:          cleanPath,
			SourceType:    sourceType,
			LastPage:      page,
			TotalPages:    totalPages,
			ScrollRatio:   scrollRatio,
			UpdatedAt:     now,
			Bookmarked:    false,
			ReadingStatus: autoAdvanceReadingStatus("", page, totalPages, scrollRatio),
			Ephemeral:     isWailsPickerPath(cleanPath),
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

// NormalizeReadingStatus validates and canonicalizes a chapter/series reading status.
func NormalizeReadingStatus(raw string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "":
		return "", true
	case "unread":
		return "unread", true
	case "reading":
		return "reading", true
	case "completed":
		return "completed", true
	case "plan":
		return "plan", true
	case "dropped":
		return "dropped", true
	default:
		return "", false
	}
}

// EffectiveReadingStatus resolves explicit status or infers it from reading progress.
func EffectiveReadingStatus(entry models.HistoryEntry) string {
	if norm, ok := NormalizeReadingStatus(entry.ReadingStatus); ok && norm != "" {
		return norm
	}
	if entry.TotalPages > 0 && (entry.LastPage >= entry.TotalPages-1 || entry.ScrollRatio >= 0.96) {
		return "completed"
	}
	if entry.LastPage > 0 || entry.ScrollRatio > 0.02 {
		return "reading"
	}
	return "unread"
}

func autoAdvanceReadingStatus(current string, page, totalPages int, scrollRatio float64) string {
	norm, _ := NormalizeReadingStatus(current)
	isCompleted := totalPages > 0 && (page >= totalPages-1 || scrollRatio >= 0.96)
	switch norm {
	case "dropped", "completed":
		return norm
	case "", "unread", "plan", "reading":
		if isCompleted {
			return "completed"
		}
		if page > 0 || scrollRatio > 0.02 {
			return "reading"
		}
		return norm
	default:
		return norm
	}
}

// SetReadingStatus sets or clears an explicit reading status for path and persists history atomically.
func (s *Store) SetReadingStatus(path, title, sourceType, status string) (string, error) {
	cleanPath := cleanPathValue(path)
	key := normalizePathKey(cleanPath)
	if key == "" {
		return "", errors.New("path cannot be empty")
	}
	norm, ok := NormalizeReadingStatus(status)
	if !ok {
		return "", fmt.Errorf("invalid reading status %q", status)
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
		entry.ReadingStatus = norm
		if norm == "unread" {
			entry.LastPage = 0
			entry.ScrollRatio = 0
		}
		entry.UpdatedAt = now
		updated[idx] = entry
	} else {
		if strings.TrimSpace(title) == "" {
			title = filepath.Base(cleanPath)
		}
		updated = append(updated, models.HistoryEntry{
			ID:            hashPathID(key),
			Title:         title,
			Path:          cleanPath,
			SourceType:    sourceType,
			UpdatedAt:     now,
			ReadingStatus: norm,
			Ephemeral:     isWailsPickerPath(cleanPath),
		})
	}

	capped := sortAndCapHistory(updated, s.maxHistory)
	if err := writeJSONAtomic(s.historyPath(), capped); err != nil {
		return "", err
	}
	s.history = capped
	return norm, nil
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

func (s *Store) profilesPath() string {
	return filepath.Join(s.dataDir, profilesFileName)
}

// GetSeriesProfile returns a saved per-series reader profile if present.
func (s *Store) GetSeriesProfile(key string) (models.SeriesProfile, bool) {
	trimmed := strings.TrimSpace(key)
	if trimmed == "" {
		return models.SeriesProfile{}, false
	}

	s.mu.RLock()
	defer s.mu.RUnlock()

	profile, ok := s.profiles[trimmed]
	return profile, ok
}

// SaveSeriesProfile validates and atomically persists a per-series reader profile.
func (s *Store) SaveSeriesProfile(profile models.SeriesProfile) error {
	clean := sanitizeSeriesProfile(profile)
	if clean.Key == "" {
		return errors.New("series profile key cannot be empty")
	}
	if clean.UpdatedAt == "" {
		clean.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	updated := cloneProfileMap(s.profiles)
	updated[clean.Key] = clean
	capped := capSeriesProfiles(updated, s.maxProfiles)

	if err := writeJSONAtomic(s.profilesPath(), capped); err != nil {
		return err
	}
	s.profiles = capped
	return nil
}

// DeleteSeriesProfile removes a saved per-series reader profile atomically.
func (s *Store) DeleteSeriesProfile(key string) error {
	trimmed := strings.TrimSpace(key)
	if trimmed == "" {
		return nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	if _, exists := s.profiles[trimmed]; !exists {
		return nil
	}
	updated := cloneProfileMap(s.profiles)
	delete(updated, trimmed)

	if err := writeJSONAtomic(s.profilesPath(), updated); err != nil {
		return err
	}
	s.profiles = updated
	return nil
}

// ExportBackup builds a portable snapshot of settings, reading history, and series profiles.
func (s *Store) ExportBackup(appVersion string) models.BackupPayload {
	s.mu.RLock()
	defer s.mu.RUnlock()

	settingsCopy := s.settings
	settingsCopy.LibraryRoots = append([]string{}, s.settings.LibraryRoots...)

	historyCopy := make([]models.HistoryEntry, len(s.history))
	copy(historyCopy, s.history)

	return models.BackupPayload{
		Format:         BackupFormat,
		Version:        BackupSchemaVersion,
		AppVersion:     strings.TrimSpace(appVersion),
		ExportedAt:     time.Now().UTC().Format(time.RFC3339),
		Settings:       settingsCopy,
		History:        historyCopy,
		SeriesProfiles: cloneProfileMap(s.profiles),
	}
}

// ImportBackup restores settings, history, and series profiles using "merge" or "replace".
func (s *Store) ImportBackup(payload models.BackupPayload, mode string) (models.BackupImportResult, error) {
	if strings.TrimSpace(payload.Format) != BackupFormat {
		return models.BackupImportResult{}, errors.New("invalid backup format")
	}
	if payload.Version < 1 || payload.Version > BackupSchemaVersion {
		return models.BackupImportResult{}, fmt.Errorf("unsupported backup version %d", payload.Version)
	}

	normalizedMode := strings.ToLower(strings.TrimSpace(mode))
	if normalizedMode == "" {
		normalizedMode = "merge"
	}
	if normalizedMode != "merge" && normalizedMode != "replace" {
		return models.BackupImportResult{}, fmt.Errorf("unsupported import mode %q", mode)
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	var nextSettings models.ReaderSettings
	var nextHistory []models.HistoryEntry
	var nextProfiles map[string]models.SeriesProfile
	settingsApplied := false

	if normalizedMode == "replace" {
		nextSettings = sanitizeSettings(payload.Settings)
		nextHistory = sortAndCapHistory(payload.History, s.maxHistory)
		rawProfiles := make(map[string]models.SeriesProfile, len(payload.SeriesProfiles))
		for k, p := range payload.SeriesProfiles {
			if p.Key == "" {
				p.Key = k
			}
			clean := sanitizeSeriesProfile(p)
			if clean.Key != "" {
				rawProfiles[clean.Key] = clean
			}
		}
		nextProfiles = capSeriesProfiles(rawProfiles, s.maxProfiles)
		settingsApplied = true
	} else {
		nextSettings = s.settings
		mergedRoots := append([]string{}, s.settings.LibraryRoots...)
		mergedRoots = append(mergedRoots, payload.Settings.LibraryRoots...)
		nextSettings.LibraryRoots = sanitizeLibraryRoots(mergedRoots)
		nextSettings = sanitizeSettings(nextSettings)
		settingsApplied = len(nextSettings.LibraryRoots) != len(s.settings.LibraryRoots)

		combinedHistory := make([]models.HistoryEntry, 0, len(s.history)+len(payload.History))
		combinedHistory = append(combinedHistory, s.history...)
		combinedHistory = append(combinedHistory, payload.History...)
		nextHistory = sortAndCapHistory(combinedHistory, s.maxHistory)

		mergedProfiles := cloneProfileMap(s.profiles)
		for k, p := range payload.SeriesProfiles {
			if p.Key == "" {
				p.Key = k
			}
			clean := sanitizeSeriesProfile(p)
			if clean.Key == "" {
				continue
			}
			if existing, ok := mergedProfiles[clean.Key]; ok {
				if parseTime(existing.UpdatedAt).After(parseTime(clean.UpdatedAt)) {
					continue
				}
			}
			mergedProfiles[clean.Key] = clean
		}
		nextProfiles = capSeriesProfiles(mergedProfiles, s.maxProfiles)
	}

	if normalizedMode == "replace" || settingsApplied {
		if err := writeJSONAtomic(s.settingsPath(), nextSettings); err != nil {
			return models.BackupImportResult{}, err
		}
	}
	if err := writeJSONAtomic(s.historyPath(), nextHistory); err != nil {
		return models.BackupImportResult{}, err
	}
	if err := writeJSONAtomic(s.profilesPath(), nextProfiles); err != nil {
		return models.BackupImportResult{}, err
	}

	s.settings = nextSettings
	s.history = nextHistory
	s.profiles = nextProfiles

	outSettings := nextSettings
	outSettings.LibraryRoots = append([]string{}, nextSettings.LibraryRoots...)
	return models.BackupImportResult{
		Mode:            normalizedMode,
		SettingsApplied: settingsApplied,
		HistoryCount:    len(nextHistory),
		ProfilesCount:   len(nextProfiles),
		Settings:        outSettings,
	}, nil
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

func (s *Store) loadProfilesFromDisk() error {
	raw, err := os.ReadFile(s.profilesPath())
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			s.profiles = make(map[string]models.SeriesProfile)
			return nil
		}
		return fmt.Errorf("read profiles: %w", err)
	}
	if len(strings.TrimSpace(string(raw))) == 0 {
		s.profiles = make(map[string]models.SeriesProfile)
		return nil
	}

	var loaded map[string]models.SeriesProfile
	if err := json.Unmarshal(raw, &loaded); err != nil {
		s.profiles = make(map[string]models.SeriesProfile)
		return nil
	}
	clean := make(map[string]models.SeriesProfile, len(loaded))
	for k, p := range loaded {
		if p.Key == "" {
			p.Key = k
		}
		normalized := sanitizeSeriesProfile(p)
		if normalized.Key != "" {
			clean[normalized.Key] = normalized
		}
	}
	s.profiles = capSeriesProfiles(clean, s.maxProfiles)
	return nil
}

func sanitizeReaderLayout(
	fitMode, readerMode, direction string,
	zoom, autoScrollSpeed float64,
	pageGap, maxContentWidth int,
	filters models.ImageFilters,
) (string, string, string, float64, float64, int, int, models.ImageFilters) {
	def := models.DefaultReaderSettings()

	switch fitMode {
	case "width", "height", "original", "custom":
	default:
		fitMode = def.FitMode
	}

	switch readerMode {
	case "webtoon", "single", "double":
	default:
		readerMode = def.ReaderMode
	}

	switch direction {
	case "ltr", "rtl":
	default:
		direction = def.ReadingDirection
	}

	if zoom <= 0 {
		zoom = def.Zoom
	} else if zoom < 10 {
		zoom = 10
	} else if zoom > 500 {
		zoom = 500
	}

	if pageGap < 0 {
		pageGap = 0
	} else if pageGap > 200 {
		pageGap = 200
	}

	if maxContentWidth <= 0 {
		maxContentWidth = def.MaxContentWidth
	} else if maxContentWidth < 320 {
		maxContentWidth = 320
	} else if maxContentWidth > 4000 {
		maxContentWidth = 4000
	}

	if autoScrollSpeed <= 0 {
		autoScrollSpeed = def.AutoScrollSpeed
	} else if autoScrollSpeed < 20 {
		autoScrollSpeed = 20
	} else if autoScrollSpeed > 2000 {
		autoScrollSpeed = 2000
	}

	if filters.Brightness <= 0 {
		filters.Brightness = def.Filters.Brightness
	} else if filters.Brightness > 300 {
		filters.Brightness = 300
	}
	if filters.Contrast <= 0 {
		filters.Contrast = def.Filters.Contrast
	} else if filters.Contrast > 300 {
		filters.Contrast = 300
	}
	if filters.Warmth < 0 {
		filters.Warmth = 0
	} else if filters.Warmth > 100 {
		filters.Warmth = 100
	}

	return fitMode, readerMode, direction, zoom, autoScrollSpeed, pageGap, maxContentWidth, filters
}

func sanitizeLibraryRoots(roots []string) []string {
	seenRoots := make(map[string]struct{}, len(roots))
	cleanRoots := make([]string, 0, len(roots))
	for _, rawRoot := range roots {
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
	return cleanRoots
}

func sanitizeSeriesProfile(in models.SeriesProfile) models.SeriesProfile {
	in.Key = strings.TrimSpace(in.Key)
	in.Title = strings.TrimSpace(in.Title)
	in.UpdatedAt = strings.TrimSpace(in.UpdatedAt)
	in.FitMode, in.ReaderMode, in.ReadingDirection, in.Zoom, in.AutoScrollSpeed, in.PageGap, in.MaxContentWidth, in.Filters =
		sanitizeReaderLayout(
			in.FitMode,
			in.ReaderMode,
			in.ReadingDirection,
			in.Zoom,
			in.AutoScrollSpeed,
			in.PageGap,
			in.MaxContentWidth,
			in.Filters,
		)
	return in
}

func cloneProfileMap(src map[string]models.SeriesProfile) map[string]models.SeriesProfile {
	out := make(map[string]models.SeriesProfile, len(src))
	for k, v := range src {
		out[k] = v
	}
	return out
}

func capSeriesProfiles(profiles map[string]models.SeriesProfile, maxProfiles int) map[string]models.SeriesProfile {
	if maxProfiles <= 0 || len(profiles) <= maxProfiles {
		return profiles
	}
	list := make([]models.SeriesProfile, 0, len(profiles))
	for _, p := range profiles {
		list = append(list, p)
	}
	sort.SliceStable(list, func(i, j int) bool {
		ti := parseTime(list[i].UpdatedAt)
		tj := parseTime(list[j].UpdatedAt)
		if !ti.Equal(tj) {
			return ti.After(tj)
		}
		return list[i].Key < list[j].Key
	})
	kept := make(map[string]models.SeriesProfile, maxProfiles)
	for _, p := range list[:maxProfiles] {
		kept[p.Key] = p
	}
	return kept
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

	switch in.OrientationLock {
	case "auto", "portrait", "landscape":
	default:
		in.OrientationLock = def.OrientationLock
	}

	in.FitMode, in.ReaderMode, in.ReadingDirection, in.Zoom, in.AutoScrollSpeed, in.PageGap, in.MaxContentWidth, in.Filters =
		sanitizeReaderLayout(
			in.FitMode,
			in.ReaderMode,
			in.ReadingDirection,
			in.Zoom,
			in.AutoScrollSpeed,
			in.PageGap,
			in.MaxContentWidth,
			in.Filters,
		)

	if in.WindowWidth < 240 {
		in.WindowWidth = def.WindowWidth
	}
	if in.WindowHeight < 320 {
		in.WindowHeight = def.WindowHeight
	}

	in.LibraryRoots = sanitizeLibraryRoots(in.LibraryRoots)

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
		if norm, ok := NormalizeReadingStatus(entry.ReadingStatus); ok {
			entry.ReadingStatus = norm
		} else {
			entry.ReadingStatus = ""
		}
		if existing, exists := dedup[key]; exists {
			if existing.Bookmarked {
				entry.Bookmarked = true
			}
			if parseTime(existing.UpdatedAt).After(parseTime(entry.UpdatedAt)) {
				existing.Bookmarked = existing.Bookmarked || entry.Bookmarked
				if existing.ReadingStatus == "" {
					existing.ReadingStatus = entry.ReadingStatus
				}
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

	// Preserve bookmarked and status-tagged entries first, then fill remaining slots with newest reads.
	bookmarked := make([]models.HistoryEntry, 0, len(list))
	regular := make([]models.HistoryEntry, 0, len(list))
	for _, entry := range list {
		if entry.Bookmarked || entry.ReadingStatus != "" {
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

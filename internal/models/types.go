package models

// ChapterSummary describes a loaded chapter (folder, archive, or loose image selection).
type ChapterSummary struct {
	ID              string  `json:"id"`
	Title           string  `json:"title"`
	Path            string  `json:"path"`
	ParentDir       string  `json:"parentDir"`
	SourceType      string  `json:"sourceType"` // "folder" | "archive" | "images" | "pdf"
	Extension       string  `json:"extension"`
	PageCount       int     `json:"pageCount"`
	SizeBytes       int64   `json:"sizeBytes"`
	LastPage        int     `json:"lastPage"`
	LastScrollRatio float64 `json:"lastScrollRatio"`
	CoverURL        string  `json:"coverUrl,omitempty"`
	ReadingStatus   string  `json:"readingStatus,omitempty"`
	SeriesKey       string  `json:"seriesKey,omitempty"`
	SeriesTitle     string  `json:"seriesTitle,omitempty"`
}

// PageInfo describes a single page served through the local media handler.
type PageInfo struct {
	Index     int    `json:"index"`
	Name      string `json:"name"`
	URL       string `json:"url"`
	Width     int    `json:"width"`
	Height    int    `json:"height"`
	SizeBytes int64  `json:"sizeBytes"`
}

// PageDimension describes the intrinsic width and height of a page.
type PageDimension struct {
	Width  int `json:"width"`
	Height int `json:"height"`
}

// SiblingChapter describes an adjacent chapter discovered in the same directory.
type SiblingChapter struct {
	Path       string `json:"path"`
	Title      string `json:"title"`
	SourceType string `json:"sourceType"`
	Extension  string `json:"extension"`
	IsCurrent  bool   `json:"isCurrent"`
	Index      int    `json:"index"`
	LastPage      int    `json:"lastPage,omitempty"`
	TotalPages    int    `json:"totalPages,omitempty"`
	Completed     bool   `json:"completed,omitempty"`
	ReadingStatus string `json:"readingStatus,omitempty"`
	CoverURL      string `json:"coverUrl,omitempty"`
}

// LibraryEntry represents a comic, chapter, PDF, or series folder inside a library directory.
type LibraryEntry struct {
	ID            string `json:"id"`
	Title         string `json:"title"`
	Path          string `json:"path"`
	RootPath      string `json:"rootPath"`
	Kind          string `json:"kind"` // "series" | "folder" | "archive" | "pdf"
	Extension     string `json:"extension,omitempty"`
	ItemCount     int    `json:"itemCount,omitempty"`
	CoverURL      string `json:"coverUrl,omitempty"`
	CoverTarget   string `json:"coverTarget,omitempty"`
	NeedsPdfCover bool   `json:"needsPdfCover,omitempty"`
	PdfID         string `json:"pdfId,omitempty"`
	SizeBytes     int64  `json:"sizeBytes,omitempty"`
	ModifiedAt    string `json:"modifiedAt,omitempty"`
	LastPage      int    `json:"lastPage,omitempty"`
	TotalPages    int    `json:"totalPages,omitempty"`
	Bookmarked    bool   `json:"bookmarked,omitempty"`
	Completed     bool   `json:"completed,omitempty"`
	ReadingStatus string `json:"readingStatus,omitempty"`
}

// LibraryScanResult returns the configured library roots and scanned entries for a directory.
type LibraryScanResult struct {
	Roots   []string       `json:"roots"`
	Current string         `json:"current"`
	Entries []LibraryEntry `json:"entries"`
	Errors  []string       `json:"errors"`
}

// OpenProgressEvent reports backend loading progress when opening folders or archives.
type OpenProgressEvent struct {
	Stage   string `json:"stage"` // "scan" | "archive" | "done"
	Current int    `json:"current"`
	Total   int    `json:"total"`
	Label   string `json:"label"`
}

// CoverReadyEvent notifies the frontend when a comic's first-page cover thumbnail is persisted.
type CoverReadyEvent struct {
	Path     string `json:"path"`
	CoverID  string `json:"coverId"`
	CoverURL string `json:"coverUrl"`
}

// StorageStats reports in-memory cache and disk thumbnail cache sizes.
type StorageStats struct {
	CachePages  int   `json:"cachePages"`
	CacheBytes  int64 `json:"cacheBytes"`
	CoversBytes int64 `json:"coversBytes"`
}

// ChapterContent holds the full payload for the active chapter.
type ChapterContent struct {
	Chapter       ChapterSummary   `json:"chapter"`
	Pages         []PageInfo       `json:"pages"`
	Siblings      []SiblingChapter `json:"siblings"`
	LoadMs        int64            `json:"loadMs"`
	SeriesProfile *SeriesProfile   `json:"seriesProfile,omitempty"`
}

// OpenResult is returned when opening files, folders, or sibling chapters.
type OpenResult struct {
	Chapters []ChapterSummary `json:"chapters"`
	Active   *ChapterContent  `json:"active"`
	Errors   []string         `json:"errors"`
}

// ImageFilters holds visual adjustments applied to manga pages.
type ImageFilters struct {
	Brightness float64 `json:"brightness"` // Percentage, default 100
	Contrast   float64 `json:"contrast"`   // Percentage, default 100
	Warmth     float64 `json:"warmth"`     // Percentage 0-100, default 0
	Grayscale  bool    `json:"grayscale"`
	Invert     bool    `json:"invert"`
}

// ReaderSettings persists user preferences and window geometry.
type ReaderSettings struct {
	Language             string       `json:"language"`         // "en" | "fa"
	Theme                string       `json:"theme"`            // "dark" | "light" | "amoled"
	Zoom                 float64      `json:"zoom"`             // Percentage, default 100
	FitMode              string       `json:"fitMode"`          // "width" | "height" | "original" | "custom"
	ReaderMode           string       `json:"readerMode"`       // "webtoon" | "single" | "double"
	ReadingDirection     string       `json:"readingDirection"` // "ltr" | "rtl"
	PageGap              int          `json:"pageGap"`
	MaxContentWidth      int          `json:"maxContentWidth"`
	AutoScrollSpeed      float64      `json:"autoScrollSpeed"`
	AutoDiscoverSiblings bool         `json:"autoDiscoverSiblings"`
	AutoNextChapter      bool         `json:"autoNextChapter"`
	PerSeriesProfiles    bool         `json:"perSeriesProfiles"`
	ShowPageNumbers      bool         `json:"showPageNumbers"`
	KeepScreenOn         bool         `json:"keepScreenOn"`
	VolumeKeyPaging      bool         `json:"volumeKeyPaging"`
	ImmersiveMode        bool         `json:"immersiveMode"`
	ShowStatusOverlay    bool         `json:"showStatusOverlay"`
	OrientationLock      string       `json:"orientationLock"` // "auto" | "portrait" | "landscape"
	Glassmorphism        bool         `json:"glassmorphism"`
	SidebarOpen          bool         `json:"sidebarOpen"`
	LibraryRoots         []string     `json:"libraryRoots"`
	Filters              ImageFilters `json:"filters"`
	WindowWidth          int          `json:"windowWidth"`
	WindowHeight         int          `json:"windowHeight"`
	WindowMaximized      bool         `json:"windowMaximized"`
}

// HistoryEntry records reading progress and bookmark status for a path.
type HistoryEntry struct {
	ID          string  `json:"id"`
	Title       string  `json:"title"`
	Path        string  `json:"path"`
	SourceType  string  `json:"sourceType"`
	LastPage    int     `json:"lastPage"`
	TotalPages  int     `json:"totalPages"`
	ScrollRatio float64 `json:"scrollRatio"`
	UpdatedAt     string  `json:"updatedAt"` // RFC3339 timestamp
	Bookmarked    bool    `json:"bookmarked"`
	ReadingStatus string  `json:"readingStatus,omitempty"`
	CoverURL      string  `json:"coverUrl,omitempty"`
	Ephemeral   bool    `json:"ephemeral,omitempty"`
	Missing     bool    `json:"missing,omitempty"`
	SafTreeUri  string  `json:"safTreeUri,omitempty"`
	SafDocId    string  `json:"safDocId,omitempty"`
	SafName     string  `json:"safName,omitempty"`
	SafIsDir    bool    `json:"safIsDir,omitempty"`
}

// AppInfo exposes application metadata and local data paths.
type AppInfo struct {
	Name        string `json:"name"`
	Version     string `json:"version"`
	DataDir     string `json:"dataDir"`
	GithubURL   string `json:"githubUrl"`
	TelegramURL string `json:"telegramUrl"`
	DonateURL   string `json:"donateUrl"`
	Author      string `json:"author"`
}

// PlatformInfo describes runtime OS capabilities exposed to the frontend.
type PlatformInfo struct {
	OS                string `json:"os"`
	IsMobile          bool   `json:"isMobile"`
	CanPickFolder     bool   `json:"canPickFolder"`
	CanOpenDataFolder bool   `json:"canOpenDataFolder"`
}

// DefaultReaderSettings returns baseline settings for first launch.
func DefaultReaderSettings() ReaderSettings {
	return ReaderSettings{
		Language:             "en",
		Theme:                "dark",
		Zoom:                 100,
		FitMode:              "width",
		ReaderMode:           "webtoon",
		ReadingDirection:     "rtl",
		PageGap:              0,
		MaxContentWidth:      960,
		AutoScrollSpeed:      140,
		AutoDiscoverSiblings: true,
		AutoNextChapter:      false,
		PerSeriesProfiles:    true,
		ShowPageNumbers:      true,
		KeepScreenOn:         true,
		VolumeKeyPaging:      true,
		ImmersiveMode:        true,
		ShowStatusOverlay:    false,
		OrientationLock:      "auto",
		Glassmorphism:        true,
		SidebarOpen:          true,
		LibraryRoots:         []string{},
		Filters: ImageFilters{
			Brightness: 100,
			Contrast:   100,
			Warmth:     0,
			Grayscale:  false,
			Invert:     false,
		},
		WindowWidth:     1360,
		WindowHeight:    860,
		WindowMaximized: false,
	}
}

// SeriesProfile stores per-series reader layout and comfort overrides.
type SeriesProfile struct {
	Key              string       `json:"key"`
	Title            string       `json:"title,omitempty"`
	ReaderMode       string       `json:"readerMode"`
	ReadingDirection string       `json:"readingDirection"`
	FitMode          string       `json:"fitMode"`
	Zoom             float64      `json:"zoom"`
	PageGap          int          `json:"pageGap"`
	MaxContentWidth  int          `json:"maxContentWidth"`
	AutoScrollSpeed  float64      `json:"autoScrollSpeed"`
	CoverOffset      bool         `json:"coverOffset,omitempty"`
	Filters          ImageFilters `json:"filters"`
	UpdatedAt        string       `json:"updatedAt"`
}

// BackupPayload is the portable JSON snapshot of Koma user data.
type BackupPayload struct {
	Format         string                   `json:"format"`
	Version        int                      `json:"version"`
	AppVersion     string                   `json:"appVersion"`
	ExportedAt     string                   `json:"exportedAt"`
	Settings       ReaderSettings           `json:"settings"`
	History        []HistoryEntry           `json:"history"`
	SeriesProfiles map[string]SeriesProfile `json:"seriesProfiles,omitempty"`
}

// BackupImportResult summarizes what was restored from a backup file.
type BackupImportResult struct {
	Mode            string         `json:"mode"`
	SettingsApplied bool           `json:"settingsApplied"`
	HistoryCount    int            `json:"historyCount"`
	ProfilesCount   int            `json:"profilesCount"`
	Settings        ReaderSettings `json:"settings"`
}

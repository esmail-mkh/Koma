export type Language = 'en' | 'fa'
export type Theme = 'dark' | 'light' | 'amoled'
export type FitMode = 'width' | 'height' | 'original' | 'custom'
export type ReaderMode = 'webtoon' | 'single' | 'double'
export type ReadingDirection = 'ltr' | 'rtl'
export type ReadingStatus = 'unread' | 'reading' | 'completed' | 'plan' | 'dropped'
export type OrientationLock = 'auto' | 'portrait' | 'landscape'
export type SourceType = 'folder' | 'archive' | 'images' | 'pdf'

export interface ImageFilters {
  brightness: number // 50..150, default 100
  contrast: number   // 50..150, default 100
  warmth: number     // 0..80, default 0
  grayscale: boolean
  invert: boolean
}

export interface ReaderSettings {
  language: Language
  theme: Theme
  zoom: number // 25..300
  fitMode: FitMode
  readerMode: ReaderMode
  readingDirection: ReadingDirection
  pageGap: number
  maxContentWidth: number
  autoScrollSpeed: number // px/s, default 140
  autoDiscoverSiblings: boolean
  autoNextChapter: boolean
  perSeriesProfiles: boolean
  showPageNumbers: boolean
  keepScreenOn: boolean
  volumeKeyPaging: boolean
  immersiveMode: boolean
  showStatusOverlay: boolean
  orientationLock: OrientationLock
  glassmorphism: boolean
  sidebarOpen: boolean
  libraryRoots: string[]
  filters: ImageFilters
  windowWidth: number
  windowHeight: number
  windowMaximized: boolean
}

export interface ChapterSummary {
  id: string
  title: string
  path: string
  parentDir: string
  sourceType: string
  extension: string
  pageCount: number
  sizeBytes: number
  lastPage: number
  lastScrollRatio: number
  coverUrl?: string
  readingStatus?: ReadingStatus | ''
  seriesKey?: string
  seriesTitle?: string
}

export interface PageDimension {
  width: number
  height: number
}

export interface PageInfo {
  index: number
  name: string
  url: string
  width: number
  height: number
  sizeBytes: number
}

export interface SiblingChapter {
  path: string
  title: string
  sourceType: string
  extension: string
  isCurrent: boolean
  index: number
  lastPage?: number
  totalPages?: number
  completed?: boolean
  readingStatus?: ReadingStatus | ''
  coverUrl?: string
}

export interface LibraryEntry {
  id: string
  title: string
  path: string
  rootPath: string
  kind: 'series' | 'folder' | 'archive' | 'pdf' | string
  extension?: string
  itemCount?: number
  coverUrl?: string
  coverTarget?: string
  needsPdfCover?: boolean
  pdfId?: string
  sizeBytes?: number
  modifiedAt?: string
  lastPage?: number
  totalPages?: number
  bookmarked?: boolean
  completed?: boolean
  readingStatus?: ReadingStatus | ''
}

export interface LibraryScanResult {
  roots: string[]
  current: string
  entries: LibraryEntry[]
  errors: string[]
}

export interface CoverReadyEvent {
  path: string
  coverId: string
  coverUrl: string
}

export interface SeriesProfile {
  key: string
  title?: string
  readerMode: ReaderMode
  readingDirection: ReadingDirection
  fitMode: FitMode
  zoom: number
  pageGap: number
  maxContentWidth: number
  autoScrollSpeed: number
  coverOffset?: boolean
  filters: ImageFilters
  updatedAt: string
}

export type BackupImportMode = 'merge' | 'replace'

export interface BackupImportResult {
  mode: BackupImportMode | string
  settingsApplied: boolean
  historyCount: number
  profilesCount: number
  settings: ReaderSettings
}

export interface ChapterContent {
  chapter: ChapterSummary
  pages: PageInfo[]
  siblings: SiblingChapter[]
  loadMs: number
  seriesProfile?: SeriesProfile | null
}

export interface OpenResult {
  chapters: ChapterSummary[]
  active?: ChapterContent
  errors: string[]
}

export interface HistoryEntry {
  id: string
  title: string
  path: string
  sourceType: string
  lastPage: number
  totalPages: number
  scrollRatio: number
  updatedAt: string
  bookmarked: boolean
  readingStatus?: ReadingStatus | ''
  coverUrl?: string
  ephemeral?: boolean
  missing?: boolean
  safTreeUri?: string
  safDocId?: string
  safName?: string
  safIsDir?: boolean
}

export interface AndroidBatteryInfo {
  level: number
  state: string
  lowPowerMode: boolean
}

export interface OpenProgressEvent {
  stage: 'scan' | 'archive' | 'done' | string
  current: number
  total: number
  label: string
}

export interface StorageStats {
  cachePages: number
  cacheBytes: number
  coversBytes: number
}

export interface AndroidLibraryRoot {
  uri: string
  name: string
  docId: string
}

export interface AndroidLibraryEntry {
  docId: string
  name: string
  isDir: boolean
  ext: string
  sizeBytes: number
}

export interface AndroidImportProgress {
  requestId: string
  copiedBytes: number
  totalBytes: number
  filesCopied: number
  totalFiles: number
  label: string
}

export interface TempCacheStats {
  bytes: number
  files: number
}

export interface AppInfo {
  name: string
  version: string
  dataDir: string
  githubUrl: string
  telegramUrl: string
  donateUrl: string
  author: string
}

export interface PlatformInfo {
  os: string
  isMobile: boolean
  canPickFolder: boolean
  canOpenDataFolder: boolean
}

export interface ToastMessage {
  id: string
  kind: 'info' | 'success' | 'error' | 'warning'
  message: string
  actionLabel?: string
  onAction?: () => void
}

export type ActiveModal = 'none' | 'about' | 'shortcuts' | 'library'

export const DEFAULT_FILTERS: ImageFilters = {
  brightness: 100,
  contrast: 100,
  warmth: 0,
  grayscale: false,
  invert: false,
}

export const DEFAULT_SETTINGS: ReaderSettings = {
  language: 'en',
  theme: 'dark',
  zoom: 100,
  fitMode: 'width',
  readerMode: 'webtoon',
  readingDirection: 'rtl',
  pageGap: 0,
  maxContentWidth: 960,
  autoScrollSpeed: 140,
  autoDiscoverSiblings: true,
  autoNextChapter: false,
  perSeriesProfiles: true,
  showPageNumbers: true,
  keepScreenOn: true,
  volumeKeyPaging: true,
  immersiveMode: true,
  showStatusOverlay: false,
  orientationLock: 'auto',
  glassmorphism: true,
  sidebarOpen: true,
  libraryRoots: [],
  filters: { ...DEFAULT_FILTERS },
  windowWidth: 1360,
  windowHeight: 860,
  windowMaximized: false,
}

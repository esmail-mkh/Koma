export type Language = 'en' | 'fa'
export type Theme = 'dark' | 'light'
export type FitMode = 'width' | 'height' | 'original' | 'custom'
export type ReaderMode = 'webtoon' | 'single' | 'double'
export type ReadingDirection = 'ltr' | 'rtl'
export type SourceType = 'folder' | 'archive' | 'images'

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
  showPageNumbers: boolean
  sidebarOpen: boolean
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
}

export interface ChapterContent {
  chapter: ChapterSummary
  pages: PageInfo[]
  siblings: SiblingChapter[]
  loadMs: number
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
}

export interface AppInfo {
  name: string
  version: string
  dataDir: string
  githubUrl: string
  telegramUrl: string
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
}

export type ActiveModal = 'none' | 'about' | 'shortcuts'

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
  showPageNumbers: true,
  sidebarOpen: true,
  filters: { ...DEFAULT_FILTERS },
  windowWidth: 1360,
  windowHeight: 860,
  windowMaximized: false,
}

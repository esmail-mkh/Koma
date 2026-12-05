import { Events } from '@wailsio/runtime'
import { KomaService } from '../../bindings/manga-reader'
import type * as WailsModels from '../../bindings/manga-reader/internal/models'
import {
  AndroidBatteryInfo,
  AndroidImportProgress,
  AndroidLibraryEntry,
  AndroidLibraryRoot,
  AppInfo,
  BackupImportMode,
  BackupImportResult,
  ChapterContent,
  ChapterSummary,
  CoverReadyEvent,
  DEFAULT_FILTERS,
  DEFAULT_SETTINGS,
  HistoryEntry,
  LibraryScanResult,
  OpenProgressEvent,
  OpenResult,
  PageDimension,
  PageInfo,
  PlatformInfo,
  ReaderSettings,
  ReadingStatus,
  SeriesProfile,
  StorageStats,
  TempCacheStats,
  Theme,
} from '../types/reader'
import { pdfEngine } from '../pdf/pdfEngine'

const LS_SETTINGS_KEY = 'mr_browser_settings_v1'
const LS_HISTORY_KEY = 'mr_browser_history_v1'
const LS_PROFILES_KEY = 'mr_browser_profiles_v1'

export interface PendingIntentFilesPayload {
  paths: string[]
  errors: string[]
  loading: boolean
}

export const DEFAULT_APP_INFO: AppInfo = {
  name: 'Koma',
  version: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.2.3',
  dataDir: 'Documents\\EMKH_Apps\\Koma',
  githubUrl: 'https://github.com/esmail-mkh',
  telegramUrl: 'https://t.me/EsMailMKH',
  donateUrl: 'https://daramet.com/esmailmkh',
  author: 'E.MKH',
}

export function isWailsEnv(): boolean {
  if (typeof window === 'undefined') return false
  const win = window as unknown as {
    chrome?: { webview?: { postMessage?: unknown } }
    webkit?: { messageHandlers?: { external?: { postMessage?: unknown } } }
    wails?: { invoke?: unknown; invokeAsync?: unknown }
    _wails?: { environment?: unknown }
  }
  return Boolean(
    win._wails?.environment ||
      win.chrome?.webview?.postMessage ||
      win.webkit?.messageHandlers?.external?.postMessage ||
      win.wails?.invoke ||
      win.wails?.invokeAsync,
  )
}

export function isWailsRuntimeEnv(): boolean {
  return isWailsEnv()
}

function normalizeSeriesProfile(
  raw: WailsModels.SeriesProfile | Partial<SeriesProfile> | null | undefined,
): SeriesProfile | null {
  if (!raw || !raw.key) return null
  return {
    key: raw.key,
    title: raw.title || undefined,
    readerMode:
      raw.readerMode === 'webtoon' ||
      raw.readerMode === 'single' ||
      raw.readerMode === 'double'
        ? raw.readerMode
        : DEFAULT_SETTINGS.readerMode,
    readingDirection: raw.readingDirection === 'ltr' ? 'ltr' : 'rtl',
    fitMode:
      raw.fitMode === 'width' ||
      raw.fitMode === 'height' ||
      raw.fitMode === 'original' ||
      raw.fitMode === 'custom'
        ? raw.fitMode
        : DEFAULT_SETTINGS.fitMode,
    zoom: typeof raw.zoom === 'number' && raw.zoom > 0 ? raw.zoom : DEFAULT_SETTINGS.zoom,
    pageGap: typeof raw.pageGap === 'number' ? raw.pageGap : DEFAULT_SETTINGS.pageGap,
    maxContentWidth:
      typeof raw.maxContentWidth === 'number'
        ? raw.maxContentWidth
        : DEFAULT_SETTINGS.maxContentWidth,
    autoScrollSpeed:
      typeof raw.autoScrollSpeed === 'number' && raw.autoScrollSpeed >= 20
        ? raw.autoScrollSpeed
        : DEFAULT_SETTINGS.autoScrollSpeed,
    coverOffset: Boolean(raw.coverOffset),
    filters: {
      brightness:
        typeof raw.filters?.brightness === 'number' ? raw.filters.brightness : 100,
      contrast: typeof raw.filters?.contrast === 'number' ? raw.filters.contrast : 100,
      warmth: typeof raw.filters?.warmth === 'number' ? raw.filters.warmth : 0,
      grayscale: Boolean(raw.filters?.grayscale),
      invert: Boolean(raw.filters?.invert),
    },
    updatedAt: raw.updatedAt || '',
  }
}

function normalizeReadingStatus(raw: string | undefined): ReadingStatus | '' {
  switch (raw) {
    case 'unread':
    case 'reading':
    case 'completed':
    case 'plan':
    case 'dropped':
      return raw
    default:
      return ''
  }
}

function normalizeChapterSummary(raw: WailsModels.ChapterSummary): ChapterSummary {
  return {
    ...raw,
    readingStatus: normalizeReadingStatus(raw.readingStatus),
  }
}

function normalizeChapterContent(
  raw: WailsModels.ChapterContent | null | undefined,
): ChapterContent | undefined {
  if (!raw) return undefined
  return {
    chapter: normalizeChapterSummary(raw.chapter),
    pages: Array.isArray(raw.pages) ? raw.pages : [],
    siblings: Array.isArray(raw.siblings)
      ? raw.siblings.map((sib) => ({
          ...sib,
          readingStatus: normalizeReadingStatus(sib.readingStatus),
        }))
      : [],
    loadMs: raw.loadMs ?? 0,
    seriesProfile: normalizeSeriesProfile(raw.seriesProfile),
  }
}

function normalizeOpenResult(
  raw: WailsModels.OpenResult | null | undefined,
): OpenResult | null {
  if (!raw) return null
  return {
    chapters: Array.isArray(raw.chapters)
      ? raw.chapters.map(normalizeChapterSummary)
      : [],
    active: normalizeChapterContent(raw.active),
    errors: Array.isArray(raw.errors) ? raw.errors : [],
  }
}

function normalizeSettings(raw: Partial<ReaderSettings> | null | undefined): ReaderSettings {
  if (!raw) return { ...DEFAULT_SETTINGS, filters: { ...DEFAULT_FILTERS } }
  const theme: Theme =
    raw.theme === 'light' || raw.theme === 'amoled' ? raw.theme : 'dark'
  return {
    language: raw.language === 'fa' ? 'fa' : 'en',
    theme,
    zoom: typeof raw.zoom === 'number' && raw.zoom > 0 ? raw.zoom : 100,
    fitMode:
      raw.fitMode === 'width' ||
      raw.fitMode === 'height' ||
      raw.fitMode === 'original' ||
      raw.fitMode === 'custom'
        ? raw.fitMode
        : 'width',
    readerMode:
      raw.readerMode === 'webtoon' ||
      raw.readerMode === 'single' ||
      raw.readerMode === 'double'
        ? raw.readerMode
        : 'webtoon',
    readingDirection: raw.readingDirection === 'ltr' ? 'ltr' : 'rtl',
    pageGap: typeof raw.pageGap === 'number' ? raw.pageGap : DEFAULT_SETTINGS.pageGap,
    maxContentWidth:
      typeof raw.maxContentWidth === 'number' ? raw.maxContentWidth : 960,
    autoScrollSpeed:
      typeof raw.autoScrollSpeed === 'number' && raw.autoScrollSpeed >= 20
        ? raw.autoScrollSpeed
        : 140,
    autoDiscoverSiblings:
      typeof raw.autoDiscoverSiblings === 'boolean' ? raw.autoDiscoverSiblings : true,
    autoNextChapter: Boolean(raw.autoNextChapter),
    perSeriesProfiles:
      typeof raw.perSeriesProfiles === 'boolean' ? raw.perSeriesProfiles : true,
    showPageNumbers:
      typeof raw.showPageNumbers === 'boolean' ? raw.showPageNumbers : true,
    keepScreenOn:
      typeof raw.keepScreenOn === 'boolean' ? raw.keepScreenOn : true,
    volumeKeyPaging:
      typeof raw.volumeKeyPaging === 'boolean' ? raw.volumeKeyPaging : true,
    immersiveMode:
      typeof raw.immersiveMode === 'boolean' ? raw.immersiveMode : true,
    showStatusOverlay: Boolean(raw.showStatusOverlay),
    orientationLock:
      raw.orientationLock === 'portrait' || raw.orientationLock === 'landscape'
        ? raw.orientationLock
        : 'auto',
    glassmorphism:
      typeof raw.glassmorphism === 'boolean' ? raw.glassmorphism : true,
    sidebarOpen: typeof raw.sidebarOpen === 'boolean' ? raw.sidebarOpen : true,
    libraryRoots: Array.isArray(raw.libraryRoots)
      ? raw.libraryRoots.filter((r): r is string => typeof r === 'string' && r.length > 0)
      : [],
    filters: {
      brightness:
        typeof raw.filters?.brightness === 'number' ? raw.filters.brightness : 100,
      contrast: typeof raw.filters?.contrast === 'number' ? raw.filters.contrast : 100,
      warmth: typeof raw.filters?.warmth === 'number' ? raw.filters.warmth : 0,
      grayscale: Boolean(raw.filters?.grayscale),
      invert: Boolean(raw.filters?.invert),
    },
    windowWidth: typeof raw.windowWidth === 'number' ? raw.windowWidth : 1360,
    windowHeight: typeof raw.windowHeight === 'number' ? raw.windowHeight : 860,
    windowMaximized: Boolean(raw.windowMaximized),
  }
}

// Browser-only demo generator when running `npm run dev` outside Wails
const browserChapterCache = new Map<string, ChapterContent>()
const browserChapterList: ChapterSummary[] = []

function makeDemoSvgDataUrl(pageNum: number, chapterTitle: string, total: number): string {
  const hue = (pageNum * 27 + 220) % 360
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1280" viewBox="0 0 800 1280">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#111827"/>
        <stop offset="100%" stop-color="hsl(${hue}, 38%, 16%)"/>
      </linearGradient>
    </defs>
    <rect width="800" height="1280" fill="url(#g)"/>
    <rect x="40" y="40" width="720" height="560" rx="16" fill="#0f172a" stroke="rgba(255,255,255,0.16)" stroke-width="3"/>
    <rect x="40" y="630" width="340" height="590" rx="16" fill="#1e293b" stroke="rgba(255,255,255,0.16)" stroke-width="3"/>
    <rect x="410" y="630" width="350" height="590" rx="16" fill="#172033" stroke="rgba(255,255,255,0.16)" stroke-width="3"/>
    <circle cx="400" cy="310" r="130" fill="hsl(${hue}, 70%, 58%)" opacity="0.22"/>
    <text x="400" y="300" text-anchor="middle" fill="#f8fafc" font-family="sans-serif" font-size="44" font-weight="700">${chapterTitle}</text>
    <text x="400" y="365" text-anchor="middle" fill="#94a3b8" font-family="monospace" font-size="28">PAGE ${pageNum} / ${total}</text>
    <text x="210" y="930" text-anchor="middle" fill="#cbd5e1" font-family="sans-serif" font-size="24">Panel A</text>
    <text x="585" y="930" text-anchor="middle" fill="#cbd5e1" font-family="sans-serif" font-size="24">Panel B</text>
  </svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

export function createBrowserDemoResult(): OpenResult {
  const chapters: ChapterSummary[] = [1, 2].map((chNum) => {
    const id = `demo-ch-${chNum}`
    const title = `Demo Chapter 0${chNum}`
    const total = chNum === 1 ? 8 : 6
    const summary: ChapterSummary = {
      id,
      title,
      path: `/demo/Chapter 0${chNum}`,
      parentDir: '/demo',
      sourceType: 'folder',
      extension: '',
      pageCount: total,
      sizeBytes: total * 180000,
      lastPage: 0,
      lastScrollRatio: 0,
    }
    const pages: PageInfo[] = Array.from({ length: total }, (_, idx) => ({
      index: idx,
      name: `${String(idx + 1).padStart(3, '0')}.svg`,
      url: makeDemoSvgDataUrl(idx + 1, title, total),
      width: 800,
      height: 1280,
      sizeBytes: 180000,
    }))
    browserChapterCache.set(id, {
      chapter: summary,
      pages,
      siblings: [
        {
          path: '/demo/Chapter 01',
          title: 'Demo Chapter 01',
          sourceType: 'folder',
          extension: '',
          isCurrent: chNum === 1,
          index: 0,
        },
        {
          path: '/demo/Chapter 02',
          title: 'Demo Chapter 02',
          sourceType: 'folder',
          extension: '',
          isCurrent: chNum === 2,
          index: 1,
        },
      ],
      loadMs: 4,
    })
    return summary
  })

  browserChapterList.splice(0, browserChapterList.length, ...chapters)
  return {
    chapters: [...browserChapterList],
    active: browserChapterCache.get('demo-ch-1'),
    errors: [],
  }
}

export function createBrowserFilesResult(files: File[]): OpenResult {
  const sorted = [...files].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true }),
  )
  const pdfFiles = sorted.filter((f) => /\.pdf$/i.test(f.name))
  const imageFiles = sorted.filter((f) =>
    /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(f.name),
  )

  if (pdfFiles.length === 0 && imageFiles.length === 0) {
    return {
      chapters: [...browserChapterList],
      errors: ['No supported image or PDF files selected'],
    }
  }

  let firstActive: ChapterContent | undefined
  const stamp = Date.now()

  if (imageFiles.length > 0) {
    const id = `browser-img-${stamp}`
    const title = `Local Selection (${imageFiles.length})`
    const summary: ChapterSummary = {
      id,
      title,
      path: `browser://${id}`,
      parentDir: '',
      sourceType: 'images',
      extension: '',
      pageCount: imageFiles.length,
      sizeBytes: imageFiles.reduce((acc, f) => acc + f.size, 0),
      lastPage: 0,
      lastScrollRatio: 0,
    }
    const pages: PageInfo[] = imageFiles.map((file, idx) => ({
      index: idx,
      name: file.name,
      url: URL.createObjectURL(file),
      width: 0,
      height: 0,
      sizeBytes: file.size,
    }))
    const content: ChapterContent = {
      chapter: summary,
      pages,
      siblings: [],
      loadMs: 2,
    }
    browserChapterCache.set(id, content)
    browserChapterList.push(summary)
    firstActive = content
  }

  pdfFiles.forEach((file, i) => {
    const id = `browser-pdf-${stamp}-${i}`
    const title = file.name.replace(/\.pdf$/i, '') || file.name
    const summary: ChapterSummary = {
      id,
      title,
      path: `browser://${id}/${file.name}`,
      parentDir: '',
      sourceType: 'pdf',
      extension: '.pdf',
      pageCount: 0,
      sizeBytes: file.size,
      lastPage: 0,
      lastScrollRatio: 0,
    }
    pdfEngine.registerBrowserFile(id, file)
    const content: ChapterContent = {
      chapter: summary,
      pages: [],
      siblings: [],
      loadMs: 2,
    }
    browserChapterCache.set(id, content)
    browserChapterList.push(summary)
    if (!firstActive) {
      firstActive = content
    }
  })

  return {
    chapters: [...browserChapterList],
    active: firstActive,
    errors: [],
  }
}

export function createBrowserImageFilesResult(files: File[]): OpenResult {
  return createBrowserFilesResult(files)
}

export const api = {
  async getPlatformInfo(): Promise<PlatformInfo> {
    if (isWailsEnv()) {
      const info = await KomaService.GetPlatformInfo()
      return {
        os: info?.os || 'unknown',
        isMobile: Boolean(info?.isMobile),
        canPickFolder: Boolean(info?.canPickFolder),
        canOpenDataFolder: Boolean(info?.canOpenDataFolder),
      }
    }
    return {
      os: 'web',
      isMobile: false,
      canPickFolder: false,
      canOpenDataFolder: false,
    }
  },

  async getSettings(): Promise<ReaderSettings> {
    if (isWailsEnv()) {
      const res = await KomaService.GetSettings()
      return normalizeSettings(res as unknown as Partial<ReaderSettings>)
    }
    try {
      const stored = localStorage.getItem(LS_SETTINGS_KEY)
      if (stored) return normalizeSettings(JSON.parse(stored))
    } catch {
      // ignore storage errors
    }
    return normalizeSettings(DEFAULT_SETTINGS)
  },

  async saveSettings(settings: ReaderSettings): Promise<void> {
    try {
      localStorage.setItem('mr_theme_cache', settings.theme)
      localStorage.setItem('mr_lang_cache', settings.language)
    } catch {
      // ignore cache errors
    }
    if (isWailsEnv()) {
      await KomaService.SaveSettings(settings)
      return
    }
    try {
      localStorage.setItem(LS_SETTINGS_KEY, JSON.stringify(settings))
    } catch {
      // ignore storage errors
    }
  },

  async getAppInfo(): Promise<AppInfo> {
    if (isWailsEnv()) {
      const info = await KomaService.GetAppInfo()
      return {
        name: info.name || DEFAULT_APP_INFO.name,
        version: info.version || DEFAULT_APP_INFO.version,
        dataDir: info.dataDir || DEFAULT_APP_INFO.dataDir,
        githubUrl: info.githubUrl || DEFAULT_APP_INFO.githubUrl,
        telegramUrl: info.telegramUrl || DEFAULT_APP_INFO.telegramUrl,
        donateUrl: info.donateUrl || DEFAULT_APP_INFO.donateUrl,
        author: info.author || DEFAULT_APP_INFO.author,
      }
    }
    return DEFAULT_APP_INFO
  },

  async getHistory(): Promise<HistoryEntry[]> {
    if (isWailsEnv()) {
      const list = await KomaService.GetHistory()
      return Array.isArray(list)
        ? list.map((entry) => ({
            ...entry,
            readingStatus: normalizeReadingStatus(entry.readingStatus),
          }))
        : []
    }
    try {
      const raw = localStorage.getItem(LS_HISTORY_KEY)
      return raw ? (JSON.parse(raw) as HistoryEntry[]) : []
    } catch {
      return []
    }
  },

  async updateProgress(
    path: string,
    title: string,
    sourceType: string,
    page: number,
    totalPages: number,
    scrollRatio: number,
  ): Promise<void> {
    if (!path) return
    if (isWailsEnv()) {
      await KomaService.UpdateProgress(path, title, sourceType, page, totalPages, scrollRatio)
      return
    }
    try {
      const list = await api.getHistory()
      const existingIdx = list.findIndex((h) => h.path === path)
      const entry: HistoryEntry = {
        id: path,
        title,
        path,
        sourceType,
        lastPage: page,
        totalPages,
        scrollRatio,
        updatedAt: new Date().toISOString(),
        bookmarked: existingIdx >= 0 ? list[existingIdx].bookmarked : false,
      }
      if (existingIdx >= 0) list.splice(existingIdx, 1)
      list.unshift(entry)
      localStorage.setItem(LS_HISTORY_KEY, JSON.stringify(list.slice(0, 100)))
    } catch {
      // ignore
    }
  },

  async toggleBookmark(
    path: string,
    title: string,
    sourceType: string,
    page: number,
    totalPages: number,
  ): Promise<boolean> {
    if (!path) return false
    if (isWailsEnv()) {
      return await KomaService.ToggleBookmark(path, title, sourceType, page, totalPages)
    }
    const list = await api.getHistory()
    const idx = list.findIndex((h) => h.path === path)
    let next = true
    if (idx >= 0) {
      next = !list[idx].bookmarked
      list[idx] = { ...list[idx], bookmarked: next, lastPage: page, totalPages }
    } else {
      list.unshift({
        id: path,
        title,
        path,
        sourceType,
        lastPage: page,
        totalPages,
        scrollRatio: 0,
        updatedAt: new Date().toISOString(),
        bookmarked: true,
      })
    }
    localStorage.setItem(LS_HISTORY_KEY, JSON.stringify(list))
    return next
  },

  async setReadingStatus(
    path: string,
    title: string,
    sourceType: string,
    status: ReadingStatus | '',
  ): Promise<ReadingStatus | ''> {
    if (!path) return ''
    if (isWailsEnv()) {
      const saved = await KomaService.SetReadingStatus(path, title, sourceType, status)
      return (saved as ReadingStatus | '') || ''
    }
    const list = await api.getHistory()
    const idx = list.findIndex((h) => h.path === path)
    if (idx >= 0) {
      list[idx] = {
        ...list[idx],
        readingStatus: status,
        ...(status === 'unread' ? { lastPage: 0, scrollRatio: 0 } : {}),
        updatedAt: new Date().toISOString(),
      }
    } else {
      list.unshift({
        id: path,
        title,
        path,
        sourceType,
        lastPage: 0,
        totalPages: 0,
        scrollRatio: 0,
        updatedAt: new Date().toISOString(),
        bookmarked: false,
        readingStatus: status,
      })
    }
    localStorage.setItem(LS_HISTORY_KEY, JSON.stringify(list))
    return status
  },

  async deleteHistoryEntry(path: string): Promise<void> {
    if (!path) return
    if (isWailsEnv()) {
      await KomaService.DeleteHistoryEntry(path)
      return
    }
    try {
      const list = await api.getHistory()
      const filtered = list.filter((h) => h.path !== path)
      localStorage.setItem(LS_HISTORY_KEY, JSON.stringify(filtered))
    } catch {
      // ignore
    }
  },

  async clearHistory(): Promise<void> {
    if (isWailsEnv()) {
      await KomaService.ClearHistory()
      return
    }
    localStorage.removeItem(LS_HISTORY_KEY)
  },

  async getStorageStats(): Promise<StorageStats> {
    if (isWailsEnv()) {
      const st = await KomaService.GetStorageStats()
      return {
        cachePages: st?.cachePages ?? 0,
        cacheBytes: st?.cacheBytes ?? 0,
        coversBytes: st?.coversBytes ?? 0,
      }
    }
    return { cachePages: 0, cacheBytes: 0, coversBytes: 0 }
  },

  async clearCache(): Promise<void> {
    pdfEngine.clearUnleasedCache()
    if (isWailsEnv()) {
      await KomaService.ClearCache()
    }
  },

  async getSeriesProfile(key: string): Promise<SeriesProfile | null> {
    if (!key) return null
    if (isWailsEnv()) {
      const res = await KomaService.GetSeriesProfile(key)
      return normalizeSeriesProfile(res)
    }
    try {
      const raw = localStorage.getItem(LS_PROFILES_KEY)
      const map = raw ? (JSON.parse(raw) as Record<string, SeriesProfile>) : {}
      return normalizeSeriesProfile(map[key])
    } catch {
      return null
    }
  },

  async saveSeriesProfile(profile: SeriesProfile): Promise<void> {
    if (!profile.key) return
    if (isWailsEnv()) {
      await KomaService.SaveSeriesProfile(profile as unknown as WailsModels.SeriesProfile)
      return
    }
    try {
      const raw = localStorage.getItem(LS_PROFILES_KEY)
      const map = raw ? (JSON.parse(raw) as Record<string, SeriesProfile>) : {}
      map[profile.key] = profile
      localStorage.setItem(LS_PROFILES_KEY, JSON.stringify(map))
    } catch {
      // ignore
    }
  },

  async deleteSeriesProfile(key: string): Promise<void> {
    if (!key) return
    if (isWailsEnv()) {
      await KomaService.DeleteSeriesProfile(key)
      return
    }
    try {
      const raw = localStorage.getItem(LS_PROFILES_KEY)
      if (!raw) return
      const map = JSON.parse(raw) as Record<string, SeriesProfile>
      delete map[key]
      localStorage.setItem(LS_PROFILES_KEY, JSON.stringify(map))
    } catch {
      // ignore
    }
  },

  async exportBackupJson(): Promise<string> {
    if (isWailsEnv()) {
      return await KomaService.ExportBackupJSON()
    }
    const settings = await api.getSettings()
    const history = await api.getHistory()
    let seriesProfiles: Record<string, SeriesProfile> = {}
    try {
      const raw = localStorage.getItem(LS_PROFILES_KEY)
      if (raw) seriesProfiles = JSON.parse(raw) as Record<string, SeriesProfile>
    } catch {
      // ignore
    }
    return JSON.stringify(
      {
        format: 'koma-backup',
        version: 1,
        appVersion: DEFAULT_APP_INFO.version,
        exportedAt: new Date().toISOString(),
        settings,
        history,
        seriesProfiles,
      },
      null,
      2,
    )
  },

  async importBackupJson(
    rawJson: string,
    mode: BackupImportMode,
  ): Promise<BackupImportResult | null> {
    if (isWailsEnv()) {
      const res = await KomaService.ImportBackupJSON(rawJson, mode)
      if (!res) return null
      return {
        mode: res.mode || mode,
        settingsApplied: Boolean(res.settingsApplied),
        historyCount: res.historyCount ?? 0,
        profilesCount: res.profilesCount ?? 0,
        settings: normalizeSettings(res.settings as unknown as Partial<ReaderSettings>),
      }
    }
    const parsed = JSON.parse(rawJson) as {
      format?: string
      version?: number
      settings?: Partial<ReaderSettings>
      history?: HistoryEntry[]
      seriesProfiles?: Record<string, SeriesProfile>
    }
    if (parsed.format !== 'koma-backup' || !parsed.version || parsed.version > 1) {
      throw new Error('Invalid backup format')
    }
    const currentSettings = await api.getSettings()
    const nextSettings =
      mode === 'replace'
        ? normalizeSettings(parsed.settings)
        : currentSettings
    await api.saveSettings(nextSettings)
    const existingHistory = mode === 'replace' ? [] : await api.getHistory()
    const mergedHistory = [...existingHistory, ...(parsed.history || [])]
    const seen = new Map<string, HistoryEntry>()
    mergedHistory.forEach((h) => {
      if (h?.path) seen.set(h.path.toLowerCase(), h)
    })
    const nextHistory = Array.from(seen.values())
    localStorage.setItem(LS_HISTORY_KEY, JSON.stringify(nextHistory))
    const rawProfiles = localStorage.getItem(LS_PROFILES_KEY)
    const curProfiles =
      mode === 'replace' || !rawProfiles
        ? {}
        : (JSON.parse(rawProfiles) as Record<string, SeriesProfile>)
    const nextProfiles = { ...curProfiles, ...(parsed.seriesProfiles || {}) }
    localStorage.setItem(LS_PROFILES_KEY, JSON.stringify(nextProfiles))
    return {
      mode,
      settingsApplied: mode === 'replace',
      historyCount: nextHistory.length,
      profilesCount: Object.keys(nextProfiles).length,
      settings: nextSettings,
    }
  },

  async exportBackupDialog(): Promise<string> {
    if (isWailsEnv()) {
      return await KomaService.ExportBackupDialog()
    }
    return ''
  },

  async importBackupDialog(mode: BackupImportMode): Promise<BackupImportResult | null> {
    if (isWailsEnv()) {
      const res = await KomaService.ImportBackupDialog(mode)
      if (!res) return null
      return {
        mode: res.mode || mode,
        settingsApplied: Boolean(res.settingsApplied),
        historyCount: res.historyCount ?? 0,
        profilesCount: res.profilesCount ?? 0,
        settings: normalizeSettings(res.settings as unknown as Partial<ReaderSettings>),
      }
    }
    return null
  },

  cancelOpen(): void {
    if (isWailsEnv()) {
      void KomaService.CancelOpen()
    }
  },

  async openImageFilesDialog(): Promise<OpenResult | null> {
    if (isWailsEnv()) {
      return normalizeOpenResult(await KomaService.OpenImageFilesDialog())
    }
    return null
  },

  async openArchivesDialog(): Promise<OpenResult | null> {
    if (isWailsEnv()) {
      return normalizeOpenResult(await KomaService.OpenArchivesDialog())
    }
    return null
  },

  async openPdfDialog(): Promise<OpenResult | null> {
    if (isWailsEnv()) {
      return normalizeOpenResult(await KomaService.OpenPDFDialog())
    }
    return null
  },

  async openFolderDialog(): Promise<OpenResult | null> {
    if (isWailsEnv()) {
      return normalizeOpenResult(await KomaService.OpenFolderDialog())
    }
    return null
  },

  async openAnyFilesDialog(): Promise<OpenResult | null> {
    if (isWailsEnv()) {
      return normalizeOpenResult(await KomaService.OpenAnyFilesDialog())
    }
    return null
  },

  async openPaths(paths: string[]): Promise<OpenResult | null> {
    if (isWailsEnv()) {
      return normalizeOpenResult(await KomaService.OpenPaths(paths))
    }
    if (paths.some((p) => p.startsWith('/demo/'))) {
      const targetId = paths[0].includes('02') ? 'demo-ch-2' : 'demo-ch-1'
      if (browserChapterCache.size === 0) createBrowserDemoResult()
      return {
        chapters: [...browserChapterList],
        active: browserChapterCache.get(targetId),
        errors: [],
      }
    }
    return null
  },

  async activateChapter(chapterId: string): Promise<ChapterContent | null> {
    if (isWailsEnv()) {
      return normalizeChapterContent(await KomaService.ActivateChapter(chapterId)) ?? null
    }
    return browserChapterCache.get(chapterId) ?? null
  },

  async openSiblingChapter(path: string): Promise<OpenResult | null> {
    if (isWailsEnv()) {
      return normalizeOpenResult(await KomaService.OpenSiblingChapter(path))
    }
    return api.openPaths([path])
  },

  async closeChapter(chapterId: string): Promise<void> {
    pdfEngine.closeChapter(chapterId)
    if (isWailsEnv()) {
      await KomaService.CloseChapter(chapterId)
      return
    }
    browserChapterCache.delete(chapterId)
    const idx = browserChapterList.findIndex((c) => c.id === chapterId)
    if (idx >= 0) browserChapterList.splice(idx, 1)
  },

  async closeAllChapters(): Promise<void> {
    pdfEngine.closeAll()
    if (isWailsEnv()) {
      await KomaService.CloseAllChapters()
      return
    }
    browserChapterCache.clear()
    browserChapterList.length = 0
  },

  async setPdfMetadata(chapterId: string, dims: PageDimension[]): Promise<void> {
    if (!chapterId || dims.length === 0) return
    if (isWailsEnv()) {
      await KomaService.SetPDFMetadata(chapterId, dims)
      return
    }
    const cached = browserChapterCache.get(chapterId)
    if (cached) {
      cached.chapter.pageCount = dims.length
      cached.pages = dims.map((d, idx) => ({
        index: idx,
        name: `Page ${String(idx + 1).padStart(4, '0')}.pdf`,
        url: '',
        width: d.width,
        height: d.height,
        sizeBytes: 0,
      }))
    }
  },

  async saveChapterCover(path: string, imageDataBase64: string): Promise<void> {
    if (!path || !imageDataBase64) return
    if (isWailsEnv()) {
      await KomaService.SaveChapterCover(path, imageDataBase64)
    }
  },

  async addLibraryRootDialog(): Promise<string[]> {
    if (isWailsEnv()) {
      const roots = await KomaService.AddLibraryRootDialog()
      return Array.isArray(roots) ? roots : []
    }
    return []
  },

  async addLibraryRoot(dirPath: string): Promise<string[]> {
    if (isWailsEnv()) {
      const roots = await KomaService.AddLibraryRoot(dirPath)
      return Array.isArray(roots) ? roots : []
    }
    return []
  },

  async removeLibraryRoot(rootPath: string): Promise<string[]> {
    if (isWailsEnv()) {
      const roots = await KomaService.RemoveLibraryRoot(rootPath)
      return Array.isArray(roots) ? roots : []
    }
    return []
  },

  async scanLibrary(dirPath = ''): Promise<LibraryScanResult> {
    if (isWailsEnv()) {
      const res = await KomaService.ScanLibrary(dirPath)
      return {
        roots: Array.isArray(res?.roots) ? res.roots : [],
        current: res?.current ?? '',
        entries: Array.isArray(res?.entries)
          ? res.entries.map((entry) => ({
              ...entry,
              readingStatus: normalizeReadingStatus(entry.readingStatus),
            }))
          : [],
        errors: Array.isArray(res?.errors) ? res.errors : [],
      }
    }
    if (browserChapterList.length === 0) {
      return { roots: [], current: '', entries: [], errors: [] }
    }
    return {
      roots: ['/demo'],
      current: dirPath,
      entries: browserChapterList.map((ch) => ({
        id: ch.id,
        title: ch.title,
        path: ch.path,
        rootPath: '/demo',
        kind: 'folder',
        totalPages: ch.pageCount,
        coverUrl: browserChapterCache.get(ch.id)?.pages[0]?.url,
      })),
      errors: [],
    }
  },

  async setHistorySourceMeta(
    path: string,
    treeUri: string,
    docId: string,
    name: string,
    isDir: boolean,
  ): Promise<void> {
    if (!path || !treeUri || !docId) return
    if (isWailsEnv()) {
      await KomaService.SetHistorySourceMeta(path, treeUri, docId, name, isDir)
    }
  },

  prefetchChapter(chapterId: string): void {
    if (!chapterId) return
    if (isWailsEnv()) {
      void KomaService.PrefetchChapter(chapterId)
    }
  },

  prefetchPages(chapterId: string, fromPage: number, count: number): void {
    if (!chapterId) return
    if (isWailsEnv()) {
      void KomaService.PrefetchPages(chapterId, fromPage, count)
    }
  },

  windowMinimise(): void {
    if (isWailsEnv()) {
      void KomaService.WindowMinimise()
    }
  },

  windowToggleMaximise(): void {
    if (isWailsEnv()) {
      void KomaService.WindowToggleMaximise()
    }
  },

  windowClose(): void {
    if (isWailsEnv()) {
      void KomaService.WindowClose()
    }
  },

  async windowIsMaximised(): Promise<boolean> {
    if (isWailsEnv()) {
      return await KomaService.WindowIsMaximised()
    }
    return Boolean(document.fullscreenElement)
  },

  async windowToggleFullscreen(): Promise<boolean> {
    if (isWailsEnv()) {
      return await KomaService.WindowToggleFullscreen()
    }
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen()
        return false
      }
      await document.documentElement.requestFullscreen()
      return true
    } catch {
      return false
    }
  },

  openExternalURL(url: string): void {
    if (!url) return
    if (isWailsEnv()) {
      void KomaService.OpenExternalURL(url)
      return
    }
    window.open(url, '_blank', 'noopener,noreferrer')
  },

  async openDataFolder(): Promise<void> {
    if (isWailsEnv()) {
      await KomaService.OpenDataFolder()
    }
  },

  registerFileDrop(_onDropCallback?: (paths: string[]) => void): () => void {
    return () => {}
  },

  onFilesDropped(cb: (result: OpenResult) => void): () => void {
    if (isWailsRuntimeEnv()) {
      return Events.On('files-dropped', (ev) => {
        const normalized = normalizeOpenResult(ev.data)
        if (normalized) cb(normalized)
      })
    }
    return () => {}
  },

  consumePendingOpenFiles(): PendingIntentFilesPayload {
    if (typeof window === 'undefined') {
      return { paths: [], errors: [], loading: false }
    }
    const win = window as unknown as {
      wails?: { consumePendingOpenFiles?: () => string }
    }
    const raw = win.wails?.consumePendingOpenFiles?.()
    if (!raw) {
      return { paths: [], errors: [], loading: false }
    }
    try {
      const parsed = JSON.parse(raw) as Partial<PendingIntentFilesPayload>
      return {
        paths: Array.isArray(parsed.paths)
          ? parsed.paths.filter((p): p is string => typeof p === 'string' && p.length > 0)
          : [],
        errors: Array.isArray(parsed.errors)
          ? parsed.errors.filter((e): e is string => typeof e === 'string' && e.length > 0)
          : [],
        loading: Boolean(parsed.loading),
      }
    } catch {
      return { paths: [], errors: [], loading: false }
    }
  },

  onIntentFiles(cb: () => void): () => void {
    if (isWailsRuntimeEnv()) {
      return Events.On('koma:intent-files', () => {
        cb()
      })
    }
    return () => {}
  },

  onOpenProgress(cb: (ev: OpenProgressEvent) => void): () => void {
    if (isWailsRuntimeEnv()) {
      return Events.On('open-progress', (ev) => {
        if (ev?.data) {
          cb(ev.data as OpenProgressEvent)
        }
      })
    }
    return () => {}
  },

  onCoverReady(cb: (ev: CoverReadyEvent) => void): () => void {
    if (isWailsRuntimeEnv()) {
      return Events.On('cover-ready', (ev) => {
        if (ev?.data) {
          cb(ev.data as CoverReadyEvent)
        }
      })
    }
    return () => {}
  },

  android: {
    hasLibraryBridge(): boolean {
      if (typeof window === 'undefined') return false
      const w = (window as unknown as { wails?: Record<string, unknown> }).wails
      return Boolean(w && typeof w.listLibraryEntries === 'function')
    },

    setKeepAwake(enabled: boolean): void {
      if (typeof window === 'undefined') return
      const w = (window as unknown as { wails?: { setKeepAwake?: (v: boolean) => void } }).wails
      w?.setKeepAwake?.(enabled)
    },

    setSystemUi(theme: Theme, immersiveHidden: boolean): void {
      if (typeof window === 'undefined') return
      const w = (
        window as unknown as { wails?: { setSystemUi?: (t: string, h: boolean) => void } }
      ).wails
      w?.setSystemUi?.(theme, immersiveHidden)
    },

    setVolumeKeyPaging(enabled: boolean): void {
      if (typeof window === 'undefined') return
      const w = (
        window as unknown as { wails?: { setVolumeKeyPaging?: (v: boolean) => void } }
      ).wails
      w?.setVolumeKeyPaging?.(enabled)
    },

    setOrientationLock(mode: 'auto' | 'portrait' | 'landscape'): void {
      if (typeof window === 'undefined') return
      const w = (
        window as unknown as { wails?: { setOrientationLock?: (m: string) => void } }
      ).wails
      w?.setOrientationLock?.(mode)
    },

    getBatteryInfo(): AndroidBatteryInfo | null {
      if (typeof window === 'undefined') return null
      const w = (window as unknown as { wails?: { getBatteryInfo?: () => string } }).wails
      const raw = w?.getBatteryInfo?.()
      if (!raw) return null
      try {
        const parsed = JSON.parse(raw) as Partial<AndroidBatteryInfo>
        return {
          level: typeof parsed.level === 'number' ? parsed.level : -1,
          state: typeof parsed.state === 'string' ? parsed.state : 'unknown',
          lowPowerMode: Boolean(parsed.lowPowerMode),
        }
      } catch {
        return null
      }
    },

    onBattery(cb: (info: AndroidBatteryInfo) => void): () => void {
      if (!isWailsRuntimeEnv()) return () => {}
      return Events.On('koma:battery', (ev) => {
        try {
          const parsed = typeof ev?.data === 'string' ? JSON.parse(ev.data) : ev?.data
          if (parsed && typeof parsed.level === 'number') {
            cb({
              level: parsed.level,
              state: typeof parsed.state === 'string' ? parsed.state : 'unknown',
              lowPowerMode: Boolean(parsed.lowPowerMode),
            })
          }
        } catch {
          // ignore
        }
      })
    },

    finishApp(): void {
      if (typeof window === 'undefined') return
      const w = (window as unknown as { wails?: { finishApp?: () => void } }).wails
      w?.finishApp?.()
    },

    getLibraryRoots(): AndroidLibraryRoot[] {
      if (typeof window === 'undefined') return []
      const w = (window as unknown as { wails?: { getLibraryRoots?: () => string } }).wails
      const raw = w?.getLibraryRoots?.()
      if (!raw) return []
      try {
        const parsed = JSON.parse(raw)
        return Array.isArray(parsed) ? (parsed as AndroidLibraryRoot[]) : []
      } catch {
        return []
      }
    },

    addLibraryRoot(): void {
      if (typeof window === 'undefined') return
      const w = (window as unknown as { wails?: { addLibraryRoot?: () => void } }).wails
      w?.addLibraryRoot?.()
    },

    removeLibraryRoot(treeUri: string): AndroidLibraryRoot[] {
      if (typeof window === 'undefined') return []
      const w = (
        window as unknown as { wails?: { removeLibraryRoot?: (u: string) => string } }
      ).wails
      const raw = w?.removeLibraryRoot?.(treeUri)
      if (!raw) return []
      try {
        const parsed = JSON.parse(raw)
        return Array.isArray(parsed) ? (parsed as AndroidLibraryRoot[]) : []
      } catch {
        return []
      }
    },

    listLibraryEntries(requestId: string, treeUri: string, docId: string): void {
      if (typeof window === 'undefined') return
      const w = (
        window as unknown as {
          wails?: { listLibraryEntries?: (r: string, t: string, d: string) => void }
        }
      ).wails
      w?.listLibraryEntries?.(requestId, treeUri, docId)
    },

    importLibraryEntry(
      requestId: string,
      treeUri: string,
      docId: string,
      name: string,
      isDir: boolean,
    ): void {
      if (typeof window === 'undefined') return
      const w = (
        window as unknown as {
          wails?: {
            importLibraryEntry?: (
              r: string,
              t: string,
              d: string,
              n: string,
              dir: boolean,
            ) => void
          }
        }
      ).wails
      w?.importLibraryEntry?.(requestId, treeUri, docId, name, isDir)
    },

    cancelImport(): void {
      if (typeof window === 'undefined') return
      const w = (window as unknown as { wails?: { cancelImport?: () => void } }).wails
      w?.cancelImport?.()
    },

    getTempCacheStats(): TempCacheStats {
      if (typeof window === 'undefined') return { bytes: 0, files: 0 }
      const w = (window as unknown as { wails?: { getTempCacheStats?: () => string } }).wails
      const raw = w?.getTempCacheStats?.()
      if (!raw) return { bytes: 0, files: 0 }
      try {
        const parsed = JSON.parse(raw) as Partial<TempCacheStats>
        return {
          bytes: typeof parsed.bytes === 'number' ? parsed.bytes : 0,
          files: typeof parsed.files === 'number' ? parsed.files : 0,
        }
      } catch {
        return { bytes: 0, files: 0 }
      }
    },

    clearTempCache(): TempCacheStats {
      if (typeof window === 'undefined') return { bytes: 0, files: 0 }
      const w = (window as unknown as { wails?: { clearTempCache?: () => string } }).wails
      const raw = w?.clearTempCache?.()
      if (!raw) return { bytes: 0, files: 0 }
      try {
        const parsed = JSON.parse(raw) as Partial<TempCacheStats>
        return {
          bytes: typeof parsed.bytes === 'number' ? parsed.bytes : 0,
          files: typeof parsed.files === 'number' ? parsed.files : 0,
        }
      } catch {
        return { bytes: 0, files: 0 }
      }
    },

    getSafeInsets(): { top: number; bottom: number; left: number; right: number } {
      if (typeof window === 'undefined') return { top: 0, bottom: 0, left: 0, right: 0 }
      const w = (window as unknown as { wails?: { getSafeInsets?: () => string } }).wails
      const raw = w?.getSafeInsets?.()
      if (!raw) return { top: 0, bottom: 0, left: 0, right: 0 }
      try {
        const p = JSON.parse(raw) as Partial<{ top: number; bottom: number; left: number; right: number }>
        return {
          top: typeof p.top === 'number' ? p.top : 0,
          bottom: typeof p.bottom === 'number' ? p.bottom : 0,
          left: typeof p.left === 'number' ? p.left : 0,
          right: typeof p.right === 'number' ? p.right : 0,
        }
      } catch {
        return { top: 0, bottom: 0, left: 0, right: 0 }
      }
    },

    onBack(cb: () => void): () => void {
      if (!isWailsRuntimeEnv()) return () => {}
      return Events.On('koma:android-back', () => cb())
    },

    onVolumeKey(cb: (direction: 'up' | 'down') => void): () => void {
      if (!isWailsRuntimeEnv()) return () => {}
      return Events.On('koma:volume-key', (ev) => {
        const raw = typeof ev?.data === 'string' ? JSON.parse(ev.data) : ev?.data
        const dir = raw?.direction === 'up' ? 'up' : raw?.direction === 'down' ? 'down' : null
        if (dir) cb(dir)
      })
    },

    onLibraryRoots(cb: (roots: AndroidLibraryRoot[]) => void): () => void {
      if (!isWailsRuntimeEnv()) return () => {}
      return Events.On('koma:library-roots', (ev) => {
        try {
          const parsed = typeof ev?.data === 'string' ? JSON.parse(ev.data) : ev?.data
          if (Array.isArray(parsed)) cb(parsed as AndroidLibraryRoot[])
        } catch {
          // ignore
        }
      })
    },

    onLibraryRootAdded(cb: (root: AndroidLibraryRoot) => void): () => void {
      if (!isWailsRuntimeEnv()) return () => {}
      return Events.On('koma:library-root-added', (ev) => {
        try {
          const parsed = typeof ev?.data === 'string' ? JSON.parse(ev.data) : ev?.data
          if (parsed?.uri) cb(parsed as AndroidLibraryRoot)
        } catch {
          // ignore
        }
      })
    },

    onLibraryEntries(
      cb: (payload: {
        requestId: string
        treeUri: string
        docId: string
        entries?: AndroidLibraryEntry[]
        error?: string
      }) => void,
    ): () => void {
      if (!isWailsRuntimeEnv()) return () => {}
      return Events.On('koma:library-entries', (ev) => {
        try {
          const parsed = typeof ev?.data === 'string' ? JSON.parse(ev.data) : ev?.data
          if (parsed) cb(parsed)
        } catch {
          // ignore
        }
      })
    },

    onImportProgress(cb: (progress: AndroidImportProgress) => void): () => void {
      if (!isWailsRuntimeEnv()) return () => {}
      return Events.On('koma:import-progress', (ev) => {
        try {
          const parsed = typeof ev?.data === 'string' ? JSON.parse(ev.data) : ev?.data
          if (parsed) cb(parsed as AndroidImportProgress)
        } catch {
          // ignore
        }
      })
    },

    onLibraryImportDone(
      cb: (payload: {
        requestId: string
        path?: string
        cancelled?: boolean
        error?: string
      }) => void,
    ): () => void {
      if (!isWailsRuntimeEnv()) return () => {}
      return Events.On('koma:library-import-done', (ev) => {
        try {
          const parsed = typeof ev?.data === 'string' ? JSON.parse(ev.data) : ev?.data
          if (parsed) cb(parsed)
        } catch {
          // ignore
        }
      })
    },

    onLibraryError(cb: (message: string) => void): () => void {
      if (!isWailsRuntimeEnv()) return () => {}
      return Events.On('koma:library-error', (ev) => {
        try {
          const parsed = typeof ev?.data === 'string' ? JSON.parse(ev.data) : ev?.data
          if (parsed?.error) cb(String(parsed.error))
        } catch {
          // ignore
        }
      })
    },

    hasBackupExportBridge(): boolean {
      if (typeof window === 'undefined') return false
      const w = (window as unknown as { wails?: Record<string, unknown> }).wails
      return Boolean(w && typeof w.exportBackupFile === 'function')
    },

    exportBackupFile(filename: string, jsonContent: string): void {
      if (typeof window === 'undefined') return
      const w = (
        window as unknown as {
          wails?: { exportBackupFile?: (f: string, c: string) => void }
        }
      ).wails
      w?.exportBackupFile?.(filename, jsonContent)
    },

    onBackupExported(
      cb: (payload: { ok: boolean; cancelled?: boolean; error?: string }) => void,
    ): () => void {
      if (!isWailsRuntimeEnv()) return () => {}
      return Events.On('koma:backup-exported', (ev) => {
        try {
          const parsed = typeof ev?.data === 'string' ? JSON.parse(ev.data) : ev?.data
          if (parsed) cb(parsed)
        } catch {
          // ignore
        }
      })
    },
  },
}

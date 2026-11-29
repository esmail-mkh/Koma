import {
  ActivateChapter as WailsActivateChapter,
  ClearHistory as WailsClearHistory,
  CloseAllChapters as WailsCloseAllChapters,
  CloseChapter as WailsCloseChapter,
  GetAppInfo as WailsGetAppInfo,
  GetHistory as WailsGetHistory,
  GetSettings as WailsGetSettings,
  OpenAnyFilesDialog as WailsOpenAnyFilesDialog,
  OpenArchivesDialog as WailsOpenArchivesDialog,
  OpenDataFolder as WailsOpenDataFolder,
  OpenExternalURL as WailsOpenExternalURL,
  OpenFolderDialog as WailsOpenFolderDialog,
  OpenImageFilesDialog as WailsOpenImageFilesDialog,
  OpenPaths as WailsOpenPaths,
  OpenSiblingChapter as WailsOpenSiblingChapter,
  PrefetchChapter as WailsPrefetchChapter,
  PrefetchPages as WailsPrefetchPages,
  SaveSettings as WailsSaveSettings,
  ToggleBookmark as WailsToggleBookmark,
  UpdateProgress as WailsUpdateProgress,
  WindowClose as WailsWindowClose,
  WindowIsMaximised as WailsWindowIsMaximised,
  WindowMinimise as WailsWindowMinimise,
  WindowToggleFullscreen as WailsWindowToggleFullscreen,
  WindowToggleMaximise as WailsWindowToggleMaximise,
} from '../../wailsjs/go/main/App'
import { models } from '../../wailsjs/go/models'
import {
  EventsOn as WailsEventsOn,
  OnFileDrop as WailsOnFileDrop,
} from '../../wailsjs/runtime/runtime'
import {
  AppInfo,
  ChapterContent,
  ChapterSummary,
  DEFAULT_FILTERS,
  DEFAULT_SETTINGS,
  HistoryEntry,
  OpenResult,
  PageInfo,
  ReaderSettings,
} from '../types/reader'

const LS_SETTINGS_KEY = 'mr_browser_settings_v1'
const LS_HISTORY_KEY = 'mr_browser_history_v1'

export function isWailsEnv(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { go?: { main?: { App?: unknown } } }).go?.main?.App)
  )
}

export function isWailsRuntimeEnv(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { runtime?: unknown }).runtime)
  )
}

function normalizeSettings(raw: Partial<ReaderSettings> | null | undefined): ReaderSettings {
  if (!raw) return { ...DEFAULT_SETTINGS, filters: { ...DEFAULT_FILTERS } }
  return {
    language: raw.language === 'fa' ? 'fa' : 'en',
    theme: raw.theme === 'light' ? 'light' : 'dark',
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
    pageGap: typeof raw.pageGap === 'number' ? raw.pageGap : 8,
    maxContentWidth:
      typeof raw.maxContentWidth === 'number' ? raw.maxContentWidth : 960,
    autoScrollSpeed:
      typeof raw.autoScrollSpeed === 'number' && raw.autoScrollSpeed >= 20
        ? raw.autoScrollSpeed
        : 140,
    autoDiscoverSiblings:
      typeof raw.autoDiscoverSiblings === 'boolean' ? raw.autoDiscoverSiblings : true,
    autoNextChapter: Boolean(raw.autoNextChapter),
    showPageNumbers:
      typeof raw.showPageNumbers === 'boolean' ? raw.showPageNumbers : true,
    sidebarOpen: typeof raw.sidebarOpen === 'boolean' ? raw.sidebarOpen : true,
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

export function createBrowserImageFilesResult(files: File[]): OpenResult {
  const imageFiles = files
    .filter((f) => /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(f.name))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  if (imageFiles.length === 0) {
    return {
      chapters: [...browserChapterList],
      errors: ['No supported image files selected'],
    }
  }
  const id = `browser-${Date.now()}`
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
  return {
    chapters: [...browserChapterList],
    active: content,
    errors: [],
  }
}

let activeFileDropCallback: ((paths: string[]) => void) | null = null
let registeredFileDropHandler: unknown = null

export const api = {
  async getSettings(): Promise<ReaderSettings> {
    if (isWailsEnv()) {
      const res = await WailsGetSettings()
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
      await WailsSaveSettings(models.ReaderSettings.createFrom(settings))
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
      const info = await WailsGetAppInfo()
      return {
        name: info.name || 'MangaReader',
        version: info.version || '1.0.0',
        dataDir: info.dataDir || 'Documents\\EMKH_Apps\\MangaReader',
        githubUrl: info.githubUrl || 'https://github.com/esmail-mkh',
        telegramUrl: info.telegramUrl || 'https://t.me/EsMailMKH',
        author: info.author || 'Esmaeil MKH',
      }
    }
    return {
      name: 'MangaReader',
      version: '1.0.0',
      dataDir: 'Documents\\EMKH_Apps\\MangaReader',
      githubUrl: 'https://github.com/esmail-mkh',
      telegramUrl: 'https://t.me/EsMailMKH',
      author: 'Esmaeil MKH',
    }
  },

  async getHistory(): Promise<HistoryEntry[]> {
    if (isWailsEnv()) {
      const list = await WailsGetHistory()
      return Array.isArray(list) ? list : []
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
      await WailsUpdateProgress(path, title, sourceType, page, totalPages, scrollRatio)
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
      return await WailsToggleBookmark(path, title, sourceType, page, totalPages)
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

  async clearHistory(): Promise<void> {
    if (isWailsEnv()) {
      await WailsClearHistory()
      return
    }
    localStorage.removeItem(LS_HISTORY_KEY)
  },

  async openImageFilesDialog(): Promise<OpenResult | null> {
    if (isWailsEnv()) {
      return (await WailsOpenImageFilesDialog()) ?? null
    }
    return null
  },

  async openArchivesDialog(): Promise<OpenResult | null> {
    if (isWailsEnv()) {
      return (await WailsOpenArchivesDialog()) ?? null
    }
    return null
  },

  async openFolderDialog(): Promise<OpenResult | null> {
    if (isWailsEnv()) {
      return (await WailsOpenFolderDialog()) ?? null
    }
    return null
  },

  async openAnyFilesDialog(): Promise<OpenResult | null> {
    if (isWailsEnv()) {
      return (await WailsOpenAnyFilesDialog()) ?? null
    }
    return null
  },

  async openPaths(paths: string[]): Promise<OpenResult | null> {
    if (isWailsEnv()) {
      return (await WailsOpenPaths(paths)) ?? null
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
      return (await WailsActivateChapter(chapterId)) ?? null
    }
    return browserChapterCache.get(chapterId) ?? null
  },

  async openSiblingChapter(path: string): Promise<OpenResult | null> {
    if (isWailsEnv()) {
      return (await WailsOpenSiblingChapter(path)) ?? null
    }
    return api.openPaths([path])
  },

  async closeChapter(chapterId: string): Promise<void> {
    if (isWailsEnv()) {
      await WailsCloseChapter(chapterId)
      return
    }
    browserChapterCache.delete(chapterId)
    const idx = browserChapterList.findIndex((c) => c.id === chapterId)
    if (idx >= 0) browserChapterList.splice(idx, 1)
  },

  async closeAllChapters(): Promise<void> {
    if (isWailsEnv()) {
      await WailsCloseAllChapters()
      return
    }
    browserChapterCache.clear()
    browserChapterList.length = 0
  },

  prefetchChapter(chapterId: string): void {
    if (!chapterId) return
    if (isWailsEnv()) {
      void WailsPrefetchChapter(chapterId)
    }
  },

  prefetchPages(chapterId: string, fromPage: number, count: number): void {
    if (!chapterId) return
    if (isWailsEnv()) {
      void WailsPrefetchPages(chapterId, fromPage, count)
    }
  },

  windowMinimise(): void {
    if (isWailsEnv()) {
      void WailsWindowMinimise()
    }
  },

  windowToggleMaximise(): void {
    if (isWailsEnv()) {
      void WailsWindowToggleMaximise()
    }
  },

  windowClose(): void {
    if (isWailsEnv()) {
      void WailsWindowClose()
    }
  },

  async windowIsMaximised(): Promise<boolean> {
    if (isWailsEnv()) {
      return await WailsWindowIsMaximised()
    }
    return Boolean(document.fullscreenElement)
  },

  async windowToggleFullscreen(): Promise<boolean> {
    if (isWailsEnv()) {
      return await WailsWindowToggleFullscreen()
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
      void WailsOpenExternalURL(url)
      return
    }
    window.open(url, '_blank', 'noopener,noreferrer')
  },

  async openDataFolder(): Promise<void> {
    if (isWailsEnv()) {
      await WailsOpenDataFolder()
    }
  },

  registerFileDrop(onDropCallback?: (paths: string[]) => void): () => void {
    const runtimeObj =
      typeof window !== 'undefined'
        ? (
            window as unknown as {
              runtime?: {
                OnFileDrop?: unknown
              }
            }
          ).runtime
        : undefined

    if (!isWailsRuntimeEnv() || typeof runtimeObj?.OnFileDrop !== 'function') {
      return () => {}
    }

    const callback = onDropCallback ?? null
    activeFileDropCallback = callback

    // Keep WailsOnFileDrop registered across React StrictMode remounts: calling
    // OnFileDropOff emits EXwails:file-drop, which would unregister Go's OnFileDrop.
    if (registeredFileDropHandler !== runtimeObj.OnFileDrop) {
      registeredFileDropHandler = runtimeObj.OnFileDrop
      WailsOnFileDrop((_x, _y, paths) => {
        activeFileDropCallback?.(Array.isArray(paths) ? paths : [])
      }, false)
    }

    return () => {
      if (callback !== null && activeFileDropCallback === callback) {
        activeFileDropCallback = null
      }
    }
  },

  onFilesDropped(cb: (result: OpenResult) => void): () => void {
    if (isWailsRuntimeEnv()) {
      return WailsEventsOn('files-dropped', (payload: OpenResult) => {
        if (payload) cb(payload)
      })
    }
    return () => {}
  },
}

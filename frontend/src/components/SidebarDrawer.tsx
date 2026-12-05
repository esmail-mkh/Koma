import React, { useMemo, useState } from 'react'
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileArchive,
  FileText,
  Folder,
  FolderPlus,
  Image as ImageIcon,
  Layers,
  LibraryBig,
  Loader2,
  Maximize2,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { usePdfLibraryCovers } from '../hooks/usePdfLibraryCovers'
import { useDrawerCloseSwipe } from '../hooks/useSidebarSwipe'
import { formatRelativeTime, interpolate, TranslationStrings } from '../i18n'
import {
  ChapterContent,
  ChapterSummary,
  HistoryEntry,
  Language,
  LibraryEntry,
  ReadingStatus,
} from '../types/reader'
import { CoverThumb } from './CoverThumb'
import {
  resolveEffectiveStatus,
  StatusMenuButton,
  StatusPill,
} from './ReadingStatusControl'

interface SidebarDrawerProps {
  t: TranslationStrings
  language: Language
  isOpen: boolean
  isMobileViewport: boolean
  isAndroid?: boolean
  canPickFolder?: boolean
  activeTab: 'chapters' | 'history' | 'library'
  onTabChange: (tab: 'chapters' | 'history' | 'library') => void
  chapters: ChapterSummary[]
  activeChapter: ChapterContent | null
  history: HistoryEntry[]
  libraryRoots: string[]
  libraryCurrentDir: string
  libraryEntries: LibraryEntry[]
  libraryLoading: boolean
  autoDiscoverSiblings: boolean
  onSelectChapter: (chapterId: string) => void
  onCloseChapter: (chapterId: string) => void
  onCloseOtherChapters: (keepChapterId: string) => void
  onCloseAllChapters: () => void
  onOpenSibling: (path: string) => void
  onPrevChapter: () => void
  onNextChapter: () => void
  canPrevChapter: boolean
  canNextChapter: boolean
  onOpenHistoryEntry: (entry: HistoryEntry) => void
  onToggleHistoryBookmark: (entry: HistoryEntry) => void
  onChangeReadingStatus: (
    path: string,
    title: string,
    sourceType: string,
    status: ReadingStatus,
  ) => void
  onDeleteHistoryEntry: (entry: HistoryEntry) => void
  onClearHistory: () => void
  onAddLibraryRoot: () => void
  onOpenLibraryFull: () => void
  onNavigateLibraryDir: (dirPath: string) => void
  onOpenLibraryPath: (path: string) => void
  onPdfCoverSaved: (coverTarget: string, coverUrl: string) => void
  onCloseDrawer: () => void
}

function getSourceIcon(sourceType: string) {
  if (sourceType === 'pdf') return FileText
  if (sourceType === 'archive') return FileArchive
  if (sourceType === 'images') return ImageIcon
  return Folder
}

function getSourceBadge(sourceType: string, extension: string, t: TranslationStrings): string {
  if (extension) return extension.replace(/^\./, '').toUpperCase()
  if (sourceType === 'pdf') return t.sidebar.sourcePdf
  if (sourceType === 'archive') return t.sidebar.sourceArchive
  if (sourceType === 'images') return t.sidebar.sourceImages
  return t.sidebar.sourceFolder
}

export const SidebarDrawer: React.FC<SidebarDrawerProps> = ({
  t,
  language,
  isOpen,
  isMobileViewport,
  isAndroid = false,
  canPickFolder = true,
  activeTab,
  onTabChange,
  chapters,
  activeChapter,
  history,
  libraryRoots,
  libraryCurrentDir,
  libraryEntries,
  libraryLoading,
  autoDiscoverSiblings,
  onSelectChapter,
  onCloseChapter,
  onCloseOtherChapters,
  onCloseAllChapters,
  onOpenSibling,
  onPrevChapter,
  onNextChapter,
  canPrevChapter,
  canNextChapter,
  onOpenHistoryEntry,
  onToggleHistoryBookmark,
  onChangeReadingStatus,
  onDeleteHistoryEntry,
  onClearHistory,
  onAddLibraryRoot,
  onOpenLibraryFull,
  onNavigateLibraryDir,
  onOpenLibraryPath,
  onPdfCoverSaved,
  onCloseDrawer,
}) => {
  const isRTL = language === 'fa'
  const drawerCloseSwipe = useDrawerCloseSwipe(
    isMobileViewport && isOpen,
    isRTL ? 'right' : 'left',
    onCloseDrawer,
  )
  const [bookmarksOnly, setBookmarksOnly] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [chapterQuery, setChapterQuery] = useState('')
  const [historyQuery, setHistoryQuery] = useState('')
  const [libraryQuery, setLibraryQuery] = useState('')

  const pdfCovers = usePdfLibraryCovers(
    libraryEntries,
    isOpen && activeTab === 'library' && !isAndroid,
    onPdfCoverSaved,
  )

  const activeId = activeChapter?.chapter.id
  const siblings = activeChapter?.siblings ?? []

  const filteredChapters = useMemo(() => {
    const q = chapterQuery.trim().toLowerCase()
    if (!q) return chapters
    return chapters.filter((ch) => ch.title.toLowerCase().includes(q))
  }, [chapters, chapterQuery])

  const filteredSiblings = useMemo(() => {
    const q = chapterQuery.trim().toLowerCase()
    if (!q) return siblings
    return siblings.filter((s) => s.title.toLowerCase().includes(q))
  }, [siblings, chapterQuery])

  const filteredHistory = useMemo(() => {
    const base = bookmarksOnly ? history.filter((item) => item.bookmarked) : history
    const q = historyQuery.trim().toLowerCase()
    if (!q) return base
    return base.filter(
      (item) =>
        item.title.toLowerCase().includes(q) || item.path.toLowerCase().includes(q),
    )
  }, [history, bookmarksOnly, historyQuery])

  const filteredLibrary = useMemo(() => {
    const q = libraryQuery.trim().toLowerCase()
    if (!q) return libraryEntries
    return libraryEntries.filter(
      (item) =>
        item.title.toLowerCase().includes(q) || item.path.toLowerCase().includes(q),
    )
  }, [libraryEntries, libraryQuery])

  const parentDirForUp = useMemo(() => {
    if (!libraryCurrentDir) return ''
    const norm = (p: string) => p.replace(/[\\/]+$/, '').toLowerCase()
    const curNorm = norm(libraryCurrentDir)
    const isRoot = libraryRoots.some((r) => norm(r) === curNorm)
    if (isRoot) return ''
    const idx = Math.max(
      libraryCurrentDir.lastIndexOf('\\'),
      libraryCurrentDir.lastIndexOf('/'),
    )
    if (idx <= 0) return ''
    return libraryCurrentDir.slice(0, idx)
  }, [libraryCurrentDir, libraryRoots])

  const drawerContent = (
    <div
      className={`flex h-full shrink-0 flex-col transition-[transform,translate,opacity] duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isMobileViewport
          ? 'w-full'
          : isOpen
            ? 'w-[290px] translate-x-0 opacity-100'
            : 'w-[290px] ltr:-translate-x-5 rtl:translate-x-5 opacity-0'
      }`}
    >
      {/* Top 3-Tab Bar */}
      <div className="flex items-center gap-1 border-b border-[var(--border-hairline)] p-2">
        <button
          type="button"
          onClick={() => onTabChange('chapters')}
          className={`ui-transition flex flex-1 items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-[11px] font-semibold active:scale-[0.98] ${
            activeTab === 'chapters'
              ? 'bg-[var(--bg-active)] text-[var(--accent-primary)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Layers className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{t.sidebar.chaptersTab}</span>
          {chapters.length > 0 && (
            <span className="tabular-mono rounded-full bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[9px]">
              {chapters.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onTabChange('history')}
          className={`ui-transition flex flex-1 items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-[11px] font-semibold active:scale-[0.98] ${
            activeTab === 'history'
              ? 'bg-[var(--bg-active)] text-[var(--accent-primary)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Clock className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{t.sidebar.historyTab}</span>
        </button>

        {canPickFolder && (
          <button
            type="button"
            onClick={() => onTabChange('library')}
            className={`ui-transition flex flex-1 items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-[11px] font-semibold active:scale-[0.98] ${
              activeTab === 'library'
                ? 'bg-[var(--bg-active)] text-[var(--accent-primary)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <LibraryBig className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{t.sidebar.libraryTab}</span>
          </button>
        )}

        {isMobileViewport && (
          <button
            type="button"
            onClick={onCloseDrawer}
            title={t.about.close}
            aria-label={t.about.close}
            className="ui-transition flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-90"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Tab Body */}
      {activeTab === 'chapters' ? (
        <div
          key="chapters"
          className="mr-fade-in scrollbar-thin flex flex-1 flex-col overflow-y-auto overflow-x-hidden overscroll-x-none"
          style={{ touchAction: 'pan-y' }}
        >
          {(chapters.length > 0 || siblings.length > 0) && (
            <div className="px-2.5 pt-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 ltr:left-2.5 rtl:right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={chapterQuery}
                  onChange={(e) => setChapterQuery(e.target.value)}
                  placeholder={t.sidebar.searchChapters}
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] py-1.5 ltr:pr-7 ltr:pl-8 rtl:pr-8 rtl:pl-7 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
                {chapterQuery && (
                  <button
                    type="button"
                    onClick={() => setChapterQuery('')}
                    className="absolute top-1/2 ltr:right-1.5 rtl:left-1.5 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Open Chapters Header */}
          <div className="flex items-center justify-between px-3 pt-3 pb-1.5">
            <h2 className="text-xs font-semibold text-[var(--text-secondary)]">
              {t.sidebar.openChapters}
            </h2>
            {chapters.length > 0 && (
              <div className="flex items-center gap-2 text-[11px]">
                {chapters.length > 1 && activeId && (
                  <button
                    type="button"
                    onClick={() => onCloseOtherChapters(activeId)}
                    className="ui-transition text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    {t.sidebar.closeOthers}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onCloseAllChapters}
                  className="ui-transition text-[var(--text-muted)] hover:text-rose-400"
                >
                  {t.sidebar.closeAll}
                </button>
              </div>
            )}
          </div>

          {/* Open Chapters List */}
          <div className="space-y-1 px-2 pb-3">
            {chapters.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[var(--border-hairline)] px-3 py-5 text-center text-xs text-[var(--text-muted)]">
                {t.sidebar.noChaptersOpen}
              </p>
            ) : filteredChapters.length === 0 ? (
              <p className="px-2 py-3 text-center text-xs text-[var(--text-muted)]">
                {t.sidebar.noMatches}
              </p>
            ) : (
              filteredChapters.map((ch) => {
                const isActive = ch.id === activeId
                const Icon = getSourceIcon(ch.sourceType)
                const badge = getSourceBadge(ch.sourceType, ch.extension, t)
                const histMatch = ch.path
                  ? history.find((h) => h.path === ch.path)
                  : undefined
                const chapterStatus = resolveEffectiveStatus({
                  readingStatus: histMatch?.readingStatus ?? ch.readingStatus,
                  lastPage: ch.lastPage,
                  totalPages: ch.pageCount,
                })
                const progressPct =
                  ch.pageCount > 1
                    ? Math.min(100, Math.round(((ch.lastPage + 1) / ch.pageCount) * 100))
                    : 0

                return (
                  <div
                    key={ch.id}
                    role="button"
                    tabIndex={0}
                    title={ch.path || ch.title}
                    onClick={() => onSelectChapter(ch.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onSelectChapter(ch.id)
                      }
                    }}
                    className={`group ui-transition relative flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 active:scale-[0.985] ${
                      isActive
                        ? 'border-[var(--accent-primary-40)] bg-[var(--bg-active)]'
                        : 'border-transparent hover:border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    {isActive && (
                      <span className="absolute inset-y-1.5 ltr:left-0.5 rtl:right-0.5 w-[3px] rounded-full bg-[var(--accent-primary)]" />
                    )}

                    <CoverThumb
                      coverUrl={ch.coverUrl}
                      title={ch.title}
                      className="h-11 w-8 rounded-md"
                      fallback={
                        <Icon
                          className={`h-4 w-4 ${
                            isActive ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'
                          }`}
                        />
                      }
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className={`truncate text-xs font-medium ${
                            isActive
                              ? 'text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)]'
                          }`}
                        >
                          {ch.title}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                        <span className="inline-flex items-center gap-1">
                          <span dir="ltr" className="tabular-mono">{ch.pageCount}</span>
                          <span>{t.sidebar.pagesShort}</span>
                        </span>
                        <span className="opacity-40">•</span>
                        <span
                          className={`text-[10px] ${
                            ch.extension ? 'tabular-mono uppercase' : 'font-medium'
                          }`}
                        >
                          {badge}
                        </span>
                        {ch.lastPage > 0 && ch.pageCount > 0 && (
                          <>
                            <span className="opacity-40">•</span>
                            <span dir="ltr" className="tabular-mono text-[var(--accent-primary)]">
                              {progressPct}%
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {ch.path ? (
                        <StatusMenuButton
                          status={chapterStatus}
                          t={t}
                          iconOnlyOnUnread
                          onChange={(nextStatus) =>
                            onChangeReadingStatus(
                              ch.path,
                              ch.title,
                              ch.sourceType,
                              nextStatus,
                            )
                          }
                        />
                      ) : chapterStatus !== 'unread' ? (
                        <StatusPill status={chapterStatus} t={t} compact />
                      ) : null}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onCloseChapter(ch.id)
                        }}
                        title={t.sidebar.closeChapter}
                        aria-label={t.sidebar.closeChapter}
                        className="ui-transition flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] opacity-70 hover:bg-rose-500/15 hover:text-rose-400 group-hover:opacity-100"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>

          {/* Neighbor / Sibling Chapters Section */}
          <div className="border-t border-[var(--border-hairline)] pt-3">
            <div className="flex items-center justify-between px-3 pb-2">
              <h2 className="text-xs font-semibold text-[var(--text-secondary)]">
                {t.sidebar.neighborsTitle}
              </h2>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={!canPrevChapter}
                  onClick={onPrevChapter}
                  title={t.sidebar.prevChapter}
                  aria-label={t.sidebar.prevChapter}
                  className="ui-transition flex h-6 w-6 items-center justify-center rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] active:scale-90 disabled:opacity-30 disabled:pointer-events-none"
                >
                  {isRTL ? (
                    <ChevronRight className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronLeft className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  disabled={!canNextChapter}
                  onClick={onNextChapter}
                  title={t.sidebar.nextChapter}
                  aria-label={t.sidebar.nextChapter}
                  className="ui-transition flex h-6 w-6 items-center justify-center rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] active:scale-90 disabled:opacity-30 disabled:pointer-events-none"
                >
                  {isRTL ? (
                    <ChevronLeft className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-1 px-2 pb-4">
              {!autoDiscoverSiblings ? (
                <p className="px-2 py-3 text-xs text-[var(--text-muted)]">
                  {t.sidebar.siblingsDisabled}
                </p>
              ) : siblings.length === 0 ? (
                <p className="px-2 py-3 text-xs text-[var(--text-muted)]">
                  {t.sidebar.noNeighbors}
                </p>
              ) : filteredSiblings.length === 0 ? (
                <p className="px-2 py-3 text-center text-xs text-[var(--text-muted)]">
                  {t.sidebar.noMatches}
                </p>
              ) : (
                filteredSiblings.map((sib) => {
                  const Icon = getSourceIcon(sib.sourceType)
                  const sibStatus = resolveEffectiveStatus({
                    readingStatus: sib.readingStatus,
                    completed: sib.completed,
                    lastPage: sib.lastPage,
                    totalPages: sib.totalPages,
                  })
                  const partialPage =
                    sibStatus !== 'completed' && sib.totalPages && sib.lastPage && sib.lastPage > 0
                      ? `${sib.lastPage + 1}/${sib.totalPages}`
                      : ''
                  return (
                    <button
                      key={sib.path}
                      type="button"
                      onClick={() => onOpenSibling(sib.path)}
                      title={sib.path}
                      className={`ui-transition flex min-h-[38px] w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start active:scale-[0.985] ${
                        sib.isCurrent
                          ? 'bg-[var(--bg-active)] text-[var(--accent-primary)] font-semibold'
                          : sibStatus === 'completed' || sibStatus === 'dropped'
                            ? 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <CoverThumb
                        coverUrl={sib.coverUrl}
                        title={sib.title}
                        className="h-10 w-7 rounded-md"
                        fallback={<Icon className="h-3.5 w-3.5 opacity-80" />}
                      />
                      <span className="flex-1 truncate text-xs">{sib.title}</span>
                      {sibStatus !== 'unread' && !sib.isCurrent && (
                        <StatusPill status={sibStatus} t={t} compact />
                      )}
                      {partialPage && !sib.isCurrent && (
                        <span dir="ltr" className="tabular-mono shrink-0 text-[10px] text-[var(--accent-primary)]">
                          {partialPage}
                        </span>
                      )}
                      {sib.extension && (
                        <span className="tabular-mono text-[10px] uppercase text-[var(--text-muted)]">
                          {sib.extension.replace(/^\./, '')}
                        </span>
                      )}
                    </button>
                  )
                })
              )}
            </div>
          </div>
        </div>
      ) : activeTab === 'history' ? (
        /* History & Bookmarks Tab */
        <div key="history" className="mr-fade-in flex flex-1 flex-col overflow-hidden">
          {history.length > 0 && (
            <div className="border-b border-[var(--border-hairline)] px-2.5 pt-2.5 pb-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 ltr:left-2.5 rtl:right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={historyQuery}
                  onChange={(e) => setHistoryQuery(e.target.value)}
                  placeholder={t.sidebar.searchHistory}
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] py-1.5 ltr:pr-7 ltr:pl-8 rtl:pr-8 rtl:pl-7 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
                {historyQuery && (
                  <button
                    type="button"
                    onClick={() => setHistoryQuery('')}
                    className="absolute top-1/2 ltr:right-1.5 rtl:left-1.5 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3 py-2">
            <div className="flex rounded-lg bg-[var(--bg-subtle)] p-0.5 text-[11px] font-medium">
              <button
                type="button"
                onClick={() => setBookmarksOnly(false)}
                className={`ui-transition rounded-md px-2 py-1 active:scale-95 ${
                  !bookmarksOnly
                    ? 'bg-[var(--bg-elevated-solid)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t.sidebar.allHistory}
              </button>
              <button
                type="button"
                onClick={() => setBookmarksOnly(true)}
                className={`ui-transition flex items-center gap-1 rounded-md px-2 py-1 active:scale-95 ${
                  bookmarksOnly
                    ? 'bg-[var(--bg-elevated-solid)] text-amber-400 shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Bookmark className="h-3 w-3" />
                <span>{t.sidebar.bookmarksOnly}</span>
              </button>
            </div>

            {history.length > 0 && (
              <div className="flex items-center gap-1">
                {confirmClear ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmClear(false)
                        onClearHistory()
                      }}
                      className="rounded px-1.5 py-0.5 text-[11px] font-semibold text-rose-400 hover:bg-rose-500/15"
                    >
                      {t.sidebar.confirmClearHistory}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="rounded px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                    >
                      {t.sidebar.cancel}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    title={t.sidebar.clearHistory}
                    aria-label={t.sidebar.clearHistory}
                    className="ui-transition flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-rose-500/15 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>

          <div
            className="scrollbar-thin flex-1 space-y-1.5 overflow-y-auto overflow-x-hidden overscroll-x-none p-2"
            style={{ touchAction: 'pan-y' }}
          >
            {filteredHistory.length === 0 ? (
              <p className="px-3 py-8 text-center text-xs text-[var(--text-muted)]">
                {historyQuery.trim()
                  ? t.sidebar.noMatches
                  : bookmarksOnly
                    ? t.sidebar.noBookmarks
                    : t.sidebar.noHistory}
              </p>
            ) : (
              filteredHistory.map((entry) => {
                const Icon = getSourceIcon(entry.sourceType)
                const resumeStr =
                  entry.totalPages > 0
                    ? interpolate(t.sidebar.resumePage, {
                        page: Math.min(entry.totalPages, entry.lastPage + 1),
                        total: entry.totalPages,
                      })
                    : ''
                const pct =
                  entry.totalPages > 0
                    ? Math.min(
                        100,
                        Math.max(3, Math.round(((entry.lastPage + 1) / entry.totalPages) * 100)),
                      )
                    : 0

                const isUnavailableTemp = Boolean(entry.missing && !entry.safTreeUri)

                return (
                  <div
                    key={entry.path}
                    role="button"
                    tabIndex={0}
                    title={entry.path}
                    onClick={() => onOpenHistoryEntry(entry)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onOpenHistoryEntry(entry)
                      }
                    }}
                    className={`group ui-transition flex cursor-pointer items-center gap-2.5 rounded-xl border border-transparent px-2 py-2 hover:border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] active:scale-[0.985] ${
                      isUnavailableTemp ? 'opacity-65' : ''
                    }`}
                  >
                    <CoverThumb
                      coverUrl={entry.coverUrl}
                      title={entry.title}
                      className="h-12 w-9 rounded-md"
                      fallback={<Icon className="h-4 w-4 text-[var(--text-muted)]" />}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                        {entry.title}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                        {resumeStr && (
                          <span className="font-medium tabular-nums text-[var(--accent-primary)]">
                            {resumeStr}
                          </span>
                        )}
                        {isUnavailableTemp ? (
                          <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                            {t.sidebar.tempCleanedBadge}
                          </span>
                        ) : (
                          <span>{formatRelativeTime(entry.updatedAt, t)}</span>
                        )}
                      </div>
                      {entry.totalPages > 0 && (
                        <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-hover)]">
                          <div
                            className="h-full rounded-full bg-[var(--accent-primary)] opacity-80"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5">
                      <StatusMenuButton
                        status={resolveEffectiveStatus(entry)}
                        t={t}
                        iconOnlyOnUnread
                        onChange={(nextStatus) =>
                          onChangeReadingStatus(
                            entry.path,
                            entry.title,
                            entry.sourceType,
                            nextStatus,
                          )
                        }
                      />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onToggleHistoryBookmark(entry)
                        }}
                        title={
                          entry.bookmarked
                            ? t.sidebar.removeBookmark
                            : t.sidebar.toggleBookmark
                        }
                        aria-label={
                          entry.bookmarked
                            ? t.sidebar.removeBookmark
                            : t.sidebar.toggleBookmark
                        }
                        className={`ui-transition flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${
                          entry.bookmarked
                            ? 'text-amber-400 hover:bg-amber-500/15'
                            : 'text-[var(--text-muted)] opacity-55 hover:bg-[var(--bg-hover)] group-hover:opacity-100'
                        }`}
                      >
                        <Bookmark
                          className="h-3.5 w-3.5"
                          fill={entry.bookmarked ? 'currentColor' : 'none'}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onDeleteHistoryEntry(entry)
                        }}
                        title={t.sidebar.deleteEntry}
                        aria-label={t.sidebar.deleteEntry}
                        className="ui-transition flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] opacity-55 hover:bg-rose-500/15 hover:text-rose-400 group-hover:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      ) : (
        /* Library Tab */
        <div key="library" className="mr-fade-in flex flex-1 flex-col overflow-hidden">
          {isAndroid ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--bg-active)] text-[var(--accent-primary)]">
                <LibraryBig className="h-6 w-6" />
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                {t.fileManager.description}
              </p>
              <button
                type="button"
                onClick={onOpenLibraryFull}
                className="ui-transition inline-flex items-center gap-2 rounded-xl bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[var(--accent-primary-hover)] active:scale-95"
              >
                <LibraryBig className="h-4 w-4" />
                <span>{t.library.androidOpenBtn}</span>
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-1.5 border-b border-[var(--border-hairline)] px-2.5 py-2">
                <button
                  type="button"
                  onClick={onAddLibraryRoot}
                  className="ui-transition inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-1.5 text-[11px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:scale-95"
                >
                  <FolderPlus className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  <span className="truncate">{t.library.addFolder}</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenLibraryFull}
                  title={t.library.viewAll}
                  aria-label={t.library.viewAll}
                  className="ui-transition flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
              </div>

              {libraryRoots.length > 0 && (
                <div className="space-y-1.5 border-b border-[var(--border-hairline)] px-2.5 py-2">
                  {libraryCurrentDir && (
                    <div className="flex items-center justify-between gap-1">
                      <button
                        type="button"
                        onClick={() => onNavigateLibraryDir(parentDirForUp)}
                        className="ui-transition inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent-primary)] hover:bg-[var(--bg-active)]"
                      >
                        {isRTL ? (
                          <ChevronRight className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronLeft className="h-3.5 w-3.5" />
                        )}
                        <span>{t.library.backUp}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenLibraryPath(libraryCurrentDir)}
                        className="ui-transition rounded-md bg-[var(--bg-active)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-primary)] hover:opacity-90"
                      >
                        {t.library.openSeries}
                      </button>
                    </div>
                  )}

                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 ltr:left-2.5 rtl:right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                      type="text"
                      value={libraryQuery}
                      onChange={(e) => setLibraryQuery(e.target.value)}
                      placeholder={t.library.searchPlaceholder}
                      className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] py-1.5 ltr:pr-7 ltr:pl-8 rtl:pr-8 rtl:pl-7 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                    />
                    {libraryQuery && (
                      <button
                        type="button"
                        onClick={() => setLibraryQuery('')}
                        className="absolute top-1/2 ltr:right-1.5 rtl:left-1.5 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div
                className="scrollbar-thin flex-1 space-y-1 overflow-y-auto overflow-x-hidden overscroll-x-none p-2"
                style={{ touchAction: 'pan-y' }}
              >
                {libraryRoots.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[var(--border-hairline)] px-3 py-6 text-center text-xs leading-relaxed text-[var(--text-muted)]">
                    {t.library.emptyDesc}
                  </p>
                ) : libraryLoading && libraryEntries.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 py-8 text-xs text-[var(--text-muted)]">
                    <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-primary)]" />
                    <span>{t.fileManager.loadingFolder}</span>
                  </div>
                ) : filteredLibrary.length === 0 ? (
                  <p className="px-3 py-6 text-center text-xs text-[var(--text-muted)]">
                    {libraryQuery.trim() ? t.library.noMatches : t.library.emptyDir}
                  </p>
                ) : (
                  filteredLibrary.map((item) => {
                    const isSeries = item.kind === 'series'
                    const effectiveCover =
                      item.coverUrl || (item.pdfId ? pdfCovers[item.pdfId] : undefined)
                    const Icon =
                      item.kind === 'pdf'
                        ? FileText
                        : item.kind === 'archive'
                          ? FileArchive
                          : Folder

                    return (
                      <button
                        key={item.path}
                        type="button"
                        title={item.path}
                        onClick={() => {
                          if (isSeries) {
                            onNavigateLibraryDir(item.path)
                          } else {
                            onOpenLibraryPath(item.path)
                          }
                        }}
                        className="ui-transition flex w-full items-center gap-2.5 rounded-xl border border-transparent px-2 py-1.5 text-start hover:border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] active:scale-[0.985]"
                      >
                        <CoverThumb
                          coverUrl={effectiveCover}
                          title={item.title}
                          className="h-12 w-9 rounded-md"
                          fallback={<Icon className="h-4 w-4 text-[var(--text-muted)]" />}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                            {item.title}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                            {isSeries ? (
                              <span className="font-medium text-[var(--accent-primary)]">
                                {interpolate(t.library.itemsCount, {
                                  count: item.itemCount ?? 0,
                                })}
                              </span>
                            ) : (
                              <span className="tabular-mono uppercase">
                                {item.extension
                                  ? item.extension.replace(/^\./, '')
                                  : 'DIR'}
                              </span>
                            )}
                            {item.bookmarked && (
                              <Bookmark
                                className="h-2.5 w-2.5 text-amber-400"
                                fill="currentColor"
                              />
                            )}
                            {(() => {
                              const st = resolveEffectiveStatus(item)
                              return st !== 'unread' ? (
                                <StatusPill status={st} t={t} compact />
                              ) : null
                            })()}
                          </div>
                        </div>
                        {isSeries &&
                          (isRTL ? (
                            <ChevronLeft className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                          ))}
                      </button>
                    )
                  })
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )

  if (isMobileViewport) {
    return (
      <div
        {...drawerCloseSwipe}
        aria-hidden={!isOpen}
        className={`fixed inset-0 z-40 ${
          isOpen ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
        style={{ touchAction: 'pan-y' }}
      >
        <div
          aria-hidden={!isOpen}
          onClick={onCloseDrawer}
          className={`fixed inset-0 bg-black/45 backdrop-blur-[2px] transition-opacity duration-200 ease-out ${
            isOpen
              ? 'pointer-events-auto opacity-100'
              : 'pointer-events-none opacity-0'
          }`}
        />
        <aside
          id="chapter-sidebar"
          aria-hidden={!isOpen}
          inert={!isOpen}
          className={`glass-panel fixed inset-y-0 ltr:left-0 rtl:right-0 z-40 flex h-full w-[290px] max-w-[85vw] flex-col overflow-hidden ltr:border-r rtl:border-l border-[var(--glass-border)] pt-[var(--koma-safe-top)] pb-[var(--koma-safe-bottom)] shadow-2xl select-none transition-[transform,translate,opacity] duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isOpen
              ? 'pointer-events-auto translate-x-0 opacity-100'
              : 'pointer-events-none ltr:-translate-x-full rtl:translate-x-full opacity-0'
          }`}
          style={{ touchAction: 'pan-y' }}
        >
          {drawerContent}
        </aside>
      </div>
    )
  }

  return (
    <aside
      id="chapter-sidebar"
      aria-hidden={!isOpen}
      inert={!isOpen}
      className={`glass-bar flex h-full shrink-0 flex-col overflow-hidden select-none transition-[width,opacity,border-color] duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isOpen
          ? 'w-[290px] ltr:border-r rtl:border-l border-[var(--glass-border)] opacity-100'
          : 'pointer-events-none w-0 ltr:border-r-0 rtl:border-l-0 border-transparent opacity-0'
      }`}
    >
      {drawerContent}
    </aside>
  )
}

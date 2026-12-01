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
  Image as ImageIcon,
  Layers,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { useDrawerCloseSwipe } from '../hooks/useSidebarSwipe'
import { formatRelativeTime, interpolate, TranslationStrings } from '../i18n'
import {
  ChapterContent,
  ChapterSummary,
  HistoryEntry,
  Language,
} from '../types/reader'

interface SidebarDrawerProps {
  t: TranslationStrings
  language: Language
  isOpen: boolean
  isMobileViewport: boolean
  activeTab: 'chapters' | 'history'
  onTabChange: (tab: 'chapters' | 'history') => void
  chapters: ChapterSummary[]
  activeChapter: ChapterContent | null
  history: HistoryEntry[]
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
  onDeleteHistoryEntry: (entry: HistoryEntry) => void
  onClearHistory: () => void
  onCloseDrawer: () => void
}

const HistoryCoverThumb: React.FC<{ coverUrl?: string; title: string; fallbackIcon: React.ReactNode }> = ({
  coverUrl,
  title,
  fallbackIcon,
}) => {
  const [failed, setFailed] = useState(false)
  if (coverUrl && !failed) {
    return (
      <img
        src={coverUrl}
        alt={title}
        loading="lazy"
        onError={() => setFailed(true)}
        className="h-12 w-9 shrink-0 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] object-cover"
      />
    )
  }
  return (
    <div className="flex h-12 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
      {fallbackIcon}
    </div>
  )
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
  activeTab,
  onTabChange,
  chapters,
  activeChapter,
  history,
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
  onDeleteHistoryEntry,
  onClearHistory,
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
      {/* Top 2-Tab Bar */}
      <div className="flex items-center gap-1 border-b border-[var(--border-hairline)] p-2">
        <button
          type="button"
          onClick={() => onTabChange('chapters')}
          className={`ui-transition flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold active:scale-[0.98] ${
            activeTab === 'chapters'
              ? 'bg-[var(--bg-active)] text-[var(--accent-primary)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          <span>{t.sidebar.chaptersTab}</span>
          {chapters.length > 0 && (
            <span className="tabular-mono rounded-full bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px]">
              {chapters.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onTabChange('history')}
          className={`ui-transition flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold active:scale-[0.98] ${
            activeTab === 'history'
              ? 'bg-[var(--bg-active)] text-[var(--accent-primary)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Clock className="h-3.5 w-3.5" />
          <span>{t.sidebar.historyTab}</span>
        </button>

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

                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        isActive ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'
                      }`}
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
                  const partialPage =
                    !sib.completed && sib.totalPages && sib.lastPage && sib.lastPage > 0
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
                          : sib.completed
                            ? 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0 opacity-80" />
                      <span className="flex-1 truncate text-xs">{sib.title}</span>
                      {sib.completed && !sib.isCurrent && (
                        <span
                          title={t.sidebar.readBadge}
                          className="inline-flex shrink-0 items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-400"
                        >
                          <Check className="h-2.5 w-2.5" />
                          <span>{t.sidebar.readBadge}</span>
                        </span>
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
      ) : (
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
                    <HistoryCoverThumb
                      coverUrl={entry.coverUrl}
                      title={entry.title}
                      fallbackIcon={<Icon className="h-4 w-4 text-[var(--text-muted)]" />}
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

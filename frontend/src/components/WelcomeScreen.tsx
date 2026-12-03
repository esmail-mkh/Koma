import React from 'react'
import {
  Bookmark,
  BookOpen,
  Clock,
  FileArchive,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Heart,
  Image as ImageIcon,
  Keyboard,
  LibraryBig,
  Play,
  Sparkles,
} from 'lucide-react'
import { usePdfLibraryCovers } from '../hooks/usePdfLibraryCovers'
import { formatRelativeTime, interpolate, TranslationStrings } from '../i18n'
import { HistoryEntry, LibraryEntry } from '../types/reader'
import { CoverThumb } from './CoverThumb'

interface WelcomeScreenProps {
  t: TranslationStrings
  history: HistoryEntry[]
  libraryRoots: string[]
  libraryPreview: LibraryEntry[]
  isStandaloneBrowser: boolean
  isMobile: boolean
  isAndroid: boolean
  canPickFolder: boolean
  onOpenImages: () => void
  onOpenArchives: () => void
  onOpenPdf: () => void
  onOpenFolder: () => void
  onOpenLibrary: () => void
  onAddLibraryRoot: () => void
  onOpenLibraryItem: (item: LibraryEntry) => void
  onPdfCoverSaved: (coverTarget: string, coverUrl: string) => void
  onOpenDemo: () => void
  onOpenHistoryEntry: (entry: HistoryEntry) => void
  onOpenHistoryTab: () => void
  onOpenShortcuts: () => void
  onOpenDonate: () => void
}

function calcProgressPct(entry: HistoryEntry): number {
  if (!entry.totalPages || entry.totalPages <= 0) return 0
  return Math.min(100, Math.max(2, Math.round(((entry.lastPage + 1) / entry.totalPages) * 100)))
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  t,
  history,
  libraryRoots,
  libraryPreview,
  isStandaloneBrowser,
  isMobile,
  isAndroid,
  canPickFolder,
  onOpenImages,
  onOpenArchives,
  onOpenPdf,
  onOpenFolder,
  onOpenLibrary,
  onAddLibraryRoot,
  onOpenLibraryItem,
  onPdfCoverSaved,
  onOpenDemo,
  onOpenHistoryEntry,
  onOpenHistoryTab,
  onOpenShortcuts,
  onOpenDonate,
}) => {
  const latest =
    history.find((item) => !item.missing || Boolean(item.safTreeUri)) ?? null
  const recent = history.slice(0, 6)
  const previewItems = libraryPreview.slice(0, 6)
  const pdfPreviewCovers = usePdfLibraryCovers(
    previewItems,
    !isAndroid && previewItems.length > 0,
    onPdfCoverSaved,
  )

  const folderCard = canPickFolder && (
    <div
      className={`mr-fade-up ${isAndroid ? 'col-span-2' : ''}`}
      style={{ animationDelay: isAndroid ? '60ms' : '190ms' }}
    >
      <button
        type="button"
        onClick={onOpenFolder}
        className="glass-card group ui-transition flex h-full w-full flex-col items-start rounded-2xl border border-[var(--glass-border)] p-4 text-start hover:-translate-y-1 hover:border-[var(--accent-primary-50)] hover:shadow-lg active:scale-[0.985] sm:p-5"
      >
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/15 text-rose-400 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-110">
          <FolderOpen className="h-5 w-5" />
        </div>
        <span className="text-sm font-semibold text-[var(--text-primary)]">
          {isAndroid ? t.fileManager.title : t.welcome.openFolderTitle}
        </span>
        <span className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
          {isAndroid ? t.fileManager.description : t.welcome.openFolderDesc}
        </span>
      </button>
    </div>
  )

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
      <div
        aria-hidden="true"
        className="mr-ambient-aura pointer-events-none absolute inset-0"
      />
      <div
        className="scrollbar-thin relative z-10 flex flex-1 flex-col items-center overflow-y-auto overflow-x-hidden overscroll-x-none px-4 pt-6 pb-[calc(2.5rem+var(--koma-safe-bottom))] sm:px-6 sm:py-10"
        style={{ touchAction: 'pan-y' }}
      >
        <div className="my-auto w-full max-w-3xl space-y-6 sm:space-y-8">
        {/* Clean Focal Welcome Header */}
        <div className="mr-fade-up flex flex-col items-center text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 via-violet-500 to-rose-500 text-white shadow-lg sm:mb-5 sm:h-16 sm:w-16">
            <BookOpen className="h-7 w-7 sm:h-8 sm:w-8" />
          </div>

          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            {t.welcome.headline}
          </h1>
          <p className="mt-2 max-w-xl text-xs leading-relaxed text-[var(--text-secondary)] sm:mt-2.5 sm:text-sm">
            {canPickFolder && !isAndroid ? t.welcome.subheadline : t.welcome.subheadlineMobile}
          </p>

          {isStandaloneBrowser && (
            <p className="mr-badge-amber mt-3 rounded-lg border px-3 py-1.5 text-xs font-medium">
              {t.welcome.browserPreviewNotice}
            </p>
          )}
        </div>

        {/* Resume Last Read Spotlight */}
        {latest && (
          <div className="mr-fade-up" style={{ animationDelay: '40ms' }}>
            <button
              type="button"
              onClick={() => onOpenHistoryEntry(latest)}
              className="glass-card group ui-transition relative flex w-full items-center gap-3.5 overflow-hidden rounded-2xl border border-[var(--accent-primary-40)] p-3.5 text-start shadow-md hover:-translate-y-0.5 hover:border-[var(--accent-primary-50)] hover:shadow-lg active:scale-[0.99] sm:gap-4 sm:p-4"
            >
              <CoverThumb
                coverUrl={latest.coverUrl}
                title={latest.title}
                className="h-16 w-11 min-[360px]:h-20 min-[360px]:w-14 sm:h-24 sm:w-16"
                iconSize="h-6 w-6"
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-[var(--bg-active)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--accent-primary)]">
                    {t.welcome.continueTitle}
                  </span>
                  {latest.bookmarked && (
                    <Bookmark
                      className="h-3.5 w-3.5 text-amber-400"
                      fill="currentColor"
                    />
                  )}
                </div>

                <h2 className="truncate text-sm font-bold text-[var(--text-primary)] sm:text-base">
                  {latest.title}
                </h2>

                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--text-muted)]">
                  {latest.totalPages > 0 && (
                    <span className="font-semibold tabular-nums text-[var(--accent-primary)]">
                      {interpolate(t.sidebar.resumePage, {
                        page: Math.min(latest.totalPages, latest.lastPage + 1),
                        total: latest.totalPages,
                      })}
                    </span>
                  )}
                  <span>{formatRelativeTime(latest.updatedAt, t)}</span>
                </div>

                {latest.totalPages > 0 && (
                  <div className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-[var(--bg-hover)]">
                    <div
                      className="h-full rounded-full bg-[var(--accent-primary)]"
                      style={{ width: `${calcProgressPct(latest)}%` }}
                    />
                  </div>
                )}
              </div>

              <span className="ui-transition inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-2.5 text-xs font-semibold text-white shadow-sm group-hover:bg-[var(--accent-primary-hover)] min-[360px]:h-10 min-[360px]:px-3.5 sm:px-4">
                <Play className="h-3.5 w-3.5" fill="currentColor" />
                <span className="hidden sm:inline">{t.welcome.continueResume}</span>
              </span>
            </button>
          </div>
        )}

        {/* Action Grid */}
        <div
          className={`grid ${
            canPickFolder && !isAndroid
              ? 'grid-cols-1 min-[360px]:grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4'
              : isAndroid
                ? 'grid-cols-2 gap-2.5 sm:gap-3'
                : 'grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3'
          }`}
        >
          {isAndroid && folderCard}

          <div className="mr-fade-up" style={{ animationDelay: '90ms' }}>
            <button
              type="button"
              onClick={onOpenImages}
              className="glass-card group ui-transition flex h-full w-full flex-col items-start rounded-2xl border border-[var(--glass-border)] p-4 text-start hover:-translate-y-1 hover:border-[var(--accent-primary-50)] hover:shadow-lg active:scale-[0.985] sm:p-5"
            >
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-110">
                <ImageIcon className="h-5 w-5" />
              </div>
              <span className="text-sm font-semibold text-[var(--text-primary)]">
                {t.welcome.openImagesTitle}
              </span>
              <span className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                {t.welcome.openImagesDesc}
              </span>
            </button>
          </div>

          <div className="mr-fade-up" style={{ animationDelay: '140ms' }}>
            <button
              type="button"
              onClick={onOpenArchives}
              className="glass-card group ui-transition flex h-full w-full flex-col items-start rounded-2xl border border-[var(--glass-border)] p-4 text-start hover:-translate-y-1 hover:border-[var(--accent-primary-50)] hover:shadow-lg active:scale-[0.985] sm:p-5"
            >
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-110">
                <FileArchive className="h-5 w-5" />
              </div>
              <span className="text-sm font-semibold text-[var(--text-primary)]">
                {t.welcome.openArchivesTitle}
              </span>
              <span className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                {t.welcome.openArchivesDesc}
              </span>
            </button>
          </div>

          <div
            className={`mr-fade-up ${isAndroid ? 'col-span-2' : ''}`}
            style={{ animationDelay: '165ms' }}
          >
            <button
              type="button"
              onClick={onOpenPdf}
              className="glass-card group ui-transition flex h-full w-full flex-col items-start rounded-2xl border border-[var(--glass-border)] p-4 text-start hover:-translate-y-1 hover:border-[var(--accent-primary-50)] hover:shadow-lg active:scale-[0.985] sm:p-5"
            >
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-110">
                <FileText className="h-5 w-5" />
              </div>
              <span className="text-sm font-semibold text-[var(--text-primary)]">
                {t.welcome.openPdfTitle}
              </span>
              <span className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                {t.welcome.openPdfDesc}
              </span>
            </button>
          </div>

          {!isAndroid && folderCard}
        </div>

        {/* Standalone Browser Demo Quick Trigger */}
        {isStandaloneBrowser && (
          <div className="mr-fade-up flex justify-center" style={{ animationDelay: '210ms' }}>
            <button
              type="button"
              onClick={onOpenDemo}
              className="ui-transition inline-flex items-center gap-2 rounded-xl bg-[var(--accent-primary)] px-5 py-2.5 text-xs font-semibold text-white shadow-md hover:-translate-y-0.5 hover:bg-[var(--accent-primary-hover)] active:scale-[0.98]"
            >
              <Sparkles className="h-4 w-4" />
              <span>{t.welcome.demoTitle}</span>
            </button>
          </div>
        )}

        {/* My Library Shelf Section */}
        {!isAndroid && canPickFolder && (
          <div
            className="glass-card mr-fade-up rounded-2xl border border-[var(--glass-border)] p-4"
            style={{ animationDelay: '220ms' }}
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                <LibraryBig className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                <span>{t.library.title}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onAddLibraryRoot}
                  className="ui-transition inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95"
                >
                  <FolderPlus className="h-3 w-3" />
                  <span>{t.library.addFolder}</span>
                </button>
                {libraryRoots.length > 0 && (
                  <button
                    type="button"
                    onClick={onOpenLibrary}
                    className="ui-transition text-xs font-medium text-[var(--accent-primary)] hover:underline active:scale-95"
                  >
                    {t.library.viewAll}
                  </button>
                )}
              </div>
            </div>

            {libraryRoots.length === 0 ? (
              <div className="flex flex-col items-center justify-between gap-3 rounded-xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 py-4 text-center sm:flex-row sm:text-start">
                <p className="max-w-lg text-xs leading-relaxed text-[var(--text-muted)]">
                  {t.library.emptyDesc}
                </p>
                <button
                  type="button"
                  onClick={onAddLibraryRoot}
                  className="ui-transition inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[var(--accent-primary-hover)] active:scale-95"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  <span>{t.library.addFolder}</span>
                </button>
              </div>
            ) : previewItems.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[var(--border-hairline)] px-4 py-4 text-center text-xs text-[var(--text-muted)]">
                {t.library.emptyDir}
              </p>
            ) : (
              <div className="grid grid-cols-1 min-[320px]:grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {previewItems.map((item) => {
                  const isSeries = item.kind === 'series'
                  const effectiveCover =
                    item.coverUrl || (item.pdfId ? pdfPreviewCovers[item.pdfId] : undefined)
                  const typeBadge = isSeries
                    ? t.library.seriesBadge
                    : item.extension
                      ? item.extension.replace(/^\./, '').toUpperCase()
                      : 'DIR'

                  return (
                    <button
                      key={item.path}
                      type="button"
                      onClick={() => onOpenLibraryItem(item)}
                      title={item.path}
                      className="group ui-transition flex flex-col overflow-hidden rounded-xl border border-[var(--glass-border)] bg-[var(--bg-subtle)] text-start hover:-translate-y-1 hover:border-[var(--accent-primary-50)] hover:shadow-lg active:scale-[0.98]"
                    >
                      <div className="relative aspect-[2/3] w-full overflow-hidden bg-[var(--bg-canvas)]">
                        <CoverThumb
                          coverUrl={effectiveCover}
                          title={item.title}
                          className="h-full w-full rounded-none border-0 shadow-none transition-transform duration-300 group-hover:scale-[1.03]"
                          iconSize="h-7 w-7"
                        />
                        <span
                          dir="ltr"
                          className={`tabular-mono pointer-events-none absolute top-1.5 ltr:left-1.5 rtl:right-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-white backdrop-blur-xs ${
                            isSeries ? 'bg-indigo-600/85' : 'bg-black/65'
                          }`}
                        >
                          {isSeries && <Folder className="h-2.5 w-2.5" />}
                          <span>{typeBadge}</span>
                        </span>
                      </div>
                      <div className="flex flex-1 flex-col justify-between gap-1 p-2.5">
                        <span className="line-clamp-1 text-xs font-semibold text-[var(--text-primary)]">
                          {item.title}
                        </span>
                        {isSeries ? (
                          <span className="text-[10px] font-medium text-[var(--accent-primary)]">
                            {interpolate(t.library.itemsCount, { count: item.itemCount ?? 0 })}
                          </span>
                        ) : item.totalPages && item.totalPages > 0 ? (
                          <span dir="ltr" className="tabular-mono text-[10px] text-[var(--text-muted)]">
                            {item.totalPages} {t.sidebar.pagesShort}
                          </span>
                        ) : null}
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* Recent Reads with Cover Thumbnails */}
        {recent.length > 0 && (
          <div
            className="glass-card mr-fade-up rounded-2xl border border-[var(--glass-border)] p-4"
            style={{ animationDelay: '240ms' }}
          >
            <div className="mb-3 flex items-center justify-between px-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                <Clock className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                <span>{t.welcome.recentReadsTitle}</span>
              </div>
              <button
                type="button"
                onClick={onOpenHistoryTab}
                className="ui-transition text-xs font-medium text-[var(--accent-primary)] hover:underline active:scale-95"
              >
                {t.welcome.viewAllHistory}
              </button>
            </div>

            <div className="grid grid-cols-1 min-[320px]:grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {recent.map((item) => {
                const pct = calcProgressPct(item)
                const isUnavailableTemp = Boolean(item.missing && !item.safTreeUri)
                const isCompleted =
                  item.totalPages > 0 && (item.lastPage >= item.totalPages - 1 || pct >= 96)
                const typeBadge =
                  item.sourceType === 'pdf'
                    ? 'PDF'
                    : item.sourceType === 'archive'
                      ? 'ZIP'
                      : item.sourceType === 'images'
                        ? 'IMG'
                        : 'DIR'

                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => onOpenHistoryEntry(item)}
                    title={item.path}
                    className={`group ui-transition flex flex-col overflow-hidden rounded-xl border border-[var(--glass-border)] bg-[var(--bg-subtle)] text-start hover:-translate-y-1 hover:border-[var(--accent-primary-50)] hover:shadow-lg active:scale-[0.98] ${
                      isUnavailableTemp ? 'opacity-65' : ''
                    }`}
                  >
                    <div className="relative aspect-[2/3] w-full overflow-hidden bg-[var(--bg-canvas)]">
                      <CoverThumb
                        coverUrl={item.coverUrl}
                        title={item.title}
                        className="h-full w-full rounded-none border-0 shadow-none transition-transform duration-300 group-hover:scale-[1.03]"
                        iconSize="h-7 w-7"
                      />

                      <span
                        dir="ltr"
                        className="tabular-mono pointer-events-none absolute top-1.5 ltr:left-1.5 rtl:right-1.5 rounded-md bg-black/65 px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-white/90 backdrop-blur-xs"
                      >
                        {typeBadge}
                      </span>

                      {item.bookmarked && (
                        <span className="pointer-events-none absolute top-1.5 ltr:right-1.5 rtl:left-1.5 flex h-5 w-5 items-center justify-center rounded-md bg-black/60 text-amber-400 backdrop-blur-xs">
                          <Bookmark className="h-3 w-3" fill="currentColor" />
                        </span>
                      )}

                      {item.totalPages > 0 && (
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-black/45">
                          <div
                            className={`h-full ${isCompleted ? 'bg-emerald-400' : 'bg-[var(--accent-primary)]'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex flex-1 flex-col justify-between gap-1 p-2.5">
                      <span className="line-clamp-1 text-xs font-semibold text-[var(--text-primary)]">
                        {item.title}
                      </span>
                      <div className="flex items-center justify-between gap-1 text-[10px] text-[var(--text-muted)]">
                        {isUnavailableTemp ? (
                          <span className="truncate">{t.sidebar.tempCleanedBadge}</span>
                        ) : item.totalPages > 0 ? (
                          <span
                            dir="ltr"
                            className={`tabular-mono font-semibold ${
                              isCompleted ? 'text-emerald-400' : 'text-[var(--accent-primary)]'
                            }`}
                          >
                            {Math.min(item.totalPages, item.lastPage + 1)}/{item.totalPages}
                          </span>
                        ) : (
                          <span>&nbsp;</span>
                        )}
                        <span className="truncate">{formatRelativeTime(item.updatedAt, t)}</span>
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Footer Hints */}
        <div
          className="mr-fade-up flex flex-col items-center justify-between gap-2.5 border-t border-[var(--border-hairline)] pt-4 text-center text-xs text-[var(--text-muted)] sm:flex-row sm:text-start"
          style={{ animationDelay: '290ms' }}
        >
          <span>{t.welcome.supportedFormats}</span>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {!isMobile && (
              <button
                type="button"
                onClick={onOpenShortcuts}
                className="ui-transition inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95"
              >
                <Keyboard className="h-3.5 w-3.5" />
                <span>{t.welcome.shortcutsHint}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenDonate}
              className="ui-transition inline-flex items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-xs font-semibold text-rose-400 hover:border-rose-500/50 hover:bg-rose-500/15 active:scale-95"
            >
              <Heart className="h-3.5 w-3.5" fill="currentColor" />
              <span>{t.welcome.supportAction}</span>
            </button>
          </div>
        </div>
        </div>
      </div>
    </div>
  )
}

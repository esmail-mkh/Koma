import React from 'react'
import {
  Bookmark,
  BookOpen,
  Clock,
  FileArchive,
  FolderOpen,
  Image as ImageIcon,
  Keyboard,
  Sparkles,
} from 'lucide-react'
import { formatRelativeTime, interpolate, TranslationStrings } from '../i18n'
import { HistoryEntry } from '../types/reader'

interface WelcomeScreenProps {
  t: TranslationStrings
  history: HistoryEntry[]
  isStandaloneBrowser: boolean
  isMobile: boolean
  isAndroid: boolean
  canPickFolder: boolean
  onOpenImages: () => void
  onOpenArchives: () => void
  onOpenFolder: () => void
  onOpenDemo: () => void
  onOpenHistoryEntry: (entry: HistoryEntry) => void
  onOpenHistoryTab: () => void
  onOpenShortcuts: () => void
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  t,
  history,
  isStandaloneBrowser,
  isMobile,
  isAndroid,
  canPickFolder,
  onOpenImages,
  onOpenArchives,
  onOpenFolder,
  onOpenDemo,
  onOpenHistoryEntry,
  onOpenHistoryTab,
  onOpenShortcuts,
}) => {
  const recent = history.slice(0, 6)

  return (
    <div className="scrollbar-thin flex flex-1 flex-col items-center overflow-y-auto bg-[var(--bg-canvas)] px-4 pt-8 pb-[calc(2.5rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-10">
      <div className="my-auto w-full max-w-3xl space-y-8">
        {/* Clean Focal Welcome Header */}
        <div className="mr-fade-up flex flex-col items-center text-center">
          <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 via-violet-500 to-rose-500 text-white shadow-lg">
            <BookOpen className="h-8 w-8" />
          </div>

          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            {t.welcome.headline}
          </h1>
          <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-[var(--text-secondary)]">
            {canPickFolder && !isAndroid ? t.welcome.subheadline : t.welcome.subheadlineMobile}
          </p>

          {isStandaloneBrowser && (
            <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-400">
              {t.welcome.browserPreviewNotice}
            </p>
          )}
        </div>

        {/* Action Grid */}
        <div
          className={`grid ${
            canPickFolder && !isAndroid
              ? 'grid-cols-1 gap-3 sm:grid-cols-3'
              : 'grid-cols-2 gap-2.5 sm:gap-3'
          }`}
        >
          <div className="mr-fade-up" style={{ animationDelay: '70ms' }}>
            <button
              type="button"
              onClick={onOpenImages}
              className="group ui-transition flex h-full w-full flex-col items-start rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 text-start hover:-translate-y-1 hover:border-[var(--accent-primary-50)] hover:bg-[var(--bg-subtle)] hover:shadow-lg active:scale-[0.985] sm:p-5"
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

          <div className="mr-fade-up" style={{ animationDelay: '130ms' }}>
            <button
              type="button"
              onClick={onOpenArchives}
              className="group ui-transition flex h-full w-full flex-col items-start rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 text-start hover:-translate-y-1 hover:border-[var(--accent-primary-50)] hover:bg-[var(--bg-subtle)] hover:shadow-lg active:scale-[0.985] sm:p-5"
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

          {canPickFolder && (
            <div className={`mr-fade-up ${isAndroid ? 'col-span-2' : ''}`} style={{ animationDelay: '190ms' }}>
              <button
                type="button"
                onClick={onOpenFolder}
                className="group ui-transition flex h-full w-full flex-col items-start rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 text-start hover:-translate-y-1 hover:border-[var(--accent-primary-50)] hover:bg-[var(--bg-subtle)] hover:shadow-lg active:scale-[0.985] sm:p-5"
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
          )}
        </div>

        {/* Standalone Browser Demo Quick Trigger */}
        {isStandaloneBrowser && (
          <div className="mr-fade-up flex justify-center" style={{ animationDelay: '220ms' }}>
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

        {/* Recent Reads */}
        {recent.length > 0 && (
          <div
            className="mr-fade-up rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4"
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

            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {recent.map((item) => (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => onOpenHistoryEntry(item)}
                  title={item.path}
                  className="ui-transition flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-start hover:bg-[var(--bg-subtle)] active:scale-[0.985]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {item.bookmarked && (
                        <Bookmark
                          className="h-3.5 w-3.5 shrink-0 text-amber-400"
                          fill="currentColor"
                        />
                      )}
                      <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                        {item.title}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                      {item.totalPages > 0 && (
                        <span className="font-medium tabular-nums text-[var(--accent-primary)]">
                          {interpolate(t.sidebar.resumePage, {
                            page: Math.min(item.totalPages, item.lastPage + 1),
                            total: item.totalPages,
                          })}
                        </span>
                      )}
                      <span>{formatRelativeTime(item.updatedAt, t)}</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Footer Hints */}
        <div
          className="mr-fade-up flex flex-col items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-4 text-center text-xs text-[var(--text-muted)] sm:flex-row sm:text-start"
          style={{ animationDelay: '290ms' }}
        >
          <span>{t.welcome.supportedFormats}</span>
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
        </div>
      </div>
    </div>
  )
}

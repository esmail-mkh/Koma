import React, { useState } from 'react'
import {
  Check,
  Copy,
  ExternalLink,
  FolderOpen,
  Send,
  X,
} from 'lucide-react'
import { useAnimatedMount } from '../hooks/useAnimatedMount'
import { TranslationStrings } from '../i18n'
import { AppInfo, Language } from '../types/reader'

const GitHubMark: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
    <path d="M12 1.5C6.2 1.5 1.5 6.2 1.5 12c0 4.64 3.01 8.57 7.18 9.96.52.1.72-.23.72-.51v-1.8c-2.92.63-3.54-1.41-3.54-1.41-.48-1.22-1.17-1.54-1.17-1.54-.95-.65.07-.64.07-.64 1.05.08 1.61 1.08 1.61 1.08.94 1.61 2.46 1.14 3.06.87.09-.68.37-1.14.67-1.4-2.33-.26-4.78-1.17-4.78-5.19 0-1.15.41-2.09 1.08-2.82-.11-.27-.47-1.33.1-2.78 0 0 .88-.28 2.89 1.08a10.05 10.05 0 0 1 5.26 0c2.01-1.36 2.89-1.08 2.89-1.08.57 1.45.21 2.51.1 2.78.67.73 1.08 1.67 1.08 2.82 0 4.03-2.46 4.92-4.8 5.18.38.33.72.97.72 1.96v2.9c0 .28.19.62.73.51A10.5 10.5 0 0 0 22.5 12C22.5 6.2 17.8 1.5 12 1.5Z" />
  </svg>
)

interface AboutModalProps {
  t: TranslationStrings
  language: Language
  isOpen: boolean
  canOpenDataFolder: boolean
  appInfo: AppInfo
  onOpenExternal: (url: string) => void
  onOpenDataFolder: () => void
  onCopySuccess: (message: string) => void
  onClose: () => void
}

export const AboutModal: React.FC<AboutModalProps> = ({
  t,
  language,
  isOpen,
  canOpenDataFolder,
  appInfo,
  onOpenExternal,
  onOpenDataFolder,
  onCopySuccess,
  onClose,
}) => {
  const [copiedKey, setCopiedKey] = useState<'github' | 'telegram' | null>(null)
  const { shouldRender, isEntered } = useAnimatedMount(isOpen, 220)

  if (!shouldRender) return null

  const authorDisplay =
    language === 'fa' ? 'اسماعیل (esmail-mkh)' : `${appInfo.author || 'Esmaeil MKH'} (esmail-mkh)`

  const handleCopy = async (key: 'github' | 'telegram', url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      setCopiedKey(key)
      onCopySuccess(t.toasts.copiedUrl)
      setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr))
      }, 1800)
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div
      aria-hidden={!isOpen}
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${
        isEntered ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
    >
      <div
        onClick={onClose}
        className={`fixed inset-0 bg-black/55 backdrop-blur-xs transition-opacity duration-200 ease-out ${
          isEntered ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-modal-title"
        className={`glass-panel relative z-10 max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-[var(--border-strong)] shadow-2xl transition-[transform,translate,scale,opacity] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isEntered
            ? 'scale-100 translate-y-0 opacity-100'
            : 'scale-[0.95] translate-y-3 opacity-0'
        }`}
      >
        {/* Top Ambient Accent Header */}
        <div className="relative border-b border-[var(--border-hairline)] bg-gradient-to-br from-indigo-500/12 via-violet-500/8 to-rose-500/12 px-6 pt-6 pb-5">
          <button
            type="button"
            onClick={onClose}
            title={t.about.close}
            aria-label={t.about.close}
            className="ui-transition absolute top-4 end-4 flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-90"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="flex items-center gap-4">
            <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 via-violet-500 to-rose-500 text-white shadow-lg">
              <span className="tabular-mono text-sm font-bold tracking-wider">
                EMKH
              </span>
            </div>

            <div className="min-w-0">
              <h2
                id="about-modal-title"
                className="text-base font-bold text-[var(--text-primary)]"
              >
                {authorDisplay}
              </h2>
              <p className="mt-0.5 text-xs font-medium text-[var(--accent-primary)]">
                {t.about.role}
              </p>
            </div>
          </div>

          <p className="mt-4 text-xs leading-relaxed text-[var(--text-secondary)]">
            {t.about.bio}
          </p>
        </div>

        {/* Social & Storage Body */}
        <div className="space-y-3 p-5">
          {/* GitHub Card */}
          <div className="group ui-transition relative flex items-center gap-2 overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2.5 hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:shadow-md">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/[0.06] to-transparent transition-transform duration-500 ease-out group-hover:translate-x-full rtl:translate-x-full rtl:group-hover:-translate-x-full"
            />
            <button
              type="button"
              onClick={() => onOpenExternal(appInfo.githubUrl)}
              className="ui-transition relative flex min-w-0 flex-1 items-center gap-3 rounded-lg p-1 text-start hover:bg-[var(--bg-subtle)] active:scale-[0.98]"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-hover)] text-[var(--text-primary)] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105">
                <GitHubMark className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                  <span>{t.about.githubLabel}</span>
                  <ExternalLink className="h-3 w-3 text-[var(--text-muted)]" />
                </div>
                <div
                  dir="ltr"
                  className="tabular-mono truncate text-[11px] text-[var(--text-muted)]"
                >
                  {appInfo.githubUrl}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleCopy('github', appInfo.githubUrl)}
              title={t.about.copyLink}
              aria-label={t.about.copyLink}
              className="ui-transition relative flex h-8 items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-[0.98]"
            >
              {copiedKey === 'github' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="text-emerald-400">{t.about.copied}</span>
                </>
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {/* Telegram Card */}
          <div className="group ui-transition relative flex items-center gap-2 overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2.5 hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:shadow-md">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/[0.06] to-transparent transition-transform duration-500 ease-out group-hover:translate-x-full rtl:translate-x-full rtl:group-hover:-translate-x-full"
            />
            <button
              type="button"
              onClick={() => onOpenExternal(appInfo.telegramUrl)}
              className="ui-transition relative flex min-w-0 flex-1 items-center gap-3 rounded-lg p-1 text-start hover:bg-[var(--bg-subtle)] active:scale-[0.98]"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105">
                <Send className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                  <span>{t.about.telegramLabel}</span>
                  <ExternalLink className="h-3 w-3 text-[var(--text-muted)]" />
                </div>
                <div
                  dir="ltr"
                  className="tabular-mono truncate text-[11px] text-[var(--text-muted)]"
                >
                  {appInfo.telegramUrl}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleCopy('telegram', appInfo.telegramUrl)}
              title={t.about.copyLink}
              aria-label={t.about.copyLink}
              className="ui-transition relative flex h-8 items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-[0.98]"
            >
              {copiedKey === 'telegram' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="text-emerald-400">{t.about.copied}</span>
                </>
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {/* Local Storage Directory */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                {t.about.storageLabel}
              </span>
              {canOpenDataFolder && (
                <button
                  type="button"
                  onClick={onOpenDataFolder}
                  className="ui-transition inline-flex items-center gap-1 rounded-md bg-[var(--bg-active)] px-2 py-1 text-[11px] font-semibold text-[var(--accent-primary)] hover:opacity-90 active:scale-[0.98]"
                >
                  <FolderOpen className="h-3 w-3" />
                  <span>{t.about.openDataFolder}</span>
                </button>
              )}
            </div>
            <p
              dir="ltr"
              className="tabular-mono mt-1.5 truncate text-[11px] text-[var(--text-muted)]"
              title={appInfo.dataDir}
            >
              {appInfo.dataDir}
            </p>
          </div>

          {/* Footer Meta */}
          <div className="flex items-center justify-between border-t border-[var(--border-hairline)] pt-3 text-[11px] text-[var(--text-muted)]">
            <span>
              {t.about.versionLabel}:{' '}
              <strong dir="ltr" className="tabular-mono text-[var(--text-secondary)]">
                v{appInfo.version}
              </strong>
            </span>
            <span dir="ltr" className="tabular-mono">
              {t.about.stackValue}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

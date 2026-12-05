import React, { useEffect, useRef, useState } from 'react'
import { BookOpen, Check, Clock, PauseCircle, CircleDashed } from 'lucide-react'
import { TranslationStrings } from '../i18n'
import { ReadingStatus } from '../types/reader'

export const READING_STATUS_ORDER: readonly ReadingStatus[] = [
  'unread',
  'reading',
  'completed',
  'plan',
  'dropped',
]

export function resolveEffectiveStatus(item: {
  readingStatus?: ReadingStatus | string
  completed?: boolean
  lastPage?: number
  totalPages?: number
  scrollRatio?: number
}): ReadingStatus {
  const explicit = item.readingStatus
  if (
    explicit === 'unread' ||
    explicit === 'reading' ||
    explicit === 'completed' ||
    explicit === 'plan' ||
    explicit === 'dropped'
  ) {
    return explicit
  }
  const total = item.totalPages ?? 0
  const last = item.lastPage ?? 0
  if (
    item.completed ||
    (total > 0 && (last >= total - 1 || (item.scrollRatio ?? 0) >= 0.96))
  ) {
    return 'completed'
  }
  if (last > 0 || (item.scrollRatio ?? 0) > 0.02) {
    return 'reading'
  }
  return 'unread'
}

interface StatusStyle {
  pillClass: string
  solidPillClass: string
  dotClass: string
  renderIcon: (cls: string) => React.ReactNode
}

const STATUS_STYLE_MAP: Record<ReadingStatus, StatusStyle> = {
  unread: {
    pillClass: 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-hairline)]',
    solidPillClass: 'bg-black/65 text-white/85 border-white/15',
    dotClass: 'bg-[var(--text-muted)]',
    renderIcon: (cls) => <CircleDashed className={cls} />,
  },
  reading: {
    pillClass: 'bg-[var(--bg-active)] text-[var(--accent-primary)] border-[var(--accent-primary)]/30',
    solidPillClass: 'bg-indigo-600/90 text-white border-indigo-400/40',
    dotClass: 'bg-[var(--accent-primary)]',
    renderIcon: (cls) => <BookOpen className={cls} />,
  },
  completed: {
    pillClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
    solidPillClass: 'bg-emerald-600/90 text-white border-emerald-400/40',
    dotClass: 'bg-emerald-400',
    renderIcon: (cls) => <Check className={cls} />,
  },
  plan: {
    pillClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
    solidPillClass: 'bg-amber-600/90 text-white border-amber-400/40',
    dotClass: 'bg-amber-400',
    renderIcon: (cls) => <Clock className={cls} />,
  },
  dropped: {
    pillClass: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
    solidPillClass: 'bg-rose-600/90 text-white border-rose-400/40',
    dotClass: 'bg-rose-400',
    renderIcon: (cls) => <PauseCircle className={cls} />,
  },
}

export function getStatusLabel(status: ReadingStatus, t: TranslationStrings): string {
  return t.status[status]
}

interface StatusPillProps {
  status: ReadingStatus
  t: TranslationStrings
  compact?: boolean
  overlay?: boolean
}

export const StatusPill: React.FC<StatusPillProps> = ({
  status,
  t,
  compact = false,
  overlay = false,
}) => {
  const meta = STATUS_STYLE_MAP[status]
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-md border font-semibold backdrop-blur-xs ${
        overlay ? meta.solidPillClass : meta.pillClass
      } ${compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'}`}
    >
      {meta.renderIcon(compact ? 'h-2.5 w-2.5' : 'h-3 w-3')}
      <span>{t.status[status]}</span>
    </span>
  )
}

interface StatusMenuButtonProps {
  status: ReadingStatus
  t: TranslationStrings
  onChange: (nextStatus: ReadingStatus) => void
  align?: 'start' | 'end'
  overlay?: boolean
  iconOnlyOnUnread?: boolean
}

export const StatusMenuButton: React.FC<StatusMenuButtonProps> = ({
  status,
  t,
  onChange,
  align = 'end',
  overlay = false,
  iconOnlyOnUnread = false,
}) => {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const meta = STATUS_STYLE_MAP[status]

  useEffect(() => {
    if (!open) return
    const handlePointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
      }
    }
    window.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown, { capture: true })
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown, { capture: true })
    }
  }, [open])

  const hideText = iconOnlyOnUnread && status === 'unread'

  return (
    <div
      ref={wrapRef}
      className={`relative shrink-0 ${open ? 'z-30' : ''}`}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        title={`${t.status.setStatusTitle}: ${t.status[status]}`}
        aria-label={`${t.status.setStatusTitle}: ${t.status[status]}`}
        onClick={(e) => {
          e.stopPropagation()
          setOpen((v) => !v)
        }}
        className={`ui-transition inline-flex items-center gap-1 rounded-md border font-semibold backdrop-blur-xs active:scale-95 ${
          overlay ? meta.solidPillClass : meta.pillClass
        } ${hideText ? 'h-6 w-6 justify-center p-0' : 'px-1.5 py-0.5 text-[10px]'}`}
      >
        {meta.renderIcon('h-3 w-3 shrink-0')}
        {!hideText && <span className="max-w-[84px] truncate">{t.status[status]}</span>}
      </button>

      {open && (
        <div
          role="menu"
          className={`glass-panel mr-pop-in absolute top-full z-40 mt-1 min-w-[144px] rounded-xl border border-[var(--glass-border)] p-1 shadow-xl ${
            align === 'start' ? 'ltr:left-0 rtl:right-0' : 'ltr:right-0 rtl:left-0'
          }`}
        >
          {READING_STATUS_ORDER.map((opt) => {
            const optMeta = STATUS_STYLE_MAP[opt]
            const active = opt === status
            return (
              <button
                key={opt}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={(e) => {
                  e.stopPropagation()
                  setOpen(false)
                  if (opt !== status) {
                    onChange(opt)
                  }
                }}
                className={`ui-transition flex min-h-[32px] w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-start text-[11px] font-medium ${
                  active
                    ? 'bg-[var(--bg-active)] text-[var(--accent-primary)] font-semibold'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${optMeta.dotClass}`} />
                  <span className="truncate">{t.status[opt]}</span>
                </span>
                {active && <Check className="h-3 w-3 shrink-0" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

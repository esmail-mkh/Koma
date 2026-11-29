import { Language } from '../types/reader'
import { TranslationStrings } from './types'
import { en } from './en'
import { fa } from './fa'

export type { TranslationStrings }

export function getTranslations(lang: Language): TranslationStrings {
  return lang === 'fa' ? fa : en
}

export function interpolate(
  template: string,
  vars: Record<string, string | number>,
): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    vars[key] !== undefined ? String(vars[key]) : `{${key}}`,
  )
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const val = bytes / Math.pow(1024, idx)
  return `${val >= 10 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`
}

export function formatRelativeTime(isoString: string, t: TranslationStrings): string {
  if (!isoString) return ''
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return ''
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000))
  if (diffSec < 60) return t.time.justNow
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return interpolate(t.time.minutesAgo, { n: diffMin })
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return interpolate(t.time.hoursAgo, { n: diffHr })
  const diffDays = Math.floor(diffHr / 24)
  return interpolate(t.time.daysAgo, { n: diffDays })
}

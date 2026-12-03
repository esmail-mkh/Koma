import React, { useEffect, useState } from 'react'
import { BookOpen } from 'lucide-react'

interface CoverThumbProps {
  coverUrl?: string
  title: string
  className?: string
  iconSize?: string
  fallback?: React.ReactNode
}

export const CoverThumb: React.FC<CoverThumbProps> = ({
  coverUrl,
  title,
  className = 'h-14 w-10',
  iconSize = 'h-4 w-4',
  fallback,
}) => {
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [coverUrl])

  if (coverUrl && !failed) {
    return (
      <img
        src={coverUrl}
        alt={title}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className={`${className} shrink-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] object-cover shadow-sm`}
      />
    )
  }

  return (
    <div
      className={`${className} flex shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-gradient-to-br from-indigo-500/20 via-violet-500/15 to-rose-500/20 text-[var(--accent-primary)]`}
    >
      {fallback ?? <BookOpen className={iconSize} />}
    </div>
  )
}

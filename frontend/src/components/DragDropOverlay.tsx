import React from 'react'
import { UploadCloud } from 'lucide-react'
import { TranslationStrings } from '../i18n'

interface DragDropOverlayProps {
  visible: boolean
  t: TranslationStrings
}

export const DragDropOverlay: React.FC<DragDropOverlayProps> = ({ visible, t }) => {
  if (!visible) return null

  return (
    <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm">
      <div className="glass-panel flex max-w-md flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-[var(--accent-primary)] px-10 py-9 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--bg-active)] text-[var(--accent-primary)]">
          <UploadCloud className="h-7 w-7" />
        </div>
        <h3 className="text-lg font-bold text-[var(--text-primary)]">
          {t.dragDrop.title}
        </h3>
        <p className="text-sm text-[var(--text-secondary)]">
          {t.dragDrop.subtitle}
        </p>
      </div>
    </div>
  )
}

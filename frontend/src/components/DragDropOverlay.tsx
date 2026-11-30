import React from 'react'
import { UploadCloud } from 'lucide-react'
import { useAnimatedMount } from '../hooks/useAnimatedMount'
import { TranslationStrings } from '../i18n'

interface DragDropOverlayProps {
  visible: boolean
  t: TranslationStrings
}

export const DragDropOverlay: React.FC<DragDropOverlayProps> = ({ visible, t }) => {
  const { shouldRender, isEntered } = useAnimatedMount(visible, 180)

  if (!shouldRender) return null

  return (
    <div
      aria-hidden={!visible}
      className={`pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm transition-opacity duration-[180ms] ease-out ${
        isEntered ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <div
        className={`glass-panel flex max-w-md flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-[var(--accent-primary)] px-10 py-9 text-center transition-[transform,scale,opacity] duration-[200ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isEntered ? 'scale-100 opacity-100' : 'scale-[0.93] opacity-0'
        }`}
      >
        <div className="mr-soft-float flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--bg-active)] text-[var(--accent-primary)]">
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

import React from 'react'
import { Keyboard, X } from 'lucide-react'
import { useAnimatedMount } from '../hooks/useAnimatedMount'
import { TranslationStrings } from '../i18n'

interface ShortcutsModalProps {
  t: TranslationStrings
  isOpen: boolean
  onClose: () => void
}

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({
  t,
  isOpen,
  onClose,
}) => {
  const { shouldRender, isEntered } = useAnimatedMount(isOpen, 220)

  if (!shouldRender) return null

  const groups = [
    {
      title: t.shortcuts.navigationGroup,
      rows: [
        { keys: ['←', '→', 'A', 'D'], desc: t.shortcuts.items.nextPrevPage },
        { keys: ['↑', '↓', 'W', 'S'], desc: t.shortcuts.items.scrollStep },
        { keys: ['[', ']'], desc: t.shortcuts.items.prevNextChapter },
        { keys: ['Space'], desc: t.shortcuts.items.autoScroll },
      ],
    },
    {
      title: t.shortcuts.zoomModeGroup,
      rows: [
        { keys: ['+', '-'], desc: t.shortcuts.items.zoomInOut },
        { keys: ['0'], desc: t.shortcuts.items.zoomReset },
        { keys: ['Ctrl + Wheel'], desc: t.shortcuts.items.wheelZoom },
        { keys: ['1', '2', '3'], desc: t.shortcuts.items.switchModes },
      ],
    },
    {
      title: t.shortcuts.interfaceGroup,
      rows: [
        { keys: ['B'], desc: t.shortcuts.items.toggleBookmark },
        { keys: ['M'], desc: t.shortcuts.items.toggleSidebar },
        { keys: ['L'], desc: t.shortcuts.items.toggleLibrary },
        { keys: ['T'], desc: t.shortcuts.items.toggleThumbnails },
        { keys: ['G'], desc: t.shortcuts.items.toggleSettings },
        { keys: ['F', 'F11'], desc: t.shortcuts.items.toggleFullscreen },
        { keys: ['Ctrl + O'], desc: t.shortcuts.items.openFiles },
        { keys: ['Ctrl + Shift + O'], desc: t.shortcuts.items.openFolder },
        { keys: ['?'], desc: t.shortcuts.items.showShortcuts },
        { keys: ['Esc'], desc: t.shortcuts.items.escapeClose },
        { keys: ['Esc', 'Esc'], desc: t.shortcuts.items.doubleEscapeExit },
      ],
    },
  ]

  return (
    <div
      aria-hidden={!isOpen}
      className={`fixed inset-0 z-50 flex items-center justify-center p-2.5 min-[400px]:p-4 ${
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
        aria-labelledby="shortcuts-modal-title"
        className={`glass-panel relative z-10 flex max-h-[84vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--glass-border)] shadow-2xl transition-[transform,translate,scale,opacity] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isEntered
            ? 'scale-100 translate-y-0 opacity-100'
            : 'scale-[0.95] translate-y-3 opacity-0'
        }`}
      >
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-[var(--accent-primary)]" />
            <h2
              id="shortcuts-modal-title"
              className="text-sm font-bold text-[var(--text-primary)]"
            >
              {t.shortcuts.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            title={t.shortcuts.close}
            aria-label={t.shortcuts.close}
            className="ui-transition flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-90"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="scrollbar-thin divide-y divide-[var(--border-hairline)] overflow-y-auto px-5 py-2">
          {groups.map((group) => (
            <div key={group.title} className="py-3">
              <h3 className="mb-2 text-xs font-semibold text-[var(--accent-primary)]">
                {group.title}
              </h3>
              <div className="space-y-1">
                {group.rows.map((row) => (
                  <div
                    key={row.desc}
                    className="-mx-1.5 flex items-center justify-between gap-4 rounded-lg px-1.5 py-1 text-xs transition-colors duration-150 hover:bg-[var(--bg-subtle)]"
                  >
                    <span className="text-[var(--text-secondary)]">{row.desc}</span>
                    <div dir="ltr" className="flex shrink-0 items-center gap-1">
                      {row.keys.map((k, idx) => (
                        <kbd
                          key={`${k}-${idx}`}
                          className="tabular-mono rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--text-primary)]"
                        >
                          {k}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

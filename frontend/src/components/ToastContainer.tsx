import React from 'react'
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'
import { ToastMessage } from '../types/reader'

interface ToastContainerProps {
  toasts: ToastMessage[]
  onDismiss: (id: string) => void
}

export const ToastContainer: React.FC<ToastContainerProps> = ({
  toasts,
  onDismiss,
}) => {
  if (toasts.length === 0) return null

  return (
    <div className="pointer-events-none fixed top-[calc(3.5rem+var(--koma-safe-top))] ltr:right-4 rtl:left-4 z-50 flex max-w-[calc(100vw-2rem)] flex-col gap-2 sm:max-w-sm">
      {toasts.map((toast) => {
        const icon =
          toast.kind === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          ) : toast.kind === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          ) : (
            <Info className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
          )

        return (
          <div
            key={toast.id}
            className="mr-toast-in glass-panel pointer-events-auto flex items-center gap-2.5 rounded-xl border border-[var(--glass-border)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)] shadow-lg"
          >
            {icon}
            <span className="flex-1 leading-snug">{toast.message}</span>
            {toast.actionLabel && toast.onAction && (
              <button
                type="button"
                onClick={() => {
                  toast.onAction?.()
                  onDismiss(toast.id)
                }}
                className="ui-transition shrink-0 rounded-lg bg-[var(--bg-active)] px-2.5 py-1 text-[11px] font-bold text-[var(--accent-primary)] hover:opacity-90 active:scale-95"
              >
                {toast.actionLabel}
              </button>
            )}
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss"
              className="ui-transition rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-90"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )
      })}
    </div>
  )
}

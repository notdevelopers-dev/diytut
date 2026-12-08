import { useCallback, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { CircleAlert, CircleCheck, X } from 'lucide-react'

import { ToastContext } from './useToast'
import type { ToastKind } from './useToast'

interface ToastItem {
  id: number
  kind: ToastKind
  message: string
}

const TOAST_DURATION_MS = 4000

/** Короткі сповіщення внизу екрана («Запит надіслано» тощо). */
export const ToastProvider = ({ children }: { children: ReactNode }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const nextId = useRef(1)

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id))
  }, [])

  const showToast = useCallback(
    (message: string, kind: ToastKind = 'success') => {
      const id = nextId.current++
      setToasts((current) => [...current, { id, kind, message }])
      setTimeout(() => dismiss(id), TOAST_DURATION_MS)
    },
    [dismiss],
  )

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {/* role="status": читач екрана озвучує нове сповіщення */}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            data-testid="toast"
            className={`pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-xl py-2 pr-2 pl-3.5 text-sm font-medium text-black shadow-lg ${
              toast.kind === 'success'
                ? 'bg-success'
                : 'border border-danger/40 bg-white'
            }`}
          >
            {toast.kind === 'success' ? (
              <CircleCheck aria-hidden="true" className="size-4 shrink-0" />
            ) : (
              <CircleAlert
                aria-hidden="true"
                className="size-4 shrink-0 text-danger-strong"
              />
            )}
            <span>{toast.message}</span>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              aria-label="Закрити сповіщення"
              className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-black/60 transition-colors hover:bg-black/5 hover:text-black"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

const focusableIn = (root: HTMLElement) =>
  Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE))

/**
 * Оболонка вікон адмінки: затемнення, закриття Escape й кліком поза вікном, фокус
 * усередині вікна. Відкрите вікно бере фокус на себе (на елемент з `data-autofocus` чи
 * перший доступний), Tab не виходить за його межі, а після закриття фокус повертається
 * туди, звідки вікно відкрили.
 */
export const AdminModal = ({
  labelledBy,
  onClose,
  canClose = true,
  closeOnBackdrop = true,
  className = '',
  children,
}: {
  /** id заголовка вікна */
  labelledBy: string
  onClose: () => void
  /** false — поки запит виконується, вікно не закривається */
  canClose?: boolean
  /** false — клік поза вікном не закриває його, напр. щоб не втратити набраний текст */
  closeOnBackdrop?: boolean
  className?: string
  children: ReactNode
}) => {
  const panelRef = useRef<HTMLDivElement>(null)
  // Клік закриває вікно, лише якщо й почався на затемненні: виділення тексту у вікні,
  // відпущене за його межами, браузер теж надсилає як клік по затемненню
  const pressedOnBackdrop = useRef(false)

  useEffect(() => {
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    const panel = panelRef.current
    if (panel) {
      const target =
        panel.querySelector<HTMLElement>('[data-autofocus]') ??
        focusableIn(panel)[0] ??
        panel
      target.focus()
    }
    // Кнопки, з якої відкрили вікно, уже може не бути: рядок видалено
    return () => {
      if (opener?.isConnected) opener.focus()
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (canClose) onClose()
        return
      }
      const panel = panelRef.current
      if (e.key !== 'Tab' || !panel) return
      const items = focusableIn(panel)
      if (items.length === 0) {
        e.preventDefault()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      // Фокус на самій панелі (після кліку по тексту) — теж межа: інакше Shift+Tab виведе з вікна
      const atEdge = active === panel || !panel.contains(active)
      if (e.shiftKey && (active === first || atEdge)) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && (active === last || atEdge)) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [canClose, onClose])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(e) => {
        pressedOnBackdrop.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        const onBackdrop =
          pressedOnBackdrop.current && e.target === e.currentTarget
        pressedOnBackdrop.current = false
        if (onBackdrop && canClose && closeOnBackdrop) onClose()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
        className={`max-h-full w-full overflow-y-auto rounded-xl bg-white p-5 shadow-lg focus:outline-none ${className}`}
      >
        {children}
      </div>
    </div>
  )
}

import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  dialogActionsClass,
  dialogButtonClass,
  dialogOverlayClass,
  dialogPanelClass,
  dialogTitleClass,
} from './dialogStyles'

/**
 * Підтвердження дії у стилі сайту замість системного window.confirm: біла картка
 * з тінню, кнопки «Скасувати» й дії. Закривається Escape, кліком поза
 * вікном і «Скасувати» (поки дія не виконується).
 *
 * Вікно рендериться в body: інакше воно успадковує стилі місця, звідки його відкрили
 * (у «Моїх заявках» — центрування з клітинки таблиці).
 */
export const ConfirmDialog = ({
  title,
  children,
  confirmLabel,
  pendingLabel,
  cancelLabel = 'Скасувати',
  tone = 'danger',
  isPending = false,
  onConfirm,
  onCancel,
}: {
  title: string
  children: ReactNode
  confirmLabel: string
  /** Текст кнопки дії, поки запит виконується */
  pendingLabel?: string
  cancelLabel?: string
  /** danger — темно-червона кнопка (відхилити, скасувати участь), primary — блакитна */
  tone?: 'danger' | 'primary'
  isPending?: boolean
  onConfirm: () => void
  onCancel: () => void
}) => {
  const id = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    cancelRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isPending) onCancel()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [isPending, onCancel])

  return createPortal(
    <div
      className={dialogOverlayClass}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isPending) onCancel()
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-text`}
        className={`${dialogPanelClass} max-w-[480px]`}
      >
        <h2 id={`${id}-title`} className={dialogTitleClass}>
          {title}
        </h2>
        <div id={`${id}-text`} className="text-sm leading-relaxed text-black">
          {children}
        </div>
        <div className={dialogActionsClass}>
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            disabled={isPending}
            className={dialogButtonClass.cancel}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isPending}
            className={dialogButtonClass[tone]}
          >
            {isPending && pendingLabel ? pendingLabel : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

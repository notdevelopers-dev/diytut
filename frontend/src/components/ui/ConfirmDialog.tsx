import { useEffect, useEffectEvent, useId, useRef } from 'react'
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
 * (у «Моїх заявках» — центрування з клітинки таблиці). Поки воно відкрите, сторінка під
 * ним недоступна (inert), а після закриття фокус повертається на кнопку, що його відкрила.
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

  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === 'Escape' && !isPending) onCancel()
  })
  // Лише при відкритті: батьки передають onCancel новою функцією щоразу, і з нею в
  // залежностях фокус стрибав би на «Скасувати» з кожним їхнім рендером
  useEffect(() => {
    // Після закриття фокус повертається туди, звідки вікно відкрили
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    // Сторінка під вікном (вікно поза #root) не отримує фокус і не читається читачем
    // екрана, поки вікно відкрите: Tab лишається у вікні
    const root = document.getElementById('root')
    const wasInert = root?.inert ?? false
    if (root) root.inert = true
    cancelRef.current?.focus()
    const listener = (e: KeyboardEvent) => onKeyDown(e)
    document.addEventListener('keydown', listener)
    return () => {
      document.removeEventListener('keydown', listener)
      if (root) root.inert = wasInert
      if (opener?.isConnected) opener.focus()
    }
  }, [])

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
        className={`${dialogPanelClass} max-w-[480px] text-left`}
      >
        <h2 id={`${id}-title`} className={dialogTitleClass}>
          {title}
        </h2>
        <div id={`${id}-text`} className="text-sm leading-relaxed text-black">
          {children}
        </div>
        {/*
          aria-disabled замість disabled: вимкнена кнопка втрачає фокус, і після помилки
          він опинявся б поза вікном.
          Підписи не переносяться: кнопка має сталу висоту, і другий рядок обрізався б.
          Якщо обидві не влазять в один рядок, дія переходить вище, як на телефоні
        */}
        <div className={dialogActionsClass}>
          <button
            ref={cancelRef}
            type="button"
            onClick={isPending ? undefined : onCancel}
            aria-disabled={isPending}
            className={dialogButtonClass.cancel}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={isPending ? undefined : onConfirm}
            aria-disabled={isPending}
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

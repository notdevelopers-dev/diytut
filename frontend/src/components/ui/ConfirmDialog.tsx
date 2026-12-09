import { useEffect, useEffectEvent, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

/**
 * Підтвердження дії у стилі сайту замість системного window.confirm: біла картка
 * в блакитній рамці, кнопки «Скасувати» й дії. Закривається Escape, кліком поза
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
  /** danger — червона кнопка (відхилити, скасувати участь), primary — блакитна */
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isPending) onCancel()
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-text`}
        className="flex max-h-[calc(100dvh-2rem)] w-full max-w-[460px] flex-col gap-4 overflow-y-auto rounded-[5px] border border-main bg-white p-5 text-left shadow-xl"
      >
        <h2 id={`${id}-title`} className="text-xl font-normal text-black">
          {title}
        </h2>
        <div id={`${id}-text`} className="text-sm text-black">
          {children}
        </div>
        {/*
          aria-disabled замість disabled: вимкнена кнопка втрачає фокус, і після помилки
          він опинявся б поза вікном.
          Підписи не переносяться: кнопка має сталу висоту, і другий рядок обрізався б.
          Якщо обидві не влазять в один рядок, дія переходить вище, як на телефоні
        */}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap-reverse sm:justify-end">
          <button
            ref={cancelRef}
            type="button"
            onClick={isPending ? undefined : onCancel}
            aria-disabled={isPending}
            className="h-8 cursor-pointer rounded-[5px] border border-main bg-white px-4 text-sm whitespace-nowrap text-black hover:bg-[#F3F8FF] aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={isPending ? undefined : onConfirm}
            aria-disabled={isPending}
            className={`h-8 cursor-pointer rounded-[5px] px-4 text-sm whitespace-nowrap hover:brightness-95 aria-disabled:cursor-wait aria-disabled:opacity-60 ${
              tone === 'danger' ? 'bg-danger text-white' : 'bg-main text-black'
            }`}
          >
            {isPending && pendingLabel ? pendingLabel : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

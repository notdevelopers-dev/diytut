import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'

/** Ліміт причини чи коментаря на бекенді (ModerationReason, ReviewComment) */
const REASON_MAX_LENGTH = 2000

/**
 * Вікно рішення адміністратора з причиною: блокування, приховування, видалення чи відмова.
 * Причину бекенд додає останнім реченням до сповіщення організації, тож вона обов'язкова
 * для рішень проти організації (required) і необов'язкова для їх скасування.
 * Закривається Escape, кліком поза вікном і «Скасувати», поки запит не виконується.
 */
export const ReasonDialog = ({
  title,
  children,
  reasonLabel,
  required,
  confirmLabel,
  pendingLabel,
  tone = 'danger',
  isPending,
  error,
  onConfirm,
  onCancel,
}: {
  title: string
  /** Що станеться після підтвердження */
  children: ReactNode
  reasonLabel: string
  required: boolean
  confirmLabel: string
  pendingLabel: string
  /** danger — червона кнопка (рішення проти організації), primary — блакитна */
  tone?: 'danger' | 'primary'
  isPending: boolean
  error: string | null
  /** Причина без пробілів на краях; для необов'язкової може бути порожньою */
  onConfirm: (reason: string) => void
  onCancel: () => void
}) => {
  const id = useId()
  const [reason, setReason] = useState('')
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const trimmed = reason.trim()
  const canConfirm = !isPending && (!required || trimmed !== '')

  useEffect(() => {
    textareaRef.current?.focus()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isPending) onCancel()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [isPending, onCancel])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isPending) onCancel()
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        className="w-full max-w-md rounded-xl bg-white p-5 shadow-lg"
        onSubmit={(e) => {
          e.preventDefault()
          if (canConfirm) onConfirm(trimmed)
        }}
      >
        <h2 id={`${id}-title`} className="mb-2 text-lg font-bold">
          {title}
        </h2>
        <div className="mb-3 space-y-2 text-sm">{children}</div>
        <label
          htmlFor={`${id}-reason`}
          className="mb-1 block text-sm font-bold"
        >
          {reasonLabel}
          {!required && (
            <span className="font-normal text-[#8B99AA]"> (необов’язково)</span>
          )}
        </label>
        <textarea
          id={`${id}-reason`}
          ref={textareaRef}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={REASON_MAX_LENGTH}
          rows={4}
          disabled={isPending}
          className="mb-3 w-full rounded-lg border border-[#79B7FF] bg-[#DCECFF] p-2 text-sm focus:outline-none disabled:opacity-60"
        />
        {error && (
          <p role="alert" className="mb-2 text-sm font-bold text-[#E14848]">
            {error}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            disabled={isPending}
            className="rounded-lg border border-[#79B7FF] px-4 py-2 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-60"
          >
            Скасувати
          </button>
          <button
            type="submit"
            disabled={!canConfirm}
            className={`rounded-lg px-4 py-2 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50 ${
              tone === 'danger' ? 'bg-[#E14848] text-white' : 'bg-[#79B7FF]'
            }`}
          >
            {isPending ? pendingLabel : confirmLabel}
          </button>
        </div>
      </form>
    </div>
  )
}

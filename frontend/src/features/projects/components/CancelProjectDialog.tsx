import { useState } from 'react'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'

/** Найдовша причина скасування (CancelReason бекенду) */
const CANCEL_REASON_MAX = 2000

/** Скасування проєкту з обов'язковою причиною (її побачать волонтери) */
export const CancelProjectDialog = ({
  isPending,
  error,
  onConfirm,
  onClose,
}: {
  isPending: boolean
  error: string | null
  onConfirm: (reason: string) => void
  onClose: () => void
}) => {
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const trimmed = reason.trim()

  return (
    <ConfirmDialog
      title="Скасувати проєкт?"
      confirmLabel="Скасувати проєкт"
      pendingLabel="Скасовуємо..."
      cancelLabel="Не скасовувати"
      isPending={isPending}
      onConfirm={() => {
        setTouched(true)
        if (trimmed) onConfirm(trimmed)
      }}
      onCancel={onClose}
    >
      <div className="flex flex-col gap-2">
        <p>
          Усі учасники й заявники отримають сповіщення, а нові заявки на проєкт
          приймати не буде можна. Вкажіть причину: її побачать волонтери.
        </p>
        <textarea
          rows={3}
          maxLength={CANCEL_REASON_MAX}
          value={reason}
          disabled={isPending}
          aria-label="Причина скасування"
          onChange={(e) => setReason(e.target.value)}
          className="w-full rounded-lg border border-main bg-[#DCECFF] px-3 py-2 text-sm text-black focus:ring-2 focus:ring-main focus:outline-none"
        />
        {touched && !trimmed && (
          <span role="alert" className="text-xs font-medium text-[#E14848]">
            Вкажіть причину скасування
          </span>
        )}
        {error && (
          <span role="alert" className="text-xs font-medium text-[#E14848]">
            {error}
          </span>
        )}
      </div>
    </ConfirmDialog>
  )
}

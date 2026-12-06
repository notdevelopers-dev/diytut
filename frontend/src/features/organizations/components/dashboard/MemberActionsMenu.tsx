import { useEffect, useId, useRef, useState } from 'react'
import meatballIcon from '@/assets/icons/organization/meatball.svg'

export interface MemberAction {
  key: string
  label: string
  /** Чому дія недоступна; `null` — доступна */
  disabledReason: string | null
  tone?: 'danger'
  onSelect: () => void
}

/**
 * Меню «…» картки учасника (SCRUM-165). Недоступні дії не ховаємо, а показуємо вимкненими
 * з поясненням: так видно, чого бракує, і що права перевіряються не лише на сайті.
 */
export const MemberActionsMenu = ({
  memberName,
  actions,
  className = '',
}: {
  memberName: string
  actions: MemberAction[]
  className?: string
}) => {
  const [isOpen, setIsOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const menuId = useId()

  useEffect(() => {
    if (!isOpen) return
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setIsOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false)
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [isOpen])

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        aria-label={`Дії з учасником: ${memberName}`}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        onClick={() => setIsOpen((v) => !v)}
        className="flex size-10 cursor-pointer items-center justify-center rounded-full hover:bg-[#F3F8FF] focus-visible:ring-2 focus-visible:ring-main focus-visible:outline-none"
      >
        <img src={meatballIcon} alt="" width={34} height={6} />
      </button>
      {isOpen && (
        <ul
          id={menuId}
          role="menu"
          aria-label={`Дії з учасником: ${memberName}`}
          className="absolute top-11 right-0 z-20 flex w-[280px] flex-col rounded-[5px] border border-main bg-white py-1 shadow-lg"
        >
          {actions.map((action) => (
            <li key={action.key} role="none">
              <button
                type="button"
                role="menuitem"
                aria-disabled={Boolean(action.disabledReason)}
                onClick={() => {
                  if (action.disabledReason) return
                  setIsOpen(false)
                  action.onSelect()
                }}
                className={`flex w-full flex-col items-start px-3 py-2 text-left text-sm ${
                  action.disabledReason
                    ? 'cursor-not-allowed text-black/50'
                    : `cursor-pointer hover:bg-[#F3F8FF] ${
                        action.tone === 'danger'
                          ? 'text-[#E14848]'
                          : 'text-black'
                      }`
                }`}
              >
                {action.label}
                {action.disabledReason && (
                  <span className="text-xs text-[#5F6F82]">
                    {action.disabledReason}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

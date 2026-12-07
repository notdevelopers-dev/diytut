import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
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
  // Індекс пункту, на який перейде фокус після відкриття; null — меню закрите
  const [openAt, setOpenAt] = useState<number | null>(null)
  const isOpen = openAt !== null
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])
  const menuId = useId()

  const close = (returnFocus: boolean) => {
    setOpenAt(null)
    if (returnFocus) triggerRef.current?.focus()
  }

  // Модель меню WAI-ARIA: після відкриття фокус у списку, стрілки переходять між пунктами,
  // Escape повертає фокус на «…». Вимкнені пункти теж фокусуються, щоб зчитувач прочитав,
  // чому дія недоступна
  useEffect(() => {
    if (openAt !== null) itemRefs.current[openAt]?.focus()
  }, [openAt])

  useEffect(() => {
    if (!isOpen) return
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpenAt(null)
    }
    document.addEventListener('pointerdown', onPointer)
    return () => document.removeEventListener('pointerdown', onPointer)
  }, [isOpen])

  const focusItem = (index: number) => {
    const count = actions.length
    itemRefs.current[(index + count) % count]?.focus()
  }

  const onMenuKeyDown = (e: KeyboardEvent<HTMLUListElement>) => {
    const current = itemRefs.current.findIndex(
      (item) => item === document.activeElement,
    )
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        focusItem(current + 1)
        break
      case 'ArrowUp':
        e.preventDefault()
        focusItem(current - 1)
        break
      case 'Home':
        e.preventDefault()
        focusItem(0)
        break
      case 'End':
        e.preventDefault()
        focusItem(actions.length - 1)
        break
      case 'Escape':
        e.preventDefault()
        close(true)
        break
      case 'Tab':
        // Tab виходить з меню далі по сторінці
        close(false)
        break
    }
  }

  const onTriggerKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setOpenAt(e.key === 'ArrowDown' ? 0 : actions.length - 1)
    }
  }

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={`Дії з учасником: ${memberName}`}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        onClick={() => (isOpen ? close(false) : setOpenAt(0))}
        onKeyDown={onTriggerKeyDown}
        className="flex size-10 cursor-pointer items-center justify-center rounded-full hover:bg-[#F3F8FF] focus-visible:ring-2 focus-visible:ring-main focus-visible:outline-none"
      >
        <img src={meatballIcon} alt="" width={34} height={6} />
      </button>
      {isOpen && (
        <ul
          id={menuId}
          role="menu"
          aria-label={`Дії з учасником: ${memberName}`}
          onKeyDown={onMenuKeyDown}
          className="absolute top-11 right-0 z-20 flex w-[280px] flex-col rounded-[5px] border border-main bg-white py-1 shadow-lg"
        >
          {actions.map((action, index) => (
            <li key={action.key} role="none">
              <button
                ref={(element) => {
                  itemRefs.current[index] = element
                }}
                type="button"
                role="menuitem"
                tabIndex={-1}
                aria-disabled={Boolean(action.disabledReason)}
                onClick={() => {
                  if (action.disabledReason) return
                  setOpenAt(null)
                  action.onSelect()
                }}
                className={`flex w-full flex-col items-start px-3 py-2 text-left text-sm focus:bg-[#F3F8FF] focus:outline-none ${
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

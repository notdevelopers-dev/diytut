import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import { Plus } from 'lucide-react'

export interface AccordionItem {
  id: string
  title: string
  content: ReactNode
}

/**
 * Акордеон: кожен пункт розгортається окремо (кнопка з aria-expanded і
 * прив’язана панель), за замовчуванням усі згорнуті.
 */
export const Accordion = ({ items }: { items: AccordionItem[] }) => {
  const baseId = useId()
  const [openIds, setOpenIds] = useState<Set<string>>(new Set())

  const toggle = (id: string) =>
    setOpenIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  return (
    <ul className="flex flex-col divide-y divide-main-light overflow-hidden rounded-xl border border-main-light bg-white">
      {items.map((item) => {
        const isOpen = openIds.has(item.id)
        const buttonId = `${baseId}-${item.id}-button`
        const panelId = `${baseId}-${item.id}-panel`
        return (
          <li key={item.id}>
            <h3>
              <button
                id={buttonId}
                type="button"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => toggle(item.id)}
                className="flex w-full cursor-pointer items-center justify-between gap-4 px-4 py-4 text-left text-base font-medium text-black transition-colors hover:bg-main-faint sm:px-5"
              >
                {item.title}
                <span
                  aria-hidden="true"
                  className={`flex size-7 shrink-0 items-center justify-center rounded-full bg-main-light text-black transition-transform ${
                    isOpen ? 'rotate-45' : ''
                  }`}
                >
                  <Plus className="size-4" />
                </span>
              </button>
            </h3>
            {isOpen && (
              <div
                id={panelId}
                role="region"
                aria-labelledby={buttonId}
                className="px-4 pb-4 text-sm leading-relaxed text-muted-cream sm:px-5"
              >
                {item.content}
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

import { useRef } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { pillTabId, pillTabPanelId } from './pillTabIds'

export interface PillTab<T extends string> {
  id: T
  label: string
  /** Число в «пігулці» поруч із назвою («50+», якщо всього не знати); undefined — не показуємо */
  count?: number | string
}

/**
 * Вкладки-«пігулки» з ролями tablist/tab: фокус переходить стрілками, Home і End, а Tab
 * веде одразу до вмісту вибраної вкладки. Вміст — у елементі з role="tabpanel",
 * id={pillTabPanelId(idPrefix)} і aria-labelledby={pillTabId(idPrefix, вибрана)}.
 */
export const PillTabs = <T extends string>({
  tabs,
  value,
  onChange,
  label,
  idPrefix,
}: {
  tabs: PillTab<T>[]
  value: T
  onChange: (id: T) => void
  /** Назва групи для читачів екрана */
  label: string
  idPrefix: string
}) => {
  const refs = useRef(new Map<T, HTMLButtonElement>())

  const handleKeyDown = (event: KeyboardEvent, index: number) => {
    const last = tabs.length - 1
    const next =
      event.key === 'ArrowRight'
        ? index === last
          ? 0
          : index + 1
        : event.key === 'ArrowLeft'
          ? index === 0
            ? last
            : index - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null
    if (next === null) return
    event.preventDefault()
    const tab = tabs[next]
    onChange(tab.id)
    refs.current.get(tab.id)?.focus()
  }

  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1.5">
      {tabs.map((tab, index) => {
        const isSelected = tab.id === value
        return (
          <button
            key={tab.id}
            ref={(element) => {
              if (element) refs.current.set(tab.id, element)
              else refs.current.delete(tab.id)
            }}
            type="button"
            role="tab"
            id={pillTabId(idPrefix, tab.id)}
            aria-selected={isSelected}
            aria-controls={pillTabPanelId(idPrefix)}
            tabIndex={isSelected ? 0 : -1}
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={`flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-full px-4 text-sm font-medium whitespace-nowrap transition-colors ${
              isSelected
                ? 'bg-main text-black'
                : 'bg-main-faint text-muted-strong hover:bg-main-light hover:text-black'
            }`}
          >
            {tab.label}
            {tab.count !== undefined && <TabCount>{tab.count}</TabCount>}
          </button>
        )
      })}
    </div>
  )
}

const TabCount = ({ children }: { children: ReactNode }) => (
  <span className="min-w-5 rounded-full bg-white px-1.5 text-center text-xs text-black">
    {children}
  </span>
)

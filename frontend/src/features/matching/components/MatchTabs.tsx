interface MatchTab<T extends string> {
  value: T
  label: string
  /** Число на вкладці (напр. запрошення, що чекають відповіді); 0 — без нього */
  badge?: number
}

/** Перемикач розділів сторінки підбору: кнопки-«пігулки», як фільтри кабінету */
export const MatchTabs = <T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: MatchTab<T>[]
  value: T
  onChange: (value: T) => void
}) => (
  <div
    role="group"
    aria-label="Розділи підбору"
    className="flex flex-wrap gap-2"
  >
    {tabs.map((tab) => (
      <button
        key={tab.value}
        type="button"
        aria-pressed={tab.value === value}
        onClick={() => onChange(tab.value)}
        className={`flex cursor-pointer items-center gap-2 rounded-md border border-main px-4 py-1.5 text-sm font-medium transition ${
          tab.value === value ? 'bg-main' : 'bg-white hover:bg-[#DCECFF]'
        }`}
      >
        {tab.label}
        {Boolean(tab.badge) && (
          <span className="min-w-5 rounded-full bg-peach px-1.5 text-xs leading-5 text-black">
            {tab.badge}
          </span>
        )}
      </button>
    ))}
  </div>
)

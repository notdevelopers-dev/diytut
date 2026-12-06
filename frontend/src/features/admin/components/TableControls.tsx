import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { getApiErrorMessage } from '@/lib/errors'
import { SEARCH_MAX_LENGTH } from '../listState'
import type { StatusTab } from '../statuses'

/** Пошук над таблицею адмінки */
export const SearchField = ({
  value,
  placeholder,
  onChange,
}: {
  value: string
  placeholder: string
  onChange: (value: string) => void
}) => (
  <div className="flex items-center rounded-lg border border-[#79B7FF] bg-[#DCECFF] p-0.5 md:max-w-md md:flex-1">
    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#79B7FF]">
      <Search className="h-4 w-4 text-white" />
    </div>
    <input
      type="search"
      placeholder={placeholder}
      aria-label={placeholder}
      value={value}
      maxLength={SEARCH_MAX_LENGTH}
      onChange={(e) => onChange(e.target.value)}
      className="min-w-0 flex-1 bg-transparent px-3 text-sm font-bold placeholder:font-bold placeholder:text-[#8B99AA] focus:outline-none"
    />
  </div>
)

/** Вкладки фільтра за статусом; undefined — «Усі» */
export const StatusTabs = <T extends string>({
  options,
  value,
  label,
  onChange,
}: {
  options: readonly StatusTab<T>[]
  value: T | undefined
  /** Назва групи для читачів екрана */
  label: string
  onChange: (value: T | undefined) => void
}) => (
  <div role="group" aria-label={label} className="flex flex-wrap gap-2">
    {options.map((option) => {
      const isActive = option.value === value
      return (
        <button
          key={option.value ?? 'all'}
          type="button"
          aria-pressed={isActive}
          onClick={() => onChange(option.value)}
          className={`rounded-lg px-3 py-1.5 text-xs font-bold shadow-sm transition ${
            isActive ? 'bg-[#79B7FF]' : 'bg-[#DCECFF] hover:bg-[#79B7FF]/50'
          }`}
        >
          {option.label}
        </button>
      )
    })}
  </div>
)

/** Футер таблиці: «Показано 1-10 з 42» і стрілки сторінок */
export const TablePagination = ({
  page,
  pageSize,
  itemsCount,
  total,
  isPlaceholderData,
  onPageChange,
}: {
  /** Від 1 */
  page: number
  pageSize: number
  /** Скільки рядків на поточній сторінці */
  itemsCount: number
  total: number
  /** Поки вантажиться наступна сторінка, далі не гортаємо */
  isPlaceholderData: boolean
  onPageChange: (page: number) => void
}) => {
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const startIndex = (page - 1) * pageSize
  return (
    <div className="flex items-center justify-between border-t border-[#DCECFF] px-4 py-3 text-xs">
      <span>
        {total === 0 || itemsCount === 0
          ? `Показано 0 з ${total}`
          : `Показано ${startIndex + 1}-${startIndex + itemsCount} з ${total}`}
      </span>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => onPageChange(page - 1)}
          disabled={page <= 1}
          aria-label="Попередня сторінка"
          className="flex h-6 w-9 items-center justify-center rounded bg-[#79B7FF] disabled:cursor-not-allowed disabled:bg-[#C2D4EA]"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= totalPages || isPlaceholderData}
          aria-label="Наступна сторінка"
          className="flex h-6 w-9 items-center justify-center rounded bg-[#79B7FF] disabled:cursor-not-allowed disabled:bg-[#C2D4EA]"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}

/** Рядок-стан у тілі таблиці: завантаження чи порожній список (NF-02). Займає всі колонки */
export const TableStateRow = ({
  colSpan,
  children,
}: {
  colSpan: number
  children: ReactNode
}) => (
  <tr>
    <td
      colSpan={colSpan}
      className="px-4 py-8 text-center font-bold text-[#8B99AA]"
    >
      {children}
    </td>
  </tr>
)

/**
 * Список не завантажився: текст за кодом помилки (напр. 429 від nginx) і повтор. Якщо
 * попередні рядки є, таблиця лишається з ними, а цей текст стоїть над нею; якщо немає —
 * він займає тіло таблиці.
 */
export const ListError = ({
  error,
  fallback,
  hasRows,
  colSpan,
  onRetry,
}: {
  error: unknown
  fallback: string
  hasRows: boolean
  colSpan: number
  onRetry: () => void
}) => {
  const text = (
    <>
      {getApiErrorMessage(error, fallback)}
      {hasRows && ' Показано попередні дані.'}{' '}
      <button type="button" onClick={onRetry} className="underline">
        Спробувати ще раз
      </button>
    </>
  )
  if (hasRows) {
    return (
      <p role="alert" className="mb-3 text-sm font-bold text-[#E14848]">
        {text}
      </p>
    )
  }
  return (
    <tr>
      <td
        colSpan={colSpan}
        role="alert"
        className="px-4 py-8 text-center font-bold text-[#E14848]"
      >
        {text}
      </td>
    </tr>
  )
}

/** Повідомлення над таблицею: рішення не вдалося чи вже не актуальне */
export const ListNotice = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="mb-3 text-sm font-bold text-[#E14848]">
    {children}
  </p>
)

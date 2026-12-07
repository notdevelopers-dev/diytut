import type { ReactNode } from 'react'
import { useState } from 'react'
import { useDebounce } from '@/hooks/useDebounce'

/** Максимум пошукового запиту на бекенді (`Query(max_length=200)`) */
export const SEARCH_MAX_LENGTH = 200

/**
 * Пошук, вкладка статусу й сторінка таблиці адмінки.
 *
 * Сторінка належить фільтрам, за якими її відкрили: щойно фільтри змінюються (пошук —
 * після паузи в наборі), список починається з першої сторінки. Тож поки адміністратор
 * друкує, запитів немає, а після паузи йде один запит — уже з новим пошуком.
 */
export const useAdminList = <TStatus extends string>({
  pageSize,
  extraFilter = null,
}: {
  pageSize: number
  /** Інші фільтри списку, напр. організація: їх зміна теж повертає на першу сторінку */
  extraFilter?: unknown
}) => {
  const [searchInput, setSearchInput] = useState('')
  const [status, setStatus] = useState<TStatus | undefined>(undefined)
  // Запит іде, коли користувач перестав друкувати, а не на кожну літеру
  const search = useDebounce(searchInput.trim(), 400) || undefined

  const filterKey = JSON.stringify([search ?? '', status ?? '', extraFilter])
  const [pageState, setPageState] = useState({ filterKey, page: 1 })
  const page = pageState.filterKey === filterKey ? pageState.page : 1
  const setPage = (next: number) => setPageState({ filterKey, page: next })

  /**
   * Сторінка за межами списку: рядки зникли після рішення (свого чи іншого адміністратора)
   * чи відфільтровано. Переходимо на останню наявну під час рендеру, без ефекту. Дані-
   * заглушка належать попередньому запиту, тож за ними не рахуємо.
   */
  const fitToTotal = (total: number | undefined, isPlaceholder: boolean) => {
    if (total === undefined || isPlaceholder) return
    const lastPage = Math.max(1, Math.ceil(total / pageSize))
    if (page > lastPage) setPage(lastPage)
  }

  return {
    searchInput,
    setSearchInput,
    status,
    setStatus,
    page,
    setPage,
    fitToTotal,
    params: {
      status,
      search,
      limit: pageSize,
      offset: (page - 1) * pageSize,
    },
  }
}

/** Чим закінчилося рішення у вікні з причиною */
export type DecisionResult = 'done' | 'outdated' | 'failed'

/**
 * Вікно рішення адміністратора й повідомлення над таблицею.
 *
 * Успіх закриває вікно. Помилка, після якої рішення вже не має сенсу (статус змінив інший
 * адміністратор, об'єкт видалено), теж закриває його й показує текст над оновленим
 * списком. Решта помилок (мережа, 429, валідація) лишається у вікні разом із набраною
 * причиною, щоб спробувати ще раз.
 */
export const useDecision = <TKind extends string, TItem>() => {
  const [decision, setDecision] = useState<{
    kind: TKind
    item: TItem
  } | null>(null)
  const [dialogError, setDialogError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const open = (kind: TKind, item: TItem) => {
    setDialogError(null)
    setNotice(null)
    setDecision({ kind, item })
  }

  const close = () => {
    setDecision(null)
    setDialogError(null)
  }

  const submit = async (
    action: () => Promise<unknown>,
    {
      errorText,
      isOutdated,
    }: {
      errorText: (error: unknown) => string
      isOutdated: (error: unknown) => boolean
    },
  ): Promise<DecisionResult> => {
    setDialogError(null)
    try {
      await action()
      close()
      return 'done'
    } catch (error: unknown) {
      if (isOutdated(error)) {
        close()
        setNotice(errorText(error))
        return 'outdated'
      }
      setDialogError(errorText(error))
      return 'failed'
    }
  }

  return { decision, dialogError, notice, setNotice, open, close, submit }
}

/** Тексти вікна одного рішення: що станеться й яку причину просимо */
export interface DecisionConfig<TItem> {
  title: string
  reasonLabel: string
  required: boolean
  tone: 'danger' | 'primary'
  confirmLabel: string
  pendingLabel: string
  describe: (item: TItem) => ReactNode
}

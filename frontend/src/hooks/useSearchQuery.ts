import { useDebounce } from './useDebounce'

/**
 * Пошуковий запит для бекенду з поля вводу: обрізаний і з паузою, поки людина друкує.
 * Очищене поле діє одразу, без паузи: інакше перемикання вкладки одразу після очищення
 * пішло б зі старим запитом і зробило б зайвий запит до API.
 */
export const useSearchQuery = (input: string, delayMs = 300): string => {
  const term = input.trim()
  const debounced = useDebounce(term, delayMs)
  return term === '' ? '' : debounced
}

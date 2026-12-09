/** Найдовший пошуковий запит, який приймає бекенд (`Query(max_length=200)`) */
export const SEARCH_MAX_LENGTH = 200

/** Адреса сторінки з пошуковим запитом у `?q=`: так його читають каталоги й /search */
export const withSearchQuery = (path: string, query: string) =>
  `${path}?${new URLSearchParams({ q: query }).toString()}`

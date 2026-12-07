import { useState } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

/** Позначка переходів, якими каталог сам переписує фільтри в адресі сторінки */
export const OWN_FILTERS_UPDATE = { catalogFilters: true } as const

const isOwnFiltersUpdate = (state: unknown) =>
  (state as { catalogFilters?: boolean } | null)?.catalogFilters === true

/**
 * Ключ для каталогу, що тримає фільтри у своєму стані й сам дописує їх в адресу
 * сторінки (з позначкою OWN_FILTERS_UPDATE). Перехід ззовні (пошук у шапці, пункт меню,
 * посилання з іншої сторінки) і «Назад» чи «Вперед» у браузері дають новий ключ: каталог
 * із ним заново читає фільтри з адреси. Без цього «Назад» на запис, який каталог раніше
 * сам переписав (позначка в state лишається в історії), повернув би туди поточні
 * фільтри замість тих, що були.
 */
export const useFiltersRemountKey = () => {
  const location = useLocation()
  const navigationType = useNavigationType()
  const [seenKey, setSeenKey] = useState(location.key)
  const [catalogKey, setCatalogKey] = useState(location.key)
  // Оновлення стану під час рендеру, без ефекту
  if (location.key !== seenKey) {
    setSeenKey(location.key)
    if (navigationType === 'POP' || !isOwnFiltersUpdate(location.state)) {
      setCatalogKey(location.key)
    }
  }
  return catalogKey
}

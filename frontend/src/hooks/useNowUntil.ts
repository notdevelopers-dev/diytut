import { useEffect, useState } from 'react'

/** Найдовша затримка setTimeout (~24,8 доби); довший момент таймер перевіряє повторно */
const MAX_TIMEOUT_MS = 2 ** 31 - 1

/**
 * Поточний час, що оновлюється саме в момент `iso`, одним таймером, а не щосекунди:
 * кнопка з'являється чи ховається, щойно минула пауза чи дедлайн. `target` — цей момент
 * у мілісекундах або NaN, якщо його немає.
 */
export const useNowUntil = (iso: string | null) => {
  const target = iso ? Date.parse(iso) : NaN
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!Number.isFinite(target) || target <= now) return
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.min(target - now + 100, MAX_TIMEOUT_MS),
    )
    return () => clearTimeout(timer)
  }, [target, now])
  return { now, target }
}

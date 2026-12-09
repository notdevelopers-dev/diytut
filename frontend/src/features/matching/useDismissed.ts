import { useState } from 'react'

/**
 * Стан колоди на сторінці: які картки вже розібрано. Сервер перестає їх повертати після
 * свого рішення, а до того (і для відкладених «на потім») їх ховає цей стан.
 */
export const useDismissed = () => {
  const [dismissed, setDismissed] = useState<ReadonlySet<number>>(
    () => new Set(),
  )
  return {
    dismissed,
    dismiss: (key: number) => setDismissed((prev) => new Set(prev).add(key)),
    /** Повернути картку в колоду: дія не вдалася */
    restore: (key: number) =>
      setDismissed((prev) => {
        const nextSet = new Set(prev)
        nextSet.delete(key)
        return nextSet
      }),
    clear: () => setDismissed(new Set()),
  }
}

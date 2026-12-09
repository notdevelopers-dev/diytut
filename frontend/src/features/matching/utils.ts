import type { VolunteerCard } from '@/features/volunteers/types'
import { getErrorStatus } from '@/lib/errors'
import { pluralUk } from '@/lib/plural'

/** Скільки карток має лишитися в колоді, щоб довантажити наступні */
export const REFILL_AT = 3

/** «Вільно 3 місця з 10»; без обмеження місць — null */
export const freePlacesText = (
  capacity: number | null,
  acceptedCount: number,
) => {
  if (capacity === null) return null
  const free = Math.max(0, capacity - acceptedCount)
  return `Вільно ${free} ${pluralUk(free, 'місце', 'місця', 'місць')} з ${capacity}`
}

/** Ім'я волонтера на картці; без імені — «Волонтер» */
export const volunteerName = (card: VolunteerCard) =>
  [card.first_name, card.last_name].filter(Boolean).join(' ') || 'Волонтер'

/**
 * Чи варто повторити дію: мережа, перевантаження (429 від nginx) чи збій сервера. Тоді
 * картка повертається в колоду. Відмова бекенду за правилами (4xx) — остаточна.
 */
export const isTransientError = (err: unknown) => {
  const status = getErrorStatus(err)
  return status === undefined || status === 429 || status >= 500
}

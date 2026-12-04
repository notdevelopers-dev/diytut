import { useNowUntil } from '@/hooks/useNowUntil'
import type { ProjectCancelWindow } from '@/types/project'

/*
 * Скасування заявки на проєкт (issue #58; README бекенду, DELETE /projects/{id}/my-request):
 * заявку на розгляді — до початку події, схвалену — не пізніше ніж за годину до нього, а пізно
 * схвалену — ще 15 хвилин після схвалення. Правило рахує бекенд (can_cancel, cancel_deadline);
 * тут лише тексти й таймер, однакові для картки, сторінки проєкту й «Моїх заявок».
 */

/** Правила для вікна подання заявки */
export const PROJECT_CANCEL_RULES =
  'Поки заявка на розгляді, її можна скасувати до початку події. Схвалену — не пізніше ніж за годину до початку, а якщо її схвалили пізніше — протягом 15 хвилин після схвалення.'

/** Замість кнопки скасування схваленої заявки, коли вікно скасування минуло */
export const CANCEL_CLOSED_TEXT =
  'До початку менше години: скасувати участь уже не можна'

/**
 * Чи можна скасувати заявку зараз. Таймер ховає кнопку саме в момент cancel_deadline, а не з
 * наступним оновленням статусу. Без поля can_cancel (стара відповідь) кнопку лишаємо: бекенд
 * однаково перевірить і відповість 409.
 */
export const useCanCancel = (request?: ProjectCancelWindow | null): boolean => {
  const { now, target: deadline } = useNowUntil(
    request?.cancel_deadline ?? null,
  )
  return (
    request?.can_cancel !== false &&
    !(Number.isFinite(deadline) && deadline <= now)
  )
}

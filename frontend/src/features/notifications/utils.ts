import type {
  NotificationAudience,
  NotificationType,
  UnreadCount,
} from './types'

type Tone = 'info' | 'success' | 'danger' | 'neutral'

/** Коротка позначка й колір; кожен тип мусить мати свою (інакше збірка впаде) */
const TYPE_META: Record<NotificationType, { label: string; tone: Tone }> = {
  join_request_received: { label: 'Нова заявка', tone: 'info' },
  join_request_cancelled: { label: 'Заявку скасовано', tone: 'neutral' },
  join_request_accepted: { label: 'Прийнято', tone: 'success' },
  join_request_rejected: { label: 'Відхилено', tone: 'danger' },
  project_cancelled: { label: 'Проєкт скасовано', tone: 'danger' },
  project_updated: { label: 'Зміни в проєкті', tone: 'info' },
  hours_credited: { label: 'Години', tone: 'success' },
  level_up: { label: 'Новий рівень', tone: 'success' },
  member_role_changed: { label: 'Нова роль', tone: 'info' },
  member_removed: { label: 'Склад організації', tone: 'neutral' },
  review_available: { label: 'Відгук', tone: 'info' },
  volunteer_review_available: { label: 'Відгук', tone: 'info' },
  organization_approved: { label: 'Схвалено', tone: 'success' },
  organization_rejected: { label: 'Відхилено', tone: 'danger' },
  organization_submitted: { label: 'Нова організація', tone: 'info' },
  organization_resubmitted: { label: 'Повторна заявка', tone: 'info' },
  organization_blocked: { label: 'Заблоковано', tone: 'danger' },
  organization_unblocked: { label: 'Розблоковано', tone: 'success' },
  project_hidden: { label: 'Проєкт приховано', tone: 'danger' },
  project_unhidden: { label: 'Проєкт повернено', tone: 'success' },
  project_deleted: { label: 'Проєкт видалено', tone: 'danger' },
  project_photo_removed: { label: 'Фото видалено', tone: 'danger' },
}

const TONE_CLASSES: Record<Tone, string> = {
  info: 'border-main bg-[#DCECFF] text-[#2f6fb8]',
  success: 'border-[#7BC74D] bg-[#E9F9DD] text-[#3E7A1C]',
  danger: 'border-[#E14848] bg-[#FDECEC] text-[#B42323]',
  neutral: 'border-[#C2D4EA] bg-white text-[#5F6F82]',
}

/** Тип, якого ця збірка ще не знає, — нейтральна позначка: суть і так у title */
const FALLBACK_META = { label: 'Сповіщення', tone: 'neutral' } as const

export const getTypeMeta = (type: string) => {
  const meta = TYPE_META[type as NotificationType] ?? FALLBACK_META
  return { label: meta.label, className: TONE_CLASSES[meta.tone] }
}

/** Чи показується в audience сповіщення кабінету cabinetId (null — особистого) */
export const inAudience = (
  audience: NotificationAudience,
  cabinetId: number | null,
): boolean =>
  audience.kind === 'personal'
    ? cabinetId === null
    : cabinetId !== null &&
      (audience.organizationId === null ||
        cabinetId === audience.organizationId)

/** Новий лічильник: change отримує кабінет (null — особистий) і його поточну кількість */
export const mapUnread = (
  counts: UnreadCount,
  change: (cabinetId: number | null, count: number) => number,
): UnreadCount => {
  const personal = change(null, counts.personal)
  const organizations = counts.organizations
    .map((item) => ({
      ...item,
      count: change(item.organization_id, item.count),
    }))
    .filter((item) => item.count > 0)
  const total = organizations.reduce((sum, item) => sum + item.count, personal)
  return { count: total, personal, organizations }
}

/** Непрочитані поточного кабінету */
export const unreadFor = (
  counts: UnreadCount,
  audience: NotificationAudience,
): number =>
  counts.organizations.reduce(
    (sum, item) =>
      inAudience(audience, item.organization_id) ? sum + item.count : sum,
    inAudience(audience, null) ? counts.personal : 0,
  )

/** «1 непрочитане», «2 непрочитані», «5 непрочитаних» */
export const pluralUnread = (n: number) => {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return `${n} непрочитане`
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14))
    return `${n} непрочитані`
  return `${n} непрочитаних`
}

/**
 * Підказка про нове в інших кабінетах: сповіщення ділимо за кабінетами, тож без неї
 * волонтер не дізнався б про нову заявку до організації, поки не перемкнув режим.
 */
export const describeUnreadElsewhere = (
  counts: UnreadCount,
  audience: NotificationAudience,
): string | null => {
  const personal = inAudience(audience, null) ? 0 : counts.personal
  const organizations = counts.organizations.filter(
    (item) => !inAudience(audience, item.organization_id),
  )
  const inOrganizations = organizations.reduce(
    (sum, item) => sum + item.count,
    0,
  )
  const parts: string[] = []
  if (personal > 0) parts.push(`${pluralUnread(personal)} у профілі волонтера`)
  if (inOrganizations > 0) {
    const where =
      audience.kind === 'organization'
        ? 'в інших організаціях'
        : organizations.length === 1
          ? 'у кабінеті організації'
          : 'у кабінетах організацій'
    parts.push(`${pluralUnread(inOrganizations)} ${where}`)
  }
  return parts.length > 0 ? `Ще ${parts.join(' і ')}` : null
}

/** 2026-11-18T10:42:00Z → «18.11.2026» і «12:42» (час користувача) */
export const formatNotificationDate = (iso: string) => {
  const date = new Date(iso)
  return {
    date: date.toLocaleDateString('uk-UA', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }),
    time: date.toLocaleTimeString('uk-UA', {
      hour: '2-digit',
      minute: '2-digit',
    }),
  }
}

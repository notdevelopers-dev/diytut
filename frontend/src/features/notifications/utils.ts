import { KYIV_TIME_ZONE } from '@/lib/kyiv-time'
import { pluralUk } from '@/lib/plural'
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
  organization_invitation_received: { label: 'Запрошення', tone: 'info' },
  organization_invitation_accepted: {
    label: 'Запрошення прийнято',
    tone: 'success',
  },
  organization_invitation_declined: {
    label: 'Запрошення відхилено',
    tone: 'neutral',
  },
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
const pluralUnread = (n: number) =>
  `${n} ${pluralUk(n, 'непрочитане', 'непрочитані', 'непрочитаних')}`

/** Інший кабінет із непрочитаними: куди перемкнутися й що написати на кнопці */
export interface UnreadElsewhere {
  /** null — профіль волонтера, id — кабінет цієї організації */
  organizationId: number | null
  /** «2 непрочитані у профілі волонтера», «1 непрочитане в «Фонд Добро»» */
  label: string
}

/**
 * Нове в інших кабінетах: сповіщення ділимо за кабінетами, тож без цього волонтер не
 * дізнався б про нову заявку до організації (а адміністратор платформи в режимі
 * організації — про нову організацію), поки не перемкнув режим. Профіль волонтера
 * першим, далі організації; назви — з членств користувача.
 */
export const getUnreadElsewhere = (
  counts: UnreadCount,
  audience: NotificationAudience,
  organizationNames: ReadonlyMap<number, string>,
): UnreadElsewhere[] => {
  const items: UnreadElsewhere[] = []
  if (!inAudience(audience, null) && counts.personal > 0) {
    items.push({
      organizationId: null,
      label: `${pluralUnread(counts.personal)} у профілі волонтера`,
    })
  }
  for (const item of counts.organizations) {
    if (inAudience(audience, item.organization_id)) continue
    const name = organizationNames.get(item.organization_id)
    items.push({
      organizationId: item.organization_id,
      label: `${pluralUnread(item.count)} ${name ? `в «${name}»` : 'у кабінеті організації'}`,
    })
  }
  return items
}

/** Те саме одним реченням, для aria-label дзвіночка */
export const describeUnreadElsewhere = (items: UnreadElsewhere[]) =>
  items.length > 0
    ? `Ще ${items.map((item, index) => `${listSeparator(index, items.length)}${item.label}`).join('')}`
    : null

/** Роздільник перед index-м елементом переліку: «а, b і c» */
export const listSeparator = (index: number, length: number) =>
  index === 0 ? '' : index === length - 1 ? ' і ' : ', '

/** 2026-11-18T10:42:00Z → «18.11.2026» і «12:42» (за київським часом, як решта інтерфейсу) */
export const formatNotificationDate = (iso: string) => {
  const date = new Date(iso)
  return {
    date: date.toLocaleDateString('uk-UA', {
      timeZone: KYIV_TIME_ZONE,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }),
    time: date.toLocaleTimeString('uk-UA', {
      timeZone: KYIV_TIME_ZONE,
      hour: '2-digit',
      minute: '2-digit',
    }),
  }
}

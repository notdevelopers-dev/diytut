import { getApiErrorMessage } from '@/lib/errors'
import { CANCEL_CLOSED_TEXT } from '@/features/projects/cancelWindow'
import { KYIV_TIME_ZONE } from '@/lib/kyiv-time'
import type {
  ExperienceLevel,
  ProjectCategory,
  ProjectDetail,
} from '@/types/project'

/** Назви рівнів досвіду з документа скоупу (R-27) */
export const EXPERIENCE_LABELS: Record<ExperienceLevel, string> = {
  novice: 'Новачок',
  interested: 'Зацікавлений',
  amateur: 'Аматор',
  experienced: 'Досвідчений',
  pro: 'Профі',
}

/** Усі сфери бекенду (app.models.project.ProjectCategoryEnum), щоб відсіяти невідомі з URL */
export const PROJECT_CATEGORIES: readonly ProjectCategory[] = [
  'ecology',
  'education',
  'children',
  'idp',
  'military',
  'veterans',
  'medicine',
  'mental_health',
  'disability',
  'animals',
  'elderly',
  'social',
  'humanitarian',
  'fundraising',
  'legal',
  'culture',
  'sports',
  'tech',
  'media',
  'rebuild',
  'other',
]

export const isProjectCategory = (value: string): value is ProjectCategory =>
  (PROJECT_CATEGORIES as readonly string[]).includes(value)

/**
 * Посилання на каталог із фільтром: `/projects?q=%23толока` або
 * `/projects?categories=ecology`. Каталог читає ці параметри при відкритті.
 */
export const projectsCatalogUrl = (filter: {
  tag?: string
  category?: ProjectCategory
}) => {
  const params = new URLSearchParams()
  if (filter.tag) params.set('q', `#${filter.tag}`)
  if (filter.category) params.set('categories', filter.category)
  return `/projects?${params.toString()}`
}

/** «17 хв» тощо для секунд до повторного запиту (`retry_after` помилки чи таймер) */
export const formatRetryAfter = (seconds: number) => {
  if (seconds < 60) return `${seconds} с`
  if (seconds < 3600) return `${Math.ceil(seconds / 60)} хв`
  if (seconds < 86400) return `${Math.ceil(seconds / 3600)} год`
  return `${Math.ceil(seconds / 86400)} дн`
}

/**
 * Текст помилки запиту на проєкт (POST /projects/{id}/join-requests). Решту причин відмови
 * (немає місць, лише 18+, ігнор організацією тощо) пояснюють загальні тексти кодів.
 */
export const projectJoinErrorText = (error: unknown) =>
  getApiErrorMessage(error, 'Не вдалося надіслати запит. Спробуйте ще раз.', {
    messages: {
      reapply_too_soon: ({ retry_after }) => {
        const seconds = Number(retry_after)
        return Number.isFinite(seconds) && seconds > 0
          ? `Ваш запит нещодавно відхилили. Повторний можна надіслати через ${formatRetryAfter(seconds)}`
          : 'Ваш запит нещодавно відхилили. Повторний можна надіслати пізніше'
      },
    },
  })

/** Текст помилки скасування запиту (DELETE /projects/{id}/my-request) */
export const projectCancelErrorText = (error: unknown) =>
  getApiErrorMessage(error, 'Не вдалося скасувати запит. Спробуйте ще раз.', {
    messages: {
      cancel_window_closed: CANCEL_CLOSED_TEXT,
      project_already_started:
        'Проєкт уже розпочався: скасувати запит не можна',
      join_request_not_found: 'Активного запиту вже немає',
    },
  })

// Події відбуваються в Україні: дні й час показуємо за київським часом, як бекенд
/** День події: «2026-11-30» (starts_on) чи ISO-момент (starts_at) → Date для формату */
const toEventDate = (value: string) =>
  // Дата без часу — це вже київський день: беремо полудень UTC, щоб пояс не зсунув
  /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T12:00:00Z`)
    : new Date(value)

const dayFormat = new Intl.DateTimeFormat('uk-UA', {
  day: 'numeric',
  month: 'long',
  timeZone: KYIV_TIME_ZONE,
})

const timeFormat = new Intl.DateTimeFormat('uk-UA', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: KYIV_TIME_ZONE,
})

/** «30 листопада» або «30 листопада – 2 грудня» для багатоденної події */
export const formatEventDays = (start: string | null, end: string | null) => {
  if (!start) return null
  const from = toEventDate(start)
  if (Number.isNaN(from.getTime())) return null
  const fromText = dayFormat.format(from)
  const to = end ? toEventDate(end) : null
  const toText =
    to && !Number.isNaN(to.getTime()) ? dayFormat.format(to) : fromText
  return toText === fromText ? fromText : `${fromText} – ${toText}`
}

/** «з 10:00 до 14:00»; якщо подія триває кілька днів — з датами */
export const formatEventTime = (start: string | null, end: string | null) => {
  if (!start) return null
  const from = new Date(start)
  if (Number.isNaN(from.getTime())) return null
  const to = end ? new Date(end) : null
  if (!to || Number.isNaN(to.getTime())) return `з ${timeFormat.format(from)}`
  if (dayFormat.format(from) === dayFormat.format(to)) {
    return `з ${timeFormat.format(from)} до ${timeFormat.format(to)}`
  }
  return `з ${dayFormat.format(from)}, ${timeFormat.format(from)} до ${dayFormat.format(to)}, ${timeFormat.format(to)}`
}

/** "4.00" → «4 години», "1.5" → «1,5 години», "5" → «5 годин» */
export const formatWorkHours = (hours: string | null) => {
  const value = hours === null ? NaN : Number(hours)
  if (!Number.isFinite(value) || value <= 0) return null
  const text = value.toLocaleString('uk-UA', { maximumFractionDigits: 2 })
  if (!Number.isInteger(value)) return `${text} години`
  const lastTwo = value % 100
  const last = value % 10
  if (lastTwo >= 11 && lastTwo <= 14) return `${text} годин`
  if (last === 1) return `${text} година`
  if (last >= 2 && last <= 4) return `${text} години`
  return `${text} годин`
}

/**
 * Рядок про подію для шапки сторінки: дні, час, місце й години за участь,
 * напр. «12 грудня · 10:00–14:00 · Київ, Голосіївський парк · 4 год за участь»
 */
export const formatEventMeta = (
  project: Pick<
    ProjectDetail,
    | 'starts_on'
    | 'ends_on'
    | 'starts_at'
    | 'ends_at'
    | 'is_online'
    | 'address'
    | 'volunteer_hours'
  >,
  cityName: string | null | undefined,
) =>
  [
    formatEventDays(project.starts_on, project.ends_on),
    formatEventTime(project.starts_at, project.ends_at),
    project.is_online
      ? 'Онлайн'
      : [cityName, project.address].filter(Boolean).join(', '),
    formatWorkHours(project.volunteer_hours) &&
      `${formatWorkHours(project.volunteer_hours)} за участь`,
  ]
    .filter(Boolean)
    .join(' · ')

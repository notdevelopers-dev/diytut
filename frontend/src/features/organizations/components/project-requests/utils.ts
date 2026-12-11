import { getApiErrorMessage } from '@/lib/errors'
import type { JoinRequestStatus } from '@/types/organization'
import { EXPERIENCE_LABELS } from '@/features/projects/utils'
import type {
  ExperienceLevel,
  ProjectDetail,
  ProjectJoinRequest,
} from '@/types/project'

/**
 * Вкладки сторінки заявок: статуси заявок і список ігнору. Скасовані — ті, що відкликав
 * волонтер чи закрило скасування проєкту: сюди веде сповіщення join_request_cancelled
 */
export type RequestsTab =
  'pending' | 'accepted' | 'rejected' | 'cancelled' | 'ignored'

export const REQUEST_TABS: { id: RequestsTab; label: string }[] = [
  { id: 'pending', label: 'На розгляді' },
  { id: 'accepted', label: 'Прийняті' },
  { id: 'rejected', label: 'Відхилені' },
  { id: 'cancelled', label: 'Скасовані' },
  { id: 'ignored', label: 'Ігноровані' },
]

/** Вкладка з адреси (?tab=…); невідома чи порожня — «На розгляді» */
export const parseRequestsTab = (value: string | null): RequestsTab =>
  REQUEST_TABS.find((tab) => tab.id === value)?.id ?? 'pending'

export const REQUEST_STATUS_META: Record<
  JoinRequestStatus,
  { label: string; className: string }
> = {
  pending: { label: 'На розгляді', className: 'bg-info' },
  accepted: { label: 'Прийнято', className: 'bg-[#B5F291]' },
  rejected: { label: 'Відхилено', className: 'bg-[#E14848]/20' },
  cancelled: { label: 'Скасовано', className: 'bg-[#DCECFF]' },
}

/** "12.50" → «12,5 год» (Decimal з бекенду приходить рядком) */
export const formatHours = (value: string) => {
  const hours = Number(value)
  return `${Number.isFinite(hours) ? hours.toLocaleString('uk-UA') : '0'} год`
}

/**
 * Чому «Прийняти» зараз неактивна, або null. Бекенд перевіряє те саме (R-24),
 * тут лише пояснюємо заздалегідь.
 */
export const acceptBlockReason = (project: ProjectDetail): string | null => {
  if (project.status !== 'published')
    return 'Приймати заявки можна лише в опублікованому проєкті.'
  if (project.starts_at && new Date(project.starts_at) <= new Date())
    return 'Проєкт уже почався: нових учасників прийняти не можна.'
  if (project.capacity !== null && project.accepted_count >= project.capacity)
    return 'Вільних місць немає. Щоб прийняти ще когось, збільште кількість місць у проєкті.'
  return null
}

/**
 * Пояснення відмов бекенду на рішення щодо заявки на проєкт (PATCH /api/join-requests/{id}):
 * після помилки сторінка оновлює список, тож тексти кажуть і про це.
 */
export const reviewErrorText = (err: unknown): string =>
  getApiErrorMessage(err, 'Не вдалося зберегти рішення. Спробуйте ще раз.', {
    messages: {
      project_full:
        'Вільних місць немає: заявку не прийнято. Список і місця оновлено.',
      project_not_open:
        'Проєкт уже не приймає учасників (почався, скасований або ще чернетка).',
      applicant_not_adult:
        'Волонтерові на день проєкту ще не буде 18 років, а проєкт лише для повнолітніх.',
      join_request_cancelled:
        'Волонтер уже скасував цю заявку. Список оновлено.',
      join_request_already_reviewed:
        'Цю заявку вже розглянув інший адміністратор. Список оновлено.',
      organization_blocked:
        'Організацію заблоковано, розглядати заявки не можна.',
      not_join_request_reviewer:
        'Розглядати заявки можуть лише учасники організації з таким правом.',
      join_request_not_found: 'Заявку не знайдено. Список оновлено.',
      cannot_review_own_request:
        'Власну заявку розглядає інший організатор. Список оновлено.',
    },
  })

const LEVEL_ORDER: ExperienceLevel[] = [
  'novice',
  'interested',
  'amateur',
  'experienced',
  'pro',
]

/**
 * Чому саме цього волонтера не можна прийняти, або null: спершу обмеження
 * проєкту (місця, статус), потім рівень досвіду. Вік бекенд не віддає, тож
 * «лише 18+» перевіряє тільки він.
 */
export const applicantBlockReason = (
  project: ProjectDetail,
  request: ProjectJoinRequest,
): string | null => {
  const projectReason = acceptBlockReason(project)
  if (projectReason) return projectReason
  const required = project.experience_level
  if (
    LEVEL_ORDER.indexOf(request.user.experience_level) <
    LEVEL_ORDER.indexOf(required)
  )
    return `Рівень волонтера нижчий, ніж потрібно для проєкту («${EXPERIENCE_LABELS[required]}»).`
  return null
}

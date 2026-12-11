import { useMemo, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Check, Pencil, X } from 'lucide-react'
import { RetryNotice } from '@/components/feedback'
import {
  cardClass,
  cardListClass,
  cardTitleClass,
  chipClass,
  ConfirmDialog,
  EmptyNote,
  pageColumnsClass,
  pageContainerClass,
  StatTile,
  UserAvatar,
} from '@/components/ui'
import { useAuth } from '@/features/auth/hooks'
import { useCities } from '@/features/cities/hooks'
import { OrgProjectHeader } from '@/features/organizations/components/OrgProjectHeader'
import { VolunteerFeedbackForm } from '@/features/organizations/components/VolunteerFeedbackForm'
import { useMyOrganizations } from '@/features/organizations/hooks'
import { organizationDashboardPath } from '@/features/organizations/utils'
import { PartialAttendanceError } from '@/features/projects/api'
import {
  useConfirmAttendances,
  useProject,
  useProjectAttendances,
  useUpdateAttendance,
} from '@/features/projects/hooks'
import { useActivateOrganization } from '@/features/users/profileMode'
import { getApiErrorMessage, getErrorStatus } from '@/lib/errors'
import { hasOrgPermission } from '@/types/organization'
import type { ProjectParticipantAttendance } from '@/types/project'

type Notice = { tone: 'success' | 'error'; text: string }

/** Рішення щодо волонтера, участь якого ще не підтверджено */
interface Decision {
  isPresent: boolean
  /** Як введено, з комою чи крапкою */
  hours: string
}

/** Кнопка, на яку повертається фокус, коли закривають форму в рядку волонтера */
interface FocusReturn {
  userId: number
  target: 'edit' | 'review'
}

const MAX_HOURS = 999.99

/** «2,5» → «2.5» для бекенду або текст помилки */
const parseHours = (raw: string): { value: string } | { error: string } => {
  const normalized = raw.trim().replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    return { error: 'Число з не більш ніж двома знаками після коми' }
  }
  const value = Number(normalized)
  if (value > MAX_HOURS) return { error: `Не більше ${MAX_HOURS} год` }
  return { value: String(value) }
}

/** "2.50" → «2,5» */
const formatHours = (hours: string | null) =>
  hours === null
    ? ''
    : Number(hours).toLocaleString('uk-UA', { maximumFractionDigits: 2 })

const volunteerName = ({ user }: ProjectParticipantAttendance) =>
  [user.first_name, user.last_name].filter(Boolean).join(' ')

const hoursWord = (n: number) => {
  const mod10 = n % 10
  const mod100 = n % 100
  if (!Number.isInteger(n)) return 'год'
  if (mod10 === 1 && mod100 !== 11) return 'година'
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'години'
  return 'годин'
}

/** Замість кнопок у рядку самого організатора: свої години не підтверджують і не змінюють */
const SELF_NOTE = 'Ваші години підтверджує інший організатор'

const PRESENCE_OPTIONS = [
  { value: true, label: 'Прийшов', Icon: Check },
  { value: false, label: 'Не прийшов', Icon: X },
] as const

const primaryButtonClass =
  'cursor-pointer rounded-full bg-main font-medium text-black transition hover:bg-main-hover disabled:cursor-not-allowed disabled:opacity-50'

const quietButtonClass =
  'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-sm whitespace-nowrap text-muted-strong transition hover:bg-main-faint hover:text-black disabled:cursor-not-allowed disabled:opacity-50'

/** Поле годин у вигляді «пігулки» з підписом «год» усередині */
const HoursField = ({
  label,
  value,
  hasError,
  disabled,
  autoFocus,
  className = '',
  onChange,
  onKeyDown,
}: {
  label: string
  value: string
  hasError: boolean
  disabled: boolean
  autoFocus?: boolean
  className?: string
  onChange: (value: string) => void
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void
}) => (
  <label
    className={`flex h-9 w-[100px] shrink-0 items-center rounded-full border bg-white pr-3 text-sm text-black focus-within:ring-2 focus-within:ring-main ${
      hasError ? 'border-danger' : 'border-main-border'
    } ${className}`}
  >
    <input
      type="text"
      inputMode="decimal"
      aria-label={label}
      aria-invalid={hasError}
      // Поле відкривають кнопкою «Виправити»: фокус одразу в ньому
      autoFocus={autoFocus}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKeyDown}
      className="h-full w-full min-w-0 rounded-full bg-transparent pr-1 pl-3 text-right focus:outline-none disabled:opacity-60"
    />
    <span aria-hidden="true" className="text-muted-strong">
      год
    </span>
  </label>
)

/** Аватар, ім’я з посиланням на профіль, нікнейм і місто */
const VolunteerInfo = ({
  participant,
  city,
  isDimmed,
}: {
  participant: ProjectParticipantAttendance
  city: string | null | undefined
  isDimmed: boolean
}) => {
  const { user } = participant
  const meta = [user.nickname && `@${user.nickname}`, city]
    .filter(Boolean)
    .join(' · ')
  return (
    <div
      className={`flex min-w-0 items-center gap-3 transition-opacity ${
        isDimmed ? 'opacity-55' : ''
      }`}
    >
      <UserAvatar userId={user.id} size={44} className="shrink-0" />
      <div className="flex min-w-0 flex-col">
        <Link
          to={`/volunteers/${user.id}`}
          className="truncate text-base font-medium text-black no-underline hover:underline"
        >
          {volunteerName(participant)}
        </Link>
        {meta && (
          <span className="truncate text-xs text-muted-strong">{meta}</span>
        )}
      </div>
    </div>
  )
}

/**
 * Підтвердження участі й нарахування годин після події (SCRUM-162,
 * /organization/projects/:id/attendances; сюди ведуть і сповіщення). Учасники — волонтери
 * зі схваленою заявкою. Для непідтверджених організатор позначає «прийшов» з годинами
 * (за замовчуванням — години проєкту) або «не прийшов» і зберігає всіх одним пакетом.
 * Підтверджену участь не нараховують вдруге, лише виправляють години. Макета немає
 * (SCRUM-140), тож сторінка — у стилі карток профілю волонтера: ліворуч ті, кого треба
 * підтвердити, і вже підтверджені, праворуч підсумок із кнопкою підтвердження.
 *
 * Після нарахування годин тут же залишають відгук про волонтера (SCRUM-163): сюди веде
 * сповіщення volunteer_review_available. Учасник лише з правом leave_reviews бачить список
 * і форму відгуку, але не кнопки підтвердження.
 *
 * Організатор, який сам був учасником, своїх годин не підтверджує й не змінює (бекенд:
 * attendance_about_self): його рядок лише для перегляду, і в пакет він не потрапляє.
 */
export const ProjectAttendancesPage = () => {
  const projectId = Number(useParams().id) || 0
  const [searchParams] = useSearchParams()
  const { cities } = useCities()
  const cityNames = useMemo(
    () => new Map(cities.map((c) => [c.id, c.name])),
    [cities],
  )

  const {
    data: project,
    isLoading: isProjectLoading,
    error: projectError,
  } = useProject(projectId)
  const isFinished = project?.status === 'completed'
  // Сторінка — частина кабінету організації проєкту: робимо її активною (шапка, ланцюжок).
  // Поки проєкт вантажиться — ту, що названа в посиланні сповіщення
  const urlOrganizationId = Number(searchParams.get('organization_id')) || 0
  useActivateOrganization(project?.organization_id ?? urlOrganizationId)
  const dashboardPath = organizationDashboardPath(
    project?.organization_id ?? urlOrganizationId,
  )
  const { isAuthenticated, user: currentUser } = useAuth()
  const isSelf = (userId: number) => String(userId) === currentUser?.id
  const { data: memberships } = useMyOrganizations(isAuthenticated)
  const membership = memberships?.find((m) => m.id === project?.organization_id)
  // Заблокована організація бачить учасників, але бекенд не дає нічого змінювати
  const isBlocked = membership?.status === 'blocked'
  const canCredit = hasOrgPermission(membership, 'credit_hours')
  const canReview = hasOrgPermission(membership, 'leave_reviews')
  // Підтверджувати й виправляти: подія скінчилася, організацію не заблоковано і є право
  const canEditAttendance = isFinished && canCredit && !isBlocked
  const attendancesQuery = useProjectAttendances(projectId, Boolean(project))
  const confirm = useConfirmAttendances(projectId)
  const update = useUpdateAttendance(projectId)

  const [decisions, setDecisions] = useState<Map<number, Decision>>(new Map())
  const [notice, setNotice] = useState<Notice | null>(null)
  const [isConfirmOpen, setIsConfirmOpen] = useState(false)
  const [editing, setEditing] = useState<{
    userId: number
    hours: string
  } | null>(null)
  // Рядок, під яким відкрито форму відгуку
  const [reviewingUserId, setReviewingUserId] = useState<number | null>(null)
  const [focusReturn, setFocusReturn] = useState<FocusReturn | null>(null)

  const participants = useMemo(
    () => attendancesQuery.data ?? [],
    [attendancesQuery.data],
  )
  // Загальної кількості список не віддає, тож скільки всього учасників — зі сторінки
  // проєкту; лічильники нижче рахують лише показаних
  const hasMore = attendancesQuery.hasNextPage
  const totalParticipants = Math.max(
    project?.accepted_count ?? 0,
    participants.length,
  )
  const pending = participants.filter((p) => p.attendance === null)
  // Кого можна підтвердити цим пакетом: усіх, крім себе
  const pendingOthers = pending.filter((p) => !isSelf(p.user.id))
  const confirmed = participants.filter((p) => p.attendance !== null)
  const confirmedCount = confirmed.length
  const creditedHours = confirmed.reduce(
    (sum, p) => sum + Number(p.attendance?.hours ?? 0),
    0,
  )
  // Відгук можливий лише про тих, кому нараховано ненульові години (R-28)
  const attended = confirmed.filter((p) => Number(p.attendance?.hours) > 0)
  const feedbackCount = attended.filter((p) => p.has_volunteer_feedback).length

  const defaultHours = formatHours(project?.volunteer_hours ?? null)
  const decisionFor = (userId: number): Decision =>
    decisions.get(userId) ?? { isPresent: true, hours: defaultHours }
  const setDecision = (userId: number, patch: Partial<Decision>) =>
    setDecisions((current) =>
      new Map(current).set(userId, { ...decisionFor(userId), ...patch }),
    )

  // Для збереження: усі показані непідтверджені, крім себе (API надсилає їх частинами по 100)
  const entries = pendingOthers.map((p) => {
    const decision = decisionFor(p.user.id)
    if (!decision.isPresent) {
      return { user_id: p.user.id, hours: '0', error: null }
    }
    const parsed = parseHours(decision.hours)
    return 'error' in parsed
      ? { user_id: p.user.id, hours: '', error: parsed.error }
      : { user_id: p.user.id, hours: parsed.value, error: null }
  })
  const hasErrors = entries.some((entry) => entry.error)
  const presentCount = entries.filter((e) => e.hours !== '0').length
  const totalHours = entries.reduce(
    (sum, e) => sum + (e.error ? 0 : Number(e.hours)),
    0,
  )

  const submitBatch = () => {
    setIsConfirmOpen(false)
    setNotice(null)
    confirm.mutate(
      entries.map(({ user_id, hours }) => ({ user_id, hours })),
      {
        onSuccess: (created) => {
          setDecisions(new Map())
          setNotice({
            tone: 'success',
            text: `Участь підтверджено: ${created.length}. Волонтери отримали сповіщення про години.`,
          })
        },
        onError: (error) => {
          if (error instanceof PartialAttendanceError) {
            // Збережені частини вже підтверджено: їхні рішення більше не потрібні
            const savedIds = new Set(error.saved.map((a) => a.user_id))
            setDecisions(
              (current) =>
                new Map(
                  [...current].filter(([userId]) => !savedIds.has(userId)),
                ),
            )
            setNotice({
              tone: 'error',
              text: `Участь підтверджено: ${error.saved.length} з ${entries.length}. Решту не збережено: ${getApiErrorMessage(
                error.failure,
                'спробуйте ще раз',
              )}`,
            })
            return
          }
          setNotice({
            tone: 'error',
            text: getApiErrorMessage(
              error,
              'Не вдалося підтвердити участь. Спробуйте ще раз',
            ),
          })
        },
      },
    )
  }

  const closeEdit = (userId: number) => {
    setEditing(null)
    setFocusReturn({ userId, target: 'edit' })
  }

  const editError = editing ? parseHours(editing.hours) : null
  const saveEdit = (participant: ProjectParticipantAttendance) => {
    if (!editing || !editError || 'error' in editError) return
    setNotice(null)
    update.mutate(
      { userId: participant.user.id, hours: editError.value },
      {
        onSuccess: () => {
          closeEdit(participant.user.id)
          setNotice({
            tone: 'success',
            text: `Години виправлено: ${volunteerName(participant)}`,
          })
        },
        onError: (error) =>
          setNotice({
            tone: 'error',
            text: getApiErrorMessage(
              error,
              'Не вдалося виправити години. Спробуйте ще раз',
            ),
          }),
      },
    )
  }

  // Проєкт не знайдено або він чужий: бекенд відповідає 404
  if (!isProjectLoading && (projectError || !project)) {
    const status = getErrorStatus(projectError)
    return (
      <div className="flex flex-col">
        <OrgProjectHeader
          page="Участь і години"
          project={undefined}
          cityName={null}
          isLoading={false}
          organizationId={urlOrganizationId}
        />
        <div className={`${pageContainerClass} py-5`}>
          <div className={cardClass}>
            <EmptyNote
              title={
                status === 404
                  ? 'Проєкт не знайдено'
                  : 'Не вдалося завантажити проєкт'
              }
              text={
                status === 404
                  ? 'Можливо, його видалено або він належить іншій організації.'
                  : 'Оновіть сторінку або спробуйте пізніше.'
              }
            >
              <Link to={dashboardPath} className="text-sm text-black underline">
                До панелі організації
              </Link>
            </EmptyNote>
          </div>
        </div>
      </div>
    )
  }

  const listError = attendancesQuery.error
  const statusNote = !project
    ? null
    : project.status === 'cancelled'
      ? 'Проєкт скасовано: підтвердити участь не можна.'
      : project.status === 'draft'
        ? 'Це чернетка: учасники з’являться після публікації.'
        : project.status === 'hidden'
          ? 'Проєкт приховав адміністратор платформи: змінювати участь не можна.'
          : isBlocked
            ? 'Організацію заблоковано: підтверджувати участь, змінювати години й залишати відгуки не можна.'
            : !isFinished
              ? 'Підтвердити участь і нарахувати години можна буде після завершення події. Поки що тут видно, хто бере участь.'
              : membership && !canCredit
                ? 'Підтверджувати участь і виправляти години можуть учасники з правом нараховувати години. Ви можете залишити відгуки про волонтерів, яким години вже нараховано.'
                : null

  const canConfirm = canEditAttendance && pendingOthers.length > 0
  const confirmSummary = (
    <>
      {hasMore && 'Серед показаних: '}
      Прийшли {presentCount} з {pendingOthers.length}
      {!hasErrors &&
        ` · разом ${formatHours(String(totalHours))} ${hoursWord(totalHours)}`}
    </>
  )
  const confirmButton = (className: string) => (
    <button
      type="button"
      onClick={() => setIsConfirmOpen(true)}
      disabled={hasErrors || confirm.isPending}
      className={`${primaryButtonClass} ${className}`}
    >
      {confirm.isPending
        ? 'Збереження…'
        : `Підтвердити участь (${pendingOthers.length})`}
    </button>
  )

  const renderParticipant = (participant: ProjectParticipantAttendance) => {
    const { user, attendance } = participant
    const name = volunteerName(participant)
    const city = user.city_id !== null ? cityNames.get(user.city_id) : null

    // Свій рядок — лише для перегляду: години підтверджує й виправляє інший організатор
    const canEditRow = canEditAttendance && !isSelf(user.id)

    if (attendance === null) {
      const decision = decisionFor(user.id)
      const entryError = entries.find((e) => e.user_id === user.id)?.error
      return (
        // На вузькому екрані години стоять праворуч від імені, а перемикач — на всю
        // ширину під ними; з sm усе в один рядок
        <li
          key={user.id}
          data-testid="attendance-row"
          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_auto_auto]"
        >
          <VolunteerInfo
            participant={participant}
            city={city}
            isDimmed={canEditRow && !decision.isPresent}
          />
          {canEditRow ? (
            <>
              <div
                role="radiogroup"
                aria-label={`Участь: ${name}`}
                className="col-span-2 row-start-2 grid grid-cols-2 rounded-full border border-main-light bg-main-faint p-0.5 text-sm sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:inline-flex"
              >
                {PRESENCE_OPTIONS.map(({ value, label, Icon }) => {
                  const isChecked = decision.isPresent === value
                  return (
                    <button
                      key={label}
                      type="button"
                      role="radio"
                      aria-checked={isChecked}
                      disabled={confirm.isPending}
                      onClick={() => setDecision(user.id, { isPresent: value })}
                      className={`inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3 whitespace-nowrap transition-colors disabled:cursor-not-allowed ${
                        isChecked
                          ? value
                            ? 'bg-success text-black'
                            : 'bg-main-dim text-black'
                          : 'text-muted-strong hover:bg-white hover:text-black'
                      }`}
                    >
                      <Icon
                        aria-hidden="true"
                        width={16}
                        height={16}
                        strokeWidth={2}
                      />
                      {label}
                    </button>
                  )
                })}
              </div>
              {decision.isPresent ? (
                <HoursField
                  label={`Години: ${name}`}
                  value={decision.hours}
                  hasError={Boolean(entryError)}
                  disabled={confirm.isPending}
                  className="col-start-2 row-start-1 sm:col-start-3"
                  onChange={(hours) => setDecision(user.id, { hours })}
                />
              ) : (
                <span className="col-start-2 row-start-1 inline-flex h-9 w-[100px] items-center justify-end pr-3 text-sm text-muted sm:col-start-3">
                  0 год
                </span>
              )}
              {entryError && (
                <span
                  role="alert"
                  className="col-span-2 text-xs font-medium text-danger-strong sm:col-start-2 sm:justify-self-end"
                >
                  {entryError}
                </span>
              )}
            </>
          ) : (
            <span
              className={`${chipClass('muted')} justify-self-end sm:col-span-2`}
            >
              Очікує підтвердження
            </span>
          )}
          {canEditAttendance && !canEditRow && (
            <span
              data-testid="attendance-self-note"
              className="col-span-2 text-xs text-muted-strong sm:col-span-3 sm:justify-self-end"
            >
              {SELF_NOTE}
            </span>
          )}
        </li>
      )
    }

    const isEditingThis = editing?.userId === user.id
    const isAbsent = Number(attendance.hours) === 0
    // Відгук — лише після нарахування ненульових годин (R-28), з правом leave_reviews,
    // не про себе, не в прихованому адміністратором проєкті й не від заблокованої
    // організації: бекенд інакше відповість 403/409
    const canLeaveFeedback =
      !isAbsent &&
      (participant.has_volunteer_feedback ||
        (canReview &&
          !isBlocked &&
          project?.status !== 'hidden' &&
          String(user.id) !== currentUser?.id))
    // Відгук міг залишити інший учасник, поки форма була відкрита: після 409 список
    // перечитується, і форма закривається
    const isReviewingThis =
      reviewingUserId === user.id &&
      canLeaveFeedback &&
      !participant.has_volunteer_feedback
    const shouldFocus = (target: FocusReturn['target']) =>
      focusReturn?.userId === user.id && focusReturn.target === target

    return (
      <li
        key={user.id}
        data-testid="attendance-row"
        className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0"
      >
        {/* Рядок за шириною картки, а не екрана: поруч із бічною карткою місця менше */}
        <div className="flex flex-col gap-3 @2xl:flex-row @2xl:items-center @2xl:justify-between">
          <VolunteerInfo
            participant={participant}
            city={city}
            isDimmed={isAbsent}
          />

          {isEditingThis ? (
            <div className="flex flex-col gap-1 @2xl:items-end">
              <div className="flex flex-wrap items-center gap-2">
                <HoursField
                  label={`Нові години: ${name}`}
                  value={editing.hours}
                  hasError={Boolean(editError && 'error' in editError)}
                  disabled={update.isPending}
                  autoFocus
                  onChange={(hours) => setEditing({ userId: user.id, hours })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') saveEdit(participant)
                    if (e.key === 'Escape') closeEdit(user.id)
                  }}
                />
                <button
                  type="button"
                  onClick={() => saveEdit(participant)}
                  disabled={
                    update.isPending ||
                    Boolean(editError && 'error' in editError)
                  }
                  className={`${primaryButtonClass} h-9 px-4 text-sm`}
                >
                  {update.isPending ? 'Збереження…' : 'Зберегти'}
                </button>
                <button
                  type="button"
                  onClick={() => closeEdit(user.id)}
                  disabled={update.isPending}
                  className={quietButtonClass}
                >
                  Скасувати
                </button>
              </div>
              {editError && 'error' in editError ? (
                <span
                  role="alert"
                  className="text-xs font-medium text-danger-strong"
                >
                  {editError.error}
                </span>
              ) : (
                <span className="text-xs text-muted-strong">
                  0 — волонтер не прийшов
                </span>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 @2xl:flex-nowrap">
              <span
                data-testid="attendance-credited"
                className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-3 text-sm whitespace-nowrap text-black ${
                  isAbsent ? 'bg-main-dim' : 'bg-success'
                }`}
              >
                {isAbsent ? (
                  'Не прийшов'
                ) : (
                  <>
                    <Check aria-hidden="true" width={14} height={14} />
                    Нараховано {formatHours(attendance.hours)} год
                  </>
                )}
              </span>
              {canEditAttendance && !canEditRow && (
                <span
                  data-testid="attendance-self-note"
                  className="text-xs text-muted-strong"
                >
                  {SELF_NOTE}
                </span>
              )}
              {canEditRow && (
                <button
                  type="button"
                  aria-label={`Виправити години: ${name}`}
                  // Фокус повертається сюди, коли поле годин закрили
                  autoFocus={shouldFocus('edit')}
                  onClick={() => {
                    setNotice(null)
                    setReviewingUserId(null)
                    setFocusReturn(null)
                    setEditing({
                      userId: user.id,
                      hours: formatHours(attendance.hours),
                    })
                  }}
                  disabled={update.isPending}
                  className={quietButtonClass}
                >
                  <Pencil aria-hidden="true" width={14} height={14} />
                  Виправити
                </button>
              )}
              <span className="flex shrink-0 @2xl:w-[150px] @2xl:justify-end">
                {canLeaveFeedback &&
                  (participant.has_volunteer_feedback ? (
                    <span
                      data-testid="feedback-left"
                      className="inline-flex h-7 items-center gap-1 text-sm whitespace-nowrap text-muted-strong"
                    >
                      <Check aria-hidden="true" width={14} height={14} />
                      Відгук залишено
                    </span>
                  ) : (
                    !isReviewingThis && (
                      <button
                        type="button"
                        // Фокус повертається сюди, коли форму відгуку закрили
                        autoFocus={shouldFocus('review')}
                        onClick={() => {
                          setNotice(null)
                          setEditing(null)
                          setFocusReturn(null)
                          setReviewingUserId(user.id)
                        }}
                        className="h-8 cursor-pointer rounded-full bg-info px-4 text-sm whitespace-nowrap text-black transition hover:brightness-95"
                      >
                        Залишити відгук
                      </button>
                    )
                  ))}
              </span>
            </div>
          )}
        </div>
        {isReviewingThis && (
          <VolunteerFeedbackForm
            projectId={projectId}
            attendanceId={attendance.id}
            volunteerName={name}
            onCancel={() => {
              setReviewingUserId(null)
              setFocusReturn({ userId: user.id, target: 'review' })
            }}
            onDone={() => {
              setReviewingUserId(null)
              setNotice({
                tone: 'success',
                text: `Відгук збережено: ${name}`,
              })
            }}
          />
        )}
      </li>
    )
  }

  const listPlaceholder =
    isProjectLoading || attendancesQuery.isLoading ? (
      <p className="py-8 text-center text-sm text-muted">Завантаження…</p>
    ) : listError &&
      getErrorStatus(listError) !== 403 &&
      !participants.length ? (
      <RetryNotice
        message="Не вдалося завантажити учасників."
        onRetry={() => void attendancesQuery.refetch()}
        isRetrying={attendancesQuery.isFetching}
      />
    ) : listError && getErrorStatus(listError) === 403 ? (
      <EmptyNote
        title="Підтвердження участі недоступне"
        text="Сторінка доступна учасникам організації з правом нараховувати години або залишати відгуки про волонтерів."
      />
    ) : participants.length === 0 ? (
      <EmptyNote
        title="Учасників немає"
        text="Тут з’являться волонтери, чиї заявки на проєкт прийнято."
      >
        <Link
          to={`/organization/projects/${projectId}/join-requests`}
          className="text-sm text-black underline"
        >
          До заявок на проєкт
        </Link>
      </EmptyNote>
    ) : null

  const awaitingFeedback = attended.length - feedbackCount
  const confirmedPercent = totalParticipants
    ? Math.round((confirmedCount / totalParticipants) * 100)
    : 0

  return (
    <div className="flex flex-col">
      <OrgProjectHeader
        page="Участь і години"
        project={project}
        cityName={
          project?.city_id != null ? cityNames.get(project.city_id) : null
        }
        isLoading={isProjectLoading}
        chips={
          isFinished && (
            <span className="inline-flex h-7 items-center rounded-full bg-white px-3 text-sm text-black">
              Подію завершено
            </span>
          )
        }
      />

      <section
        aria-label="Підтвердження участі"
        className={`${pageContainerClass} flex flex-col gap-5 py-5`}
      >
        {statusNote && (
          <p className="rounded-xl border border-info bg-info-light px-4 py-3 text-sm text-black">
            {statusNote}
          </p>
        )}

        {notice && (
          <p
            role={notice.tone === 'error' ? 'alert' : 'status'}
            className={`rounded-xl px-4 py-3 text-sm text-black ${
              notice.tone === 'success' ? 'bg-success/60' : 'bg-danger/15'
            }`}
          >
            {notice.text}
          </p>
        )}

        {listPlaceholder ?? (
          <div className={pageColumnsClass}>
            <div className="flex min-w-0 flex-col gap-5">
              {pending.length > 0 && (
                <section
                  aria-labelledby="attendance-pending-title"
                  className={cardClass}
                >
                  <div className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2
                        id="attendance-pending-title"
                        className={cardTitleClass}
                      >
                        {canEditAttendance ? 'Хто прийшов?' : 'Учасники'}
                      </h2>
                      <span className={chipClass('plain')}>
                        Без підтвердження: {pending.length}
                      </span>
                    </div>
                    {canEditAttendance && (
                      <p className="text-sm text-muted-strong">
                        {defaultHours
                          ? `Усім одразу стоїть «Прийшов» і години проєкту (${defaultHours} год): змініть, де треба.`
                          : 'Позначте, хто прийшов, і вкажіть години.'}{' '}
                        Тим, хто не прийшов, нарахується 0.
                      </p>
                    )}
                  </div>
                  <ul className={`${cardListClass} @container`}>
                    {pending.map(renderParticipant)}
                  </ul>
                </section>
              )}

              {confirmed.length > 0 && (
                <section
                  aria-labelledby="attendance-confirmed-title"
                  className={cardClass}
                >
                  <div className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2
                        id="attendance-confirmed-title"
                        className={cardTitleClass}
                      >
                        Підтверджено
                      </h2>
                      <span className={chipClass('plain')}>
                        {confirmed.length} з {totalParticipants}
                      </span>
                    </div>
                    {canReview && !isBlocked && awaitingFeedback > 0 && (
                      <p className="text-sm text-muted-strong">
                        Години нараховано. Залиште відгук про тих, хто прийшов:
                        його побачать волонтер і організації, з якими він
                        пов’язаний.
                      </p>
                    )}
                  </div>
                  <ul className={`${cardListClass} @container`}>
                    {confirmed.map(renderParticipant)}
                  </ul>
                </section>
              )}

              {attendancesQuery.isRefetchError && (
                <RetryNotice
                  variant="inline"
                  message="Не вдалося оновити список учасників."
                  onRetry={() => void attendancesQuery.refetch()}
                  isRetrying={attendancesQuery.isFetching}
                />
              )}
              {attendancesQuery.isFetchNextPageError && (
                <RetryNotice
                  variant="inline"
                  message="Не вдалося завантажити наступних учасників."
                  onRetry={() => void attendancesQuery.fetchNextPage()}
                  isRetrying={attendancesQuery.isFetchingNextPage}
                />
              )}
              {hasMore && !attendancesQuery.isFetchNextPageError && (
                <button
                  type="button"
                  onClick={() => void attendancesQuery.fetchNextPage()}
                  disabled={attendancesQuery.isFetchingNextPage}
                  className="mx-auto h-9 cursor-pointer rounded-full border border-main bg-white px-5 text-sm text-black hover:bg-main-faint disabled:opacity-60"
                >
                  {attendancesQuery.isFetchingNextPage
                    ? 'Завантаження…'
                    : 'Показати ще'}
                </button>
              )}

              {canConfirm && (
                <div className="sticky bottom-0 z-10 -mx-3 flex flex-col gap-2 border-t border-main-light bg-white/95 px-3 py-3 backdrop-blur sm:-mx-8 sm:flex-row sm:items-center sm:justify-between sm:px-8 lg:hidden">
                  <span className="text-sm text-black">{confirmSummary}</span>
                  {confirmButton('h-11 px-5 text-sm')}
                </div>
              )}
            </div>

            <aside
              aria-labelledby="attendance-summary-title"
              className={`${cardClass} lg:sticky lg:top-4`}
            >
              <h2 id="attendance-summary-title" className={cardTitleClass}>
                Підсумок
              </h2>
              <div className="flex flex-col gap-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm text-muted-strong">
                    Підтверджено участь
                  </span>
                  <span className="font-head text-2xl text-black">
                    {confirmedCount}
                    <span className="text-base text-muted-strong">
                      {' '}
                      з {totalParticipants}
                    </span>
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Підтверджено участь"
                  aria-valuemin={0}
                  aria-valuemax={totalParticipants}
                  aria-valuenow={confirmedCount}
                  className="h-2 overflow-hidden rounded-full bg-main-light"
                >
                  <div
                    className="h-full rounded-full bg-main transition-[width]"
                    style={{ width: `${confirmedPercent}%` }}
                  />
                </div>
                {hasMore && (
                  <p className="text-xs text-muted-strong">
                    Показано {participants.length} з {totalParticipants}:
                    підтверджених рахуємо серед показаних.
                  </p>
                )}
              </div>
              <dl className="grid grid-cols-2 gap-2">
                <StatTile
                  label="Нараховано"
                  value={`${formatHours(String(creditedHours))} ${hoursWord(creditedHours)}`}
                />
                <StatTile
                  label="Відгуків"
                  value={
                    attended.length
                      ? `${feedbackCount} з ${attended.length}`
                      : '—'
                  }
                />
              </dl>
              {canConfirm && (
                <div className="hidden flex-col gap-3 border-t border-main-light pt-4 lg:flex">
                  <p className="text-sm text-black">{confirmSummary}</p>
                  {confirmButton('h-11 w-full text-base')}
                  <p className="text-xs text-muted-strong">
                    Волонтери отримають години й сповіщення. Повторно нарахувати
                    не можна, лише виправити.
                  </p>
                </div>
              )}
            </aside>
          </div>
        )}
      </section>

      {isConfirmOpen && (
        <ConfirmDialog
          title="Підтвердити участь?"
          confirmLabel="Підтвердити"
          tone="primary"
          onConfirm={submitBatch}
          onCancel={() => setIsConfirmOpen(false)}
        >
          Прийшли: {presentCount}, не прийшли:{' '}
          {pendingOthers.length - presentCount}. Волонтери отримають години й
          сповіщення. Повторно нарахувати години не можна, лише виправити їх.
        </ConfirmDialog>
      )}
    </div>
  )
}

export default ProjectAttendancesPage

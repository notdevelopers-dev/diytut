import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import avatarIcon from '@/assets/icons/menu/avatar.svg'
import { RetryNotice } from '@/components/feedback'
import { ConfirmDialog } from '@/components/ui'
import { useAuth } from '@/features/auth/hooks'
import { useCities } from '@/features/cities/hooks'
import { VolunteerFeedbackForm } from '@/features/organizations/components/VolunteerFeedbackForm'
import {
  EmptyState,
  SectionTitle,
} from '@/features/organizations/components/dashboard/shared'
import { useMyOrganizations } from '@/features/organizations/hooks'
import { PartialAttendanceError } from '@/features/projects/api'
import {
  useConfirmAttendances,
  useProject,
  useProjectAttendances,
  useUpdateAttendance,
} from '@/features/projects/hooks'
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

const inputClass = (hasError: boolean) =>
  `h-8 w-20 rounded-[5px] border bg-white px-2 text-sm text-black focus:ring-2 focus:ring-main focus:outline-none ${
    hasError ? 'border-[#E14848]' : 'border-main'
  }`

/**
 * Підтвердження участі й нарахування годин після події (SCRUM-162,
 * /organization/projects/:id/attendances; сюди ведуть і сповіщення). Учасники — волонтери
 * зі схваленою заявкою. Для непідтверджених організатор позначає «прийшов» з годинами
 * (за замовчуванням — години проєкту) або «не прийшов» і зберігає всіх одним пакетом.
 * Підтверджену участь не нараховують вдруге, лише виправляють години. Макета ще немає
 * (SCRUM-140), тож сторінка — у стилі заявок на проєкт.
 *
 * Після нарахування годин тут же залишають відгук про волонтера (SCRUM-163): сюди веде
 * сповіщення volunteer_review_available. Учасник лише з правом leave_reviews бачить список
 * і форму відгуку, але не кнопки підтвердження.
 */
export const ProjectAttendancesPage = () => {
  const projectId = Number(useParams().id) || 0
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
  const { isAuthenticated, user: currentUser } = useAuth()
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
  const confirmedCount = participants.length - pending.length

  const defaultHours = formatHours(project?.volunteer_hours ?? null)
  const decisionFor = (userId: number): Decision =>
    decisions.get(userId) ?? { isPresent: true, hours: defaultHours }
  const setDecision = (userId: number, patch: Partial<Decision>) =>
    setDecisions((current) =>
      new Map(current).set(userId, { ...decisionFor(userId), ...patch }),
    )

  // Для збереження: усі показані непідтверджені (API надсилає їх частинами по 100)
  const entries = pending.map((p) => {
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

  const editError = editing ? parseHours(editing.hours) : null
  const saveEdit = (participant: ProjectParticipantAttendance) => {
    if (!editing || !editError || 'error' in editError) return
    setNotice(null)
    update.mutate(
      { userId: participant.user.id, hours: editError.value },
      {
        onSuccess: () => {
          setEditing(null)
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
        <SectionTitle>Участь і години</SectionTitle>
        <div className="mx-auto w-full max-w-[860px] px-3 py-6">
          <EmptyState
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
            <Link
              to="/organization/dashboard"
              className="text-sm text-black underline"
            >
              До панелі організації
            </Link>
          </EmptyState>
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

  return (
    <div className="flex flex-col">
      <SectionTitle>Участь і години</SectionTitle>

      <section
        aria-label="Підтвердження участі"
        className="mx-auto flex w-full max-w-[860px] flex-col gap-4 px-3 py-5"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex min-w-0 flex-col gap-1">
            <Link
              to="/organization/dashboard"
              className="w-fit text-xs text-[#5F6F82] hover:text-black"
            >
              ← Проєкти організації
            </Link>
            <h2 className="text-xl font-normal break-words text-black">
              {project ? (
                <Link
                  to={`/projects/${project.id}`}
                  className="text-black no-underline hover:underline"
                >
                  {project.title}
                </Link>
              ) : (
                'Завантаження…'
              )}
            </h2>
          </div>
          {project && participants.length > 0 && (
            <span className="inline-flex h-7 w-fit shrink-0 items-center rounded-[5px] bg-[#DCECFF] px-3 text-sm text-black">
              {hasMore
                ? `Показано ${participants.length} з ${totalParticipants} · підтверджено серед них: ${confirmedCount}`
                : `Підтверджено: ${confirmedCount} / ${participants.length}`}
            </span>
          )}
        </div>

        {statusNote && (
          <p className="rounded-[5px] border border-info bg-[#FFF8E6] px-3 py-2 text-sm text-black">
            {statusNote}
          </p>
        )}

        {notice && (
          <p
            role={notice.tone === 'error' ? 'alert' : 'status'}
            className={`rounded-[5px] px-3 py-2 text-sm text-black ${
              notice.tone === 'success' ? 'bg-[#B5F291]/60' : 'bg-[#E14848]/15'
            }`}
          >
            {notice.text}
          </p>
        )}

        {isProjectLoading || attendancesQuery.isLoading ? (
          <p className="py-8 text-center text-sm text-[#8B99AA]">
            Завантаження…
          </p>
        ) : listError &&
          getErrorStatus(listError) !== 403 &&
          !participants.length ? (
          <RetryNotice
            message="Не вдалося завантажити учасників."
            onRetry={() => void attendancesQuery.refetch()}
            isRetrying={attendancesQuery.isFetching}
          />
        ) : listError && getErrorStatus(listError) === 403 ? (
          <EmptyState
            title="Підтвердження участі недоступне"
            text="Сторінка доступна учасникам організації з правом нараховувати години або залишати відгуки про волонтерів."
          />
        ) : participants.length === 0 ? (
          <EmptyState
            title="Учасників немає"
            text="Тут з’являться волонтери, чиї заявки на проєкт прийнято."
          >
            <Link
              to={`/organization/projects/${projectId}/join-requests`}
              className="text-sm text-black underline"
            >
              До заявок на проєкт
            </Link>
          </EmptyState>
        ) : (
          <>
            {canEditAttendance && pending.length > 0 && (
              <p className="text-sm text-[#5F6F82]">
                Позначте, хто прийшов, і перевірте години: за замовчуванням —
                години проєкту ({defaultHours} год). Тим, хто не прийшов,
                нараховується 0. Підтвердженим волонтерам години можна лише
                виправити.
              </p>
            )}
            <ul className="flex flex-col gap-3">
              {participants.map((participant) => {
                const { user, attendance } = participant
                const name = volunteerName(participant)
                const city =
                  user.city_id !== null ? cityNames.get(user.city_id) : null
                const decision = decisionFor(user.id)
                const entryError = entries.find(
                  (e) => e.user_id === user.id,
                )?.error
                const isEditingThis = editing?.userId === user.id
                const isAbsent =
                  attendance !== null && Number(attendance.hours) === 0
                // Відгук — лише після нарахування ненульових годин (R-28), з правом
                // leave_reviews, не про себе, не в прихованому адміністратором проєкті й не
                // від заблокованої організації: бекенд інакше відповість 403/409
                const canLeaveFeedback =
                  attendance !== null &&
                  !isAbsent &&
                  (participant.has_volunteer_feedback ||
                    (canReview &&
                      !isBlocked &&
                      project?.status !== 'hidden' &&
                      String(user.id) !== currentUser?.id))
                // Відгук міг залишити інший учасник, поки форма була відкрита: після 409
                // список перечитується, і форма закривається
                const isReviewingThis =
                  reviewingUserId === user.id &&
                  canLeaveFeedback &&
                  !participant.has_volunteer_feedback
                return (
                  <li
                    key={user.id}
                    data-testid="attendance-row"
                    className="flex flex-col gap-3 rounded-[5px] border border-[#DCECFF] bg-[#F7FBFF] p-3"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-center gap-2">
                        <img src={avatarIcon} alt="" width={40} height={40} />
                        <div className="flex min-w-0 flex-col">
                          <Link
                            to={`/volunteers/${user.id}`}
                            className="truncate text-sm font-medium text-black no-underline hover:underline"
                          >
                            {name}
                          </Link>
                          <span className="truncate text-xs text-[#5F6F82]">
                            {[user.nickname && `@${user.nickname}`, city]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </div>
                      </div>

                      {attendance === null ? (
                        canEditAttendance ? (
                          <div className="flex flex-col gap-1 sm:items-end">
                            <div className="flex flex-wrap items-center gap-2">
                              <div
                                role="radiogroup"
                                aria-label={`Участь: ${name}`}
                                className="flex overflow-hidden rounded-[5px] border border-main text-sm"
                              >
                                {[
                                  { value: true, label: 'Прийшов' },
                                  { value: false, label: 'Не прийшов' },
                                ].map((option) => (
                                  <button
                                    key={String(option.value)}
                                    type="button"
                                    role="radio"
                                    aria-checked={
                                      decision.isPresent === option.value
                                    }
                                    disabled={confirm.isPending}
                                    onClick={() =>
                                      setDecision(user.id, {
                                        isPresent: option.value,
                                      })
                                    }
                                    className={`h-8 px-3 ${
                                      decision.isPresent === option.value
                                        ? option.value
                                          ? 'bg-main'
                                          : 'bg-[#E14848]/20'
                                        : 'bg-white hover:bg-[#F3F8FF]'
                                    }`}
                                  >
                                    {option.label}
                                  </button>
                                ))}
                              </div>
                              {decision.isPresent && (
                                <label className="flex items-center gap-1 text-sm">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    aria-label={`Години: ${name}`}
                                    aria-invalid={Boolean(entryError)}
                                    value={decision.hours}
                                    disabled={confirm.isPending}
                                    onChange={(e) =>
                                      setDecision(user.id, {
                                        hours: e.target.value,
                                      })
                                    }
                                    className={inputClass(Boolean(entryError))}
                                  />
                                  год
                                </label>
                              )}
                            </div>
                            {entryError && (
                              <span
                                role="alert"
                                className="text-xs font-medium text-[#E14848]"
                              >
                                {entryError}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-sm text-[#5F6F82]">
                            Учасник
                          </span>
                        )
                      ) : isEditingThis ? (
                        <div className="flex flex-col gap-1 sm:items-end">
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="flex items-center gap-1 text-sm">
                              <input
                                type="text"
                                inputMode="decimal"
                                aria-label={`Нові години: ${name}`}
                                autoFocus
                                value={editing.hours}
                                disabled={update.isPending}
                                onChange={(e) =>
                                  setEditing({
                                    userId: user.id,
                                    hours: e.target.value,
                                  })
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') saveEdit(participant)
                                  if (e.key === 'Escape') setEditing(null)
                                }}
                                className={inputClass(
                                  Boolean(editError && 'error' in editError),
                                )}
                              />
                              год
                            </label>
                            <button
                              type="button"
                              onClick={() => saveEdit(participant)}
                              disabled={
                                update.isPending ||
                                Boolean(editError && 'error' in editError)
                              }
                              className="h-8 rounded-[5px] bg-main px-3 text-sm text-black hover:brightness-95 disabled:opacity-50"
                            >
                              {update.isPending ? 'Збереження…' : 'Зберегти'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditing(null)}
                              disabled={update.isPending}
                              className="h-8 rounded-[5px] border border-main bg-white px-3 text-sm text-black hover:bg-[#F3F8FF]"
                            >
                              Скасувати
                            </button>
                          </div>
                          {editError && 'error' in editError ? (
                            <span
                              role="alert"
                              className="text-xs font-medium text-[#E14848]"
                            >
                              {editError.error}
                            </span>
                          ) : (
                            <span className="text-xs text-[#5F6F82]">
                              0 — волонтер не прийшов
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            data-testid="attendance-credited"
                            className={`inline-flex h-7 items-center rounded-[5px] px-3 text-sm text-black ${
                              isAbsent ? 'bg-[#E5E9EF]' : 'bg-[#B5F291]/60'
                            }`}
                          >
                            {isAbsent
                              ? 'Не прийшов'
                              : `Нараховано ${formatHours(attendance.hours)} год`}
                          </span>
                          {canEditAttendance && (
                            <button
                              type="button"
                              onClick={() => {
                                setNotice(null)
                                setReviewingUserId(null)
                                setEditing({
                                  userId: user.id,
                                  hours: formatHours(attendance.hours),
                                })
                              }}
                              disabled={update.isPending}
                              className="h-7 rounded-[5px] border border-main bg-white px-3 text-sm text-black hover:bg-[#F3F8FF]"
                            >
                              Виправити
                            </button>
                          )}
                          {canLeaveFeedback &&
                            (participant.has_volunteer_feedback ? (
                              <span
                                data-testid="feedback-left"
                                className="inline-flex h-7 items-center rounded-[5px] bg-[#DCECFF] px-3 text-sm text-black"
                              >
                                Відгук залишено
                              </span>
                            ) : (
                              !isReviewingThis && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setNotice(null)
                                    setEditing(null)
                                    setReviewingUserId(user.id)
                                  }}
                                  className="h-7 rounded-[5px] bg-main px-3 text-sm text-black hover:brightness-95"
                                >
                                  Залишити відгук
                                </button>
                              )
                            ))}
                        </div>
                      )}
                    </div>
                    {isReviewingThis && attendance && (
                      <VolunteerFeedbackForm
                        projectId={projectId}
                        attendanceId={attendance.id}
                        volunteerName={name}
                        onCancel={() => setReviewingUserId(null)}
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
              })}
            </ul>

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
                className="mx-auto h-8 cursor-pointer rounded-[5px] border border-main bg-white px-4 text-sm text-black hover:bg-[#F3F8FF] disabled:opacity-60"
              >
                {attendancesQuery.isFetchingNextPage
                  ? 'Завантаження…'
                  : 'Показати ще'}
              </button>
            )}

            {canEditAttendance && pending.length > 0 && (
              <div className="sticky bottom-0 flex flex-col gap-2 border-t border-[#DCECFF] bg-white/95 py-3 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-sm text-black">
                  {hasMore && 'Серед показаних: '}
                  Прийшли: {presentCount} з {pending.length}
                  {!hasErrors &&
                    ` · разом ${formatHours(String(totalHours))} ${hoursWord(totalHours)}`}
                </span>
                <button
                  type="button"
                  onClick={() => setIsConfirmOpen(true)}
                  disabled={hasErrors || confirm.isPending}
                  className="h-9 rounded-[5px] bg-main px-4 text-sm font-medium text-black shadow-sm hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {confirm.isPending
                    ? 'Збереження…'
                    : `Підтвердити участь (${pending.length})`}
                </button>
              </div>
            )}
          </>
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
          Прийшли: {presentCount}, не прийшли: {pending.length - presentCount}.
          Волонтери отримають години й сповіщення. Повторно нарахувати години не
          можна, лише виправити їх.
        </ConfirmDialog>
      )}
    </div>
  )
}

export default ProjectAttendancesPage

import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useToast } from '@/components/feedback/useToast'
import { useCities } from '@/features/cities/hooks'
import { formatDateTime } from '@/features/organizations/components/dashboard/format'
import {
  EmptyState,
  SectionTitle,
} from '@/features/organizations/components/dashboard/shared'
import type { ProjectApplicant } from '@/features/projects/join-requests/api'
import {
  useIgnoredUsers,
  useProjectDetail,
  useProjectJoinRequests,
  useReviewJoinRequest,
  useUnignoreUser,
} from '@/features/projects/join-requests/hooks'
import { getApiErrorMessage, getErrorStatus } from '@/lib/errors'
import type { ExperienceLevel } from '@/types/project'

type Tab = 'pending' | 'accepted' | 'rejected' | 'ignored'

const TABS: { id: Tab; label: string }[] = [
  { id: 'pending', label: 'На розгляді' },
  { id: 'accepted', label: 'Прийняті' },
  { id: 'rejected', label: 'Відхилені' },
  { id: 'ignored', label: 'Ігноровані' },
]

const LEVEL_LABELS: Record<ExperienceLevel, string> = {
  novice: 'Новачок',
  interested: 'Зацікавлений',
  amateur: 'Аматор',
  experienced: 'Досвідчений',
  pro: 'Профі',
}

const applicantName = (user: ProjectApplicant) =>
  [user.first_name, user.last_name].filter(Boolean).join(' ')

const formatHours = (value: string) =>
  `${Number(value).toLocaleString('uk-UA', { maximumFractionDigits: 2 })} год`

/** Зрозуміле повідомлення про помилку рішення: місця, конфлікти статусів, права */
const getActionError = (error: unknown): string => {
  const status = getErrorStatus(error)
  const detail = getApiErrorMessage(error, '').toLowerCase()
  if (detail.includes('no free places')) {
    return 'Вільних місць немає: прийняти заявку неможливо. Збільште кількість місць у проєкті або відхиліть заявку.'
  }
  if (detail.includes('already been reviewed')) {
    return 'Цю заявку вже розглянули. Список оновлено.'
  }
  if (detail.includes('cancelled by the volunteer')) {
    return 'Волонтер скасував заявку. Список оновлено.'
  }
  if (detail.includes('already started')) {
    return 'Проєкт уже розпочався: заявки більше не розглядаються.'
  }
  if (status === 401) return 'Увійдіть, щоб розглядати заявки.'
  if (status === 403) {
    return 'Розглядати заявки можуть лише власник і адміністратор організації.'
  }
  if (status === 404) return 'Заявку не знайдено. Список оновлено.'
  if (status === 409) return 'Статус заявки змінився. Список оновлено.'
  return 'Не вдалося зберегти рішення. Спробуйте ще раз.'
}

export const ProjectJoinRequestsPage = () => {
  const { id } = useParams()
  const projectId = Number(id)
  const { showToast } = useToast()
  const { cities } = useCities()

  const [tab, setTab] = useState<Tab>('pending')
  const [openId, setOpenId] = useState<number | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const {
    data: project,
    isLoading: isProjectLoading,
    error: projectError,
  } = useProjectDetail(projectId)
  const organizationId = project?.organization_id

  const isRequestTab = tab !== 'ignored'
  const {
    data: requests = [],
    isLoading: isRequestsLoading,
    isError: isRequestsError,
  } = useProjectJoinRequests(
    projectId,
    tab === 'ignored' ? 'pending' : tab,
    isRequestTab && Boolean(project),
  )
  const {
    data: ignored = [],
    isLoading: isIgnoredLoading,
    isError: isIgnoredError,
  } = useIgnoredUsers(organizationId, tab === 'ignored')

  const review = useReviewJoinRequest(projectId)
  const unignore = useUnignoreUser(organizationId)
  // Поки йде запит, усі кнопки неактивні (критерій приймання)
  const isBusy = review.isPending || unignore.isPending

  const cityNames = useMemo(
    () => new Map(cities.map((city) => [city.id, city.name])),
    [cities],
  )

  const capacity = project?.capacity ?? null
  const accepted = project?.accepted_count ?? 0
  const isFull = capacity !== null && accepted >= capacity

  const decide = (
    requestId: number,
    status: 'accepted' | 'rejected',
    ignore = false,
  ) => {
    setActionError(null)
    review.mutate(
      { requestId, status, ignore },
      {
        onSuccess: () => {
          showToast(
            status === 'accepted'
              ? 'Заявку прийнято'
              : ignore
                ? 'Заявку відхилено, волонтера додано до ігнорованих'
                : 'Заявку відхилено',
          )
        },
        onError: (error: unknown) => setActionError(getActionError(error)),
      },
    )
  }

  const removeIgnore = (userId: number) => {
    setActionError(null)
    unignore.mutate(userId, {
      onSuccess: () => showToast('Ігнор знято'),
      onError: () =>
        setActionError('Не вдалося зняти ігнор. Спробуйте ще раз.'),
    })
  }

  const contactLine = (user: ProjectApplicant) =>
    [
      user.nickname ? `@${user.nickname}` : null,
      user.city_id !== null ? cityNames.get(user.city_id) : undefined,
    ]
      .filter(Boolean)
      .join(' · ') || '—'

  if (isProjectLoading) {
    return (
      <p className="px-4 py-8 text-center text-sm text-[#8B99AA]">
        Завантаження проєкту...
      </p>
    )
  }

  if (projectError || !project) {
    const status = getErrorStatus(projectError)
    return (
      <div className="mx-auto w-full max-w-[860px] px-3 py-6">
        <EmptyState
          title={
            status === 403 || status === 401
              ? 'Немає доступу'
              : 'Проєкт не знайдено'
          }
          text="Заявки на проєкт бачать лише власник і адміністратор його організації."
        >
          <Link
            to="/organization/dashboard"
            className="rounded-[5px] bg-main px-4 py-2 text-sm text-black no-underline hover:bg-main-hover"
          >
            До кабінету організації
          </Link>
        </EmptyState>
      </div>
    )
  }

  return (
    <section
      aria-label="Заявки на проєкт"
      className="flex flex-col"
      data-testid="project-join-requests-page"
    >
      <SectionTitle>Заявки на проєкт</SectionTitle>

      <div className="mx-auto flex w-full max-w-[860px] flex-col gap-4 px-3 py-5">
        <Link
          to="/organization/dashboard"
          className="w-fit text-sm text-main no-underline hover:underline"
        >
          ‹ До кабінету організації
        </Link>

        {/* Назва проєкту й лічильник місць x/y */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-2xl font-medium break-words text-black">
            {project.title}
          </h2>
          <span
            data-testid="seats-counter"
            className={`flex h-8 w-fit shrink-0 items-center rounded-[5px] px-3 text-base text-black ${
              isFull ? 'bg-peach' : 'bg-info'
            }`}
          >
            Місця: {accepted}/{capacity ?? '—'}
          </span>
        </div>

        {isFull && (
          <p className="rounded-[5px] border border-peach bg-cream p-3 text-sm text-black">
            Усі місця зайняті, тож прийняти нові заявки не можна. Можна
            відхилити заявку або збільшити кількість місць у проєкті.
          </p>
        )}

        {/* Вкладки */}
        <div
          role="tablist"
          aria-label="Фільтр заявок"
          className="flex flex-wrap gap-2 border-b border-[#DCECFF]"
        >
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => {
                setTab(t.id)
                setActionError(null)
                setOpenId(null)
              }}
              className={`-mb-px cursor-pointer border-b-2 px-3 py-1.5 text-sm font-medium text-black ${
                tab === t.id
                  ? 'border-main bg-[#DCECFF]'
                  : 'border-transparent hover:bg-[#F3F8FF]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {actionError && (
          <p
            role="alert"
            className="rounded-[5px] border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-700"
          >
            {actionError}
          </p>
        )}

        {/* Список ігнорованих */}
        {tab === 'ignored' &&
          (isIgnoredLoading ? (
            <p className="py-6 text-center text-sm text-[#8B99AA]">
              Завантаження...
            </p>
          ) : isIgnoredError ? (
            <p className="py-6 text-center text-sm font-medium text-red-700">
              Не вдалося завантажити список ігнорованих
            </p>
          ) : ignored.length === 0 ? (
            <EmptyState
              title="Ігнорованих немає"
              text="Сюди потрапляють волонтери, яких відхилили з ігнором: вони не можуть подавати заявки на проєкти організації."
            />
          ) : (
            <ul className="flex flex-col gap-3">
              {ignored.map((item) => (
                <li
                  key={item.user.id}
                  className="flex flex-col gap-2 rounded-[5px] border-2 border-[#DCECFF] bg-white p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex flex-col">
                    <span className="font-medium text-black">
                      {applicantName(item.user)}
                    </span>
                    <span className="text-xs text-black">
                      {contactLine(item.user)} · з{' '}
                      {formatDateTime(item.created_at).date}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => removeIgnore(item.user.id)}
                    className="h-8 cursor-pointer rounded-[5px] border border-main bg-white px-3 text-sm text-black hover:bg-[#F3F8FF] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {unignore.isPending && unignore.variables === item.user.id
                      ? 'Знімаємо...'
                      : 'Зняти ігнор'}
                  </button>
                </li>
              ))}
            </ul>
          ))}

        {/* Заявки волонтерів */}
        {isRequestTab &&
          (isRequestsLoading ? (
            <p className="py-6 text-center text-sm text-[#8B99AA]">
              Завантаження заявок...
            </p>
          ) : isRequestsError ? (
            <p className="py-6 text-center text-sm font-medium text-red-700">
              Не вдалося завантажити заявки
            </p>
          ) : requests.length === 0 ? (
            <EmptyState
              title="Заявок немає"
              text={
                tab === 'pending'
                  ? 'Нових заявок на цей проєкт поки немає.'
                  : tab === 'accepted'
                    ? 'Прийнятих волонтерів поки немає.'
                    : 'Відхилених заявок немає.'
              }
            />
          ) : (
            <ul className="flex flex-col gap-3">
              {requests.map((request) => {
                const { date, time } = formatDateTime(request.created_at)
                const isOpen = openId === request.id
                const isThisBusy =
                  review.isPending && review.variables?.requestId === request.id
                return (
                  <li
                    key={request.id}
                    className="flex flex-col gap-3 rounded-[5px] border-2 border-[#DCECFF] bg-white p-3"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex min-w-0 flex-col gap-1">
                        <span className="font-medium break-words text-black">
                          {applicantName(request.user)}
                        </span>
                        <span className="text-xs text-black">
                          {contactLine(request.user)}
                        </span>
                        <div className="flex flex-wrap gap-2 pt-1 text-xs text-black">
                          <span className="rounded-[5px] bg-info px-2 py-0.5">
                            {LEVEL_LABELS[request.user.experience_level]}
                          </span>
                          <span className="rounded-[5px] bg-[#DCECFF] px-2 py-0.5">
                            {formatHours(request.user.confirmed_hours)}
                          </span>
                          <span className="rounded-[5px] border border-[#DCECFF] px-2 py-0.5">
                            Подано {date}, {time}
                          </span>
                        </div>
                      </div>

                      {request.status === 'pending' && (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={isBusy || isFull}
                            title={isFull ? 'Вільних місць немає' : undefined}
                            onClick={() => decide(request.id, 'accepted')}
                            className="h-8 cursor-pointer rounded-[5px] bg-[#B5F291] px-3 text-sm text-black hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {isThisBusy &&
                            review.variables?.status === 'accepted'
                              ? 'Приймаємо...'
                              : 'Прийняти'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => decide(request.id, 'rejected')}
                            className="h-8 cursor-pointer rounded-[5px] bg-[#E14848] px-3 text-sm text-white hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Відхилити
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => decide(request.id, 'rejected', true)}
                            className="h-8 cursor-pointer rounded-[5px] border border-[#E14848] bg-white px-3 text-sm text-black hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Відхилити та ігнорувати
                          </button>
                        </div>
                      )}
                    </div>

                    {request.message && (
                      <div className="flex flex-col gap-2">
                        <button
                          type="button"
                          onClick={() => setOpenId(isOpen ? null : request.id)}
                          aria-expanded={isOpen}
                          className="h-6 w-fit cursor-pointer rounded-[5px] border border-main bg-white px-3 text-xs text-black hover:bg-[#F3F8FF]"
                        >
                          {isOpen ? 'Сховати мотивацію' : 'Мотивація'}
                        </button>
                        {isOpen && (
                          <p className="text-sm whitespace-pre-wrap text-black">
                            {request.message}
                          </p>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          ))}
      </div>
    </section>
  )
}

export default ProjectJoinRequestsPage

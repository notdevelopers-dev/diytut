import { useCallback, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Search } from 'lucide-react'
import {
  actionButtonClass,
  cardClass,
  cardListClass,
  cardTitleClass,
  EmptyNote,
  pageColumnsClass,
  pageContainerClass,
  pillTabId,
  pillTabPanelId,
  PillTabs,
  UserAvatar,
} from '@/components/ui'
import { useAuth } from '@/features/auth/hooks'
import { useCities } from '@/features/cities/hooks'
import { ConfirmRejectDialog } from '@/features/organizations/components/dashboard/ConfirmRejectDialog'
import {
  applicantName,
  formatDateTime,
} from '@/features/organizations/components/dashboard/format'
import { OrgProjectHeader } from '@/features/organizations/components/OrgProjectHeader'
import {
  ProjectRequestCard,
  type PendingAction,
} from '@/features/organizations/components/project-requests/ProjectRequestCard'
import {
  acceptBlockReason,
  applicantBlockReason,
  parseRequestsTab,
  REQUEST_TABS,
  reviewErrorText,
  type RequestsTab,
} from '@/features/organizations/components/project-requests/utils'
import {
  useIgnoredUsers,
  useUnignoreUser,
} from '@/features/organizations/hooks'
import { organizationDashboardPath } from '@/features/organizations/utils'
import {
  useProject,
  useProjectJoinRequests,
  useReviewProjectJoinRequest,
} from '@/features/projects/hooks'
import { useActivateOrganization } from '@/features/users/profileMode'
import { useLastKnown } from '@/hooks/useLastKnown'
import { useSearchQuery } from '@/hooks/useSearchQuery'
import { getErrorStatus } from '@/lib/errors'
import { pluralUk } from '@/lib/plural'
import { SEARCH_MAX_LENGTH } from '@/lib/search'
import type { ProjectJoinRequest } from '@/types/project'

type Feedback = { tone: 'success' | 'error'; text: string }

/**
 * Заявки на проєкт (SCRUM-164, /organization/projects/:id/join-requests; сюди ведуть і
 * сповіщення, notifications/paths.ts). Місця x/y, «Прийняти» (не більше, ніж місць, R-24),
 * «Відхилити», «Відхилити й ігнорувати» та список ігнорованих зі зняттям ігнору. Вкладка —
 * в адресі (?tab=…): сповіщення про скасовану заявку відкриває «Скасовані».
 */
export const ProjectJoinRequestsPage = () => {
  const projectId = Number(useParams().id) || 0
  const { cities } = useCities()
  const cityNames = useMemo(
    () => new Map(cities.map((c) => [c.id, c.name])),
    [cities],
  )

  const [searchParams, setSearchParams] = useSearchParams()
  const tab = parseRequestsTab(searchParams.get('tab'))
  const setTab = (next: RequestsTab) => {
    const params = new URLSearchParams(searchParams)
    if (next === 'pending') params.delete('tab')
    else params.set('tab', next)
    setSearchParams(params, { replace: true })
  }
  const { user: currentUser } = useAuth()
  const [search, setSearch] = useState('')
  // Пошук — на бекенді, по всіх заявках і всьому ігнору, а не лише завантажених
  const query = useSearchQuery(search)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [rejectTarget, setRejectTarget] = useState<{
    request: ProjectJoinRequest
    ignore: boolean
  } | null>(null)

  const {
    data: project,
    isLoading: isProjectLoading,
    error: projectError,
  } = useProject(projectId)
  const organizationId = project?.organization_id
  // Сторінка — частина кабінету організації проєкту: робимо її активною (шапка, ланцюжок).
  // Поки проєкт вантажиться — ту, що названа в посиланні сповіщення
  const urlOrganizationId = Number(searchParams.get('organization_id')) || 0
  useActivateOrganization(organizationId ?? urlOrganizationId)
  const requestsQuery = useProjectJoinRequests(
    projectId,
    tab === 'ignored' ? 'pending' : tab,
    query,
    tab !== 'ignored' && Boolean(project),
  )
  const ignoredQuery = useIgnoredUsers(organizationId, query, tab === 'ignored')
  // Лічильник вкладки «Ігноровані» — без пошуку; без пошуку на цій вкладці це той самий
  // запит, що й список
  const ignoredTotal = useIgnoredUsers(
    organizationId,
    '',
    Boolean(project),
  ).data?.pages.at(-1)?.total
  const review = useReviewProjectJoinRequest(projectId)
  const unignore = useUnignoreUser(organizationId)

  const requests = useMemo(
    () => requestsQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [requestsQuery.data],
  )
  const ignored = useMemo(
    () => ignoredQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [ignoredQuery.data],
  )
  // Лічильники статусів — без пошуку, з останньої завантаженої сторінки. Поки список іншої
  // вкладки вантажиться чи відкрито «Ігноровані», — останні відомі для цього проєкту
  const counts = useLastKnown(
    requestsQuery.data?.pages.at(-1)?.counts,
    projectId,
  )
  const tabs = REQUEST_TABS.map((t) => ({
    ...t,
    count: t.id === 'ignored' ? ignoredTotal : counts?.[t.id],
  }))
  const activeQuery = tab === 'ignored' ? ignoredQuery : requestsQuery

  const decide = (
    request: ProjectJoinRequest,
    action: Exclude<PendingAction, null>,
  ) => {
    setFeedback(null)
    const name = applicantName(request)
    review.mutate(
      {
        id: request.id,
        status: action === 'accept' ? 'accepted' : 'rejected',
        ignore: action === 'ignore',
      },
      {
        onSuccess: () =>
          setFeedback({
            tone: 'success',
            text:
              action === 'accept'
                ? `${name} — учасник проєкту`
                : action === 'ignore'
                  ? `Заявку ${name} відхилено, волонтера додано до ігнорованих`
                  : `Заявку ${name} відхилено`,
          }),
        onError: (err) =>
          setFeedback({ tone: 'error', text: reviewErrorText(err) }),
        onSettled: () => setRejectTarget(null),
      },
    )
  }
  const closeDialog = useCallback(() => setRejectTarget(null), [])

  const pendingActionFor = (id: number): PendingAction => {
    if (!review.isPending || review.variables?.id !== id) return null
    if (review.variables.status === 'accepted') return 'accept'
    return review.variables.ignore ? 'ignore' : 'reject'
  }

  const removeIgnore = (userId: number, name: string) => {
    setFeedback(null)
    unignore.mutate(userId, {
      onSuccess: () =>
        setFeedback({
          tone: 'success',
          text: `Ігнор знято: ${name} знову може подавати заявки`,
        }),
      onError: () =>
        setFeedback({
          tone: 'error',
          text: 'Не вдалося зняти ігнор. Спробуйте ще раз.',
        }),
    })
  }

  const cityName =
    project?.city_id != null ? cityNames.get(project.city_id) : null

  // Проєкт не знайдено або він чужий: бекенд відповідає 404
  if (!isProjectLoading && (projectError || !project)) {
    const status = getErrorStatus(projectError)
    return (
      <div className="flex flex-col">
        <OrgProjectHeader
          page="Вхідні запити"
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
              <Link
                to={organizationDashboardPath(urlOrganizationId)}
                className="text-sm text-black underline"
              >
                До панелі організації
              </Link>
            </EmptyNote>
          </div>
        </div>
      </div>
    )
  }

  const listError = tab === 'ignored' ? ignoredQuery.error : requestsQuery.error
  const isListLoading =
    isProjectLoading ||
    (tab === 'ignored' ? ignoredQuery.isLoading : requestsQuery.isLoading)

  const capacity = project?.capacity ?? null
  const accepted = project?.accepted_count ?? 0
  const isFull = capacity !== null && accepted >= capacity
  const freeSeats = capacity === null ? null : Math.max(capacity - accepted, 0)
  const seatsPercent = capacity
    ? Math.min(Math.round((accepted / capacity) * 100), 100)
    : 0
  const projectNote = project ? acceptBlockReason(project) : null
  const seatsLabel = `Місця: ${accepted} / ${capacity ?? '∞'}`

  const emptyTitle = query
    ? 'Нічого не знайдено'
    : tab === 'pending'
      ? 'Нових заявок немає'
      : tab === 'accepted'
        ? 'Прийнятих заявок ще немає'
        : tab === 'cancelled'
          ? 'Скасованих заявок немає'
          : 'Відхилених заявок немає'

  return (
    <div className="flex flex-col">
      <OrgProjectHeader
        page="Вхідні запити"
        project={project}
        cityName={cityName}
        isLoading={isProjectLoading}
        chips={
          // На великих екранах місця — у картці праворуч
          <span
            className={`inline-flex h-7 items-center rounded-full px-3 text-sm text-black lg:hidden ${
              isFull ? 'bg-danger/20' : 'bg-white'
            }`}
          >
            {seatsLabel}
          </span>
        }
      />

      <div className={`${pageContainerClass} flex flex-col gap-5 py-5`}>
        {feedback && (
          <p
            role={feedback.tone === 'error' ? 'alert' : 'status'}
            className={`rounded-xl px-4 py-3 text-sm text-black ${
              feedback.tone === 'success' ? 'bg-success/60' : 'bg-danger/15'
            }`}
          >
            {feedback.text}
          </p>
        )}

        <div className={pageColumnsClass}>
          <section
            aria-labelledby="requests-title"
            className={`${cardClass} @container min-w-0`}
          >
            <h2 id="requests-title" className={cardTitleClass}>
              Заявки
            </h2>
            {/* Фільтри списку разом: статус ліворуч, пошук праворуч, якщо картка досить широка */}
            <div className="flex flex-col gap-3 @2xl:flex-row @2xl:items-center @2xl:justify-between">
              <PillTabs
                tabs={tabs}
                value={tab}
                onChange={setTab}
                label="Заявки за статусом"
                idPrefix="requests"
              />
              <label className="flex h-10 w-full items-center gap-2 rounded-full border border-main-light bg-main-faint px-4 focus-within:border-main focus-within:ring-2 focus-within:ring-main/30 @2xl:w-56 @2xl:shrink-0">
                <Search
                  aria-hidden="true"
                  className="size-4 text-muted-strong"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Ім’я чи текст листа"
                  aria-label="Пошук серед заявок"
                  maxLength={SEARCH_MAX_LENGTH}
                  className="h-full min-w-0 flex-1 bg-transparent text-sm text-black placeholder:text-muted-strong focus:outline-none"
                />
              </label>
            </div>

            <div
              role="tabpanel"
              id={pillTabPanelId('requests')}
              aria-labelledby={pillTabId('requests', tab)}
              aria-busy={activeQuery.isPlaceholderData}
              // Поки вантажиться новий пошук, попередній список приглушений
              className={`flex flex-col gap-4 transition-opacity ${
                activeQuery.isPlaceholderData ? 'opacity-50' : ''
              }`}
            >
              {isListLoading ? (
                <p className="py-8 text-center text-sm text-muted-strong">
                  Завантаження…
                </p>
              ) : listError ? (
                <EmptyNote
                  title={
                    getErrorStatus(listError) === 403
                      ? 'Розгляд заявок недоступний'
                      : 'Не вдалося завантажити'
                  }
                  text={
                    getErrorStatus(listError) === 403
                      ? 'Заявки на проєкти розглядають власник і адміністратори організації.'
                      : 'Оновіть сторінку або спробуйте пізніше.'
                  }
                />
              ) : tab === 'ignored' ? (
                ignored.length === 0 ? (
                  <EmptyNote
                    title={query ? 'Нічого не знайдено' : 'Ігнорованих немає'}
                    text="Сюди потрапляють волонтери, чиї заявки відхилено з ігнором. Вони не можуть подавати заявки на проєкти вашої організації."
                  />
                ) : (
                  <>
                    <ul className={cardListClass}>
                      {ignored.map((item) => {
                        const name = [item.user.first_name, item.user.last_name]
                          .filter(Boolean)
                          .join(' ')
                        const since = formatDateTime(item.created_at)
                        const isThis =
                          unignore.isPending &&
                          unignore.variables === item.user.id
                        return (
                          <li
                            key={item.user.id}
                            className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <UserAvatar
                                userId={item.user.id}
                                size={44}
                                className="shrink-0"
                              />
                              <div className="flex min-w-0 flex-col">
                                <Link
                                  to={`/volunteers/${item.user.id}`}
                                  className="truncate text-base font-medium text-black no-underline hover:underline"
                                >
                                  {name}
                                </Link>
                                <span className="truncate text-xs text-muted-strong">
                                  {item.user.nickname
                                    ? `@${item.user.nickname} · `
                                    : ''}
                                  в ігнорі з {since.date}
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeIgnore(item.user.id, name)}
                              disabled={unignore.isPending}
                              aria-label={`Зняти ігнор: ${name}`}
                              className="h-9 w-fit cursor-pointer rounded-full border border-main/40 bg-white px-4 text-sm font-medium text-black transition hover:bg-main-light disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {isThis ? 'Зняття…' : 'Зняти ігнор'}
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                    {ignoredQuery.hasNextPage && (
                      <button
                        type="button"
                        onClick={() => void ignoredQuery.fetchNextPage()}
                        disabled={ignoredQuery.isFetchingNextPage}
                        className="mx-auto h-9 cursor-pointer rounded-full border border-main bg-white px-5 text-sm text-black hover:bg-main-faint disabled:opacity-60"
                      >
                        {ignoredQuery.isFetchingNextPage
                          ? 'Завантаження…'
                          : 'Показати ще'}
                      </button>
                    )}
                  </>
                )
              ) : requests.length === 0 ? (
                <EmptyNote
                  title={emptyTitle}
                  text={
                    tab === 'pending'
                      ? 'Коли волонтер подасть заявку на цей проєкт, ви отримаєте сповіщення, а заявка з’явиться тут.'
                      : 'Тут показуються заявки з цим статусом.'
                  }
                />
              ) : (
                <>
                  <ul className={cardListClass}>
                    {requests.map((r) => (
                      <ProjectRequestCard
                        key={r.id}
                        request={r}
                        cityName={
                          r.user.city_id !== null
                            ? cityNames.get(r.user.city_id)
                            : undefined
                        }
                        acceptHint={
                          project ? applicantBlockReason(project, r) : null
                        }
                        pendingAction={pendingActionFor(r.id)}
                        isBusy={review.isPending}
                        isOwn={String(r.user.id) === currentUser?.id}
                        onAccept={() => decide(r, 'accept')}
                        onReject={() =>
                          setRejectTarget({ request: r, ignore: false })
                        }
                        onIgnore={() =>
                          setRejectTarget({ request: r, ignore: true })
                        }
                      />
                    ))}
                  </ul>
                  {requestsQuery.hasNextPage && (
                    <button
                      type="button"
                      onClick={() => void requestsQuery.fetchNextPage()}
                      disabled={requestsQuery.isFetchingNextPage}
                      className="mx-auto h-9 cursor-pointer rounded-full border border-main bg-white px-5 text-sm text-black hover:bg-main-faint disabled:opacity-60"
                    >
                      {requestsQuery.isFetchingNextPage
                        ? 'Завантаження…'
                        : 'Показати ще'}
                    </button>
                  )}
                </>
              )}
            </div>
          </section>

          <aside
            aria-labelledby="requests-seats-title"
            className={`${cardClass} hidden lg:sticky lg:top-4 lg:flex`}
          >
            <h2 id="requests-seats-title" className={cardTitleClass}>
              Місця
            </h2>
            <div className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm text-muted-strong">Прийнято</span>
                <span className="font-head text-2xl text-black">
                  {accepted}
                  <span className="text-base text-muted-strong">
                    {' '}
                    {capacity === null ? 'без обмеження' : `з ${capacity}`}
                  </span>
                </span>
              </div>
              {capacity !== null && (
                <>
                  <div
                    role="progressbar"
                    aria-label="Зайнято місць"
                    aria-valuemin={0}
                    aria-valuemax={capacity}
                    aria-valuenow={accepted}
                    className="h-2 overflow-hidden rounded-full bg-main-light"
                  >
                    <div
                      className={`h-full rounded-full transition-[width] ${
                        isFull ? 'bg-danger' : 'bg-main'
                      }`}
                      style={{ width: `${seatsPercent}%` }}
                    />
                  </div>
                  <p className="text-sm text-black">
                    {isFull
                      ? 'Вільних місць немає'
                      : `Вільно ще ${freeSeats} ${pluralUk(freeSeats ?? 0, 'місце', 'місця', 'місць')}`}
                  </p>
                </>
              )}
            </div>
            {projectNote && (
              <p className="rounded-lg border border-info bg-info-light px-3 py-2 text-sm text-black">
                {projectNote}
              </p>
            )}
            <div className="flex flex-col gap-2 border-t border-main-light pt-4 text-xs text-muted-strong">
              <p>
                «Відхилити й ігнорувати» закриває волонтерові всі проєкти
                організації. Зняти ігнор можна у вкладці «Ігноровані».
              </p>
            </div>
            {project && (
              <Link
                to={`/organization/projects/${project.id}/attendances`}
                className={`${actionButtonClass.secondary} w-fit`}
              >
                Участь і години
              </Link>
            )}
          </aside>
        </div>
      </div>

      {rejectTarget && (
        <ConfirmRejectDialog
          applicantName={applicantName(rejectTarget.request)}
          withIgnore={rejectTarget.ignore}
          isPending={review.isPending}
          onConfirm={() =>
            decide(
              rejectTarget.request,
              rejectTarget.ignore ? 'ignore' : 'reject',
            )
          }
          onCancel={closeDialog}
        />
      )}
    </div>
  )
}

export default ProjectJoinRequestsPage

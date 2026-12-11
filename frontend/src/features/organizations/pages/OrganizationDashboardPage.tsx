import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import circlePlusIcon from '@/assets/icons/organization/circle-plus.svg'
import { RetryNotice, useToast } from '@/components/feedback'
import { useCities } from '@/features/cities/hooks'
import { MembersSection } from '@/features/organizations/components/dashboard/MembersSection'
import { RequestsSection } from '@/features/organizations/components/dashboard/RequestsSection'
import {
  EmptyState,
  SearchField,
  SectionTitle,
} from '@/features/organizations/components/dashboard/shared'
import {
  DEFAULT_INCOMING_REQUESTS_PARAMS,
  useIncomingJoinRequests,
  useMyOrganization,
  useMyOrganizationProjects,
} from '@/features/organizations/hooks'
import {
  ProjectCard,
  ProjectCardSkeleton,
} from '@/features/projects/components/ProjectCard'
import {
  canCancelProjects,
  canEditOrganization,
  REVIEW_TERM,
  SUPPORT_EMAIL,
} from '@/features/organizations/utils'
import { CancelProjectDialog } from '@/features/projects/components/CancelProjectDialog'
import { useCancelProject, useCategories } from '@/features/projects/hooks'
import { hasOrgPermission } from '@/types/organization'
import {
  useActiveOrganization,
  useOrganizationFromUrl,
} from '@/features/users/profileMode'
import { useDebounce } from '@/hooks/useDebounce'
import { getApiErrorMessage } from '@/lib/errors'
import type { Project, ProjectStatus } from '@/types/project'

export type DashboardTab = 'projects' | 'members' | 'requests'

const TABS: DashboardTab[] = ['projects', 'members', 'requests']

/** Фільтр проєктів кабінету (?status=… в URL); null — усі */
const STATUS_FILTERS: { value: ProjectStatus | null; label: string }[] = [
  { value: null, label: 'Усі' },
  { value: 'draft', label: 'Чернетки' },
  { value: 'published', label: 'Опубліковані' },
  { value: 'completed', label: 'Завершені' },
  { value: 'cancelled', label: 'Скасовані' },
  { value: 'hidden', label: 'Приховані' },
]

/** Позначка на картці; опублікований проєкт — без неї */
const STATUS_BADGES: Partial<Record<ProjectStatus, string>> = {
  draft: 'Чернетка',
  completed: 'Завершено',
  cancelled: 'Скасовано',
  hidden: 'Приховано адміністратором',
}

const EMPTY_TEXTS: Record<string, { title: string; text: string }> = {
  all: {
    title: 'Проєктів поки немає',
    text: 'Створіть перший проєкт. Чернетку можна зберегти й до схвалення організації.',
  },
  draft: {
    title: 'Чернеток немає',
    text: 'Збережіть проєкт як чернетку, щоб завершити й опублікувати його пізніше.',
  },
  published: {
    title: 'Опублікованих проєктів немає',
    text: 'Опубліковані проєкти, що ще не завершилися, бачать волонтери в каталозі.',
  },
  completed: {
    title: 'Завершених проєктів немає',
    text: 'Тут з’являться проєкти, подія яких минула.',
  },
  cancelled: { title: 'Скасованих проєктів немає', text: '' },
  hidden: {
    title: 'Прихованих проєктів немає',
    text: 'Тут з’являться проєкти, які приховав адміністратор платформи.',
  },
}

/**
 * Панель організації (SCRUM-131, /organization/dashboard). Розділи «Проєкти»,
 * «Учасники» й «Вхідні запити» перемикають кнопки в шапці (?tab=… в URL); кожен
 * розділ — за своїм макетом Figma. Редагування організації — з її профілю.
 */
export const OrganizationDashboardPage = () => {
  const [searchParams, setSearchParams] = useSearchParams()
  const tabParam = searchParams.get('tab') as DashboardTab | null
  const tab: DashboardTab =
    tabParam && TABS.includes(tabParam) ? tabParam : 'projects'
  const statusParam = searchParams.get('status')
  const statusFilter =
    STATUS_FILTERS.find((item) => item.value === statusParam)?.value ?? null

  // Активна організація (SCRUM-158); посилання сповіщення може назвати іншу
  const isSwitchingOrganization = useOrganizationFromUrl()
  const {
    organization: activeOrganization,
    isLoading: isOrganizationsLoading,
  } = useActiveOrganization()
  // Поки список організацій вантажиться, активною вважається організація за замовчуванням
  // з /auth/me, а посилання сповіщення ще перемикає організацію: доти обрана невідома, і
  // кабінет нічого не вантажить і не показує, щоб не блимнути даними іншої організації
  const isOrganizationResolved =
    !isOrganizationsLoading && !isSwitchingOrganization
  const membership = isOrganizationResolved ? activeOrganization : null
  const orgId = membership?.id
  const {
    data: myOrg,
    isLoading,
    isError,
  } = useMyOrganization(Boolean(orgId), orgId)
  const status = myOrg?.status ?? membership?.status
  const [projectSearch, setProjectSearch] = useState('')
  const searchQuery = useDebounce(projectSearch.trim(), 300)
  // Усі проєкти організації з чернетками: їх бачить будь-який учасник, і для
  // несхваленої організації теж
  const {
    data: projectsPage,
    isLoading: isProjectsLoading,
    isError: isProjectsError,
    isFetchNextPageError,
    isRefetchError,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    isFetching: isProjectsFetching,
    refetch: refetchProjects,
  } = useMyOrganizationProjects(
    tab === 'projects' ? orgId : undefined,
    statusFilter,
    searchQuery,
  )
  // За правами, а не за ключем ролі: права адміністратора можна змінити, а власна роль
  // теж може розглядати заявки чи вести проєкти (SCRUM-165)
  const canReview = hasOrgPermission(membership, 'review_requests')
  const canManageProjects = hasOrgPermission(membership, 'manage_projects')
  // Скасування — окреме право: роль може скасовувати проєкти, не змінюючи їх (SCRUM-161)
  const canCancel = canCancelProjects(membership)
  // Лише для бейджа «Вхідних запитів» на вкладці учасників; вкладка запитів вантажить
  // свої сторінки сама (той самий ключ за замовчуванням — без повторного запиту)
  const { data: requestsPage } = useIncomingJoinRequests(
    orgId,
    DEFAULT_INCOMING_REQUESTS_PARAMS,
    canReview && tab === 'members',
  )

  const { cities } = useCities()
  const { data: categoryItems = [] } = useCategories()
  const cityNames = useMemo(
    () => new Map(cities.map((city) => [city.id, city.name])),
    [cities],
  )
  const categoryNames = useMemo(
    () => new Map(categoryItems.map((item) => [item.key, item.name])),
    [categoryItems],
  )
  const projects = projectsPage?.items ?? []

  const setStatusFilter = (value: ProjectStatus | null) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set('status', value)
    else next.delete('status')
    setSearchParams(next, { replace: true })
  }

  const canEditProjects = canManageProjects && status !== 'blocked'
  // Проєкт, для якого відкрито вікно скасування: одне на сторінку, а не в кожній картці
  const [cancelTarget, setCancelTarget] = useState<Project | null>(null)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const cancelMutation = useCancelProject(cancelTarget?.id ?? 0)
  const { showToast } = useToast()
  const cancelProject = (reason: string) => {
    setCancelError(null)
    cancelMutation.mutate(reason, {
      onSuccess: () => {
        setCancelTarget(null)
        showToast('Проєкт скасовано')
      },
      onError: (error: unknown) =>
        setCancelError(
          getApiErrorMessage(
            error,
            'Не вдалося скасувати проєкт. Спробуйте ще раз',
          ),
        ),
    })
  }
  // Момент відкриття кабінету: з ним порівнюється початок проєкту (чи ще можна змінити)
  const [now] = useState(() => Date.now())
  // Сторінка участі — для тих, хто нараховує години або залишає відгуки про волонтерів
  const canOpenAttendances =
    (hasOrgPermission(membership, 'credit_hours') ||
      hasOrgPermission(membership, 'leave_reviews')) &&
    status !== 'blocked'

  /** Дія на картці: чернетку редагують, на опублікований розглядають заявки й змінюють його */
  const projectAction = (project: Project) => {
    // Прихований проєкт змінювати не можна: на картці лише причина від адміністратора
    if (project.status === 'hidden') {
      return project.hidden_reason ? (
        <p
          data-testid="project-hidden-reason"
          className="rounded-[5px] bg-[#F7FBFF] px-2 py-1 text-[11px] break-words whitespace-pre-line text-black"
        >
          Причина: {project.hidden_reason}
        </p>
      ) : (
        <span />
      )
    }
    if (project.status === 'draft') {
      return canEditProjects ? (
        <Link
          to={`/organization/projects/${project.id}/edit`}
          className="flex h-7 items-center justify-center rounded-[5px] bg-main text-sm text-black no-underline hover:brightness-95"
        >
          Редагувати
        </Link>
      ) : (
        <span />
      )
    }
    if (canOpenAttendances && project.status === 'completed') {
      // Після події — підтвердження участі й години (SCRUM-162); заблокованій
      // організації бекенд змінювати участь не дає
      return (
        <Link
          to={`/organization/projects/${project.id}/attendances`}
          className="flex h-7 items-center justify-center rounded-[5px] bg-main text-sm text-black no-underline hover:brightness-95"
        >
          Участь і години
        </Link>
      )
    }
    if (project.status === 'published') {
      // Організатор не подає заявок на свій проєкт, а розглядає їх. Змінити проєкт можна до
      // його початку (manage_projects), а скасувати — поки подія не завершилася, з правом
      // cancel_projects (SCRUM-161)
      const isStarted =
        project.starts_at !== null && Date.parse(project.starts_at) <= now
      const canEdit = canEditProjects && !isStarted
      // Хто змінює проєкт, скасовує його й з форми редагування; решта — прямо з картки
      const canCancelHere = canCancel && !canEdit
      if (!canReview && !canEdit && !canCancelHere) return <span />
      return (
        <div className="flex gap-2">
          {canReview && (
            <Link
              to={`/organization/projects/${project.id}/join-requests`}
              className="flex h-7 flex-1 items-center justify-center rounded-[5px] bg-main text-sm text-black no-underline hover:brightness-95"
            >
              Заявки
            </Link>
          )}
          {canEdit && (
            <Link
              to={`/organization/projects/${project.id}/edit`}
              data-testid="edit-project-link"
              className="flex h-7 flex-1 items-center justify-center rounded-[5px] border border-main bg-white text-sm text-black no-underline hover:brightness-95"
            >
              Редагувати
            </Link>
          )}
          {canCancelHere && (
            <button
              type="button"
              data-testid="dashboard-cancel-project"
              aria-label={`Скасувати проєкт: ${project.title}`}
              onClick={() => {
                cancelMutation.reset()
                setCancelError(null)
                setCancelTarget(project)
              }}
              className="flex h-7 flex-1 cursor-pointer items-center justify-center rounded-[5px] border border-danger bg-white text-sm text-danger-strong hover:bg-danger-bg"
            >
              Скасувати
            </button>
          )}
        </div>
      )
    }
    return <span />
  }

  const emptyText = EMPTY_TEXTS[statusFilter ?? 'all']

  return (
    <div className="flex flex-col">
      {!isOrganizationResolved && tab !== 'projects' && (
        <p aria-busy="true" className="py-8 text-center text-sm text-muted">
          Завантаження…
        </p>
      )}

      {isOrganizationResolved && tab === 'members' && (
        <MembersSection
          organizationId={orgId}
          canReview={canReview}
          requestsCount={requestsPage?.counts.pending ?? 0}
        />
      )}

      {isOrganizationResolved && tab === 'requests' && (
        <RequestsSection organizationId={orgId} canReview={canReview} />
      )}

      {tab === 'projects' && (
        <section aria-label="Проєкти організації" className="flex flex-col">
          <SectionTitle>Проєкти</SectionTitle>
          <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-5 px-3 py-4 sm:px-6">
            {isError ? (
              <p className="rounded-[5px] border border-red-200 bg-red-50 p-3 text-center text-sm text-red-700">
                Не вдалося завантажити дані організації. Оновіть сторінку.
              </p>
            ) : !isLoading && status === 'pending' ? (
              <div
                data-testid="dashboard-pending"
                className="rounded-[5px] border border-info bg-[#FFF8E6] p-3 text-sm text-black"
              >
                <p className="font-medium">Організація на перевірці</p>
                <p>
                  Адміністратор перевіряє заявку {REVIEW_TERM}. Після схвалення
                  організація з’явиться в каталозі, а ви зможете публікувати
                  проєкти; чернетки можна готувати вже зараз.
                </p>
              </div>
            ) : !isLoading && status === 'rejected' ? (
              <div
                data-testid="dashboard-rejected"
                className="flex flex-col gap-2 rounded-[5px] border border-red-200 bg-red-50 p-3 text-sm text-black"
              >
                <p className="font-medium text-red-700">
                  Заявку організації відхилено
                </p>
                {myOrg?.rejection_reason && (
                  <p className="whitespace-pre-line">
                    <span className="font-medium">Причина:</span>{' '}
                    {myOrg.rejection_reason}
                  </p>
                )}
                <p>
                  {/* Подати заявку знову може лише власник (бекенд), а виправити дані —
                      учасник з правом edit_organization */}
                  {membership?.role === 'owner'
                    ? 'Виправте дані й подайте заявку знову'
                    : canEditOrganization(membership)
                      ? 'Виправте дані, а подати заявку знову зможе власник організації'
                      : 'Виправити дані й подати заявку знову може власник організації'}
                  : повторна перевірка триває {REVIEW_TERM}. Питання —{' '}
                  <a href={`mailto:${SUPPORT_EMAIL}`} className="underline">
                    {SUPPORT_EMAIL}
                  </a>
                  .
                </p>
                {canEditOrganization(membership) && (
                  <Link
                    to="/organization/edit"
                    className="w-fit rounded-[5px] bg-main px-3 py-1.5 text-sm text-black no-underline hover:bg-main-hover"
                  >
                    {membership?.role === 'owner'
                      ? 'Виправити й подати знову'
                      : 'Виправити дані'}
                  </Link>
                )}
              </div>
            ) : !isLoading && status === 'blocked' ? (
              <div
                data-testid="dashboard-blocked"
                className="rounded-[5px] border border-red-200 bg-red-50 p-3 text-sm text-black"
              >
                <p className="font-medium text-red-700">
                  Організацію заблоковано
                </p>
                {myOrg?.blocked_reason && (
                  <p className="whitespace-pre-line">
                    <span className="font-medium">Причина:</span>{' '}
                    {myOrg.blocked_reason}
                  </p>
                )}
                <p>
                  Створювати й змінювати проєкти не можна, а сама організація
                  прихована з каталогу. Питання —{' '}
                  <a href={`mailto:${SUPPORT_EMAIL}`} className="underline">
                    {SUPPORT_EMAIL}
                  </a>
                  .
                </p>
              </div>
            ) : null}
            {/* Пошук ліворуч, «Створити проєкт» праворуч — як у макеті */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <SearchField
                value={projectSearch}
                onChange={setProjectSearch}
                placeholder="Пошук проєкту"
              />
              {/* Форма створення (SCRUM-132): проєкт — від імені активної організації */}
              {canEditProjects && (
                <Link
                  to="/organization/projects/create"
                  data-testid="dashboard-create-project"
                  className="flex h-8 w-fit items-center gap-2 rounded-[5px] bg-main-light px-3 text-base text-black no-underline transition-colors hover:bg-main/30"
                >
                  <img src={circlePlusIcon} alt="" width={19} height={19} />
                  Створити проєкт
                </Link>
              )}
            </div>
            <div
              role="group"
              aria-label="Статус проєктів"
              className="flex flex-wrap gap-2"
            >
              {STATUS_FILTERS.map((item) => (
                <button
                  key={item.value ?? 'all'}
                  type="button"
                  aria-pressed={statusFilter === item.value}
                  onClick={() => setStatusFilter(item.value)}
                  className={`rounded-md border border-main px-3 py-1 text-xs font-medium transition ${
                    statusFilter === item.value
                      ? 'bg-main'
                      : 'bg-white hover:bg-main-light'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {/* Велика помилка — лише коли даних ще немає: невдале довантаження чи
                перечитування не ховає вже показаних проєктів */}
            {isProjectsError && !projectsPage ? (
              <RetryNotice
                message="Не вдалося завантажити проєкти."
                onRetry={() => void refetchProjects()}
                isRetrying={isProjectsFetching}
              />
            ) : isProjectsLoading || !orgId ? (
              <ul className="grid grid-cols-1 gap-6 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {[0, 1, 2].map((i) => (
                  <li key={i}>
                    <ProjectCardSkeleton />
                  </li>
                ))}
              </ul>
            ) : projects.length === 0 && searchQuery ? (
              <p className="py-6 text-center text-sm text-muted">
                Нічого не знайдено
              </p>
            ) : projects.length === 0 ? (
              <EmptyState title={emptyText.title} text={emptyText.text} />
            ) : (
              <>
                <ul className="grid grid-cols-1 gap-6 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                  {projects.map((project) => (
                    <li key={project.id}>
                      <ProjectCard
                        project={project}
                        showOrganization={false}
                        categoryNames={categoryNames}
                        cityName={
                          project.city_id !== null
                            ? cityNames.get(project.city_id)
                            : undefined
                        }
                        statusLabel={STATUS_BADGES[project.status]}
                        action={projectAction(project)}
                      />
                    </li>
                  ))}
                </ul>
                {isRefetchError && (
                  <RetryNotice
                    variant="inline"
                    message="Не вдалося оновити список проєктів."
                    onRetry={() => void refetchProjects()}
                    isRetrying={isProjectsFetching}
                  />
                )}
                {isFetchNextPageError && (
                  <RetryNotice
                    variant="inline"
                    message="Не вдалося завантажити наступні проєкти."
                    onRetry={() => void fetchNextPage()}
                    isRetrying={isFetchingNextPage}
                  />
                )}
                {hasNextPage && !isFetchNextPageError && (
                  <button
                    type="button"
                    onClick={() => void fetchNextPage()}
                    disabled={isFetchingNextPage}
                    className="mx-auto rounded-[5px] border border-main bg-white px-4 py-1.5 text-sm text-black transition hover:bg-main-light disabled:opacity-50"
                  >
                    {isFetchingNextPage ? 'Завантаження…' : 'Показати ще'}
                  </button>
                )}
              </>
            )}
          </div>
        </section>
      )}

      {cancelTarget && (
        <CancelProjectDialog
          isPending={cancelMutation.isPending}
          error={cancelError}
          onConfirm={cancelProject}
          onClose={() => setCancelTarget(null)}
        />
      )}
    </div>
  )
}

export default OrganizationDashboardPage

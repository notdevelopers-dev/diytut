import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import circlePlusIcon from '@/assets/icons/organization/circle-plus.svg'
import { useCities } from '@/features/cities/hooks'
import { MembersSection } from '@/features/organizations/components/dashboard/MembersSection'
import { RequestsSection } from '@/features/organizations/components/dashboard/RequestsSection'
import {
  EmptyState,
  SearchField,
  SectionTitle,
} from '@/features/organizations/components/dashboard/shared'
import {
  useIncomingJoinRequests,
  useMyOrganization,
} from '@/features/organizations/hooks'
import { useOrganizationProjects } from '@/features/organizations/my-projects/hooks'
import {
  ProjectCard,
  ProjectCardSkeleton,
} from '@/features/projects/components/ProjectCard'
import { useCategories } from '@/features/projects/hooks'
import {
  useActiveOrganization,
  useOrganizationFromUrl,
} from '@/features/users/profileMode'
import type { ProjectStatus } from '@/types/project'

export type DashboardTab = 'projects' | 'members' | 'requests'

const TABS: DashboardTab[] = ['projects', 'members', 'requests']

type StatusFilter = 'all' | ProjectStatus

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'Усі статуси' },
  { value: 'draft', label: 'Чернетки' },
  { value: 'published', label: 'Опубліковані' },
  { value: 'completed', label: 'Завершені' },
  { value: 'cancelled', label: 'Скасовані' },
]

/** Мітка статусу під карткою; для опублікованих не потрібна */
const STATUS_CHIPS: Partial<
  Record<ProjectStatus, { label: string; className: string }>
> = {
  draft: { label: 'Чернетка', className: 'bg-[#F7FBFF]' },
  completed: { label: 'Завершено', className: 'bg-info' },
  cancelled: { label: 'Скасовано', className: 'bg-[#E14848]/20' },
}

/**
 * Панель організації (SCRUM-131, /organization/dashboard). Розділи «Проєкти»,
 * «Учасники» й «Вхідні запити» перемикають кнопки в шапці (?tab=… в URL); кожен
 * розділ — за своїм макетом Figma. Редагування організації — з її профілю.
 */
export const OrganizationDashboardPage = () => {
  const [searchParams] = useSearchParams()
  const tabParam = searchParams.get('tab') as DashboardTab | null
  const tab: DashboardTab =
    tabParam && TABS.includes(tabParam) ? tabParam : 'projects'

  // Активна організація (SCRUM-158); посилання сповіщення може назвати іншу
  useOrganizationFromUrl()
  const { organization: membership } = useActiveOrganization()
  const orgId = membership?.id
  const {
    data: myOrg,
    isLoading,
    isError,
  } = useMyOrganization(Boolean(orgId), orgId)
  const status = myOrg?.status ?? membership?.status
  const canReview = membership?.role === 'owner' || membership?.role === 'admin'
  // Усі проєкти організації, зокрема чернетки, завершені й скасовані
  const {
    data: projectsPage,
    isLoading: isProjectsLoading,
    isError: isProjectsError,
  } = useOrganizationProjects(orgId, true)
  const {
    data: requests = [],
    isLoading: isRequestsLoading,
    isError: isRequestsError,
  } = useIncomingJoinRequests(orgId, canReview)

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
  const projects = useMemo(() => projectsPage?.items ?? [], [projectsPage])
  const [projectSearch, setProjectSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const visibleProjects = useMemo(() => {
    const q = projectSearch.trim().toLowerCase()
    return projects.filter(
      (p) =>
        (statusFilter === 'all' || p.status === statusFilter) &&
        (!q ||
          [p.title, p.description ?? '', ...(p.tags ?? [])].some((v) =>
            v.toLowerCase().includes(q),
          )),
    )
  }, [projects, projectSearch, statusFilter])

  return (
    <div className="flex flex-col">
      {tab === 'members' && (
        <MembersSection
          role={membership?.role}
          canReview={canReview}
          requestsCount={requests.length}
        />
      )}

      {tab === 'requests' && (
        <RequestsSection
          organizationId={orgId}
          requests={requests}
          canReview={canReview}
          isLoading={isRequestsLoading}
          isError={isRequestsError}
        />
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
              <p className="rounded-[5px] border border-info bg-[#FFF8E6] p-3 text-sm text-black">
                Організація на перевірці. Після схвалення адміністратором вона
                з’явиться в каталозі, а ви зможете публікувати проєкти.
              </p>
            ) : !isLoading && status === 'rejected' ? (
              <p className="rounded-[5px] border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                Організацію відхилено. Виправте дані в профілі організації, щоб
                подати її на перевірку знову.
              </p>
            ) : null}
            {/* Пошук і фільтр ліворуч, «Створити проєкт» праворуч — як у макеті */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <SearchField
                  value={projectSearch}
                  onChange={setProjectSearch}
                  placeholder="Пошук проєкту"
                />
                <select
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(e.target.value as StatusFilter)
                  }
                  aria-label="Статус проєкту"
                  className="h-8 rounded-[5px] border border-main bg-[#DCECFF] px-3 text-sm text-black focus:ring-2 focus:ring-main/40 focus:outline-none"
                >
                  {STATUS_FILTERS.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>
              {/* Форма створення (SCRUM-132): проєкт — від імені активної організації */}
              {canReview && status !== 'blocked' && (
                <Link
                  to="/organization/projects/create"
                  data-testid="dashboard-create-project"
                  className="flex h-8 w-fit items-center gap-2 rounded-[5px] bg-[#DCECFF] px-3 text-base text-black no-underline transition-colors hover:bg-main/30"
                >
                  <img src={circlePlusIcon} alt="" width={19} height={19} />
                  Створити проєкт
                </Link>
              )}
            </div>
            {isProjectsLoading ? (
              <ul className="grid grid-cols-1 gap-6 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {[0, 1, 2].map((i) => (
                  <li key={i}>
                    <ProjectCardSkeleton />
                  </li>
                ))}
              </ul>
            ) : isProjectsError ? (
              <p className="rounded-[5px] border border-red-200 bg-red-50 p-3 text-center text-sm text-red-700">
                Не вдалося завантажити проєкти організації.
              </p>
            ) : projects.length === 0 ? (
              <EmptyState
                title="Ще немає проєктів"
                text="Тут з’являться проєкти вашої організації: чернетки, опубліковані, завершені й скасовані."
              />
            ) : visibleProjects.length === 0 ? (
              <p className="py-6 text-center text-sm text-[#8B99AA]">
                Нічого не знайдено
              </p>
            ) : (
              <ul className="grid grid-cols-1 gap-6 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {visibleProjects.map((project) => {
                  const chip = STATUS_CHIPS[project.status]
                  const isEditable =
                    project.status === 'draft' || project.status === 'published'
                  return (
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
                        action={
                          canReview ? (
                            // Організатор не подає заявок на свій проєкт: розглядає їх і керує проєктом
                            <div className="flex flex-col gap-2">
                              {chip && (
                                <span
                                  data-testid="project-status-chip"
                                  className={`rounded-[5px] px-2 py-0.5 text-center text-xs text-black ${chip.className}`}
                                >
                                  {chip.label}
                                </span>
                              )}
                              <div className="flex gap-2">
                                {project.status === 'published' && (
                                  <Link
                                    to={`/organization/projects/${project.id}/join-requests`}
                                    className="flex h-7 flex-1 items-center justify-center rounded-[5px] bg-main text-sm text-black no-underline hover:brightness-95"
                                  >
                                    Заявки
                                  </Link>
                                )}
                                <Link
                                  to={`/organization/projects/${project.id}/edit`}
                                  data-testid="edit-project-link"
                                  className="flex h-7 flex-1 items-center justify-center rounded-[5px] bg-[#DCECFF] text-sm text-black no-underline hover:brightness-95"
                                >
                                  {isEditable ? 'Редагувати' : 'Переглянути'}
                                </Link>
                              </div>
                            </div>
                          ) : (
                            <span />
                          )
                        }
                      />
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </section>
      )}
    </div>
  )
}

export default OrganizationDashboardPage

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
  useOrganization,
} from '@/features/organizations/hooks'
import {
  ProjectCard,
  ProjectCardSkeleton,
} from '@/features/projects/components/ProjectCard'
import {
  canEditOrganization,
  REVIEW_TERM,
  SUPPORT_EMAIL,
} from '@/features/organizations/utils'
import { useCategories } from '@/features/projects/hooks'
import {
  useActiveOrganization,
  useOrganizationFromUrl,
} from '@/features/users/profileMode'

export type DashboardTab = 'projects' | 'members' | 'requests'

const TABS: DashboardTab[] = ['projects', 'members', 'requests']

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
  const isApproved = status === 'approved'
  // Опубліковані проєкти є лише в публічній картці схваленої організації
  const { data: detail, isLoading: isProjectsLoading } = useOrganization(
    isApproved && orgId ? orgId : 0,
  )
  const canReview = membership?.role === 'owner' || membership?.role === 'admin'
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
  const projects = useMemo(() => detail?.projects ?? [], [detail])
  const [projectSearch, setProjectSearch] = useState('')
  const visibleProjects = useMemo(() => {
    const q = projectSearch.trim().toLowerCase()
    return q
      ? projects.filter((p) =>
          [p.title, p.description ?? '', ...(p.tags ?? [])].some((v) =>
            v.toLowerCase().includes(q),
          ),
        )
      : projects
  }, [projects, projectSearch])

  return (
    <div className="flex flex-col">
      {tab === 'members' && (
        <MembersSection
          role={membership?.role}
          roleName={membership?.role_name}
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
            {!isApproved ? (
              <EmptyState
                title="Проєктів поки немає"
                text="Проєкти з’являться після схвалення організації адміністратором платформи."
              />
            ) : isProjectsLoading ? (
              <ul className="grid grid-cols-1 gap-6 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {[0, 1, 2].map((i) => (
                  <li key={i}>
                    <ProjectCardSkeleton />
                  </li>
                ))}
              </ul>
            ) : projects.length > 0 && visibleProjects.length === 0 ? (
              <p className="py-6 text-center text-sm text-[#8B99AA]">
                Нічого не знайдено
              </p>
            ) : projects.length === 0 ? (
              <EmptyState
                title="Ще немає опублікованих проєктів"
                text="Тут з’являться проєкти вашої організації. Чернетки, завершені й скасовані проєкти буде видно, щойно їх почне віддавати бекенд."
              />
            ) : (
              <ul className="grid grid-cols-1 gap-6 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {visibleProjects.map((project) => (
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
                          // Організатор не подає заявок на свій проєкт, а розглядає їх
                          <Link
                            to={`/organization/projects/${project.id}/join-requests`}
                            className="flex h-7 items-center justify-center rounded-[5px] bg-main text-sm text-black no-underline hover:brightness-95"
                          >
                            Заявки
                          </Link>
                        ) : (
                          <span />
                        )
                      }
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}
    </div>
  )
}

export default OrganizationDashboardPage

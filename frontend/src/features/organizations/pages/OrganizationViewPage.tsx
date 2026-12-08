import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { BadgeCheck, Mail, MapPin, Phone, Plus, Star } from 'lucide-react'
import { useToast } from '@/components/feedback'
import {
  actionButtonClass,
  Breadcrumbs,
  cardClass,
  cardTitleClass,
  chipClass,
  EmptyNote,
  PageHeader,
  pageContainerClass,
  StatTile,
} from '@/components/ui'
import { useAuth } from '@/features/auth/hooks'
import { useCities } from '@/features/cities/hooks'
import { JoinButton } from '@/features/organizations/components/JoinButton'
import type { JoinState } from '@/features/organizations/components/JoinButton'
import { JoinRequestModal } from '@/features/organizations/components/JoinRequestModal'
import { OrganizationReviews } from '@/features/organizations/components/OrganizationReviews'
import {
  useCreateJoinRequest,
  useMyJoinRequest,
  useMyOrganizations,
  useOrganization,
} from '@/features/organizations/hooks'
import { formatRating, reviewsLabel } from '@/features/organizations/reviews'
import {
  canManageProjects,
  organizationMonogram,
} from '@/features/organizations/utils'
import { ProjectCard } from '@/features/projects/components/ProjectCard'
import {
  useCategories,
  useMyProjectRequestStatuses,
} from '@/features/projects/hooks'
import { formatHoursValue } from '@/features/users/level'
import { setActiveOrganization } from '@/features/users/profileMode'
import { getErrorStatus } from '@/lib/errors'

/** Рядок контактів у бічній картці: іконка й значення */
const contactRowClass =
  'flex min-w-0 items-center gap-2.5 text-sm break-all text-black no-underline hover:text-main hover:underline'

/**
 * Публічна сторінка організації: шапка з назвою, перевіркою, оцінкою й вступом; опис і
 * бічна картка з контактами й цифрами; далі проєкти й відгуки на всю ширину.
 */
export const OrganizationViewPage = () => {
  const { id } = useParams()
  const organizationId = Number(id)
  const navigate = useNavigate()
  const { showToast } = useToast()
  const {
    isAuthenticated,
    isProfileComplete,
    isLoading: isAuthLoading,
  } = useAuth()

  const [isModalOpen, setIsModalOpen] = useState(false)

  const {
    data: organization,
    isLoading,
    error,
    refetch,
  } = useOrganization(organizationId)
  const { cities } = useCities()
  const { data: categoryItems = [] } = useCategories()

  // Заявки й членства має лише користувач із заповненою анкетою
  const canHaveRequests = isAuthenticated && isProfileComplete
  const { data: memberships, isLoading: isMembershipsLoading } =
    useMyOrganizations(canHaveRequests)
  const isMember = memberships?.some((m) => m.id === organizationId) ?? false
  // Учасникові стан заявки не потрібен: бекенд відповів би 404, бо заявки він міг і не
  // подавати (власник, що створив організацію)
  const { data: joinRequest, isLoading: isJoinRequestLoading } =
    useMyJoinRequest(
      organizationId,
      canHaveRequests &&
        Boolean(organization) &&
        memberships !== undefined &&
        !isMember,
    )
  const createJoinRequest = useCreateJoinRequest(organizationId)
  const projectJoinStatuses = useMyProjectRequestStatuses(
    organization?.projects.map((project) => project.id) ?? [],
  )

  const cityNames = useMemo(
    () => new Map(cities.map((city) => [city.id, city.name])),
    [cities],
  )
  const categoryNames = useMemo(
    () => new Map(categoryItems.map((item) => [item.key, item.name])),
    [categoryItems],
  )

  // Створювати проєкти може учасник з правом manage_projects саме в цій організації.
  // Перехід до форми робить її активною: форма створює проєкт від імені активної
  const canCreateProject = canManageProjects(
    memberships?.find((m) => m.id === organizationId),
  )

  const joinState: JoinState = (() => {
    // Кеш попереднього користувача не показуємо тому, хто вийшов
    if (!canHaveRequests) return 'default'
    if (isMember) return 'member'
    switch (joinRequest?.status) {
      case 'pending':
        return 'pending'
      case 'accepted':
        return 'member'
      case 'rejected':
        return 'rejected'
      default:
        return 'default'
    }
  })()

  const isJoinStateLoading =
    isAuthLoading ||
    (canHaveRequests && (isMembershipsLoading || isJoinRequestLoading))

  const handleJoinClick = () => {
    // Не увійшов — на сторінку входу; анкету не заповнив — спершу анкета
    if (!isAuthenticated) {
      void navigate('/login')
      return
    }
    if (!isProfileComplete) {
      void navigate('/register/complete')
      return
    }
    createJoinRequest.reset()
    setIsModalOpen(true)
  }

  const handleSubmit = (message: string) => {
    createJoinRequest.mutate(message, {
      onSuccess: () => {
        setIsModalOpen(false)
        showToast('Запит на приєднання надіслано')
      },
    })
  }

  if (isLoading) {
    return (
      <div aria-busy="true" className="animate-pulse pb-10">
        <PageHeader>
          <div className="flex items-center gap-4">
            <div className="size-16 rounded-full bg-white/70" />
            <div className="flex flex-col gap-2">
              <div className="h-8 w-64 rounded-full bg-white/70" />
              <div className="h-5 w-40 rounded-full bg-white/70" />
            </div>
          </div>
        </PageHeader>
        <div className={`${pageContainerClass} mt-5`}>
          <div className="h-40 rounded-xl bg-white" />
        </div>
      </div>
    )
  }

  if (error || !organization) {
    const notFound = getErrorStatus(error) === 404 || !organizationId
    return (
      <div className={`${pageContainerClass} py-8`}>
        <div
          data-testid={notFound ? 'not-found-state' : 'error-state'}
          className={cardClass}
        >
          <EmptyNote
            title={
              notFound
                ? 'Організацію не знайдено'
                : 'Не вдалося завантажити організацію'
            }
            text={
              notFound
                ? 'Можливо, її ще не перевірено або посилання застаріло.'
                : 'Перевірте з’єднання й спробуйте ще раз.'
            }
          >
            {notFound ? (
              <Link
                to="/organizations"
                className={`${actionButtonClass.primary} mt-2`}
              >
                До каталогу організацій
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => void refetch()}
                className={`${actionButtonClass.primary} mt-2`}
              >
                Спробувати знову
              </button>
            )}
          </EmptyNote>
        </div>
      </div>
    )
  }

  const cityName = cityNames.get(organization.city_id)
  const hasRating =
    organization.average_rating !== null && organization.reviews_count > 0

  return (
    <div data-testid="organization-view-page" className="pb-10">
      <PageHeader>
        <Breadcrumbs
          items={[{ label: 'Усі організації', to: '/organizations' }]}
        />
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <span
              aria-hidden="true"
              className="flex size-16 shrink-0 items-center justify-center rounded-full border border-info bg-white text-2xl font-bold text-black"
            >
              {organizationMonogram(organization.name)}
            </span>
            <div className="flex min-w-0 flex-col gap-2">
              <h1
                id="organization-name"
                className="text-2xl leading-tight font-bold break-words text-black sm:text-3xl"
              >
                {organization.name}
              </h1>
              <div className="flex flex-wrap items-center gap-2">
                {/* Сторінку бачать лише схвалені організації, тож статус завжди «перевірена» */}
                <span className={chipClass('success')}>
                  <BadgeCheck aria-hidden="true" className="size-3.5" />
                  Перевірена організація
                </span>
                {/* Без відгуків оцінки не показуємо: нуль виглядав би як погана оцінка */}
                {hasRating && (
                  <a
                    href="#organization-reviews"
                    data-testid="organization-rating"
                    className={`${chipClass('plain')} no-underline hover:border-main`}
                  >
                    <Star
                      aria-hidden="true"
                      className="size-3.5 fill-[#F8B26C] text-[#F8B26C]"
                    />
                    {formatRating(organization.average_rating ?? 0)} ·{' '}
                    {reviewsLabel(organization.reviews_count)}
                  </a>
                )}
                <span className={chipClass('plain')}>
                  <MapPin aria-hidden="true" className="size-3.5" />
                  {cityName ?? 'Місто не вказано'}
                </span>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {/* Створювати проєкти може учасник з правом manage_projects у цій організації */}
            {canCreateProject && (
              <Link
                to="/organization/projects/create"
                onClick={() => setActiveOrganization(organizationId)}
                data-testid="create-project-link"
                className={`${actionButtonClass.secondary} h-11`}
              >
                <Plus aria-hidden="true" className="size-4" />
                Створити проєкт
              </Link>
            )}
            <JoinButton
              state={joinState}
              isLoading={isJoinStateLoading}
              onClick={handleJoinClick}
            />
          </div>
        </div>
      </PageHeader>

      {/* Одна сітка: на телефоні — опис, цифри й контакти, проєкти, відгуки; з lg бічна
          колонка праворуч на висоту трьох рядів основної */}
      <div
        className={`${pageContainerClass} mt-5 grid items-start gap-x-5 gap-y-6 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]`}
      >
        <section
          aria-labelledby="organization-about"
          className={`${cardClass} lg:col-start-1`}
        >
          <h2 id="organization-about" className={cardTitleClass}>
            Про організацію
          </h2>
          <p
            className={`text-sm leading-relaxed break-words whitespace-pre-line ${
              organization.description ? 'text-black' : 'text-muted-strong'
            }`}
          >
            {organization.description ||
              'Організація ще не розповіла про себе.'}
          </p>
        </section>

        <aside className="flex flex-col gap-5 lg:sticky lg:top-4 lg:col-start-2 lg:row-span-3 lg:row-start-1">
          <section aria-labelledby="organization-numbers" className={cardClass}>
            <h2 id="organization-numbers" className={cardTitleClass}>
              У цифрах
            </h2>
            <dl className="grid grid-cols-2 gap-2">
              <StatTile
                label="Волонтерів"
                value={organization.volunteers_count}
              />
              <StatTile
                label="Відпрацьовано"
                value={formatHoursValue(organization.volunteer_hours)}
              />
              <StatTile
                label="Проєктів зараз"
                value={organization.projects.length}
              />
              <StatTile
                label="Оцінка"
                value={
                  hasRating
                    ? formatRating(organization.average_rating ?? 0)
                    : '—'
                }
                hint={
                  hasRating
                    ? reviewsLabel(organization.reviews_count)
                    : 'Відгуків ще немає'
                }
              />
            </dl>
          </section>

          <section
            aria-labelledby="organization-contacts"
            className={cardClass}
          >
            <h2 id="organization-contacts" className={cardTitleClass}>
              Контакти
            </h2>
            <div className="flex flex-col gap-3">
              <a
                href={`mailto:${organization.email}`}
                className={contactRowClass}
              >
                <Mail
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-strong"
                />
                {organization.email}
              </a>
              <a href={`tel:${organization.phone}`} className={contactRowClass}>
                <Phone
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-strong"
                />
                {organization.phone}
              </a>
            </div>
          </section>
        </aside>

        <section
          aria-labelledby="organization-projects"
          className="flex min-w-0 flex-col gap-3 lg:col-start-1"
        >
          <h2
            id="organization-projects"
            className="flex items-center gap-2 text-xl font-bold text-black"
          >
            Проєкти
            <span className="rounded-full bg-main-light px-2.5 py-0.5 text-sm font-medium">
              {organization.projects.length}
            </span>
          </h2>

          {organization.projects.length === 0 ? (
            <p
              data-testid="projects-empty"
              className="rounded-xl border border-dashed border-main-border px-4 py-3 text-sm text-muted-strong"
            >
              Організація ще не опублікувала проєктів.
            </p>
          ) : (
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {organization.projects.map((project) => (
                <li key={project.id}>
                  <ProjectCard
                    project={project}
                    showOrganization={false}
                    categoryNames={categoryNames}
                    joinStatus={projectJoinStatuses.statuses.get(project.id)}
                    isJoinStatusLoading={projectJoinStatuses.isLoading}
                    cityName={
                      project.city_id !== null
                        ? cityNames.get(project.city_id)
                        : undefined
                    }
                  />
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="min-w-0 lg:col-start-1">
          <OrganizationReviews organizationId={organization.id} />
        </div>
      </div>

      {isModalOpen && (
        <JoinRequestModal
          subtitle={organization.name}
          isSubmitting={createJoinRequest.isPending}
          error={createJoinRequest.error}
          onSubmit={handleSubmit}
          onClose={() => setIsModalOpen(false)}
        />
      )}
    </div>
  )
}

export default OrganizationViewPage

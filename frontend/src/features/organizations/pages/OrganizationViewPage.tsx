import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Check, Plus, Star } from 'lucide-react'
import { useToast } from '@/components/feedback'
import { OrganizationAvatar } from '@/components/ui/OrganizationAvatar'
import { useAuth } from '@/features/auth/hooks'
import { useCities } from '@/features/cities/hooks'
import { JoinButton } from '@/features/organizations/components/JoinButton'
import type { JoinState } from '@/features/organizations/components/JoinButton'
import { ExternalLink } from '@/features/organizations/components/ExternalLink'
import { InvitationBanner } from '@/features/organizations/components/InvitationBanner'
import { JoinRequestModal } from '@/features/organizations/components/JoinRequestModal'
import { OrganizationReviews } from '@/features/organizations/components/OrganizationReviews'
import {
  useCreateJoinRequest,
  useMyInvitation,
  useMyJoinRequest,
  useMyOrganizations,
  useOrganization,
} from '@/features/organizations/hooks'
import { formatRating, reviewsLabel } from '@/features/organizations/reviews'
import { canManageProjects } from '@/features/organizations/utils'
import { ProjectCard } from '@/features/projects/components/ProjectCard'
import {
  useCategories,
  useMyProjectRequestStatuses,
} from '@/features/projects/hooks'
import { setActiveOrganization } from '@/features/users/profileMode'
import { getErrorStatus } from '@/lib/errors'
import { hasOrgPermission } from '@/types/organization'

/** Сайт і соцмережі в смузі контактів: такі самі «пігулки», як пошта й телефон */
/** Контакт унизу сторінки: та сама пласка плашка, що й у контактах на сторінці проєкту */
const contactClass =
  'truncate rounded-[5px] border border-[#DCECFF] bg-[#F7FBFF] px-3 text-xs leading-[24px] font-medium text-[#5F6F82] no-underline hover:border-main hover:text-black'
const externalLinkClass = `${contactClass} sm:max-w-[275px]`

/** Публічна сторінка організації за макетом Figma («Public org page»). */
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
  const membership = memberships?.find((m) => m.id === organizationId)
  const isMember = Boolean(membership)
  // Учасникові статус заявки не потрібен: без заявки бекенд відповідає 404
  const { data: joinRequest, isLoading: isJoinRequestLoading } =
    useMyJoinRequest(
      organizationId,
      canHaveRequests &&
        Boolean(organization) &&
        memberships !== undefined &&
        !isMember,
    )
  // Запрошення від організації (сюди веде сповіщення про нього): замість кнопки вступу
  const { data: invitation } = useMyInvitation(
    organizationId,
    canHaveRequests &&
      Boolean(organization) &&
      memberships !== undefined &&
      !isMember,
  )
  const pendingInvitation = canHaveRequests && !isMember ? invitation : null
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
  const canCreateProject = canManageProjects(membership)
  // Хто розглядає заявки організації, на її проєкти заявок не подає (organizer_cannot_apply)
  const isOrganizer = hasOrgPermission(membership, 'review_requests')

  const joinState: JoinState = (() => {
    // Кеш попереднього користувача не показуємо тому, хто вийшов
    if (!canHaveRequests) return 'default'
    if (isMember) return 'member'
    // Прийнята заявка лишається accepted і після виходу чи видалення з організації: учасник
    // лише той, хто є в списку членств (вище), а колишній може подати заявку знову
    switch (joinRequest?.status) {
      case 'pending':
        return 'pending'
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
      <div
        aria-busy="true"
        className="mx-auto w-full max-w-5xl animate-pulse px-3 py-4 sm:px-4 sm:py-6"
      >
        <div className="mx-auto mb-5 h-12 w-full max-w-[405px] rounded-[11px] bg-[#DCECFF]" />
        <div className="h-16 rounded-[5px] bg-[#DCECFF]" />
      </div>
    )
  }

  if (error || !organization) {
    const notFound = getErrorStatus(error) === 404 || !organizationId
    return (
      <div className="mx-auto w-full max-w-5xl px-3 py-8 sm:px-4">
        <div
          data-testid={notFound ? 'not-found-state' : 'error-state'}
          className={`rounded-[5px] border p-8 text-center ${
            notFound ? 'border-main bg-[#DCECFF]' : 'border-red-300 bg-red-50'
          }`}
        >
          <p className="mb-1 text-base font-bold text-black">
            {notFound
              ? 'Організацію не знайдено'
              : 'Не вдалося завантажити організацію'}
          </p>
          <p className="mb-4 text-sm text-black/70">
            {notFound
              ? 'Можливо, її ще не перевірено або посилання застаріло.'
              : 'Перевірте з’єднання й спробуйте ще раз.'}
          </p>
          {notFound ? (
            <Link
              to="/organizations"
              className="inline-block rounded-[5px] bg-main px-4 py-2 text-sm text-black no-underline hover:bg-main-hover"
            >
              До каталогу організацій
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => void refetch()}
              className="cursor-pointer rounded-[5px] bg-main px-4 py-2 text-sm text-black hover:bg-main-hover"
            >
              Спробувати знову
            </button>
          )}
        </div>
      </div>
    )
  }

  const cityName = cityNames.get(organization.city_id)

  return (
    <div
      data-testid="organization-view-page"
      className="mx-auto w-full max-w-5xl px-3 py-4 sm:px-4 sm:py-6"
    >
      {/* Профіль: аватарка з назвою й перевіркою, місто, опис і кнопка вступу */}
      <section aria-labelledby="organization-name">
        {/* Аватарка зверху, по центру над колонкою з містом і кнопкою вступу (та сама ширина
            й відступ, що в ряду нижче); назва з перевіркою — по центру за висотою аватарки.
            Від md назва по центру сторінки: праворуч порожня колонка такої самої ширини, як
            під аватаркою, тож довга назва переноситься, а не наїжджає на аватарку. На вужчих
            екранах для такої симетрії місця замало, і назва по центру простору праворуч */}
        <div className="mb-4 flex items-center gap-4 sm:grid sm:grid-cols-[192px_minmax(0,1fr)] sm:gap-8 md:grid-cols-[192px_minmax(0,1fr)_192px]">
          <div className="flex shrink-0 justify-center">
            <OrganizationAvatar avatar={organization.avatar} size={72} />
          </div>
          <div className="flex min-w-0 flex-1 flex-col items-center gap-1 text-center">
            <h1
              id="organization-name"
              className="max-w-full rounded-[11px] border border-[#DCECFF] px-4 py-1.5 font-head text-2xl font-normal break-words text-black"
            >
              {organization.name}
            </h1>
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {/* Сторінку бачать лише схвалені організації, тож статус завжди «перевірена» */}
              <p className="inline-flex items-center gap-1 rounded-[5px] bg-[#B5F291] px-2 py-0.5 text-[11px] text-black">
                <Check aria-hidden="true" className="size-3" />
                Перевірена організація
              </p>
              {/* Без відгуків оцінки не показуємо: нуль виглядав би як погана оцінка */}
              {organization.average_rating !== null &&
                organization.reviews_count > 0 && (
                  <a
                    href="#organization-reviews"
                    data-testid="organization-rating"
                    className="inline-flex items-center gap-1 rounded-[5px] border border-[#DCECFF] bg-white px-2 py-0.5 text-[11px] text-black no-underline hover:border-main"
                  >
                    <Star
                      aria-hidden="true"
                      width={11}
                      height={11}
                      className="fill-[#F8B26C] text-[#F8B26C]"
                    />
                    {formatRating(organization.average_rating)} ·{' '}
                    {reviewsLabel(organization.reviews_count)}
                  </a>
                )}
            </div>
          </div>
        </div>

        {pendingInvitation && (
          <InvitationBanner invitation={pendingInvitation} />
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-8">
          <div className="flex flex-col gap-3 sm:w-[192px] sm:shrink-0">
            <p className="rounded-[5px] border border-[#DCECFF] px-2 text-center text-[11px] text-black">
              {cityName ?? 'Місто не вказано'}
            </p>
            <div className={pendingInvitation ? 'hidden' : 'hidden sm:block'}>
              <JoinButton
                state={joinState}
                isLoading={isJoinStateLoading}
                onClick={handleJoinClick}
              />
            </div>
          </div>

          <p
            className={`min-h-[57px] flex-1 rounded-[5px] border border-[#DCECFF] px-2.5 py-1 text-xs break-words whitespace-pre-line ${
              organization.description ? 'text-black' : 'text-black/50'
            }`}
          >
            {organization.description || 'Опис відсутній'}
          </p>

          {/* На мобільному кнопка під описом, праворуч — як у макеті */}
          <div className={pendingInvitation ? 'hidden' : 'self-end sm:hidden'}>
            <JoinButton
              state={joinState}
              isLoading={isJoinStateLoading}
              onClick={handleJoinClick}
            />
          </div>
        </div>
      </section>

      {/* Проєкти організації */}
      <section
        aria-labelledby="organization-projects"
        className="mt-4 border-t-2 border-[#DCECFF] pt-1"
      >
        <h2
          id="organization-projects"
          className="mb-6 text-2xl font-normal text-black sm:text-center"
        >
          Проєкти
        </h2>

        {/* Кнопка «Створити проєкт» за макетом Figma: світла плашка з «+» у кружечку */}
        {canCreateProject && (
          <div className="mb-4 flex sm:justify-end">
            <Link
              to="/organization/projects/create"
              onClick={() => setActiveOrganization(organizationId)}
              data-testid="create-project-link"
              className="inline-flex items-center gap-2 rounded-[5px] bg-[#DCECFF] px-4 py-1.5 text-lg font-normal text-black no-underline transition hover:bg-main/30"
            >
              <span
                aria-hidden="true"
                className="flex h-5 w-5 items-center justify-center rounded-full bg-main text-white"
              >
                <Plus className="h-4 w-4" strokeWidth={3} />
              </span>
              Створити проєкт
            </Link>
          </div>
        )}

        {organization.projects.length === 0 ? (
          <p
            data-testid="projects-empty"
            className="rounded-[5px] border border-main bg-[#DCECFF] p-6 text-center text-sm text-black/70"
          >
            Організація ще не опублікувала проєктів.
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {organization.projects.map((project) => (
              <li key={project.id}>
                <ProjectCard
                  project={project}
                  showOrganization={false}
                  categoryNames={categoryNames}
                  joinStatus={projectJoinStatuses.statuses.get(project.id)}
                  isJoinStatusLoading={projectJoinStatuses.isLoading}
                  isOrganizer={isOrganizer}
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

      <OrganizationReviews organizationId={organization.id} />

      {/* Контакти внизу сторінки, як на сторінці проєкту: підпис і пласкі плашки; за
          поштою й телефоном — сайт і соцмережі */}
      <section
        aria-label="Контакти"
        className="mt-8 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3"
      >
        <h2 className="text-sm font-medium text-black sm:mr-2">Контакти</h2>
        <a href={`mailto:${organization.email}`} className={contactClass}>
          {organization.email}
        </a>
        <a href={`tel:${organization.phone}`} className={contactClass}>
          {organization.phone}
        </a>
        {organization.website && (
          <ExternalLink
            url={organization.website}
            label="Сайт"
            className={externalLinkClass}
          />
        )}
        {organization.social_links.map((link) => (
          <ExternalLink
            key={link}
            url={link}
            label="Соцмережа"
            className={externalLinkClass}
          />
        ))}
      </section>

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

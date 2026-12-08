import { type ReactNode, useMemo } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  CalendarDays,
  Clock3,
  Hourglass,
  Info,
  Lock,
  ShieldCheck,
  type LucideIcon,
  Mail,
  MapPin,
  Phone,
  Users,
} from 'lucide-react'
import {
  actionButtonClass,
  Breadcrumbs,
  Chip,
  type ChipTone,
  cardClass,
  cardTitleClass,
  chipClass,
  pageColumnsClass,
  pageContainerClass,
  PageHeader,
  pageHeaderMutedClass,
} from '@/components/ui'
import { useAuth } from '@/features/auth/hooks'
import { useCities } from '@/features/cities/hooks'
import {
  useMyOrganizations,
  useOrganization,
} from '@/features/organizations/hooks'
import { ProjectCover } from '@/features/projects/components/ProjectCover'
import { ProjectJoinAction } from '@/features/projects/components/ProjectJoinAction'
import { ProjectReviews } from '@/features/projects/components/ProjectReviews'
import {
  useCategories,
  useMyProjectRequestStatuses,
  useProject,
} from '@/features/projects/hooks'
import {
  EXPERIENCE_LABELS,
  formatEventDays,
  formatEventTime,
  formatWorkHours,
  projectsCatalogUrl,
} from '@/features/projects/utils'
import { getErrorStatus } from '@/lib/errors'
import { hasOrgPermission } from '@/types/organization'
import type { ProjectStatus } from '@/types/project'

/** Позначка біля назви проєкту, на який заявки вже не приймаються */
const STATUS_CHIPS: Partial<
  Record<ProjectStatus, { label: string; tone: ChipTone }>
> = {
  draft: { label: 'Чернетка', tone: 'plain' },
  completed: { label: 'Завершено', tone: 'success' },
  cancelled: { label: 'Скасовано', tone: 'muted' },
  hidden: { label: 'Приховано', tone: 'danger' },
}

/**
 * Пояснення під шапкою — лише там, де однієї позначки мало: хто бачить чернетку
 * й чому проєкт приховано (сюди веде сповіщення project_hidden)
 */
const STATUS_NOTES: Partial<Record<ProjectStatus, string>> = {
  draft:
    'Чернетку бачать лише учасники організації. Волонтери побачать проєкт після публікації.',
  hidden: 'Проєкт приховав адміністратор платформи: волонтери його не бачать.',
}

/**
 * Сторінка проєкту /projects/:id (SCRUM-147): кремова шапка з назвою, організацією й
 * сферами, опис і відгуки в картках, а збоку — час і місце, участь і контакти.
 */
export const ProjectViewPage = () => {
  const { id } = useParams()
  const projectId = Number(id)
  const {
    isAuthenticated,
    isProfileComplete,
    isLoading: isAuthLoading,
  } = useAuth()
  const canHaveRequests = isAuthenticated && isProfileComplete

  const {
    data: project,
    isLoading,
    error,
    refetch,
  } = useProject(Number.isInteger(projectId) ? projectId : 0)
  const { data: organization } = useOrganization(project?.organization_id ?? 0)
  const { cities } = useCities()
  const { data: categoryItems = [] } = useCategories()
  const { data: memberships, isLoading: isMembershipsLoading } =
    useMyOrganizations(canHaveRequests)
  const joinStatuses = useMyProjectRequestStatuses(project ? [project.id] : [])

  const categoryNames = useMemo(
    () => new Map(categoryItems.map((item) => [item.key, item.name])),
    [categoryItems],
  )

  if (isLoading) {
    return (
      <div aria-busy="true" className="flex animate-pulse flex-col">
        <PageHeader>
          <div className="h-4 w-40 rounded-full bg-black/10" />
          <div className="h-9 w-2/3 max-w-md rounded-lg bg-black/10" />
          <div className="h-4 w-56 rounded-full bg-black/10" />
        </PageHeader>
        <div className={`${pageContainerClass} ${pageColumnsClass} py-5`}>
          <div className="h-48 rounded-xl bg-main-light" />
          <div className="h-80 rounded-xl bg-main-light" />
        </div>
      </div>
    )
  }

  if (error || !project) {
    // Чернетку чужої організації бекенд віддає як 404, як і неіснуючий проєкт
    const notFound = getErrorStatus(error) === 404 || !(projectId > 0)
    return (
      <div className={`${pageContainerClass} py-8`}>
        <div
          data-testid={notFound ? 'not-found-state' : 'error-state'}
          className={`mx-auto flex max-w-xl flex-col items-center gap-2 rounded-xl border p-8 text-center ${
            notFound ? 'border-main-light bg-white' : 'border-red-300 bg-red-50'
          }`}
        >
          <p className="text-lg font-bold text-black">
            {notFound ? 'Проєкт не знайдено' : 'Не вдалося завантажити проєкт'}
          </p>
          <p className="mb-2 text-sm text-muted-strong">
            {notFound
              ? 'Можливо, його ще не опубліковано або посилання застаріло.'
              : 'Перевірте з’єднання й спробуйте ще раз.'}
          </p>
          {notFound ? (
            <Link to="/projects" className={actionButtonClass.primary}>
              До каталогу проєктів
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => void refetch()}
              className={actionButtonClass.primary}
            >
              Спробувати знову
            </button>
          )}
        </div>
      </div>
    )
  }

  const membership = canHaveRequests
    ? memberships?.find((m) => m.id === project.organization_id)
    : undefined
  const joinStatus = joinStatuses.statuses.get(project.id) ?? null
  // Точні час і місце (R-22) бекенд віддає лише учасникам організації й прийнятим
  // волонтерам; решті — null і details_hidden
  const showDetails = !project.details_hidden
  // Хто розглядає заявки, той не подає їх сам (бекенд: organizer_cannot_apply)
  const isOrganizer = hasOrgPermission(membership, 'review_requests')
  // Участь і години: з правом нараховувати години або залишати відгуки про волонтерів
  const canOpenAttendances =
    hasOrgPermission(membership, 'credit_hours') ||
    hasOrgPermission(membership, 'leave_reviews')
  const statusChip = STATUS_CHIPS[project.status]
  const statusNote = STATUS_NOTES[project.status]
  // Заявки приймає лише опублікований проєкт
  const isOpen = project.status === 'published'
  const isJoinLoading =
    isAuthLoading ||
    (canHaveRequests && (isMembershipsLoading || joinStatuses.isLoading))

  const days = formatEventDays(project.starts_on, project.ends_on)
  const time = formatEventTime(project.starts_at, project.ends_at)
  const workHours = formatWorkHours(project.volunteer_hours)
  const cityName = cities.find((city) => city.id === project.city_id)?.name
  const place = project.is_online
    ? 'Онлайн'
    : [cityName, project.address].filter(Boolean).join(', ')
  const organizationName = organization?.name

  const isBlocked = membership?.status === 'blocked'
  // Посилання кабінету для організатора замість кнопки участі
  const organizerLinks = isBlocked
    ? []
    : [
        project.status === 'draft' &&
          hasOrgPermission(membership, 'manage_projects') && {
            to: `/organization/projects/${project.id}/edit`,
            label: 'Редагувати чернетку',
          },
        project.status !== 'draft' &&
          isOrganizer && {
            to: `/organization/projects/${project.id}/join-requests`,
            label: 'Вхідні запити',
          },
        // Після події організатор підтверджує участь і години (SCRUM-162)
        project.status === 'completed' &&
          canOpenAttendances && {
            to: `/organization/projects/${project.id}/attendances`,
            label: 'Участь і години',
          },
      ].filter((link) => link !== false)

  const joinAction = (() => {
    // Організатори не подають заявок на свій проєкт (бекенд відповідає 409)
    if (isOrganizer) {
      return (
        <div className="flex flex-col gap-2">
          <p
            data-testid="project-organizer"
            className="flex items-center gap-2 text-sm text-black"
          >
            <ShieldCheck
              aria-hidden="true"
              className="size-4 shrink-0 text-success-strong"
            />
            Ви організатор цього проєкту
          </p>
          {organizerLinks.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className={`${actionButtonClass.secondary} justify-center`}
            >
              {link.label}
            </Link>
          ))}
        </div>
      )
    }
    if (!isOpen) return null
    return (
      <ProjectJoinAction
        projectId={project.id}
        projectTitle={project.title}
        status={joinStatus}
        isLoading={isJoinLoading}
        variant="page"
      />
    )
  })()

  const headerMeta = [days, project.is_online ? 'Онлайн' : cityName].filter(
    Boolean,
  )
  const capacity = project.capacity
  const freeSeats =
    capacity === null ? null : Math.max(capacity - project.accepted_count, 0)
  // Місця потрібні, поки проєкт набирає учасників
  const showSeats = project.status === 'published' && capacity !== null
  // Прихований час і адреса: поки йде набір, їх відкриває схвалена заявка
  const hiddenValue = isOpen ? 'Після підтвердження' : 'Лише для учасників'

  return (
    <div data-testid="project-view-page" className="flex flex-col">
      <PageHeader>
        <Breadcrumbs items={[{ label: 'Усі проєкти', to: '/projects' }]} />
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h1
                id="project-title"
                className="font-head text-3xl break-words text-black sm:text-4xl"
              >
                {project.title}
              </h1>
              {statusChip && (
                <Chip tone={statusChip.tone} testId="project-status">
                  {statusChip.label}
                </Chip>
              )}
            </div>
            <p className={`text-sm ${pageHeaderMutedClass}`}>
              <Link
                to={`/organizations/${project.organization_id}`}
                title="Сторінка організації"
                className="font-medium text-black underline-offset-2 hover:underline"
              >
                {organizationName ?? 'Організація'}
              </Link>
              {headerMeta.map((item) => (
                <span key={item}> · {item}</span>
              ))}
            </p>
            <ul aria-label="Сфери й вимоги" className="flex flex-wrap gap-2">
              {project.categories.map((category) => (
                <li key={category}>
                  <Link
                    to={projectsCatalogUrl({ category })}
                    title="Показати проєкти цієї сфери"
                    className={`${chipClass('info')} no-underline transition-colors hover:bg-main-light-hover`}
                  >
                    {categoryNames.get(category) ?? category}
                  </Link>
                </li>
              ))}
              <li className={chipClass('plain')}>
                Рівень: {EXPERIENCE_LABELS[project.experience_level]}
              </li>
              {project.is_adult_only && (
                <li className={`${chipClass('danger')} font-medium`}>18+</li>
              )}
            </ul>
          </div>
          {project.cover_url && (
            <ProjectCover
              url={project.cover_url}
              className="aspect-video w-full shrink-0 rounded-xl border border-info lg:w-[360px]"
              iconSize={56}
            />
          )}
        </div>
      </PageHeader>

      <div className={`${pageContainerClass} flex flex-col gap-5 py-5`}>
        {statusNote && (
          <p
            data-testid="project-status-note"
            className="flex items-start gap-3 rounded-xl border border-main/40 bg-main-light px-4 py-3 text-sm text-black"
          >
            <Info
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-black"
            />
            <span className="min-w-0">
              {statusNote}
              {project.status === 'hidden' && project.hidden_reason && (
                <span
                  data-testid="project-hidden-reason"
                  className="mt-1 block break-words whitespace-pre-line"
                >
                  Причина: {project.hidden_reason}
                </span>
              )}
            </span>
          </p>
        )}

        <div className={pageColumnsClass}>
          {/* Час і місце: замок для всіх, крім учасників (R-22), участь і контакти.
              У розмітці першою, щоб на телефоні кнопка участі була одразу під шапкою */}
          <aside
            aria-labelledby="project-details-title"
            data-testid="project-details"
            data-state={showDetails ? 'visible' : 'hidden'}
            className={`${cardClass} lg:sticky lg:top-4 lg:col-start-2 lg:row-start-1`}
          >
            <h2 id="project-details-title" className={cardTitleClass}>
              Час і місце
            </h2>
            <dl className="flex flex-col gap-3">
              {days && (
                <DetailRow icon={CalendarDays} label="Дата">
                  {days}
                </DetailRow>
              )}
              <DetailRow icon={Clock3} label="Час">
                {showDetails ? (
                  (time ?? '—')
                ) : (
                  <span className="text-muted-strong">{hiddenValue}</span>
                )}
              </DetailRow>
              <DetailRow icon={MapPin} label="Місце">
                {showDetails
                  ? place || '—'
                  : project.is_online
                    ? 'Онлайн'
                    : (cityName ?? (
                        <span className="text-muted-strong">{hiddenValue}</span>
                      ))}
              </DetailRow>
              {workHours && (
                <DetailRow icon={Hourglass} label="Тривалість роботи">
                  {workHours}
                </DetailRow>
              )}
              {showSeats && (
                <DetailRow icon={Users} label="Вільні місця">
                  {freeSeats === 0
                    ? 'Усі місця зайнято'
                    : `${freeSeats} з ${capacity}`}
                </DetailRow>
              )}
            </dl>
            {!showDetails && isOpen && (
              <p className="flex items-start gap-2 rounded-lg bg-main-faint px-3 py-2 text-sm text-black">
                <Lock
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-muted-strong"
                />
                Точний час і адресу побачите після підтвердження заявки
              </p>
            )}
            {joinAction && (
              <div className="border-t border-main-light pt-4">
                {joinAction}
              </div>
            )}
            {/* Контакти організації: до неї звертаються з питаннями про подію */}
            {organization && (
              <div className="flex flex-col gap-2 border-t border-main-light pt-4 text-sm">
                <h3 className="text-sm font-bold text-black">
                  Контакти організатора
                </h3>
                <a
                  href={`mailto:${organization.email}`}
                  className="flex min-w-0 items-center gap-2 text-black no-underline hover:underline"
                >
                  <Mail
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted-strong"
                  />
                  <span className="truncate">{organization.email}</span>
                </a>
                <a
                  href={`tel:${organization.phone}`}
                  className="flex items-center gap-2 text-black no-underline hover:underline"
                >
                  <Phone
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted-strong"
                  />
                  {organization.phone}
                </a>
              </div>
            )}
          </aside>

          <div className="flex min-w-0 flex-col gap-5 lg:col-start-1 lg:row-start-1">
            <section
              aria-labelledby="project-about-title"
              className={cardClass}
            >
              <h2 id="project-about-title" className={cardTitleClass}>
                Про проєкт
              </h2>
              <p className="max-w-[75ch] text-base leading-relaxed break-words whitespace-pre-line text-black">
                {project.description || (
                  <span className="text-muted-strong">Опису ще немає</span>
                )}
              </p>
              {project.tags.length > 0 && (
                <ul className="flex flex-wrap gap-2" aria-label="Хештеги">
                  {project.tags.map((tag) => (
                    <li key={tag}>
                      <Link
                        to={projectsCatalogUrl({ tag })}
                        title="Показати проєкти з цим хештегом"
                        className={`${chipClass('muted')} no-underline transition-colors hover:bg-main-faint hover:text-black`}
                      >
                        #{tag}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Відгуки волонтерів і середня оцінка (SCRUM-151): їх залишають лише після
                завершення, тож до того порожньої картки не показуємо */}
            {project.status === 'completed' && (
              <ProjectReviews
                projectId={project.id}
                projectTitle={project.title}
                isParticipant={joinStatus?.status === 'accepted'}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

/** Рядок бічної картки: значок, підпис і значення */
const DetailRow = ({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon
  label: string
  children: ReactNode
}) => (
  <div className="flex items-start gap-3">
    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-main-light">
      <Icon aria-hidden="true" className="size-[18px] text-black" />
    </span>
    <div className="min-w-0">
      <dt className="text-xs text-muted-strong">{label}</dt>
      <dd className="text-sm font-medium break-words text-black">{children}</dd>
    </div>
  </div>
)

export default ProjectViewPage

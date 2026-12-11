import { useMemo } from 'react'
import { Link, useParams } from 'react-router-dom'
import calendarIcon from '@/assets/icons/project/calendar.svg'
import lockIcon from '@/assets/icons/project/lock.svg'
import lockOpenIcon from '@/assets/icons/project/lock-open.svg'
import placeIcon from '@/assets/icons/project/place.svg'
import timeIcon from '@/assets/icons/project/time.svg'
import { useAuth } from '@/features/auth/hooks'
import { useCities } from '@/features/cities/hooks'
import {
  useMyOrganizations,
  useOrganization,
} from '@/features/organizations/hooks'
import { canManageProjects } from '@/features/organizations/utils'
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
import { KYIV_TIME_ZONE } from '@/lib/kyiv-time'
import { hasOrgPermission } from '@/types/organization'
import type { ProjectStatus } from '@/types/project'

/** Позначка для проєкту, на який заявки вже не приймаються */
const STATUS_NOTES: Partial<Record<ProjectStatus, string>> = {
  draft: 'Чернетка: проєкт бачать лише учасники організації',
  completed: 'Проєкт завершено',
  cancelled: 'Проєкт скасовано',
  // Прихований проєкт бачать лише учасники організації; сюди веде сповіщення project_hidden
  hidden: 'Проєкт приховано адміністратором: волонтери його не бачать',
}

const boxClass = 'rounded-[5px] border border-[#DCECFF]'

/** Дата скасування за київським часом: «5 грудня 2026 р.» */
const cancelledDateFormat = new Intl.DateTimeFormat('uk-UA', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: KYIV_TIME_ZONE,
})

const formatCancelledDate = (iso: string | null) => {
  if (!iso) return null
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : cancelledDateFormat.format(date)
}

/** Сторінка проєкту /projects/:id за макетом Figma «Project public page» (SCRUM-147). */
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
      <div
        aria-busy="true"
        className="mx-auto w-full max-w-5xl animate-pulse px-3 py-4 sm:px-4 sm:py-6"
      >
        <div className="grid gap-4 md:grid-cols-[213px_1fr_223px]">
          <div className="h-[216px] rounded-[5px] bg-[#DCECFF]" />
          <div className="aspect-[2/1] rounded-[5px] bg-[#DCECFF] md:aspect-auto md:h-[216px]" />
          <div className="h-[216px] rounded-[5px] bg-[#DCECFF]" />
        </div>
      </div>
    )
  }

  if (error || !project) {
    // Чернетку чужої організації бекенд віддає як 404, як і неіснуючий проєкт
    const notFound = getErrorStatus(error) === 404 || !(projectId > 0)
    return (
      <div className="mx-auto w-full max-w-5xl px-3 py-8 sm:px-4">
        <div
          data-testid={notFound ? 'not-found-state' : 'error-state'}
          className={`rounded-[5px] border p-8 text-center ${
            notFound ? 'border-main bg-[#DCECFF]' : 'border-red-300 bg-red-50'
          }`}
        >
          <p className="mb-1 text-base font-bold text-black">
            {notFound ? 'Проєкт не знайдено' : 'Не вдалося завантажити проєкт'}
          </p>
          <p className="mb-4 text-sm text-black/70">
            {notFound
              ? 'Можливо, його ще не опубліковано або посилання застаріло.'
              : 'Перевірте з’єднання й спробуйте ще раз.'}
          </p>
          {notFound ? (
            <Link
              to="/projects"
              className="inline-block rounded-[5px] bg-main px-4 py-2 text-sm text-black no-underline hover:bg-main-hover"
            >
              До каталогу проєктів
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

  const membership = canHaveRequests
    ? memberships?.find((m) => m.id === project.organization_id)
    : undefined
  const joinStatus = joinStatuses.statuses.get(project.id) ?? null
  // Точні час і місце (R-22) бекенд віддає лише учасникам організації й прийнятим
  // волонтерам; решті — null і details_hidden
  const showDetails = !project.details_hidden
  // Хто розглядає заявки, той не подає їх сам (бекенд: organizer_cannot_apply)
  const isOrganizer = hasOrgPermission(membership, 'review_requests')
  // Чернетку змінює той, хто веде проєкти (manage_projects), а не той, хто розглядає заявки
  const canEditDraft = canManageProjects(membership)
  // Участь і години: з правом нараховувати години або залишати відгуки про волонтерів
  const canOpenAttendances =
    hasOrgPermission(membership, 'credit_hours') ||
    hasOrgPermission(membership, 'leave_reviews')
  const statusNote = STATUS_NOTES[project.status]
  const cancelledDate =
    project.status === 'cancelled'
      ? formatCancelledDate(project.cancelled_at)
      : null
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

  const joinAction = (() => {
    if (statusNote) return null
    // Організатори не подають заявок на свій проєкт (бекенд відповідає 409)
    if (isOrganizer) {
      return (
        <p className="mx-auto flex h-8 w-full max-w-[185px] items-center justify-center rounded-[11px] bg-[#B5F291] text-sm text-black">
          Ви організатор
        </p>
      )
    }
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

  return (
    <div
      data-testid="project-view-page"
      className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-3 py-4 sm:px-4 sm:py-6"
    >
      {/* Назва над усією сторінкою, на всю ширину */}
      <h1
        id="project-title"
        className="text-2xl font-semibold break-words text-black sm:text-[28px] sm:leading-9"
      >
        {project.title}
      </h1>
      {statusNote && (
        <p
          data-testid="project-status-note"
          className="rounded-[5px] border border-main bg-[#DCECFF] px-3 py-2 text-center text-sm text-black"
        >
          {statusNote}
          {cancelledDate && ` ${cancelledDate}`}
          {project.status === 'cancelled' && project.cancel_reason && (
            <span
              data-testid="project-cancel-reason"
              className="mt-1 block break-words whitespace-pre-line"
            >
              Причина: {project.cancel_reason}
            </span>
          )}
          {project.status === 'hidden' && project.hidden_reason && (
            <span
              data-testid="project-hidden-reason"
              className="mt-1 block break-words whitespace-pre-line"
            >
              Причина: {project.hidden_reason}
            </span>
          )}
          {/* Організатор переходить зі сторінки чернетки до її редагування (SCRUM-160) */}
          {project.status === 'draft' && canEditDraft && (
            <>
              {' · '}
              <Link
                to={`/organization/projects/${project.id}/edit`}
                className="font-medium text-main no-underline hover:underline"
              >
                Редагувати
              </Link>
            </>
          )}
          {/* Після події організатор підтверджує участь і години (SCRUM-162) */}
          {project.status === 'completed' &&
            canOpenAttendances &&
            membership?.status !== 'blocked' && (
              <>
                {' · '}
                <Link
                  to={`/organization/projects/${project.id}/attendances`}
                  className="font-medium text-main no-underline hover:underline"
                >
                  Участь і години
                </Link>
              </>
            )}
        </p>
      )}

      <section
        aria-labelledby="project-title"
        className="grid gap-4 md:grid-cols-[213px_minmax(0,1fr)_223px] md:grid-rows-[auto_1fr] md:items-start"
      >
        {/* Ліва колонка: організація, дата, умови участі й сфери. На десктопі займає
            обидва ряди сітки, тож її висота не розтягує ряд обкладинки й блоку часу та
            місця: другий ряд (1fr) забирає решту */}
        <div className="flex min-w-0 flex-col gap-2 md:row-span-2">
          <Link
            to={`/organizations/${project.organization_id}`}
            title="Сторінка організації"
            className={`${boxClass} truncate px-2 py-0.5 text-center text-base text-black no-underline hover:bg-white hover:underline`}
          >
            {organizationName ?? 'Організація'}
          </Link>
          {days && (
            <p
              className={`${boxClass} flex items-center gap-2 px-2 py-0.5 text-[15px] text-black`}
            >
              <img src={calendarIcon} alt="" width={24} height={24} />
              <span className="min-w-0 flex-1 text-center">{days}</span>
            </p>
          )}
          {/* Тривалість, рівень і вікове обмеження одним блоком: назва ліворуч, значення
              праворуч, як у картці проєкту */}
          <dl
            aria-label="Умови участі"
            className={`${boxClass} divide-y divide-[#DCECFF] bg-[#F7FBFF] px-2.5 text-xs text-black`}
          >
            {workHours && (
              <div className="flex items-center justify-between gap-2 py-1.5">
                <dt className="text-[#5F6F82]">Тривалість</dt>
                <dd className="font-medium">{workHours}</dd>
              </div>
            )}
            <div className="flex items-center justify-between gap-2 py-1.5">
              <dt className="text-[#5F6F82]">Рівень</dt>
              <dd className="font-medium">
                {EXPERIENCE_LABELS[project.experience_level]}
              </dd>
            </div>
            {project.is_adult_only && (
              <div className="flex items-center justify-between gap-2 py-1.5">
                <dt className="text-[#5F6F82]">Вік</dt>
                <dd className="rounded-[5px] border border-[#E14848] px-2 font-medium leading-[18px]">
                  18+
                </dd>
              </div>
            )}
          </dl>
          {/* Сфери — під умовами, у лівій колонці */}
          {project.categories.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label="Сфери">
              {project.categories.map((category) => (
                <li key={category}>
                  <Link
                    to={projectsCatalogUrl({ category })}
                    title="Показати проєкти цієї сфери"
                    className={`${boxClass} block bg-white px-3 py-0.5 text-xs font-medium text-black no-underline hover:border-main`}
                  >
                    {categoryNames.get(category) ?? category}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Обкладинка рівно 2:1 на всю ширину колонки, як на картці й у рамці під час
            завантаження, тож фото видно повністю. Вона задає висоту першого ряду, а блок
            часу й місця праворуч тягнеться до неї */}
        <ProjectCover
          url={project.cover_url}
          projectId={project.id}
          className="aspect-[2/1] w-full"
        />

        {/* Час і місце: замок для всіх, крім учасників (R-22), і кнопка участі */}
        <aside
          aria-label="Час і місце"
          data-testid="project-details"
          data-state={showDetails ? 'visible' : 'hidden'}
          className="flex flex-col items-center gap-3 rounded-[5px] border border-main bg-[#DCECFF] px-[18px] py-3 md:self-stretch"
        >
          <img
            src={showDetails ? lockOpenIcon : lockIcon}
            alt=""
            width={showDetails ? 62 : 59}
            height={showDetails ? 62 : 59}
          />
          {showDetails ? (
            <div className="flex w-full flex-col gap-2 text-sm text-black">
              {time && (
                <p className="flex items-center gap-3 rounded-[5px] bg-[#F7FBFF] px-1.5 py-1">
                  <img src={timeIcon} alt="" width={19} height={19} />
                  {time}
                </p>
              )}
              {place && (
                <p className="flex items-start gap-2 rounded-[5px] bg-[#F7FBFF] px-1.5 py-1 break-words">
                  <img
                    src={placeIcon}
                    alt=""
                    width={16}
                    height={16}
                    className="mt-0.5 shrink-0"
                  />
                  <span className="min-w-0">{place}</span>
                </p>
              )}
            </div>
          ) : (
            <p className="text-center text-[15px] text-black">
              Точний час та місце після підтвердження
              {!project.is_online && cityName && (
                <span className="mt-1 block text-xs text-[#5F6F82]">
                  {cityName}
                </span>
              )}
              {project.is_online && (
                <span className="mt-1 block text-xs text-[#5F6F82]">
                  Онлайн
                </span>
              )}
            </p>
          )}
          {joinAction && <div className="w-full">{joinAction}</div>}
        </aside>
      </section>

      <hr className="-mx-3 border-0 border-t-2 border-[#DCECFF] sm:-mx-4" />

      <section
        aria-label="Опис"
        className="flex flex-col gap-1 md:max-w-[673px]"
      >
        <div
          className={`${boxClass} min-h-[57px] px-2.5 py-1 text-[11px] break-words whitespace-pre-line text-black`}
        >
          {project.description || (
            <span className="text-[#8B99AA]">Опису ще немає</span>
          )}
        </div>
        {project.tags.length > 0 && (
          <ul className="flex flex-wrap gap-x-4 gap-y-1" aria-label="Хештеги">
            {project.tags.map((tag) => (
              <li key={tag}>
                <Link
                  to={projectsCatalogUrl({ tag })}
                  title="Показати проєкти з цим хештегом"
                  className="text-xs text-[#8B99AA] no-underline hover:text-black hover:underline"
                >
                  #{tag}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Відгуки волонтерів і середня оцінка (SCRUM-151) */}
      <ProjectReviews
        projectId={project.id}
        projectTitle={project.title}
        isParticipant={
          project.status === 'completed' && joinStatus?.status === 'accepted'
        }
      />

      {/* Контакти організації внизу сторінки */}
      {organization && (
        <section
          aria-label="Контакти"
          className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3"
        >
          <h2 className="text-sm font-medium text-black sm:mr-2">
            Контакти організації
          </h2>
          <a
            href={`mailto:${organization.email}`}
            className="truncate rounded-[5px] border border-[#DCECFF] bg-[#F7FBFF] px-3 text-xs leading-[24px] font-medium text-[#5F6F82] no-underline hover:border-main hover:text-black"
          >
            {organization.email}
          </a>
          <a
            href={`tel:${organization.phone}`}
            className="truncate rounded-[5px] border border-[#DCECFF] bg-[#F7FBFF] px-3 text-xs leading-[24px] font-medium text-[#5F6F82] no-underline hover:border-main hover:text-black"
          >
            {organization.phone}
          </a>
        </section>
      )}
    </div>
  )
}

export default ProjectViewPage

import { Link } from 'react-router-dom'
import { CalendarDays, Clock, MapPin } from 'lucide-react'
import { chipClass } from '@/components/ui'
import { ProjectCover } from '@/features/projects/components/ProjectCover'
import { ProjectJoinAction } from '@/features/projects/components/ProjectJoinAction'
import {
  EXPERIENCE_LABELS,
  projectsCatalogUrl,
} from '@/features/projects/utils'
import type { ReactNode } from 'react'
import type {
  Project,
  ProjectCategory,
  ProjectJoinRequestStatus,
} from '@/types/project'

/**
 * "2026-12-01" → "01.12.2026". Дата вже за київським часом (starts_on), тож без
 * перетворення в пояс браузера, яке могло б зсунути її на день.
 */
const formatDay = (day: string | null) => {
  const match = day?.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return match ? `${match[3]}.${match[2]}.${match[1]}` : null
}

/** "4.50" → "4,5 год" */
const formatHours = (hours: string | null) => {
  const value = hours === null ? NaN : Number(hours)
  if (!Number.isFinite(value) || value <= 0) return null
  return `${value.toLocaleString('uk-UA', { maximumFractionDigits: 2 })} год`
}

/** Хештег під карткою: тихий текст, що веде до фільтра */
const tagClass =
  'cursor-pointer rounded text-xs text-muted-strong no-underline hover:text-black hover:underline focus-visible:outline-2 focus-visible:outline-main'

/** Сфера проєкту — синя «пігулка», що вмикає фільтр */
const categoryClass = `${chipClass('info')} cursor-pointer no-underline transition-colors hover:bg-main-light-hover focus-visible:outline-2 focus-visible:outline-main`

interface ProjectCardProps {
  project: Project
  organizationName?: string
  cityName?: string
  /** На сторінці самої організації її назву в картці не показуємо (як у макеті) */
  showOrganization?: boolean
  /** Назви сфер з GET /api/categories; без них сфери не показуються */
  categoryNames?: Map<ProjectCategory, string>
  /**
   * Клік по хештегу чи сфері. У каталозі фільтр застосовується на місці; без
   * обробника (сторінка організації) бейдж веде в каталог із цим фільтром.
   */
  onTagClick?: (tag: string) => void
  onCategoryClick?: (category: ProjectCategory) => void
  /** Остання заявка користувача на проєкт (useMyProjectRequestStatuses на сторінці) */
  joinStatus?: ProjectJoinRequestStatus | null
  isJoinStatusLoading?: boolean
  /**
   * Своя дія замість «Приєднатися»: у кабінеті організації організатор не подає
   * заявок на свій проєкт, а переходить до них («Заявки», SCRUM-164)
   */
  action?: ReactNode
  /** Позначка на обкладинці, напр. «Чернетка» в кабінеті організації */
  statusLabel?: string
}

/**
 * Картка проєкту в каталозі, пошуку й на сторінці організації: обкладинка, організація,
 * назва, коли й де, короткий опис, сфери й рівень, хештеги та дія внизу.
 */
export const ProjectCard = ({
  project,
  organizationName,
  cityName,
  showOrganization = true,
  categoryNames,
  onTagClick,
  onCategoryClick,
  joinStatus,
  isJoinStatusLoading,
  action,
  statusLabel,
}: ProjectCardProps) => {
  // Точний час бачать лише учасники (R-22), а день події — усі
  const date = formatDay(project.starts_on)
  const hours = formatHours(project.volunteer_hours)
  const location = project.is_online ? 'Онлайн' : cityName
  const projectUrl = `/projects/${project.id}`

  return (
    <article
      data-testid="project-card"
      className="flex h-full flex-col overflow-hidden rounded-xl border border-main-light bg-white transition-shadow hover:shadow-[0_4px_16px_rgba(15,40,80,0.08)]"
    >
      <div className="relative">
        {/* Обкладинка теж веде на проєкт, але для клавіатури досить посилання в назві */}
        <Link to={projectUrl} tabIndex={-1} aria-hidden="true">
          <ProjectCover
            url={project.cover_url}
            className="aspect-[130/63] border-b border-main-light"
            iconSize={28}
            isLazy
          />
        </Link>
        {statusLabel && (
          <span
            data-testid="project-status-badge"
            className={`${chipClass('plain')} absolute top-2 left-2 font-medium shadow-sm`}
          >
            {statusLabel}
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex flex-col gap-1">
          {showOrganization && (
            <Link
              to={`/organizations/${project.organization_id}`}
              title="Сторінка організації"
              className="self-start truncate text-xs text-muted-strong no-underline hover:text-black hover:underline"
            >
              {organizationName ?? 'Організація'}
            </Link>
          )}
          <h2 className="text-base leading-snug font-bold break-words text-black">
            <Link
              to={projectUrl}
              className="text-black no-underline hover:text-main hover:underline"
            >
              {project.title}
            </Link>
          </h2>
        </div>

        {(date || location || hours) && (
          <ul
            className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-strong"
            aria-label="Коли й де"
          >
            {date && (
              <li className="inline-flex items-center gap-1">
                <CalendarDays aria-hidden="true" className="size-3.5" />
                {date}
              </li>
            )}
            {location && (
              <li className="inline-flex items-center gap-1">
                <MapPin aria-hidden="true" className="size-3.5" />
                {location}
              </li>
            )}
            {hours && (
              <li className="inline-flex items-center gap-1">
                <Clock aria-hidden="true" className="size-3.5" />
                {hours}
              </li>
            )}
          </ul>
        )}

        {/* Повний опис — на сторінці проєкту; тут два рядки, щоб картки були рівні */}
        {project.description && (
          <p className="line-clamp-2 text-sm break-words text-muted-strong">
            {project.description}
          </p>
        )}

        <ul className="flex flex-wrap gap-1.5" aria-label="Сфери й вимоги">
          {categoryNames &&
            project.categories.map((category) => (
              <li key={category}>
                <FilterBadge
                  className={categoryClass}
                  label={categoryNames.get(category) ?? category}
                  title="Показати проєкти цієї сфери"
                  to={projectsCatalogUrl({ category })}
                  onClick={onCategoryClick && (() => onCategoryClick(category))}
                />
              </li>
            ))}
          <li className={chipClass('plain')}>
            {EXPERIENCE_LABELS[project.experience_level]}
          </li>
          {project.is_adult_only && (
            <li className={`${chipClass('danger')} font-medium`}>18+</li>
          )}
        </ul>

        {project.tags.length > 0 && (
          <ul className="flex flex-wrap gap-x-2 gap-y-0.5" aria-label="Теги">
            {project.tags.map((tag) => (
              <li key={tag}>
                <FilterBadge
                  className={tagClass}
                  label={`#${tag}`}
                  title="Показати проєкти з цим хештегом"
                  to={projectsCatalogUrl({ tag })}
                  onClick={onTagClick && (() => onTagClick(tag))}
                />
              </li>
            ))}
          </ul>
        )}

        <div className="mt-auto pt-1">
          {action ?? (
            <ProjectJoinAction
              projectId={project.id}
              projectTitle={project.title}
              status={joinStatus}
              isLoading={isJoinStatusLoading}
            />
          )}
        </div>
      </div>
    </article>
  )
}

/** Заглушка картки, поки список завантажується. */
export const ProjectCardSkeleton = () => (
  <div
    aria-hidden="true"
    className="flex h-full animate-pulse flex-col overflow-hidden rounded-xl border border-main-light bg-white"
  >
    <div className="aspect-[130/63] bg-main-light" />
    <div className="flex flex-1 flex-col gap-3 p-4">
      <div className="h-3 w-24 rounded-full bg-main-light" />
      <div className="h-5 w-4/5 rounded-full bg-main-light" />
      <div className="h-3 w-2/3 rounded-full bg-main-light" />
      <div className="flex gap-1.5">
        <div className="h-6 w-16 rounded-full bg-main-light" />
        <div className="h-6 w-20 rounded-full bg-main-light" />
      </div>
      <div className="mt-auto h-9 rounded-full bg-main-light" />
    </div>
  </div>
)

interface FilterBadgeProps {
  className: string
  label: string
  title: string
  to: string
  onClick?: () => void
}

/** Бейдж-фільтр: кнопка в каталозі, посилання на каталог деінде. */
const FilterBadge = ({
  className,
  label,
  title,
  to,
  onClick,
}: FilterBadgeProps) =>
  onClick ? (
    <button type="button" onClick={onClick} title={title} className={className}>
      {label}
    </button>
  ) : (
    <Link to={to} title={title} className={className}>
      {label}
    </Link>
  )

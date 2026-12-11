import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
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

const badgeClass = 'rounded-[5px] px-1.5 py-0.5 text-[10px] leading-tight'

const clickableBadge =
  'block cursor-pointer no-underline transition-colors hover:brightness-95 focus-visible:outline-2 focus-visible:outline-blue-500'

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
   * Користувач розглядає заявки організації проєкту: заявок на нього не подає (бекенд:
   * organizer_cannot_apply), тож замість «Приєднатись» — позначка «Ви організатор»
   */
  isOrganizer?: boolean
  /**
   * Своя дія замість «Приєднатися»: у кабінеті організації організатор не подає
   * заявок на свій проєкт, а переходить до них («Заявки», SCRUM-164)
   */
  action?: ReactNode
  /** Позначка на обкладинці, напр. «Чернетка» в кабінеті організації */
  statusLabel?: string
}

/** Картка проєкту за макетом Figma («Projects section») із бейджами з задачі. */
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
  isOrganizer = false,
  action,
  statusLabel,
}: ProjectCardProps) => {
  const [isDescriptionOpen, setIsDescriptionOpen] = useState(false)
  const descriptionId = useId()

  // Точний час бачать лише учасники (R-22), а день події — усі
  const date = formatDay(project.starts_on)
  const hours = formatHours(project.volunteer_hours)
  const location = project.is_online ? 'Онлайн' : cityName

  return (
    <article
      data-testid="project-card"
      className="flex h-full flex-col gap-2 rounded-[5px] border border-main bg-[#DCECFF] p-2"
    >
      <div className="relative">
        <ProjectCover
          url={project.cover_url}
          projectId={project.id}
          className="aspect-[2/1]"
          isLazy
        />
        {/* Біла обвідка: персикова позначка не зливається з персиковою обкладинкою */}
        {statusLabel && (
          <span
            data-testid="project-status-badge"
            className="absolute top-1.5 left-1.5 rounded-[5px] bg-peach px-1.5 py-0.5 text-[11px] font-medium text-black shadow-sm ring-1 ring-white"
          >
            {statusLabel}
          </span>
        )}
      </div>

      {showOrganization && (
        <Link
          to={`/organizations/${project.organization_id}`}
          title="Сторінка організації"
          className="block truncate rounded-[5px] bg-[#F7FBFF] px-2 py-0.5 text-center text-[11px] text-black no-underline transition-colors hover:bg-white hover:underline"
        >
          {organizationName ?? 'Організація'}
        </Link>
      )}

      <h2 className="rounded-[5px] bg-[#F7FBFF] px-2 py-0.5 text-center text-sm font-normal break-words text-black">
        <Link
          to={`/projects/${project.id}`}
          className="text-black no-underline hover:underline"
        >
          {project.title}
        </Link>
      </h2>

      {categoryNames && project.categories.length > 0 && (
        <ul className="flex flex-wrap gap-1" aria-label="Сфери">
          {project.categories.map((category) => (
            <li key={category}>
              <FilterBadge
                className={`${badgeClass} bg-main text-black`}
                label={categoryNames.get(category) ?? category}
                title="Показати проєкти цієї сфери"
                to={projectsCatalogUrl({ category })}
                onClick={onCategoryClick && (() => onCategoryClick(category))}
              />
            </li>
          ))}
        </ul>
      )}

      <ul className="flex flex-wrap gap-1" aria-label="Деталі проєкту">
        {project.is_adult_only && (
          <li className={`${badgeClass} bg-peach font-medium text-black`}>
            18+
          </li>
        )}
        <li className={`${badgeClass} bg-info text-black`}>
          {EXPERIENCE_LABELS[project.experience_level]}
        </li>
        {location && (
          <li className={`${badgeClass} bg-[#F7FBFF] text-black`}>
            {location}
          </li>
        )}
        {date && (
          <li className={`${badgeClass} bg-[#F7FBFF] text-black`}>{date}</li>
        )}
        {hours && (
          <li className={`${badgeClass} bg-[#F7FBFF] text-black`}>{hours}</li>
        )}
      </ul>

      {project.tags.length > 0 && (
        <ul className="flex flex-wrap gap-1" aria-label="Теги">
          {project.tags.map((tag) => (
            <li key={tag}>
              <FilterBadge
                className={`${badgeClass} border border-main bg-[#F7FBFF] text-black`}
                label={`#${tag}`}
                title="Показати проєкти з цим хештегом"
                to={projectsCatalogUrl({ tag })}
                onClick={onTagClick && (() => onTagClick(tag))}
              />
            </li>
          ))}
        </ul>
      )}

      {/* «Опис» за макетом: невелике посилання праворуч, що розгортає опис */}
      <div className="mt-auto flex flex-col gap-1">
        <button
          type="button"
          onClick={() => setIsDescriptionOpen((open) => !open)}
          aria-expanded={isDescriptionOpen}
          aria-controls={descriptionId}
          className="ml-auto cursor-pointer border-b border-[#8B99AA] text-[10px] text-[#8B99AA] hover:text-black"
        >
          {isDescriptionOpen ? 'Сховати опис' : 'Опис'}
        </button>
        <p
          id={descriptionId}
          hidden={!isDescriptionOpen}
          // Висота обмежена, щоб відкритий опис не розтягував увесь ряд сітки
          className="max-h-32 overflow-y-auto rounded-[5px] bg-[#F7FBFF] px-2 py-1 text-[11px] break-words whitespace-pre-line text-black"
        >
          {project.description}
        </p>
      </div>

      {action ??
        (isOrganizer ? (
          <p
            data-testid="project-card-organizer"
            className="mx-auto rounded-[5px] bg-[#B5F291] px-4 py-1 text-xs text-black"
          >
            Ви організатор
          </p>
        ) : (
          <ProjectJoinAction
            projectId={project.id}
            projectTitle={project.title}
            status={joinStatus}
            isLoading={isJoinStatusLoading}
          />
        ))}
    </article>
  )
}

/** Заглушка картки, поки список завантажується. */
export const ProjectCardSkeleton = () => (
  <div
    aria-hidden="true"
    className="flex h-full animate-pulse flex-col gap-2 rounded-[5px] border border-main bg-[#DCECFF] p-2"
  >
    <div className="aspect-[2/1] rounded-[5px] bg-[#C2D4EA]" />
    <div className="h-[18px] rounded-[5px] bg-[#F7FBFF]" />
    <div className="h-[22px] rounded-[5px] bg-[#F7FBFF]" />
    <div className="flex gap-1">
      <div className="h-4 w-14 rounded-[5px] bg-[#F7FBFF]" />
      <div className="h-4 w-16 rounded-[5px] bg-[#F7FBFF]" />
    </div>
    <div className="mx-auto mt-auto h-6 w-28 rounded-[5px] bg-[#B5F291]/60" />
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
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`${className} ${clickableBadge}`}
    >
      {label}
    </button>
  ) : (
    <Link to={to} title={title} className={`${className} ${clickableBadge}`}>
      {label}
    </Link>
  )

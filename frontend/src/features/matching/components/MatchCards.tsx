import { Link } from 'react-router-dom'
import type { ReactNode } from 'react'
import { UserAvatar } from '@/components/ui/UserAvatar'
import { RatingStars } from '@/features/organizations/components/OrganizationReviews'
import { formatRating, reviewsLabel } from '@/features/organizations/reviews'
import { ProjectCover } from '@/features/projects/components/ProjectCover'
import {
  EXPERIENCE_LABELS,
  formatEventDays,
  formatEventTime,
  formatWorkHours,
} from '@/features/projects/utils'
import { formatHoursValue } from '@/features/users/level'
import type { VolunteerCard } from '@/features/volunteers/types'
import type { ProjectCategory } from '@/types/project'
import type { ApplicantProject, MatchProject } from '../types'
import { freePlacesText, volunteerName } from '../utils'

const badgeClass = 'rounded-[5px] px-2 py-0.5 text-xs leading-tight'

/** Рамка картки колоди: однакова для проєктів і волонтерів */
const CardFrame = ({
  children,
  testId,
}: {
  children: ReactNode
  testId: string
}) => (
  <article
    data-testid={testId}
    className="flex w-full flex-col gap-3 rounded-[10px] border-2 border-main bg-[#DCECFF] p-3 shadow-[0_6px_18px_rgba(121,183,255,0.35)]"
  >
    {children}
  </article>
)

/**
 * Проєкт у стрічці волонтера й у запрошеннях: обкладинка, організація, дні події, місто,
 * вимоги й вільні місця. Точний час — лише якщо бекенд його показав (R-22).
 */
export const MatchProjectCard = ({
  project,
  cityName,
  categoryNames,
}: {
  project: MatchProject
  cityName?: string
  categoryNames?: Map<ProjectCategory, string>
}) => {
  const days = formatEventDays(project.starts_on, project.ends_on)
  const time = project.details_hidden
    ? null
    : formatEventTime(project.starts_at, project.ends_at)
  const hours = formatWorkHours(project.volunteer_hours)
  const places = freePlacesText(project.capacity, project.accepted_count)
  const location = project.is_online ? 'Онлайн' : cityName

  return (
    <CardFrame testId="match-project-card">
      <ProjectCover
        url={project.cover_url}
        className="aspect-[2/1]"
        iconSize={32}
      />
      <div className="flex flex-col gap-1">
        <Link
          to={`/organizations/${project.organization.id}`}
          draggable={false}
          className="w-fit max-w-full truncate text-xs text-[#2f6fb8] no-underline hover:underline"
        >
          {project.organization.name}
        </Link>
        <h2 className="text-lg leading-snug font-medium break-words text-black">
          <Link
            to={`/projects/${project.id}`}
            draggable={false}
            className="text-black no-underline hover:underline"
          >
            {project.title}
          </Link>
        </h2>
      </div>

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
        {days && (
          <li className={`${badgeClass} bg-[#F7FBFF] text-black`}>
            {days}
            {time ? `, ${time}` : ''}
          </li>
        )}
        {hours && (
          <li className={`${badgeClass} bg-[#F7FBFF] text-black`}>{hours}</li>
        )}
        {places && (
          <li className={`${badgeClass} bg-[#E9F9DD] text-[#3E7A1C]`}>
            {places}
          </li>
        )}
      </ul>

      {categoryNames && project.categories.length > 0 && (
        <p className="text-xs text-[#5F6F82]">
          {project.categories
            .map((category) => categoryNames.get(category) ?? category)
            .join(' · ')}
        </p>
      )}

      {project.description && (
        <p className="line-clamp-6 rounded-[5px] bg-[#F7FBFF] px-3 py-2 text-sm break-words whitespace-pre-line text-black">
          {project.description}
        </p>
      )}

      {project.tags.length > 0 && (
        <p className="text-xs break-words text-[#2f6fb8]">
          {project.tags.map((tag) => `#${tag}`).join(' ')}
        </p>
      )}
    </CardFrame>
  )
}

/**
 * Волонтер у колоді організації: рівень, години й оцінка організацій, без контактів.
 * cardPath — повна картка з відгуками; children — заявка, з якою він прийшов.
 */
export const VolunteerMatchCard = ({
  volunteer,
  cardPath,
  children,
}: {
  volunteer: VolunteerCard
  cardPath: string
  children?: ReactNode
}) => (
  <CardFrame testId="match-volunteer-card">
    <div className="flex items-center gap-4">
      <UserAvatar userId={volunteer.id} size={88} className="size-[88px]" />
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="text-xl leading-snug font-medium break-words text-black">
          {volunteerName(volunteer)}
        </h2>
        {volunteer.nickname && (
          <p className="text-sm text-[#5F6F82]">@{volunteer.nickname}</p>
        )}
        <p className="text-sm text-black">
          {volunteer.city?.name ?? 'Місто не вказано'}
        </p>
      </div>
    </div>

    <dl className="grid grid-cols-3 gap-2 text-center">
      <div className="flex flex-col gap-0.5 rounded-[5px] bg-[#F7FBFF] px-2 py-1.5">
        <dt className="text-[11px] text-[#5F6F82]">Рівень</dt>
        <dd className="text-sm text-black">
          {EXPERIENCE_LABELS[volunteer.experience_level]}
        </dd>
      </div>
      <div className="flex flex-col gap-0.5 rounded-[5px] bg-[#F7FBFF] px-2 py-1.5">
        <dt className="text-[11px] text-[#5F6F82]">Години</dt>
        <dd className="text-sm text-black">
          {formatHoursValue(volunteer.confirmed_hours)}
        </dd>
      </div>
      <div className="flex flex-col gap-0.5 rounded-[5px] bg-[#F7FBFF] px-2 py-1.5">
        <dt className="text-[11px] text-[#5F6F82]">Оцінка</dt>
        <dd className="flex flex-col items-center text-sm text-black">
          {volunteer.average_rating !== null && volunteer.reviews_count > 0 ? (
            <>
              <span className="flex items-center gap-1">
                <RatingStars rating={volunteer.average_rating} size={11} />
                {formatRating(volunteer.average_rating)}
              </span>
              <span className="text-[11px] text-[#5F6F82]">
                {reviewsLabel(volunteer.reviews_count)}
              </span>
            </>
          ) : (
            <span className="text-[#5F6F82]">немає</span>
          )}
        </dd>
      </div>
    </dl>

    {children}

    <Link
      to={cardPath}
      draggable={false}
      className="w-fit text-sm text-[#2f6fb8] no-underline hover:underline"
    >
      Повна картка й відгуки →
    </Link>
  </CardFrame>
)

/** Проєкт, на який подано заявку, і супровідний лист (колода заявок організації) */
export const ApplicationDetails = ({
  project,
  message,
  cityName,
}: {
  project: ApplicantProject | null
  message: string | null
  cityName?: string
}) => {
  const days = project
    ? formatEventDays(project.starts_on, project.ends_on)
    : null
  const places = project
    ? freePlacesText(project.capacity, project.accepted_count)
    : null
  return (
    <div className="flex flex-col gap-2 rounded-[5px] bg-[#F7FBFF] px-3 py-2 text-sm text-black">
      {project ? (
        <>
          <p>
            <span className="text-[#5F6F82]">Заявка на проєкт: </span>
            <Link
              to={`/projects/${project.id}`}
              draggable={false}
              className="font-medium text-black no-underline hover:underline"
            >
              {project.title}
            </Link>
          </p>
          <p className="text-xs text-[#5F6F82]">
            {[days, project.is_online ? 'Онлайн' : cityName, places]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </>
      ) : (
        <p className="font-medium">Заявка на вступ до організації</p>
      )}
      {message ? (
        <p className="line-clamp-5 border-t border-[#DCECFF] pt-2 break-words whitespace-pre-line">
          {message}
        </p>
      ) : (
        <p className="text-xs text-[#8B99AA]">Без супровідного листа</p>
      )}
    </div>
  )
}

/** Заглушка колоди, поки картки завантажуються */
export const DeckSkeleton = () => (
  <div
    aria-hidden="true"
    className="mx-auto flex w-full max-w-[420px] animate-pulse flex-col gap-3 rounded-[10px] border-2 border-main bg-[#DCECFF] p-3"
  >
    <div className="aspect-[2/1] rounded-[5px] bg-[#C2D4EA]" />
    <div className="h-5 w-2/3 rounded-[5px] bg-[#F7FBFF]" />
    <div className="flex gap-1">
      <div className="h-5 w-14 rounded-[5px] bg-[#F7FBFF]" />
      <div className="h-5 w-20 rounded-[5px] bg-[#F7FBFF]" />
    </div>
    <div className="h-24 rounded-[5px] bg-[#F7FBFF]" />
  </div>
)

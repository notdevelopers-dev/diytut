import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check } from 'lucide-react'
import { RetryNotice } from '@/components/feedback'
import {
  cardClass,
  cardListClass,
  cardTitleClass,
  Chip,
  chipClass,
} from '@/components/ui'
import {
  useMyOrganizations,
  useOrganizationDrafts,
} from '@/features/organizations/hooks'
import { formatDraftSavedAt } from '@/features/organizations/organizationForm'
import {
  getOrgRoleLabel,
  getOrgStatusLabel,
} from '@/features/organizations/utils'
import { ProjectReviewForm } from '@/features/projects/components/ProjectReviewForm'
import type { MyProject } from '../api'
import { useMyCompletedProjects } from '../hooks'
import { formatHoursValue } from '../level'

/** "2026-12-01" → "01.12.2026" (день уже за київським часом) */
const formatDay = (day: string | null) => {
  const match = day?.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return match ? `${match[3]}.${match[2]}.${match[1]}` : null
}

const formatDays = (startsOn: string | null, endsOn: string | null) => {
  const start = formatDay(startsOn)
  const end = formatDay(endsOn)
  return start && end && end !== start ? `${start} – ${end}` : start
}

const moreButtonClass =
  'mx-auto h-9 cursor-pointer rounded-full border border-main bg-white px-5 text-sm text-black transition-colors hover:bg-main-faint disabled:cursor-wait disabled:opacity-60'

const ListSkeleton = () => (
  <div className="flex animate-pulse flex-col gap-2" aria-busy="true">
    <div className="h-12 rounded-lg bg-main-light" />
    <div className="h-12 rounded-lg bg-main-light" />
  </div>
)

/**
 * «Мої організації» в профілі (SCRUM-155): назва, роль і посилання на сторінку.
 * Публічна сторінка є лише в схваленої організації, тож решта — без посилання, зі статусом.
 * Над ними — чернетки заявок на створення: до них повертаються звідси. Без організацій і
 * чернеток — лише короткий рядок замість порожньої картки.
 */
export const MyOrganizationsBlock = () => {
  const { data, isLoading, isFetching, refetch } = useMyOrganizations(true)
  const draftsQuery = useOrganizationDrafts()
  const drafts = draftsQuery.data?.items ?? []

  if (data && data.length === 0 && draftsQuery.data?.total === 0) {
    return (
      <p
        data-testid="my-organizations-empty"
        className="rounded-xl border border-dashed border-main-border px-4 py-3 text-sm text-muted-strong"
      >
        Ви ще не входите до жодної організації.{' '}
        <Link
          to="/organizations"
          className="text-black underline underline-offset-2"
        >
          Знайти організацію
        </Link>
      </p>
    )
  }

  return (
    <section aria-labelledby="my-organizations-title" className={cardClass}>
      <h2 id="my-organizations-title" className={cardTitleClass}>
        Мої організації
      </h2>
      {drafts.length > 0 && (
        <ul aria-label="Чернетки заявок" className={`-my-2 ${cardListClass}`}>
          {drafts.map((draft) => (
            <li
              key={draft.id}
              data-testid="my-organization-draft"
              className="flex items-center gap-3 py-2.5"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <Link
                  to={`/organization/create?draft=${draft.id}`}
                  className="font-medium break-words text-black no-underline hover:text-main hover:underline"
                >
                  {draft.name}
                </Link>
                <span className="text-xs text-muted-strong">
                  Збережено {formatDraftSavedAt(draft.updated_at)}
                </span>
              </div>
              <Chip tone="muted">Чернетка</Chip>
            </li>
          ))}
        </ul>
      )}
      {draftsQuery.isError && !draftsQuery.data && (
        <RetryNotice
          variant="inline"
          message="Не вдалося завантажити чернетки."
          onRetry={() => void draftsQuery.refetch()}
          isRetrying={draftsQuery.isFetching}
        />
      )}
      {isLoading ? (
        <ListSkeleton />
      ) : !data ? (
        // Велика помилка — лише без даних: невдале фонове перечитування не ховає списку
        <RetryNotice
          message="Не вдалося завантажити організації."
          onRetry={() => void refetch()}
          isRetrying={isFetching}
        />
      ) : data.length === 0 ? null : (
        <ul
          className={`-my-2 ${cardListClass} ${drafts.length > 0 ? 'border-t border-main-light pt-2' : ''}`}
        >
          {data.map((org) => {
            const statusLabel =
              org.status === 'approved' ? null : getOrgStatusLabel(org.status)
            return (
              <li
                key={org.id}
                data-testid="my-organization"
                className="flex items-center gap-3 py-2.5"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  {org.status === 'approved' ? (
                    <Link
                      to={`/organizations/${org.id}`}
                      className="font-medium break-words text-black no-underline hover:text-main hover:underline"
                    >
                      {org.name}
                    </Link>
                  ) : (
                    <span className="font-medium break-words text-black">
                      {org.name}
                    </span>
                  )}
                  {statusLabel && (
                    <span className="text-xs text-muted-strong">
                      {statusLabel}
                    </span>
                  )}
                </div>
                <Chip tone="info">
                  {org.role_name ?? getOrgRoleLabel(org.role)}
                </Chip>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** Стан відгуку про проєкт у рядку історії: кнопка, позначка чи нічого */
const ReviewState = ({
  item,
  onReview,
}: {
  item: MyProject
  onReview: (attendanceId: number) => void
}) => {
  // Відгук — лише за участь із годинами понад 0 (R-28, SCRUM-151)
  if (item.attendance_id === null || !(Number(item.hours) > 0)) return null
  if (item.has_project_feedback) {
    return (
      <span
        data-testid="review-left"
        className="inline-flex items-center gap-1 text-xs whitespace-nowrap text-muted-strong"
      >
        <Check aria-hidden="true" className="size-3.5" />
        Відгук залишено
      </span>
    )
  }
  const attendanceId = item.attendance_id
  return (
    <button
      type="button"
      data-testid="review-open"
      onClick={() => onReview(attendanceId)}
      className="h-8 cursor-pointer rounded-full border border-main bg-white px-3 text-sm whitespace-nowrap text-black transition-colors hover:bg-main-faint"
    >
      Залишити відгук
    </button>
  )
}

/**
 * Історія участі в профілі (SCRUM-150, SCRUM-155): завершені проєкти волонтера з
 * організацією, датою, нарахованими годинами й відгуком про проєкт (R-28) прямо з рядка.
 * Неявку (0 годин) показуємо приглушено: про неї волонтерові вже прийшло сповіщення.
 * Усе з одного запиту GET /users/me/projects; підсумок годин — у картці рівня.
 */
export const ParticipationHistoryCard = () => {
  const {
    data,
    isLoading,
    isFetching,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useMyCompletedProjects()
  // Сюди повертаємо фокус після відгуку: кнопки «Залишити відгук» тоді вже немає
  const titleRef = useRef<HTMLHeadingElement>(null)
  const [reviewing, setReviewing] = useState<{
    attendanceId: number
    title: string
  } | null>(null)

  return (
    <section
      aria-labelledby="participation-history-title"
      data-testid="participation-history"
      className={cardClass}
    >
      <h2
        id="participation-history-title"
        ref={titleRef}
        tabIndex={-1}
        className={cardTitleClass}
      >
        Історія участі
      </h2>
      {isLoading ? (
        <ListSkeleton />
      ) : !data ? (
        // Велика помилка — лише без даних: невдале «Показати ще» не ховає вже
        // показаних проєктів
        <RetryNotice
          message="Не вдалося завантажити історію участі."
          onRetry={() => void refetch()}
          isRetrying={isFetching}
        />
      ) : data.length === 0 ? (
        <p
          data-testid="completed-projects-empty"
          className="text-sm text-muted-strong"
        >
          Ще немає завершених проєктів. Години з’являться, коли організатор
          підтвердить вашу участь.{' '}
          <Link to="/projects" className="text-black underline">
            Знайти проєкт
          </Link>
        </p>
      ) : (
        <>
          <ul className={`-my-2 ${cardListClass}`}>
            {data.map((item) => {
              const { project, hours } = item
              const days = formatDays(project.starts_on, project.ends_on)
              // Участь підтверджено з 0 годин: організатор позначив, що волонтер не прийшов
              const noShow = hours !== null && !(Number(hours) > 0)
              return (
                <li
                  key={project.id}
                  data-testid="completed-project"
                  data-state={noShow ? 'no-show' : undefined}
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-4"
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <Link
                      to={`/projects/${project.id}`}
                      className={`font-medium break-words no-underline hover:text-main hover:underline ${noShow ? 'text-muted-strong' : 'text-black'}`}
                    >
                      {project.title}
                    </Link>
                    <span className="text-xs break-words text-muted-strong">
                      <Link
                        to={`/organizations/${project.organization.id}`}
                        className="text-muted-strong no-underline hover:underline"
                      >
                        {project.organization.name}
                      </Link>
                      {days && ` · ${days}`}
                    </span>
                  </div>
                  {/* На телефоні години першими, на ширшому екрані — праворуч одним
                      стовпчиком */}
                  <div className="flex shrink-0 flex-row-reverse items-center justify-end gap-3 sm:flex-row">
                    <ReviewState
                      item={item}
                      onReview={(attendanceId) =>
                        setReviewing({ attendanceId, title: project.title })
                      }
                    />
                    {noShow ? (
                      <span
                        data-testid="completed-project-no-show"
                        className={chipClass('muted')}
                        title="Організатор позначив, що ви не прийшли, тож години не нараховано"
                      >
                        Неявка
                      </span>
                    ) : hours !== null ? (
                      <Chip tone="success" testId="completed-project-hours">
                        +{formatHoursValue(hours)}
                      </Chip>
                    ) : (
                      <span
                        className={chipClass('waiting')}
                        title="Години з’являться, коли організатор підтвердить участь"
                      >
                        Години очікують
                      </span>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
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
              className={moreButtonClass}
            >
              {isFetchingNextPage ? 'Завантаження…' : 'Показати ще'}
            </button>
          )}
        </>
      )}

      {reviewing && (
        <ProjectReviewForm
          attendanceId={reviewing.attendanceId}
          projectTitle={reviewing.title}
          onClose={() => setReviewing(null)}
          fallbackFocusRef={titleRef}
        />
      )}
    </section>
  )
}

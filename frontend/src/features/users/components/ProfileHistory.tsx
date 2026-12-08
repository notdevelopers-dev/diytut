import { Link } from 'react-router-dom'
import { RetryNotice } from '@/components/feedback'
import { useMyOrganizations } from '@/features/organizations/hooks'
import {
  getOrgRoleLabel,
  getOrgStatusLabel,
} from '@/features/organizations/utils'
import { useMyCompletedProjects } from '../hooks'
import {
  cardClass,
  cardTitleClass,
  chipClass,
  cardListClass,
} from '@/components/ui'

/** "2026-12-01" → "01.12.2026" (день уже за київським часом) */
const formatDay = (day: string | null) => {
  const match = day?.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return match ? `${match[3]}.${match[2]}.${match[1]}` : null
}

/** "2.50" → «2,5 год» */
const formatHours = (hours: string) =>
  `${Number(hours).toLocaleString('uk-UA', { maximumFractionDigits: 2 })} год`

const BlockSkeleton = () => (
  <div className="flex animate-pulse flex-col gap-2" aria-busy="true">
    <div className="h-10 rounded-[5px] bg-main-light" />
    <div className="h-10 rounded-[5px] bg-main-light" />
  </div>
)

/**
 * «Мої організації» в профілі (SCRUM-155): назва, роль і посилання на сторінку.
 * Публічна сторінка є лише в схваленої організації, тож решта — без посилання, зі статусом.
 */
export const MyOrganizationsBlock = () => {
  const { data, isLoading, isFetching, refetch } = useMyOrganizations(true)

  return (
    <section aria-labelledby="my-organizations-title" className={cardClass}>
      <h2 id="my-organizations-title" className={cardTitleClass}>
        Мої організації
      </h2>
      {isLoading ? (
        <BlockSkeleton />
      ) : !data ? (
        // Велика помилка — лише без даних: невдале фонове перечитування не ховає списку
        <RetryNotice
          message="Не вдалося завантажити організації."
          onRetry={() => void refetch()}
          isRetrying={isFetching}
        />
      ) : data.length === 0 ? (
        <p
          data-testid="my-organizations-empty"
          className="text-sm text-muted-strong"
        >
          Ви ще не входите до жодної організації.{' '}
          <Link to="/organizations" className="text-black underline">
            Знайти організацію
          </Link>
        </p>
      ) : (
        <ul className={`-my-2 ${cardListClass}`}>
          {data.map((org) => {
            const statusLabel = getOrgStatusLabel(org.status)
            return (
              <li
                key={org.id}
                data-testid="my-organization"
                className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5"
              >
                {org.status === 'approved' ? (
                  <Link
                    to={`/organizations/${org.id}`}
                    className="min-w-0 flex-1 font-medium break-words text-black no-underline hover:text-main hover:underline"
                  >
                    {org.name}
                  </Link>
                ) : (
                  <span className="min-w-0 flex-1 font-medium break-words text-black">
                    {org.name}
                  </span>
                )}
                <span className={chipClass('info')}>
                  {org.role_name ?? getOrgRoleLabel(org.role)}
                </span>
                {org.status !== 'approved' && statusLabel && (
                  <span className={chipClass('plain')}>{statusLabel}</span>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/**
 * «Завершені проєкти» в профілі (SCRUM-155): назва, організація, дата й години.
 * Години з'являються, коли організатор підтвердить участь.
 */
export const CompletedProjectsBlock = () => {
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

  return (
    <section aria-labelledby="completed-projects-title" className={cardClass}>
      <h2 id="completed-projects-title" className={cardTitleClass}>
        Завершені проєкти
      </h2>
      {isLoading ? (
        <BlockSkeleton />
      ) : !data ? (
        // Велика помилка — лише без даних: невдале «Показати ще» не ховає вже
        // показаних проєктів
        <RetryNotice
          message="Не вдалося завантажити завершені проєкти."
          onRetry={() => void refetch()}
          isRetrying={isFetching}
        />
      ) : data.length === 0 ? (
        <p
          data-testid="completed-projects-empty"
          className="text-sm text-muted-strong"
        >
          Ще немає завершених проєктів.{' '}
          <Link to="/projects" className="text-black underline">
            Знайти проєкт
          </Link>
        </p>
      ) : (
        <>
          <ul className={`-my-2 ${cardListClass}`}>
            {data.map(({ project, hours }) => {
              const start = formatDay(project.starts_on)
              const end = formatDay(project.ends_on)
              return (
                <li
                  key={project.id}
                  data-testid="completed-project"
                  className="flex items-start gap-3 py-2.5"
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <Link
                      to={`/projects/${project.id}`}
                      className="font-medium break-words text-black no-underline hover:text-main hover:underline"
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
                      {start &&
                        ` · ${end && end !== start ? `${start} – ${end}` : start}`}
                    </span>
                  </div>
                  <span
                    className={
                      hours !== null ? chipClass('success') : chipClass('muted')
                    }
                    title={
                      hours === null
                        ? 'Години з’являться, коли організатор підтвердить участь'
                        : undefined
                    }
                  >
                    {hours !== null ? formatHours(hours) : 'Години очікують'}
                  </span>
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
              className="mx-auto h-8 cursor-pointer rounded-[5px] bg-main px-6 text-sm text-black hover:bg-main-hover disabled:cursor-wait disabled:opacity-60"
            >
              {isFetchingNextPage ? 'Завантаження…' : 'Показати ще'}
            </button>
          )}
        </>
      )}
    </section>
  )
}

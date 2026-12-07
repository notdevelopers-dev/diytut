import { Link } from 'react-router-dom'
import { RetryNotice } from '@/components/feedback'
import { useMyOrganizations } from '@/features/organizations/hooks'
import {
  getOrgRoleLabel,
  getOrgStatusLabel,
} from '@/features/organizations/utils'
import { useMyCompletedProjects } from '../hooks'

const blockClass =
  'flex flex-col gap-3 rounded-lg border border-[#DCECFF] bg-[#F7FBFF] p-4'
const chipClass =
  'inline-flex h-6 items-center rounded-full border border-[#DCECFF] bg-white px-3 text-xs text-black'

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
    <div className="h-11 rounded-[5px] bg-[#DCECFF]" />
    <div className="h-11 rounded-[5px] bg-[#DCECFF]" />
  </div>
)

/**
 * «Мої організації» в профілі (SCRUM-155): назва, роль і посилання на сторінку.
 * Публічна сторінка є лише в схваленої організації, тож решта — без посилання, зі статусом.
 */
export const MyOrganizationsBlock = () => {
  const { data, isLoading, isFetching, refetch } = useMyOrganizations(true)

  return (
    <section aria-labelledby="my-organizations-title" className={blockClass}>
      <h2 id="my-organizations-title" className="text-lg font-bold text-black">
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
          className="text-sm text-[#5F6F82]"
        >
          Ви ще не входите до жодної організації.{' '}
          <Link to="/organizations" className="text-black underline">
            Знайти організацію
          </Link>
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {data.map((org) => {
            const statusLabel = getOrgStatusLabel(org.status)
            return (
              <li
                key={org.id}
                data-testid="my-organization"
                className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[5px] border border-[#DCECFF] bg-white px-3 py-2"
              >
                {org.status === 'approved' ? (
                  <Link
                    to={`/organizations/${org.id}`}
                    className="min-w-0 font-medium break-words text-black underline hover:text-main"
                  >
                    {org.name}
                  </Link>
                ) : (
                  <span className="min-w-0 font-medium break-words text-black">
                    {org.name}
                  </span>
                )}
                <span className={`${chipClass} bg-[#DCECFF]`}>
                  {org.role_name ?? getOrgRoleLabel(org.role)}
                </span>
                {org.status !== 'approved' && statusLabel && (
                  <span className={chipClass}>{statusLabel}</span>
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
    <section aria-labelledby="completed-projects-title" className={blockClass}>
      <h2
        id="completed-projects-title"
        className="text-lg font-bold text-black"
      >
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
          className="text-sm text-[#5F6F82]"
        >
          Ще немає завершених проєктів.{' '}
          <Link to="/projects" className="text-black underline">
            Знайти проєкт
          </Link>
        </p>
      ) : (
        <>
          <ul className="flex flex-col gap-2">
            {data.map(({ project, hours }) => {
              const start = formatDay(project.starts_on)
              const end = formatDay(project.ends_on)
              return (
                <li
                  key={project.id}
                  data-testid="completed-project"
                  className="flex flex-col gap-1.5 rounded-[5px] border border-[#DCECFF] bg-white px-3 py-2 sm:flex-row sm:items-center sm:gap-4"
                >
                  <div className="flex min-w-0 flex-1 flex-col">
                    <Link
                      to={`/projects/${project.id}`}
                      className="font-medium break-words text-black underline hover:text-main"
                    >
                      {project.title}
                    </Link>
                    <Link
                      to={`/organizations/${project.organization.id}`}
                      className="w-fit text-xs break-words text-[#5F6F82] no-underline hover:underline"
                    >
                      {project.organization.name}
                    </Link>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {start && (
                      <span className={chipClass}>
                        {end && end !== start ? `${start} – ${end}` : start}
                      </span>
                    )}
                    <span
                      className={`${chipClass} ${hours !== null ? 'bg-[#B5F291]' : 'text-[#5F6F82]'}`}
                    >
                      {hours !== null
                        ? formatHours(hours)
                        : 'Години ще не підтверджено'}
                    </span>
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

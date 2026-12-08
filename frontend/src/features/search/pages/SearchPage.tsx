import { useMemo } from 'react'
import type { ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useCities } from '@/features/cities/hooks'
import { SEARCH_MAX_LENGTH } from '@/features/organizations/api'
import {
  OrganizationCard,
  OrganizationCardSkeleton,
} from '@/features/organizations/components/OrganizationCard'
import { useOrganizations } from '@/features/organizations/hooks'
import {
  ProjectCard,
  ProjectCardSkeleton,
} from '@/features/projects/components/ProjectCard'
import {
  parseSearchQuery,
  useCategories,
  useMyProjectRequestStatuses,
  useOrganizationNames,
  useProjects,
} from '@/features/projects/hooks'
import { pluralUk } from '@/lib/plural'

/** Скільки результатів кожного виду показуємо тут; решта — у каталозі за посиланням */
const PREVIEW_SIZE = 6

const gridClass = 'grid grid-cols-2 gap-4 md:grid-cols-3'

/** Розділ результатів: заголовок із кількістю, вміст і посилання на весь список */
const ResultsSection = ({
  id,
  title,
  total,
  moreLink,
  children,
}: {
  id: string
  title: string
  /** undefined — ще не відомо */
  total: number | undefined
  moreLink?: { to: string; label: string }
  children: ReactNode
}) => (
  <section aria-labelledby={id} className="mb-8" data-testid={id}>
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 id={id} className="text-xl font-normal text-black">
        {title}
        {total !== undefined && (
          <span className="ml-2 text-base text-black/60">({total})</span>
        )}
      </h2>
      {moreLink && (
        <Link
          to={moreLink.to}
          className="text-sm text-primary underline underline-offset-2 hover:no-underline"
        >
          {moreLink.label} →
        </Link>
      )}
    </div>
    {children}
  </section>
)

const Notice = ({ children }: { children: ReactNode }) => (
  <p className="rounded-[5px] border border-main bg-main-light px-4 py-3 text-sm text-black">
    {children}
  </p>
)

const ErrorNotice = ({
  what,
  onRetry,
}: {
  what: string
  onRetry: () => void
}) => (
  <div
    role="alert"
    className="flex flex-wrap items-center gap-3 rounded-[5px] border border-danger/40 bg-danger/5 px-4 py-3 text-sm text-black"
  >
    <span>Не вдалося завантажити {what}.</span>
    <button
      type="button"
      onClick={onRetry}
      className="cursor-pointer rounded-[5px] bg-main px-3 py-1 text-sm text-black hover:bg-main-hover"
    >
      Спробувати знову
    </button>
  </div>
)

const ProjectResults = ({ query }: { query: string }) => {
  const { data, isLoading, isPlaceholderData, isError, refetch } = useProjects(
    { query, cityId: null, categories: [] },
    PREVIEW_SIZE,
  )
  // Новий запит із шапки на цій самій сторінці: поки він іде, хук показує результати
  // попереднього (keepPreviousData), а видавати їх за нові не можна
  const isPending = isLoading || isPlaceholderData
  const projects = isPending ? [] : (data?.items ?? [])
  const total = isPending || isError ? undefined : (data?.total ?? 0)

  const { cities } = useCities()
  const cityNames = useMemo(
    () => new Map(cities.map((city) => [city.id, city.name])),
    [cities],
  )
  const { data: organizationNames } = useOrganizationNames()
  const { data: categoryItems = [] } = useCategories()
  const categoryNames = useMemo(
    () => new Map(categoryItems.map((item) => [item.key, item.name])),
    [categoryItems],
  )
  const joinStatuses = useMyProjectRequestStatuses(
    projects.map((project) => project.id),
  )

  return (
    <ResultsSection
      id="search-projects"
      title="Проєкти"
      total={total}
      moreLink={
        total !== undefined && total > projects.length
          ? {
              to: `/projects?${new URLSearchParams({ q: query }).toString()}`,
              label: `Усі ${total} ${pluralUk(total, 'проєкт', 'проєкти', 'проєктів')}`,
            }
          : undefined
      }
    >
      {isError ? (
        <ErrorNotice what="проєкти" onRetry={() => void refetch()} />
      ) : !isPending && projects.length === 0 ? (
        <Notice>Проєктів за цим запитом не знайдено.</Notice>
      ) : (
        <ul className={gridClass}>
          {isPending
            ? Array.from({ length: 3 }, (_, i) => (
                <li key={i}>
                  <ProjectCardSkeleton />
                </li>
              ))
            : projects.map((project) => (
                <li key={project.id}>
                  <ProjectCard
                    project={project}
                    categoryNames={categoryNames}
                    joinStatus={joinStatuses.statuses.get(project.id)}
                    isJoinStatusLoading={joinStatuses.isLoading}
                    organizationName={organizationNames?.get(
                      project.organization_id,
                    )}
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
    </ResultsSection>
  )
}

const OrganizationResults = ({ search }: { search: string }) => {
  const { data, isLoading, isPlaceholderData, isError, refetch } =
    useOrganizations({ cityId: null, search }, PREVIEW_SIZE)
  // Як і в проєктах: результатів попереднього запиту не показуємо
  const isPending = isLoading || isPlaceholderData
  const organizations = isPending ? [] : (data?.items ?? [])
  const total = isPending || isError ? undefined : (data?.total ?? 0)

  const { cities } = useCities()
  const cityNames = useMemo(
    () => new Map(cities.map((city) => [city.id, city.name])),
    [cities],
  )

  return (
    <ResultsSection
      id="search-organizations"
      title="Організації"
      total={total}
      moreLink={
        total !== undefined && total > organizations.length
          ? {
              to: `/organizations?${new URLSearchParams({ q: search }).toString()}`,
              label: `Усі ${total} ${pluralUk(total, 'організація', 'організації', 'організацій')}`,
            }
          : undefined
      }
    >
      {isError ? (
        <ErrorNotice what="організації" onRetry={() => void refetch()} />
      ) : !isPending && organizations.length === 0 ? (
        <Notice>Організацій за цим запитом не знайдено.</Notice>
      ) : (
        <ul className={gridClass}>
          {isPending
            ? Array.from({ length: 3 }, (_, i) => (
                <li key={i}>
                  <OrganizationCardSkeleton />
                </li>
              ))
            : organizations.map((organization) => (
                <li key={organization.id}>
                  <OrganizationCard
                    organization={organization}
                    cityName={cityNames.get(organization.city_id)}
                  />
                </li>
              ))}
        </ul>
      )}
    </ResultsSection>
  )
}

/**
 * Результати пошуку з шапки (/search?q=…): проєкти й організації за одним запитом.
 * Слова з «#» — хештеги, а вони є лише в проєктів, тож організації шукаємо за рештою
 * слів.
 */
export const SearchPage = () => {
  const [searchParams] = useSearchParams()
  const query = (searchParams.get('q') ?? '').trim().slice(0, SEARCH_MAX_LENGTH)
  const { search, tags } = parseSearchQuery(query)
  // «#» без тексту — не хештег: шукати нема за чим
  const isEmpty = search === '' && tags.length === 0

  return (
    <div
      data-testid="search-page"
      className="mx-auto w-full max-w-5xl px-3 py-4 sm:px-4 sm:py-6"
    >
      <h1 className="mx-auto mb-2 w-full max-w-[569px] rounded-[5px] bg-main py-0.5 text-center text-2xl font-normal text-black">
        Пошук
      </h1>

      {isEmpty ? (
        <p className="mt-6 text-center text-sm text-black/70">
          Введіть запит у поле пошуку вгорі: шукаємо серед проєктів і
          організацій. Можна шукати й за хештегом, напр. «#толока».
        </p>
      ) : (
        <>
          <p className="mb-6 text-center text-sm break-words text-black/70">
            Результати за запитом «{query}»
          </p>
          <ProjectResults query={query} />
          {search ? (
            <OrganizationResults search={search} />
          ) : (
            tags.length > 0 && (
              <ResultsSection
                id="search-organizations"
                title="Організації"
                total={undefined}
              >
                <Notice>
                  Хештеги є лише в проєктів, тож організації за ними не шукаємо.
                  Додайте до запиту слово з назви чи опису.
                </Notice>
              </ResultsSection>
            )
          )}
        </>
      )}
    </div>
  )
}

export default SearchPage

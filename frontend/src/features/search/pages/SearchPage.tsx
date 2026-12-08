import { useMemo } from 'react'
import type { ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import {
  PageHeader,
  pageContainerClass,
  pageHeaderMutedClass,
} from '@/components/ui'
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

const gridClass = 'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3'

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
  <section
    aria-labelledby={id}
    className="flex flex-col gap-3"
    data-testid={id}
  >
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <h2
        id={id}
        className="flex items-center gap-2 text-xl font-bold text-black"
      >
        {title}
        {total !== undefined && (
          <span className="rounded-full bg-main-light px-2.5 py-0.5 text-sm font-medium">
            {total}
          </span>
        )}
      </h2>
      {moreLink && (
        <Link
          to={moreLink.to}
          className="inline-flex items-center gap-1 text-sm font-medium text-black no-underline hover:text-main hover:underline"
        >
          {moreLink.label}
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      )}
    </div>
    {children}
  </section>
)

/** Тихе повідомлення замість порожнього списку: без рамки «коробки в коробці» */
const Notice = ({ children }: { children: ReactNode }) => (
  <p className="rounded-xl border border-dashed border-main-border px-4 py-3 text-sm text-muted-strong">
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
    className="flex flex-wrap items-center gap-3 rounded-xl border border-danger/40 bg-white px-4 py-3 text-sm text-black"
  >
    <span>Не вдалося завантажити {what}.</span>
    <button
      type="button"
      onClick={onRetry}
      className="h-8 cursor-pointer rounded-full bg-main px-4 text-sm font-medium text-black hover:bg-main-hover"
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
    <div data-testid="search-page" className="pb-10">
      <PageHeader>
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold text-black sm:text-3xl">
            {isEmpty ? 'Пошук' : 'Результати пошуку'}
          </h1>
          <p className={`text-sm break-words ${pageHeaderMutedClass}`}>
            {isEmpty
              ? 'Введіть запит у поле пошуку вгорі: шукаємо серед проєктів і організацій. Можна шукати й за хештегом, напр. «#толока».'
              : `За запитом «${query}» серед проєктів і організацій`}
          </p>
        </div>
      </PageHeader>

      {!isEmpty && (
        <div className={`${pageContainerClass} mt-6 flex flex-col gap-8`}>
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
        </div>
      )}
    </div>
  )
}

export default SearchPage

import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Search, X } from 'lucide-react'
import {
  cardClass,
  EmptyNote,
  PageHeader,
  pageContainerClass,
  pageHeaderMutedClass,
  pillFieldClass,
  searchFieldClass,
  searchInputClass,
} from '@/components/ui'
import { CityCombobox } from '@/features/cities/components/CityCombobox'
import { useCities } from '@/features/cities/hooks'
import {
  OrganizationCard,
  OrganizationCardSkeleton,
} from '@/features/organizations/components/OrganizationCard'
import {
  ORGANIZATIONS_PAGE_SIZE,
  useOrganizations,
} from '@/features/organizations/hooks'
import { SEARCH_MAX_LENGTH } from '@/features/organizations/api'
import { useDebounce } from '@/hooks/useDebounce'
import {
  OWN_FILTERS_UPDATE,
  useFiltersRemountKey,
} from '@/hooks/useFiltersRemountKey'
import { pluralUk } from '@/lib/plural'

/**
 * Пошук каталог дописує в адресу (/organizations?q=…): так на нього веде сторінка
 * результатів пошуку, а «Назад» зі сторінки організації повертає той самий запит.
 */
export const OrganizationsCatalogPage = () => {
  const catalogKey = useFiltersRemountKey()
  return <OrganizationsCatalog key={catalogKey} />
}

const OrganizationsCatalog = () => {
  const [searchParams, setSearchParams] = useSearchParams()
  const [searchInput, setSearchInput] = useState(() =>
    (searchParams.get('q') ?? '').slice(0, SEARCH_MAX_LENGTH),
  )
  const [cityId, setCityId] = useState<number | null>(null)

  // Запит до бекенду — лише після паузи в наборі, а не на кожну літеру
  const query = useDebounce(searchInput.trim(), 400)
  const filtersSearch = query
    ? new URLSearchParams({ q: query }).toString()
    : ''
  useEffect(() => {
    if (filtersSearch !== searchParams.toString()) {
      setSearchParams(filtersSearch, {
        replace: true,
        state: OWN_FILTERS_UPDATE,
      })
    }
  }, [filtersSearch, searchParams, setSearchParams])

  const { cities, isLoading: isCitiesLoading, error: citiesError } = useCities()
  const {
    data,
    isLoading,
    isError,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    isPlaceholderData,
  } = useOrganizations({ cityId, search: query })

  const organizations = data?.items ?? []

  const cityNames = useMemo(
    () => new Map(cities.map((city) => [city.id, city.name])),
    [cities],
  )

  // Зміна міста завантажує список із початку
  const handleCityChange = (value: number | '') =>
    setCityId(value === '' ? null : value)

  const hasFilters = searchInput.trim() !== '' || cityId !== null

  const resetFilters = () => {
    setSearchInput('')
    setCityId(null)
  }

  const selectedCityName = cityId !== null ? cityNames.get(cityId) : undefined
  const inCity = selectedCityName ? ` у місті ${selectedCityName}` : ''

  return (
    <div data-testid="organizations-catalog-page" className="pb-10">
      <PageHeader>
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold text-black sm:text-3xl">
            Організації
          </h1>
          <p className={`text-sm ${pageHeaderMutedClass}`}>
            Перевірені громадські організації й фонди, яким потрібні волонтери.
          </p>
        </div>
        <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-[minmax(0,1fr)_16rem]">
          <label className={searchFieldClass}>
            <Search
              aria-hidden="true"
              className="size-4 shrink-0 text-muted-strong"
            />
            <span className="sr-only">Пошук організацій</span>
            <input
              type="search"
              data-testid="organization-search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              maxLength={SEARCH_MAX_LENGTH}
              placeholder="Назва чи опис"
              className={searchInputClass}
            />
          </label>
          {/* label охоплює поле combobox, тож читач екрана чує «Місто» */}
          <label className="block w-full" data-testid="city-filter">
            <span className="sr-only">Місто</span>
            <CityCombobox
              cities={cities}
              value={cityId ?? ''}
              onChange={handleCityChange}
              disabled={isCitiesLoading && cities.length === 0}
              placeholder="Усі міста"
              inputClassName={pillFieldClass}
            />
          </label>
          {citiesError && (
            <span className="text-xs text-danger-strong sm:col-span-2">
              {citiesError}
            </span>
          )}
        </div>
      </PageHeader>

      <section
        aria-label="Організації"
        className={`${pageContainerClass} mt-5 flex flex-col gap-4`}
      >
        {(hasFilters || (data && !isLoading)) && (
          <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
            {data && !isLoading && (
              <p
                className={`text-sm text-muted-strong transition-opacity ${
                  isPlaceholderData ? 'opacity-50' : ''
                }`}
              >
                {hasFilters ? 'Знайдено' : 'Усього'} {data.total}{' '}
                {pluralUk(
                  data.total,
                  'організація',
                  'організації',
                  'організацій',
                )}
              </p>
            )}
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="ml-auto inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-sm text-muted-strong transition-colors hover:bg-white hover:text-black"
              >
                <X aria-hidden="true" className="size-4" />
                Скинути фільтри
              </button>
            )}
          </div>
        )}

        {isError ? (
          <div data-testid="error-state" className={cardClass}>
            <EmptyNote
              title="Не вдалося завантажити організації"
              text="Перевірте з’єднання й спробуйте ще раз."
            >
              <button
                type="button"
                onClick={() => void refetch()}
                className="mt-2 h-10 cursor-pointer rounded-full bg-main px-5 text-sm font-medium text-black hover:bg-main-hover"
              >
                Спробувати знову
              </button>
            </EmptyNote>
          </div>
        ) : !isLoading && organizations.length === 0 ? (
          <div data-testid="empty-state" className={cardClass}>
            <EmptyNote
              title="Організацій не знайдено"
              text={
                query
                  ? `За запитом «${query}»${inCity} нічого не знайшлося. Спробуйте інше слово.`
                  : selectedCityName
                    ? `У місті ${selectedCityName} поки немає підтверджених організацій.`
                    : 'У каталозі поки немає підтверджених організацій.'
              }
            >
              {hasFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="mt-2 h-10 cursor-pointer rounded-full border border-main/40 bg-main-light px-5 text-sm font-medium text-black hover:bg-main-light-hover"
                >
                  Показати всі організації
                </button>
              )}
            </EmptyNote>
          </div>
        ) : (
          <>
            {/* Поки йде запит за новими фільтрами, попередні картки притлумлені */}
            <ul
              aria-busy={isPlaceholderData}
              className={`grid grid-cols-1 gap-4 transition-opacity sm:grid-cols-2 lg:grid-cols-3 ${
                isPlaceholderData ? 'opacity-50' : ''
              }`}
            >
              {isLoading
                ? Array.from({ length: ORGANIZATIONS_PAGE_SIZE }, (_, i) => (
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

            {hasNextPage && (
              <div className="flex justify-center">
                <button
                  type="button"
                  data-testid="load-more"
                  onClick={() => void fetchNextPage()}
                  disabled={isFetchingNextPage}
                  className="h-10 cursor-pointer rounded-full border border-main bg-white px-6 text-sm font-medium text-black transition-colors hover:bg-main-faint disabled:cursor-wait disabled:opacity-60"
                >
                  {isFetchingNextPage ? 'Завантаження…' : 'Показати ще'}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  )
}

export default OrganizationsCatalogPage

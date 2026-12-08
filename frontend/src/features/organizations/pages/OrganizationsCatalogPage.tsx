import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { inputClass } from '@/components/ui/formStyles'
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
    <div
      data-testid="organizations-catalog-page"
      className="mx-auto w-full max-w-5xl px-3 py-4 sm:px-4 sm:py-6"
    >
      <h1 className="mx-auto mb-5 w-full max-w-[569px] rounded-[5px] bg-main py-0.5 text-center text-2xl font-normal text-black">
        Організації
      </h1>

      {/* Пошук і місто ділять ширину навпіл, як у каталозі проєктів */}
      <div
        className={`mb-5 grid grid-cols-1 items-start gap-3 ${
          hasFilters ? 'sm:grid-cols-[1fr_1fr_auto]' : 'sm:grid-cols-2'
        }`}
      >
        <label className="block w-full">
          <span className="sr-only">Пошук організацій</span>
          <input
            type="search"
            data-testid="organization-search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            maxLength={SEARCH_MAX_LENGTH}
            placeholder="Пошук за назвою чи описом"
            className={inputClass('md')}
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
            inputClassName={inputClass('md')}
          />
        </label>
        {hasFilters && (
          <button
            type="button"
            onClick={resetFilters}
            className="cursor-pointer justify-self-start rounded-[5px] bg-main-light px-3 py-1.5 text-xs whitespace-nowrap text-black hover:bg-main sm:mt-1"
          >
            ✕ Скинути фільтри
          </button>
        )}
        {citiesError && (
          <span className="text-xs text-danger-strong sm:col-span-3">
            {citiesError}
          </span>
        )}
      </div>

      {isError ? (
        <div
          data-testid="error-state"
          className="rounded-[5px] border border-red-300 bg-red-50 p-8 text-center"
        >
          <p className="mb-1 text-base font-bold text-black">
            Не вдалося завантажити організації
          </p>
          <p className="mb-4 text-sm text-black/70">
            Перевірте з’єднання й спробуйте ще раз.
          </p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="cursor-pointer rounded-[5px] bg-main px-4 py-2 text-sm text-black hover:bg-main-hover"
          >
            Спробувати знову
          </button>
        </div>
      ) : !isLoading && organizations.length === 0 ? (
        <div
          data-testid="empty-state"
          className="rounded-[5px] border border-main bg-[#DCECFF] p-10 text-center"
        >
          <p className="mb-1 text-base font-bold text-black">
            Організацій не знайдено
          </p>
          <p className="mb-4 text-sm text-black/70">
            {query
              ? `За запитом «${query}»${inCity} нічого не знайшлося. Спробуйте інше слово.`
              : selectedCityName
                ? `У місті ${selectedCityName} поки немає підтверджених організацій.`
                : 'У каталозі поки немає підтверджених організацій.'}
          </p>
          {hasFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="cursor-pointer rounded-[5px] bg-info px-4 py-2 text-sm text-black hover:opacity-90"
            >
              Показати всі організації
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Поки йде запит за новими фільтрами, попередні картки притлумлені */}
          <ul
            aria-busy={isPlaceholderData}
            className={`grid grid-cols-2 gap-4 transition-opacity md:grid-cols-3 ${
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
            <div className="mt-6 flex justify-center">
              <button
                type="button"
                data-testid="load-more"
                onClick={() => void fetchNextPage()}
                disabled={isFetchingNextPage}
                className="cursor-pointer rounded-[5px] bg-main px-6 py-1.5 text-sm text-black transition-colors hover:bg-main-hover disabled:cursor-wait disabled:opacity-60"
              >
                {isFetchingNextPage ? 'Завантаження...' : 'Показати ще'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

export default OrganizationsCatalogPage

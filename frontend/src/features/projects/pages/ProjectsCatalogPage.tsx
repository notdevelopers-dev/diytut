import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { inputClass } from '@/components/ui/formStyles'
import { CityCombobox } from '@/features/cities/components/CityCombobox'
import { useCities } from '@/features/cities/hooks'
import {
  ProjectCard,
  ProjectCardSkeleton,
} from '@/features/projects/components/ProjectCard'
import {
  PROJECTS_PAGE_SIZE,
  useCategories,
  useMyProjectRequestStatuses,
  useOrganizationNames,
  useProjects,
} from '@/features/projects/hooks'
import { isProjectCategory } from '@/features/projects/utils'
import { useDebounce } from '@/hooks/useDebounce'
import { kyivToIso } from '@/lib/kyiv-time'
import type { ProjectCategory } from '@/types/project'

/** Раніші роки в фільтрі — це недонабраний рік, а не справжня межа */
const MIN_FILTER_YEAR = 2000

/**
 * Дата й час із полів форми → ISO 8601 в UTC для бекенду. Час — київський, як і час
 * подій на платформі (NF-08), хоч би де був волонтер. Без часу «від» — початок дня,
 * «до» — кінець дня.
 */
const toIso = (date: string, time: string, edge: 'start' | 'end') => {
  // Поки рік набирають, поле дати віддає проміжні «0002-…», «0020-…»: їх не надсилаємо
  if (!date || Number(date.slice(0, 4)) < MIN_FILTER_YEAR) return null
  const fallback = edge === 'start' ? '00:00' : '23:59:59.999'
  return kyivToIso(date, time || fallback)
}

export const ProjectsCatalogPage = () => {
  // Початкові фільтри з посилання (клік по хештегу чи сфері на іншій сторінці):
  // /projects?q=%23толока або /projects?categories=ecology
  const [searchParams] = useSearchParams()
  const [searchInput, setSearchInput] = useState(
    () => searchParams.get('q') ?? '',
  )
  const [cityId, setCityId] = useState<number | null>(null)
  const [categories, setCategories] = useState<ProjectCategory[]>(() => [
    ...new Set(
      searchParams
        .getAll('categories')
        .flatMap((value) => value.split(','))
        .filter(isProjectCategory),
    ),
  ])

  // Коли: подія, що відбувається в цьому проміжку хоча б частково (issue #58)
  const [dateFrom, setDateFrom] = useState('')
  const [timeFrom, setTimeFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [timeTo, setTimeTo] = useState('')
  // Як і пошук: запит — після паузи, а не на кожну цифру року чи хвилини
  const periodFrom = useDebounce(toIso(dateFrom, timeFrom, 'start'), 400)
  const periodTo = useDebounce(toIso(dateTo, timeTo, 'end'), 400)
  // Бекенд відповів би 422: такий проміжок не надсилаємо, а пояснюємо біля полів
  const isPeriodInvalid =
    periodFrom !== null && periodTo !== null && periodFrom > periodTo

  // Запит до бекенду — лише після паузи в наборі, а не на кожну літеру.
  // Слова з «#» на початку йдуть у фільтр хештегів, решта — у текстовий пошук
  const query = useDebounce(searchInput.trim(), 400)

  const { cities, isLoading: isCitiesLoading, error: citiesError } = useCities()
  const { data: organizationNames } = useOrganizationNames()
  const { data: categoryItems = [], isError: isCategoriesError } =
    useCategories()
  const {
    data,
    isLoading,
    isError,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    isPlaceholderData,
  } = useProjects({
    query,
    cityId,
    categories,
    dateFrom: isPeriodInvalid ? null : periodFrom,
    dateTo: isPeriodInvalid ? null : periodTo,
  })

  const projects = data?.items ?? []
  const joinStatuses = useMyProjectRequestStatuses(
    projects.map((project) => project.id),
  )

  const cityNames = useMemo(
    () => new Map(cities.map((city) => [city.id, city.name])),
    [cities],
  )

  const categoryNames = useMemo(
    () => new Map(categoryItems.map((item) => [item.key, item.name])),
    [categoryItems],
  )

  const hasFilters =
    searchInput.trim() !== '' ||
    cityId !== null ||
    categories.length > 0 ||
    dateFrom !== '' ||
    dateTo !== ''

  const toggleCategory = (key: ProjectCategory) =>
    setCategories((current) =>
      current.includes(key)
        ? current.filter((item) => item !== key)
        : [...current, key],
    )

  // Клік по хештегу в картці: шукаємо саме за ним
  const handleTagClick = (tag: string) => {
    setSearchInput(`#${tag}`)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // Клік по сфері в картці: додаємо її до вибраних (повторний клік нічого не ламає)
  const handleCategoryClick = (key: ProjectCategory) => {
    setCategories((current) =>
      current.includes(key) ? current : [...current, key],
    )
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const resetFilters = () => {
    setSearchInput('')
    setCityId(null)
    setCategories([])
    setDateFrom('')
    setTimeFrom('')
    setDateTo('')
    setTimeTo('')
  }

  return (
    <div
      data-testid="projects-catalog-page"
      className="mx-auto w-full max-w-5xl px-3 py-4 sm:px-4 sm:py-6"
    >
      <h1 className="mx-auto mb-5 w-full max-w-[569px] rounded-[5px] bg-info py-0.5 text-center text-2xl font-normal text-black">
        Актуальні проєкти
      </h1>

      {/* Пошук і місто ділять ширину навпіл, як сітка карток нижче */}
      <div
        className={`mb-5 grid grid-cols-1 items-start gap-3 ${
          hasFilters ? 'sm:grid-cols-[1fr_1fr_auto]' : 'sm:grid-cols-2'
        }`}
      >
        <label className="block w-full">
          <span className="sr-only">Пошук проєктів</span>
          <input
            type="search"
            data-testid="project-search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Пошук або #хештег"
            aria-describedby="project-search-hint"
            className={inputClass('md')}
          />
          <span
            id="project-search-hint"
            className="mt-1 block text-[10px] text-[#8B99AA]"
          >
            Пошук за назвою й описом; #хештег шукає за тегами
          </span>
        </label>
        {/* label охоплює поле combobox, тож читач екрана чує «Місто» */}
        <label className="block w-full" data-testid="project-city">
          <span className="sr-only">Місто</span>
          <CityCombobox
            cities={cities}
            value={cityId ?? ''}
            onChange={(value) => setCityId(value === '' ? null : value)}
            disabled={isCitiesLoading && cities.length === 0}
            placeholder="Усі міста"
            inputClassName={inputClass('md')}
          />
        </label>
        {hasFilters && (
          <button
            type="button"
            onClick={resetFilters}
            className="cursor-pointer justify-self-start rounded-[5px] bg-[#DCECFF] px-3 py-1.5 text-xs whitespace-nowrap text-black hover:bg-main sm:mt-1"
          >
            ✕ Скинути фільтри
          </button>
        )}
        {citiesError && (
          <span className="text-xs text-red-600 sm:col-span-3">
            {citiesError}
          </span>
        )}
      </div>

      {/* Коли: дата й необов'язковий час для кожної межі; час — лише разом із датою */}
      <fieldset className="mb-5 min-w-0" data-testid="project-period">
        <legend className="mb-1 text-xs text-[#8B99AA]">
          Коли відбувається подія (за київським часом)
        </legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {(
            [
              {
                label: 'Від',
                date: dateFrom,
                time: timeFrom,
                setDate: setDateFrom,
                setTime: setTimeFrom,
              },
              {
                label: 'До',
                date: dateTo,
                time: timeTo,
                setDate: setDateTo,
                setTime: setTimeTo,
              },
            ] as const
          ).map((edge) => (
            <div
              key={edge.label}
              className="grid grid-cols-[1.5rem_minmax(0,1fr)_7rem] items-center gap-2"
            >
              <span className="text-xs text-black">{edge.label}</span>
              <input
                type="date"
                aria-label={`${edge.label}: дата`}
                value={edge.date}
                onChange={(e) => {
                  edge.setDate(e.target.value)
                  if (!e.target.value) edge.setTime('')
                }}
                className={inputClass('md')}
              />
              <input
                type="time"
                aria-label={`${edge.label}: час`}
                value={edge.time}
                onChange={(e) => edge.setTime(e.target.value)}
                disabled={!edge.date}
                title={edge.date ? undefined : 'Спершу оберіть дату'}
                className={`${inputClass('md')} disabled:opacity-50`}
              />
            </div>
          ))}
        </div>
        {isPeriodInvalid && (
          <p role="alert" className="mt-1 text-xs text-red-600">
            Початок проміжку пізніший за кінець: фільтр за часом не застосовано.
          </p>
        )}
      </fieldset>

      {/* Сфери: можна обрати кілька — покажемо проєкти з будь-якою з них */}
      {categoryItems.length > 0 && (
        <fieldset className="mb-5 min-w-0">
          <legend className="sr-only">Сфери проєктів</legend>
          {/* На телефоні — один ряд із горизонтальною прокруткою, щоб 21 сфера не
              займала пів екрана; від sm — переносяться на кілька рядів */}
          <ul
            className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0"
            data-testid="category-filter"
          >
            {categoryItems.map((item) => {
              const isSelected = categories.includes(item.key)
              return (
                <li key={item.key} className="shrink-0">
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => toggleCategory(item.key)}
                    className={`cursor-pointer rounded-[5px] border px-2.5 py-1 text-xs whitespace-nowrap text-black transition-colors ${
                      isSelected
                        ? 'border-main bg-main'
                        : 'border-main bg-[#F7FBFF] hover:bg-[#DCECFF]'
                    }`}
                  >
                    {isSelected && <span aria-hidden="true">✓ </span>}
                    {item.name}
                  </button>
                </li>
              )
            })}
          </ul>
        </fieldset>
      )}
      {isCategoriesError && (
        <p className="mb-5 text-xs text-red-600">
          Не вдалося завантажити сфери проєктів.
        </p>
      )}

      {isError ? (
        <div
          data-testid="error-state"
          className="rounded-[5px] border border-red-300 bg-red-50 p-8 text-center"
        >
          <p className="mb-1 text-base font-bold text-black">
            Не вдалося завантажити проєкти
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
      ) : !isLoading && projects.length === 0 ? (
        <div
          data-testid="empty-state"
          className="rounded-[5px] border border-main bg-[#DCECFF] p-10 text-center"
        >
          <p className="mb-1 text-base font-bold text-black">
            Проєктів не знайдено
          </p>
          <p className="mb-4 text-sm text-black/70">
            {hasFilters
              ? 'Спробуйте змінити пошук, сфери, місто або дати.'
              : 'Зараз немає актуальних проєктів.'}
          </p>
          {hasFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="cursor-pointer rounded-[5px] bg-info px-4 py-2 text-sm text-black hover:opacity-90"
            >
              Скинути фільтри
            </button>
          )}
        </div>
      ) : (
        <>
          <ul
            aria-busy={isPlaceholderData}
            className={`grid grid-cols-1 gap-4 transition-opacity sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 ${
              isPlaceholderData ? 'opacity-50' : ''
            }`}
          >
            {isLoading
              ? Array.from({ length: PROJECTS_PAGE_SIZE }, (_, i) => (
                  <li key={i}>
                    <ProjectCardSkeleton />
                  </li>
                ))
              : projects.map((project) => (
                  <li key={project.id}>
                    <ProjectCard
                      project={project}
                      categoryNames={categoryNames}
                      onTagClick={handleTagClick}
                      onCategoryClick={handleCategoryClick}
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

export default ProjectsCatalogPage

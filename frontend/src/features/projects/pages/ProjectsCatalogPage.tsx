import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Check, Search, SlidersHorizontal, X } from 'lucide-react'
import {
  cardClass,
  compactFieldClass,
  EmptyNote,
  fieldClass,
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
  catalogSearchParams,
  EMPTY_EDGE,
  isCompleteDate,
  isExperienceLevel,
  parseCatalogFilters,
  type PeriodEdge,
} from '@/features/projects/catalogFilters'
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
import { EXPERIENCE_LABELS } from '@/features/projects/utils'
import { useDebounce } from '@/hooks/useDebounce'
import {
  OWN_FILTERS_UPDATE,
  useFiltersRemountKey,
} from '@/hooks/useFiltersRemountKey'
import { kyivToIso } from '@/lib/kyiv-time'
import { pluralUk } from '@/lib/plural'
import type { ExperienceLevel, ProjectCategory } from '@/types/project'

/**
 * Дата й час із полів форми → ISO 8601 в UTC для бекенду. Час — київський, як і час
 * подій на платформі (NF-08), хоч би де був волонтер. Без часу «від» — початок дня,
 * «до» — кінець дня.
 */
const toIso = ({ date, time }: PeriodEdge, edge: 'start' | 'end') => {
  if (!isCompleteDate(date)) return null
  const fallback = edge === 'start' ? '00:00' : '23:59:59.999'
  return kyivToIso(date, time || fallback)
}

/** Вік: значення <select> → is_adult_only бекенду (порожнє — без фільтра) */
const AGE_OPTIONS = [
  { value: '', label: 'Усі проєкти' },
  { value: 'false', label: 'Відкриті для неповнолітніх' },
  { value: 'true', label: 'Лише 18+' },
] as const

const EXPERIENCE_LEVELS = Object.keys(EXPERIENCE_LABELS) as ExperienceLevel[]

/** Одна межа проміжку: дата й час; час можна обрати лише разом із датою */
const PeriodEdgeInput = ({
  label,
  value,
  onChange,
}: {
  label: string
  value: PeriodEdge
  onChange: (edge: PeriodEdge) => void
}) => (
  <div className="flex flex-col gap-1">
    <span className="text-xs text-muted-strong">{label}</span>
    <div className="grid grid-cols-[minmax(0,1fr)_5.75rem] gap-2">
      <input
        type="date"
        aria-label={`${label}: дата`}
        value={value.date}
        // Без дати час нічого не означає, тож стираємо й його
        onChange={(e) =>
          onChange({
            date: e.target.value,
            time: e.target.value ? value.time : '',
          })
        }
        className={compactFieldClass}
      />
      <input
        type="time"
        aria-label={`${label}: час`}
        value={value.time}
        onChange={(e) => onChange({ ...value, time: e.target.value })}
        disabled={!value.date}
        title={value.date ? undefined : 'Спершу оберіть дату'}
        className={compactFieldClass}
      />
    </div>
  </div>
)

/** Скільки сфер видно до «Усі сфери»: решта з 21 розтягнула б картку фільтрів на екран */
const COLLAPSED_CATEGORIES = 8

/** Підпис групи фільтрів у бічній картці */
const filterLegendClass = 'mb-2 text-sm font-bold text-black'

/**
 * Каталог тримає фільтри у своєму стані й сам дописує їх в адресу сторінки; перехід
 * ззовні чи «Назад» дає новий ключ, і каталог заново читає фільтри з адреси
 * (useFiltersRemountKey).
 */
export const ProjectsCatalogPage = () => {
  const catalogKey = useFiltersRemountKey()
  return <ProjectsCatalog key={catalogKey} />
}

const ProjectsCatalog = () => {
  // Фільтри з адреси: /projects?q=%23толока&categories=ecology&is_adult_only=false…
  const [searchParams, setSearchParams] = useSearchParams()
  const [initial] = useState(() => parseCatalogFilters(searchParams))
  const [searchInput, setSearchInput] = useState(initial.query)
  const [cityId, setCityId] = useState(initial.cityId)
  const [categories, setCategories] = useState(initial.categories)
  const [isAdultOnly, setIsAdultOnly] = useState(initial.isAdultOnly)
  const [experienceLevel, setExperienceLevel] = useState(
    initial.experienceLevel,
  )

  // Коли: подія, що відбувається в цьому проміжку хоча б частково (issue #58)
  const [periodStart, setPeriodStart] = useState(initial.periodStart)
  const [periodEnd, setPeriodEnd] = useState(initial.periodEnd)
  // Як і пошук: запит — після паузи, а не на кожну цифру року чи хвилини
  const appliedStart = useDebounce(periodStart, 400)
  const appliedEnd = useDebounce(periodEnd, 400)
  const periodFrom = toIso(appliedStart, 'start')
  const periodTo = toIso(appliedEnd, 'end')
  // Бекенд відповів би 422: такий проміжок не надсилаємо, а пояснюємо біля полів
  const isPeriodInvalid =
    periodFrom !== null && periodTo !== null && periodFrom > periodTo

  // Запит до бекенду — лише після паузи в наборі, а не на кожну літеру.
  // Слова з «#» на початку йдуть у фільтр хештегів, решта — у текстовий пошук
  const query = useDebounce(searchInput.trim(), 400)

  // Адреса повторює застосовані фільтри: посиланням можна поділитися, а «Назад» зі
  // сторінки проєкту повертає ті самі фільтри. replace — щоб кожна зміна фільтра не
  // додавала крок в історію
  const filtersSearch = catalogSearchParams({
    query,
    cityId,
    categories,
    periodStart: appliedStart,
    periodEnd: appliedEnd,
    isAdultOnly,
    experienceLevel,
  }).toString()
  useEffect(() => {
    if (filtersSearch !== searchParams.toString()) {
      setSearchParams(filtersSearch, {
        replace: true,
        state: OWN_FILTERS_UPDATE,
      })
    }
  }, [filtersSearch, searchParams, setSearchParams])

  const { cities, isLoading: isCitiesLoading, error: citiesError } = useCities()
  const cityNames = useMemo(
    () => new Map(cities.map((city) => [city.id, city.name])),
    [cities],
  )
  // Місто з адреси, якого немає в довіднику (давнє чи зіпсоване посилання), поле не
  // покаже, тож і фільтрувати за ним не будемо (оновлення стану під час рендеру)
  if (cityId !== null && cityNames.size > 0 && !cityNames.has(cityId)) {
    setCityId(null)
  }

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
    isAdultOnly,
    experienceLevel,
  })

  const projects = data?.items ?? []
  const joinStatuses = useMyProjectRequestStatuses(
    projects.map((project) => project.id),
  )

  const categoryNames = useMemo(
    () => new Map(categoryItems.map((item) => [item.key, item.name])),
    [categoryItems],
  )

  const hasFilters =
    searchInput.trim() !== '' ||
    cityId !== null ||
    categories.length > 0 ||
    periodStart.date !== '' ||
    periodEnd.date !== '' ||
    isAdultOnly !== null ||
    experienceLevel !== null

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

  // Фільтри з бічної картки (пошук і місто — у шапці, їх видно завжди): скільки ввімкнено,
  // щоб на телефоні кнопка «Фільтри» показувала це й у згорнутому стані
  const activeFilterCount =
    categories.length +
    (periodStart.date !== '' || periodEnd.date !== '' ? 1 : 0) +
    (isAdultOnly !== null ? 1 : 0) +
    (experienceLevel !== null ? 1 : 0)
  const [isFiltersOpen, setIsFiltersOpen] = useState(false)
  const [isAllCategoriesShown, setIsAllCategoriesShown] = useState(false)
  // Згорнутий список — перші сфери й усі вибрані, щоб вибране не ховалося
  const shownCategories = isAllCategoriesShown
    ? categoryItems
    : categoryItems.filter(
        (item, index) =>
          index < COLLAPSED_CATEGORIES || categories.includes(item.key),
      )

  const resetFilters = () => {
    setSearchInput('')
    setCityId(null)
    setCategories([])
    setPeriodStart(EMPTY_EDGE)
    setPeriodEnd(EMPTY_EDGE)
    setIsAdultOnly(null)
    setExperienceLevel(null)
  }

  return (
    <div data-testid="projects-catalog-page" className="pb-10">
      <PageHeader>
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold text-black sm:text-3xl">
            Актуальні проєкти
          </h1>
          <p className={`text-sm ${pageHeaderMutedClass}`}>
            Події, до яких можна долучитися: у вашому місті чи онлайн.
          </p>
        </div>
        {/* Пошук і місто — головні фільтри, тож вони в шапці й завжди на виду */}
        <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-[minmax(0,1fr)_16rem]">
          <div className="flex flex-col gap-1">
            <label className={searchFieldClass}>
              <Search
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-strong"
              />
              <span className="sr-only">Пошук проєктів</span>
              <input
                type="search"
                data-testid="project-search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Назва, опис або #хештег"
                aria-describedby="project-search-hint"
                className={searchInputClass}
              />
            </label>
            <span
              id="project-search-hint"
              className={`px-4 text-xs ${pageHeaderMutedClass}`}
            >
              #хештег шукає за тегами проєкту
            </span>
          </div>
          {/* label охоплює поле combobox, тож читач екрана чує «Місто» */}
          <label className="block w-full" data-testid="project-city">
            <span className="sr-only">Місто</span>
            <CityCombobox
              cities={cities}
              value={cityId ?? ''}
              onChange={(value) => setCityId(value === '' ? null : value)}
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

      <div
        className={`${pageContainerClass} mt-5 grid items-start gap-5 lg:grid-cols-[18rem_minmax(0,1fr)]`}
      >
        {/* На телефоні фільтри згорнуті під кнопкою, щоб картки були на першому екрані */}
        <button
          type="button"
          onClick={() => setIsFiltersOpen((open) => !open)}
          aria-expanded={isFiltersOpen}
          aria-controls="project-filters"
          className="flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full border border-main-border bg-white text-sm font-medium text-black lg:hidden"
        >
          <SlidersHorizontal aria-hidden="true" className="size-4" />
          {isFiltersOpen ? 'Сховати фільтри' : 'Фільтри'}
          {activeFilterCount > 0 && (
            <span className="flex size-5 items-center justify-center rounded-full bg-main text-xs">
              {activeFilterCount}
            </span>
          )}
        </button>

        <aside
          id="project-filters"
          aria-label="Фільтри"
          className={`${cardClass} gap-5 ${isFiltersOpen ? '' : 'max-lg:hidden'}`}
        >
          {/* Коли: дата й необов'язковий час для кожної межі; час — лише разом із датою */}
          <fieldset className="min-w-0" data-testid="project-period">
            <legend className={filterLegendClass}>Коли</legend>
            <div className="flex flex-col gap-3">
              <PeriodEdgeInput
                label="Від"
                value={periodStart}
                onChange={setPeriodStart}
              />
              <PeriodEdgeInput
                label="До"
                value={periodEnd}
                onChange={setPeriodEnd}
              />
            </div>
            <p className="mt-1.5 text-xs text-muted-strong">
              За київським часом
            </p>
            {isPeriodInvalid && (
              <p role="alert" className="mt-1.5 text-xs text-danger-strong">
                Початок пізніший за кінець: фільтр за часом не застосовано.
              </p>
            )}
          </fieldset>

          {/* Вимоги до учасників: вік і рівень досвіду (R-14) */}
          <label className="flex min-w-0 flex-col">
            <span className={filterLegendClass}>Вік учасників</span>
            <select
              data-testid="project-age"
              value={isAdultOnly === null ? '' : String(isAdultOnly)}
              onChange={(e) =>
                setIsAdultOnly(
                  e.target.value === '' ? null : e.target.value === 'true',
                )
              }
              className={fieldClass}
            >
              {AGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          {/* Підказка поза label: інакше читач екрана почує її і в назві поля, і в описі */}
          <div className="min-w-0">
            <label className="flex flex-col">
              <span className={filterLegendClass}>Мій рівень досвіду</span>
              <select
                data-testid="project-level"
                value={experienceLevel ?? ''}
                onChange={(e) =>
                  setExperienceLevel(
                    isExperienceLevel(e.target.value) ? e.target.value : null,
                  )
                }
                aria-describedby="project-level-hint"
                className={fieldClass}
              >
                <option value="">Будь-який</option>
                {EXPERIENCE_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {EXPERIENCE_LABELS[level]}
                  </option>
                ))}
              </select>
            </label>
            <p
              id="project-level-hint"
              className="mt-1.5 text-xs text-muted-strong"
            >
              Покажемо проєкти, на які можна подати запит із цим рівнем
            </p>
          </div>

          {/* Сфери: можна обрати кілька — покажемо проєкти з будь-якою з них */}
          {categoryItems.length > 0 && (
            <fieldset className="min-w-0">
              <legend className={filterLegendClass}>Сфери</legend>
              <ul
                className="flex flex-wrap gap-1.5"
                data-testid="category-filter"
              >
                {shownCategories.map((item) => {
                  const isSelected = categories.includes(item.key)
                  return (
                    <li key={item.key} className="min-w-0">
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => toggleCategory(item.key)}
                        className={`inline-flex min-h-7 max-w-full cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-left text-xs text-black transition-colors ${
                          isSelected
                            ? 'border-main bg-main font-medium'
                            : 'border-main-light bg-white hover:border-main-border hover:bg-main-faint'
                        }`}
                      >
                        {isSelected && (
                          <Check
                            aria-hidden="true"
                            className="size-3.5 shrink-0"
                          />
                        )}
                        {item.name}
                      </button>
                    </li>
                  )
                })}
              </ul>
              {categoryItems.length > shownCategories.length ||
              isAllCategoriesShown ? (
                <button
                  type="button"
                  onClick={() => setIsAllCategoriesShown((shown) => !shown)}
                  aria-expanded={isAllCategoriesShown}
                  className="mt-2 cursor-pointer text-sm text-muted-strong underline underline-offset-2 hover:text-black"
                >
                  {isAllCategoriesShown
                    ? 'Згорнути'
                    : `Усі сфери (${categoryItems.length})`}
                </button>
              ) : null}
            </fieldset>
          )}
          {isCategoriesError && (
            <p className="text-xs text-danger-strong">
              Не вдалося завантажити сфери проєктів.
            </p>
          )}
        </aside>

        <section aria-label="Проєкти" className="flex min-w-0 flex-col gap-4">
          {/* Скільки знайдено й скидання — над сіткою, щоб було видно, що фільтри діють */}
          {(hasFilters || (data && !isLoading)) && (
            <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
              {data && !isLoading && (
                <p
                  data-testid="projects-total"
                  className={`text-sm text-muted-strong transition-opacity ${
                    isPlaceholderData ? 'opacity-50' : ''
                  }`}
                >
                  {hasFilters ? 'Знайдено' : 'Усього'} {data.total}{' '}
                  {pluralUk(data.total, 'проєкт', 'проєкти', 'проєктів')}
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
                title="Не вдалося завантажити проєкти"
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
          ) : !isLoading && projects.length === 0 ? (
            <div data-testid="empty-state" className={cardClass}>
              <EmptyNote
                title="Проєктів не знайдено"
                text={
                  hasFilters
                    ? 'Спробуйте змінити пошук або фільтри.'
                    : 'Зараз немає актуальних проєктів. Зазирніть трохи згодом.'
                }
              >
                {hasFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="mt-2 h-10 cursor-pointer rounded-full border border-main/40 bg-main-light px-5 text-sm font-medium text-black hover:bg-main-light-hover"
                  >
                    Скинути фільтри
                  </button>
                )}
              </EmptyNote>
            </div>
          ) : (
            <>
              <ul
                aria-busy={isPlaceholderData}
                className={`grid grid-cols-1 gap-4 transition-opacity sm:grid-cols-2 xl:grid-cols-3 ${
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

              {!isLoading && data && (
                <p
                  data-testid="projects-count"
                  aria-live="polite"
                  className={`mt-2 text-center text-xs text-muted-strong transition-opacity ${
                    isPlaceholderData ? 'opacity-50' : ''
                  }`}
                >
                  Показано {projects.length} з {data.total}
                </p>
              )}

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
    </div>
  )
}

export default ProjectsCatalogPage

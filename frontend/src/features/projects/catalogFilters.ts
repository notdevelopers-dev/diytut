import { EXPERIENCE_LABELS, isProjectCategory } from '@/features/projects/utils'
import { SEARCH_MAX_LENGTH } from '@/lib/search'
import type { ExperienceLevel, ProjectCategory } from '@/types/project'

/** Межа проміжку з полів форми: «2026-12-05» і «10:00» (час необов'язковий) */
export interface PeriodEdge {
  date: string
  time: string
}

export const EMPTY_EDGE: PeriodEdge = { date: '', time: '' }

/** Раніші роки в фільтрі — це недонабраний рік, а не справжня межа */
const MIN_FILTER_YEAR = 2000

/** Поки рік набирають, поле дати віддає проміжні «0002-…», «0020-…»: це ще не межа */
export const isCompleteDate = (date: string) =>
  date !== '' && Number(date.slice(0, 4)) >= MIN_FILTER_YEAR

export const isExperienceLevel = (value: string): value is ExperienceLevel =>
  Object.hasOwn(EXPERIENCE_LABELS, value)

/**
 * Фільтри каталогу проєктів так, як їх тримає форма. Вони ж лежать в адресі сторінки:
 * посиланням можна поділитися, а «Назад» зі сторінки проєкту повертає ті самі фільтри.
 */
export interface CatalogFilters {
  /** Рядок пошуку як є: текст і #хештеги */
  query: string
  cityId: number | null
  categories: ProjectCategory[]
  periodStart: PeriodEdge
  periodEnd: PeriodEdge
  /** true — лише 18+, false — лише відкриті для неповнолітніх, null — усі */
  isAdultOnly: boolean | null
  /** Рівень волонтера: проєкти, на які з ним можна подати заявку */
  experienceLevel: ExperienceLevel | null
}

/** Ліміт бекенду для city_id (app.routers.projects) */
const MAX_INT32 = 2_147_483_647

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

/** Справжня календарна дата: «2026-02-30» поле дати показало б порожнім */
const isValidDate = (date: string) => {
  if (!DATE_PATTERN.test(date) || !isCompleteDate(date)) return false
  const parsed = new Date(`${date}T00:00:00Z`)
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === date
  )
}

/** Межа з адреси: «2026-12-05» або «2026-12-05T10:00»; решту відкидаємо */
const parseEdge = (value: string | null): PeriodEdge => {
  const [date = '', time = ''] = value?.split('T') ?? []
  if (!isValidDate(date)) return EMPTY_EDGE
  return { date, time: TIME_PATTERN.test(time) ? time : '' }
}

const edgeParam = ({ date, time }: PeriodEdge) => {
  if (!isCompleteDate(date)) return null
  return time ? `${date}T${time}` : date
}

/**
 * Фільтри з адреси сторінки. Невідомі й некоректні значення пропускаємо, щоб давнє чи
 * обрізане посилання не дало 422, а відкрило каталог без цього фільтра.
 */
export const parseCatalogFilters = (
  params: URLSearchParams,
): CatalogFilters => {
  const cityId = Number(params.get('city_id'))
  const adult = params.get('is_adult_only')
  const level = params.get('experience_level') ?? ''
  return {
    // Довший запит бекенд відхилив би з 422: обрізаємо, як поле пошуку (maxLength)
    query: params.get('q')?.trim().slice(0, SEARCH_MAX_LENGTH) ?? '',
    cityId:
      Number.isInteger(cityId) && cityId > 0 && cityId <= MAX_INT32
        ? cityId
        : null,
    // Сфери приходять і як ?categories=a&categories=b, і як ?categories=a,b
    categories: [
      ...new Set(
        params
          .getAll('categories')
          .flatMap((value) => value.split(','))
          .filter(isProjectCategory),
      ),
    ],
    periodStart: parseEdge(params.get('from')),
    periodEnd: parseEdge(params.get('to')),
    isAdultOnly:
      adult === 'true' || adult === 'false' ? adult === 'true' : null,
    experienceLevel: isExperienceLevel(level) ? level : null,
  }
}

/** Фільтри → параметри адреси; незаповнених фільтрів в адресі немає */
export const catalogSearchParams = (filters: CatalogFilters) => {
  const params = new URLSearchParams()
  if (filters.query) params.set('q', filters.query)
  if (filters.cityId !== null) params.set('city_id', String(filters.cityId))
  for (const category of filters.categories) {
    params.append('categories', category)
  }
  const from = edgeParam(filters.periodStart)
  if (from) params.set('from', from)
  const to = edgeParam(filters.periodEnd)
  if (to) params.set('to', to)
  if (filters.isAdultOnly !== null) {
    params.set('is_adult_only', String(filters.isAdultOnly))
  }
  if (filters.experienceLevel) {
    params.set('experience_level', filters.experienceLevel)
  }
  return params
}

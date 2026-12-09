import { useMemo } from 'react'
import { useCities } from '@/features/cities/hooks'
import { useCategories } from '@/features/projects/hooks'

/** Назви міст і сфер для карток: обидва списки кешуються на всю сесію */
export const useLookups = () => {
  const { cities } = useCities()
  const { data: categoryItems = [] } = useCategories()
  return {
    cityNames: useMemo(
      () => new Map(cities.map((city) => [city.id, city.name])),
      [cities],
    ),
    categoryNames: useMemo(
      () => new Map(categoryItems.map((item) => [item.key, item.name])),
      [categoryItems],
    ),
  }
}

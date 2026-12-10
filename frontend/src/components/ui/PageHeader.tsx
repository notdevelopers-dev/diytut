import type { ReactNode } from 'react'
import { pageContainerClass } from './cardStyles.ts'

/**
 * Другорядний текст на кремовому тлі: темніший за звичний #5F6F82, щоб контраст
 * лишався не меншим за 4,5:1
 */
export const pageHeaderMutedClass = 'text-muted-cream'

/**
 * Кремова шапка сторінки під меню сайту: заголовок і головне про сторінку (хто це, який
 * проєкт). Замість жовтої смуги з назвою розділу, яка дублювала справжній заголовок.
 * Ширина вмісту — як у карток нижче (pageContainerClass).
 */
export const PageHeader = ({
  children,
  label,
}: {
  children: ReactNode
  /** Назва області для читачів екрана, якщо заголовок усередині її не описує */
  label?: string
}) => (
  <div
    role={label ? 'region' : undefined}
    aria-label={label}
    className="border-b border-info bg-cream"
  >
    <div className={`${pageContainerClass} flex flex-col gap-3 py-5 sm:py-6`}>
      {children}
    </div>
  </div>
)

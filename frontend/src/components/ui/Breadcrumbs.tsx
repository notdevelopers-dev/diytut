import { ChevronLeft } from 'lucide-react'
import { Link } from 'react-router-dom'
import { pageHeaderMutedClass } from './PageHeader'

export interface BreadcrumbItem {
  label: string
  /** Без посилання — поточна сторінка (останній пункт) */
  to?: string
}

/**
 * Навігаційний ланцюжок у кремовій шапці сторінки: «Проєкти організації › Заявки». Якщо
 * поточна сторінка й так у заголовку, передайте лише батьківський пункт — він стане
 * посиланням «‹ Назад до …»
 */
export const Breadcrumbs = ({ items }: { items: BreadcrumbItem[] }) => {
  const [only] = items
  if (items.length === 1 && only.to) {
    return (
      <nav aria-label="Навігаційний ланцюжок" className="text-sm">
        <Link
          to={only.to}
          className={`inline-flex items-center gap-1 underline-offset-2 hover:text-black hover:underline ${pageHeaderMutedClass}`}
        >
          <ChevronLeft aria-hidden="true" className="-ml-1 size-4" />
          {only.label}
        </Link>
      </nav>
    )
  }
  return (
    <nav aria-label="Навігаційний ланцюжок" className="text-sm">
      <ol
        className={`flex flex-wrap items-center gap-1.5 ${pageHeaderMutedClass}`}
      >
        {items.map((item, index) => (
          // Назва чернетки може збігтися з назвою розділу: ключ — за позицією
          <li key={index} className="flex items-center gap-1.5">
            {index > 0 && <span aria-hidden="true">›</span>}
            {item.to ? (
              <Link
                to={item.to}
                className={`underline-offset-2 hover:text-black hover:underline ${pageHeaderMutedClass}`}
              >
                {item.label}
              </Link>
            ) : (
              <span aria-current="page" className="text-black">
                {item.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  )
}

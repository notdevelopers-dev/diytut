import { Link } from 'react-router-dom'
import { pageHeaderMutedClass } from './PageHeader'

export interface BreadcrumbItem {
  label: string
  /** Без посилання — поточна сторінка (останній пункт) */
  to?: string
}

/** Навігаційний ланцюжок у кремовій шапці сторінки: «Проєкти організації › Заявки» */
export const Breadcrumbs = ({ items }: { items: BreadcrumbItem[] }) => (
  <nav aria-label="Навігаційний ланцюжок" className="text-sm">
    <ol
      className={`flex flex-wrap items-center gap-1.5 ${pageHeaderMutedClass}`}
    >
      {items.map((item, index) => (
        <li key={item.label} className="flex items-center gap-1.5">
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

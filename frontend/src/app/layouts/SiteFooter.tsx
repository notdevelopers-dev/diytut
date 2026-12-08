import { Link } from 'react-router-dom'
import { pageContainerClass } from '@/components/ui/cardStyles'
import { getStaticPage } from '@/content/staticPages'
import { SUPPORT_EMAIL } from '@/features/organizations/utils'

/**
 * Багатоколонковий футер (SCRUM-135, SCRUM-157): назви колонок — з макета Figma,
 * посилання — із задачі. Біле тло й тонка лінія зверху, як у шапки сайту.
 */
const FOOTER_COLUMNS: { title: string; paths: string[] }[] = [
  { title: 'Про платформу', paths: ['/guide', '/about', '/how-it-works'] },
  {
    title: 'Спільнота',
    paths: ['/about-volunteering', '/about-organizations'],
  },
  { title: 'Підтримка', paths: ['/faq', '/contacts'] },
  { title: 'Юридична інформація', paths: ['/terms'] },
]

// Рік для рядка про авторські права (рахуємо один раз, не під час кожного рендеру)
const CURRENT_YEAR = new Date().getFullYear()

const headingClass = 'text-sm font-semibold text-black'
const linkClass =
  'text-sm text-muted-strong no-underline transition-colors hover:text-black hover:underline'

export const SiteFooter = () => (
  <footer className="w-full border-t border-main-light bg-white">
    <div className={`${pageContainerClass} flex flex-col gap-8 py-10`}>
      <div className="grid grid-cols-1 gap-x-8 gap-y-8 min-[400px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-[repeat(4,minmax(0,1fr))_max-content]">
        {FOOTER_COLUMNS.map((column) => (
          <nav
            key={column.title}
            aria-label={column.title}
            className="flex flex-col gap-3"
          >
            <h2 className={headingClass}>{column.title}</h2>
            <ul className="flex flex-col gap-2">
              {column.paths.map((path) => (
                <li key={path}>
                  <Link to={path} className={linkClass}>
                    {getStaticPage(path)?.linkLabel ?? path}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}

        <div className="flex flex-col gap-3">
          <h2 className={headingClass}>Зв’язок</h2>
          <a
            href={`mailto:${SUPPORT_EMAIL}`}
            className={`${linkClass} break-words`}
          >
            {SUPPORT_EMAIL}
          </a>
        </div>
      </div>

      <p className="border-t border-main-light pt-6 text-sm text-muted-strong">
        © {CURRENT_YEAR} ДійТут
      </p>
    </div>
  </footer>
)

export default SiteFooter

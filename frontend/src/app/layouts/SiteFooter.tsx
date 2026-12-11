import { Link } from 'react-router-dom'
import { getStaticPage } from '@/content/staticPages'
import { SUPPORT_EMAIL } from '@/features/organizations/utils'

/**
 * Багатоколонковий футер (SCRUM-135, SCRUM-157). Назви колонок і кольори — з макета
 * Figma (світло-блакитна смуга, жовта лінія зверху, сірий текст); посилання — із задачі.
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

// Пошта команди проєкту, у футері під поштою підтримки
const TEAM_EMAIL = 'team@notdevelopers.dev'

// Рік для рядка про авторські права (рахуємо один раз, не під час кожного рендеру)
const CURRENT_YEAR = new Date().getFullYear()

export const SiteFooter = () => (
  <footer className="w-full border-t-2 border-info bg-main-light">
    <div className="grid grid-cols-1 gap-x-8 gap-y-6 px-8 py-8 min-[400px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-[repeat(4,minmax(0,1fr))_max-content]">
      {FOOTER_COLUMNS.map((column) => (
        <nav
          key={column.title}
          aria-label={column.title}
          className="flex flex-col gap-2"
        >
          <h2 className="text-base font-medium text-muted">{column.title}</h2>
          <ul className="flex flex-col gap-1.5">
            {column.paths.map((path) => (
              <li key={path}>
                <Link
                  to={path}
                  className="text-sm text-[#5F6F82] no-underline transition-colors hover:text-main"
                >
                  {getStaticPage(path)?.linkLabel ?? path}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ))}

      <div className="flex flex-col gap-2">
        <h2 className="text-base font-medium text-muted">Зв’язок</h2>
        <a
          href={`mailto:${SUPPORT_EMAIL}`}
          className="text-sm break-words text-[#5F6F82] no-underline transition-colors hover:text-main"
        >
          {SUPPORT_EMAIL}
        </a>
        <a
          href={`mailto:${TEAM_EMAIL}`}
          className="mt-1 text-sm break-words text-[#5F6F82] no-underline transition-colors hover:text-main"
        >
          {TEAM_EMAIL}
        </a>
        <p className="text-sm text-[#5F6F82]">© {CURRENT_YEAR} ДійТут</p>
      </div>
    </div>
  </footer>
)

export default SiteFooter

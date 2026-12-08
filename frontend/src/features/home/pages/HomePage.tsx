import { useMemo } from 'react'
import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { actionButtonClass, pageContainerClass } from '@/components/ui'
import { Accordion } from '@/components/ui/Accordion'
import { useAuth } from '@/features/auth/hooks'
import { useCities } from '@/features/cities/hooks'
import { OrganizationCard } from '@/features/organizations/components/OrganizationCard'
import {
  ProjectCard,
  ProjectCardSkeleton,
} from '@/features/projects/components/ProjectCard'
import { useCategories, useOrganizationNames } from '@/features/projects/hooks'
import { FAQ_ITEMS } from '../faq'
import {
  SHOWCASE_SIZE,
  useShowcaseOrganizations,
  useShowcaseProjects,
  useStats,
} from '../hooks'

/** Лічильник у банері: велике число й підпис під ним */
const StatCard = ({
  label,
  value,
}: {
  label: string
  value: number | undefined
}) => (
  <div className="flex flex-col gap-0.5 rounded-xl border border-info bg-white px-5 py-4">
    <dd className="order-first text-3xl font-bold text-black tabular-nums sm:text-4xl">
      {value === undefined ? '…' : value.toLocaleString('uk-UA')}
    </dd>
    <dt className="text-sm text-muted-cream">{label}</dt>
  </div>
)

/** Заголовок блоку вітрини з посиланням на весь каталог */
const ShowcaseHeader = ({
  title,
  to,
  linkLabel,
}: {
  title: string
  to: string
  linkLabel: string
}) => (
  <div className="flex flex-wrap items-end justify-between gap-2">
    <h2 className="text-2xl font-bold text-black">{title}</h2>
    <Link
      to={to}
      className="inline-flex items-center gap-1 text-sm font-medium text-black no-underline hover:text-main hover:underline"
    >
      {linkLabel}
      <ArrowRight aria-hidden="true" className="size-4" />
    </Link>
  </div>
)

const Section = ({ children }: { children: ReactNode }) => (
  <section className={`${pageContainerClass} flex flex-col gap-4`}>
    {children}
  </section>
)

/** Порожній чи помилковий стан вітрини: тихий рядок, а не окрема картка */
const showcaseNoteClass =
  'rounded-xl border border-dashed border-main-border px-4 py-6 text-center text-sm text-muted-strong'

/**
 * Головна сторінка (SCRUM-134): відкривається першою й за кліком на логотип.
 * Кремовий банер із лічильниками; гостям і волонтерам без організації — ще й заклики.
 * Далі вітрина з 3 проєктів і 3 організацій та FAQ.
 */
export const HomePage = () => {
  const navigate = useNavigate()
  const { isAuthenticated, isProfileComplete, user } = useAuth()
  const isRegistered = isAuthenticated && isProfileComplete

  const { data: stats, isError: isStatsError } = useStats()
  const projectsQuery = useShowcaseProjects()
  const organizationsQuery = useShowcaseOrganizations()
  const { data: organizationNames } = useOrganizationNames()
  const { cities } = useCities()
  const { data: categoryItems = [] } = useCategories()

  const cityNames = useMemo(
    () => new Map(cities.map((city) => [city.id, city.name])),
    [cities],
  )
  const categoryNames = useMemo(
    () => new Map(categoryItems.map((item) => [item.key, item.name])),
    [categoryItems],
  )

  // Герой бачать гості й волонтери без організації (ні власники, ні учасники)
  const showHero = !isRegistered || !user?.organization

  // Куди ведуть заклики залежно від стану входу (критерій приймання):
  // гість — на вхід, анкету не заповнено — на завершення реєстрації,
  // зареєстрований волонтер — до каталогу проєктів, щоб обрати, де допомогти
  const volunteerTarget = isRegistered
    ? '/projects'
    : isAuthenticated
      ? '/register/complete'
      : '/login'
  // «Створити організацію»: зареєстрований волонтер створює одразу, інші — спершу реєстрація
  const createOrganizationTarget = isRegistered
    ? '/organization/create'
    : isAuthenticated
      ? '/register/complete'
      : '/login'

  return (
    <div className="flex flex-col gap-10 pb-12">
      <section
        aria-labelledby="home-title"
        className="border-b border-info bg-cream"
      >
        <div
          className={`${pageContainerClass} grid items-center gap-8 py-10 sm:py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]`}
        >
          <div className="flex flex-col gap-5">
            <h1
              id="home-title"
              className="font-head text-3xl leading-tight text-black sm:text-5xl"
            >
              {showHero
                ? 'Твоя допомога потрібна зараз. Дій тут.'
                : 'Що нового на ДійТут'}
            </h1>
            <p className="max-w-xl text-base text-muted-cream sm:text-lg">
              {showHero
                ? 'Знайди волонтерський проєкт у своєму місті чи онлайн — або збери команду для своєї організації.'
                : 'Свіжі проєкти й перевірені організації платформи.'}
            </p>
            {/* Заклики — гостям і волонтерам без організації (ні власникам, ні учасникам) */}
            {showHero && (
              <div className="flex flex-col gap-3 sm:flex-row">
                <button
                  type="button"
                  onClick={() => void navigate(volunteerTarget)}
                  className={`${actionButtonClass.primary} h-12 justify-center px-7 text-base`}
                >
                  Стати волонтером
                </button>
                <button
                  type="button"
                  onClick={() => void navigate(createOrganizationTarget)}
                  className="flex h-12 cursor-pointer items-center justify-center rounded-full border border-info bg-white px-7 text-base font-medium text-black transition-colors hover:bg-info/40"
                >
                  Створити організацію
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <dl
              aria-label="Статистика платформи"
              className="grid grid-cols-2 gap-3"
            >
              <StatCard
                label="волонтерів на платформі"
                value={stats?.volunteers_count}
              />
              <StatCard
                label="перевірених організацій"
                value={stats?.organizations_count}
              />
            </dl>
            {isStatsError && (
              <p className="text-sm text-muted-cream">
                Не вдалося завантажити статистику
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Вітрина: свіжі проєкти */}
      <Section>
        <ShowcaseHeader
          title="Свіжі проєкти"
          to="/projects"
          linkLabel="Усі проєкти"
        />
        {projectsQuery.isLoading ? (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: SHOWCASE_SIZE }, (_, i) => (
              <li key={i}>
                <ProjectCardSkeleton />
              </li>
            ))}
          </ul>
        ) : projectsQuery.data && projectsQuery.data.length > 0 ? (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {projectsQuery.data.map((project) => (
              <li key={project.id}>
                <ProjectCard
                  project={project}
                  organizationName={organizationNames?.get(
                    project.organization_id,
                  )}
                  categoryNames={categoryNames}
                  cityName={
                    project.city_id !== null
                      ? cityNames.get(project.city_id)
                      : undefined
                  }
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className={showcaseNoteClass}>
            {projectsQuery.isError
              ? 'Не вдалося завантажити проєкти'
              : 'Проєктів поки немає — вони з’являться тут щойно організації їх опублікують'}
          </p>
        )}
      </Section>

      {/* Вітрина: перевірені організації */}
      <Section>
        <ShowcaseHeader
          title="Організації"
          to="/organizations"
          linkLabel="Усі організації"
        />
        {organizationsQuery.data && organizationsQuery.data.length > 0 ? (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {organizationsQuery.data.map((organization) => (
              <li key={organization.id}>
                <OrganizationCard
                  organization={organization}
                  cityName={cityNames.get(organization.city_id)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className={showcaseNoteClass}>
            {organizationsQuery.isLoading
              ? 'Завантаження організацій...'
              : organizationsQuery.isError
                ? 'Не вдалося завантажити організації'
                : 'Організацій поки немає'}
          </p>
        )}
      </Section>

      {/* Часті запитання (SCRUM-134, Could) */}
      <Section>
        <ShowcaseHeader
          title="Часті запитання"
          to="/faq"
          linkLabel="Усі запитання"
        />
        <Accordion items={FAQ_ITEMS} />
      </Section>
    </div>
  )
}

export default HomePage

import { useEffect } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { Mail } from 'lucide-react'
import {
  actionButtonClass,
  cardClass,
  cardTitleClass,
  EmptyNote,
  PageHeader,
  pageContainerClass,
  pageHeaderMutedClass,
} from '@/components/ui'
import { Accordion } from '@/components/ui/Accordion'
import { getStaticPage, STATIC_PAGES } from '@/content/staticPages'
import { SUPPORT_EMAIL } from '@/features/organizations/utils'

const textLinkClass =
  'font-medium text-black underline underline-offset-2 hover:text-main'

/**
 * Шаблон текстової сторінки (SCRUM-135, SCRUM-157): кремова шапка із заголовком і
 * вступом, вміст із src/content/staticPages.ts — абзаци, списки, питання з відповідями
 * (акордеон) і посилання; збоку — інші такі сторінки й пошта підтримки.
 */
export const StaticPage = ({ path }: { path: string }) => {
  const page = getStaticPage(path)

  // Посилання у футері ведуть сюди з низу сторінки: відкриваємо нову сторінку з початку
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [path])

  if (!page) {
    return (
      <div className={`${pageContainerClass} py-8`}>
        <div className={cardClass}>
          <EmptyNote
            title="Сторінку не знайдено"
            text="Можливо, посилання застаріло."
          >
            <Link to="/" className={`${actionButtonClass.primary} mt-2`}>
              На головну
            </Link>
          </EmptyNote>
        </div>
      </div>
    )
  }

  return (
    <article className="pb-12">
      <PageHeader>
        <h1 className="font-head text-3xl text-black sm:text-4xl">
          {page.title}
        </h1>
        <p className={`max-w-3xl text-base sm:text-lg ${pageHeaderMutedClass}`}>
          {page.lead}
        </p>
      </PageHeader>

      <div
        className={`${pageContainerClass} mt-8 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_280px]`}
      >
        <div className="flex max-w-3xl min-w-0 flex-col gap-10">
          {page.sections.map((section) => (
            <section key={section.heading} className="flex flex-col gap-3">
              <h2 className="text-xl font-bold text-black sm:text-2xl">
                {section.heading}
              </h2>
              {section.paragraphs?.map((text) => (
                <p key={text} className="text-base leading-relaxed text-black">
                  {text}
                </p>
              ))}
              {section.items && (
                <ul className="flex flex-col gap-2">
                  {section.items.map((item) => (
                    <li
                      key={item}
                      className="flex gap-3 text-base leading-relaxed text-black"
                    >
                      <span
                        aria-hidden="true"
                        className="mt-2.5 size-2 shrink-0 rounded-full bg-main"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              )}
              {section.questions && (
                <Accordion
                  items={section.questions.map((item) => ({
                    id: item.id,
                    title: item.question,
                    content: item.answer,
                  }))}
                />
              )}
              {section.links && (
                <ul className="flex flex-col gap-2">
                  {section.links.map((link) => (
                    <li key={link.href}>
                      {link.href.startsWith('/') ? (
                        <Link to={link.href} className={textLinkClass}>
                          {link.label}
                        </Link>
                      ) : (
                        <a href={link.href} className={textLinkClass}>
                          {link.label}
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>

        {/* Інші текстові сторінки — щоб не повертатися до футера */}
        <aside className="flex flex-col gap-5 lg:sticky lg:top-4">
          {/* На телефоні ті самі посилання — у футері одразу нижче */}
          <nav
            aria-labelledby="static-pages-nav"
            className={`${cardClass} max-lg:hidden`}
          >
            <h2 id="static-pages-nav" className={cardTitleClass}>
              Довідка
            </h2>
            <ul className="-mx-2 flex flex-col">
              {STATIC_PAGES.map((item) => (
                <li key={item.path}>
                  <NavLink
                    to={item.path}
                    className={({ isActive }) =>
                      `block rounded-lg px-2 py-1.5 text-sm no-underline transition-colors ${
                        isActive
                          ? 'bg-main-light font-medium text-black'
                          : 'text-muted-strong hover:bg-main-faint hover:text-black'
                      }`
                    }
                  >
                    {item.title}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
          <section aria-labelledby="static-pages-support" className={cardClass}>
            <h2 id="static-pages-support" className={cardTitleClass}>
              Не знайшли відповіді?
            </h2>
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="flex min-w-0 items-start gap-2 text-sm text-black no-underline hover:text-main hover:underline"
            >
              <Mail
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-strong"
              />
              {/* Переносимо після «@», а не посеред слова */}
              <span className="min-w-0">
                {SUPPORT_EMAIL.split('@')[0]}@<wbr />
                {SUPPORT_EMAIL.split('@')[1]}
              </span>
            </a>
          </section>
        </aside>
      </div>
    </article>
  )
}

export default StaticPage

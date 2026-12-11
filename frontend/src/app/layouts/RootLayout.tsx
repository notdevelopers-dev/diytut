import { useEffect, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { SiteFooter } from '@/app/layouts/SiteFooter'
import { Menu, RotateCw, X } from 'lucide-react'
import clockIcon from '@/assets/icons/clock.svg'
import addOrganizationIcon from '@/assets/icons/menu/add-organization.svg'
import logoutIcon from '@/assets/icons/menu/logout.svg'
import profileIcon from '@/assets/icons/menu/profile.svg'
import settingsIcon from '@/assets/icons/menu/settings.svg'
import { HeaderSearch } from '@/app/layouts/HeaderSearch'
import { Logo } from '@/components/ui/Logo'
import {
  actionButtonClass,
  chipClass,
  pageContainerClass,
} from '@/components/ui/cardStyles'
import { NotificationBell } from '@/features/notifications'
import { useAuth } from '@/features/auth/hooks'
import {
  canEditOrganization,
  getMembershipRoleLabel,
  getOrgStatusLabel,
} from '@/features/organizations/utils'
import {
  changeAccount,
  setProfileMode,
  switchToOrganization,
  useActiveOrganization,
  useProfileMode,
} from '@/features/users/profileMode'
import { UserAvatar } from '@/components/ui/UserAvatar'
import {
  OrgAvatarIcon,
  OrganizationAvatar,
} from '@/components/ui/OrganizationAvatar'
import type { OrgAvatar } from '@/types/organization'

/** Аватарка організації в пункті меню: синя іконка, як решта іконок меню */
const orgMenuIcon = (avatar: OrgAvatar) => (
  <OrgAvatarIcon avatar={avatar} size={22} className="text-main" />
)

/** Пункт меню: широка кнопка з іконкою в блакитному квадратику й стрілкою праворуч */
const MenuItem = ({
  icon,
  label,
  onClick,
  isActive = false,
  disabled = false,
  note,
  title,
}: {
  /** Рядок — адреса картинки; елемент — готова іконка (напр. аватарка організації) */
  icon: string | ReactElement
  label: string
  onClick?: () => void
  isActive?: boolean
  disabled?: boolean
  note?: string
  title?: string
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    title={title}
    aria-current={isActive ? 'page' : undefined}
    className={`group flex min-h-14 w-full items-center gap-3 rounded-2xl border px-3 py-2 text-left text-base transition-colors ${
      isActive
        ? 'border-main bg-main-light text-black'
        : 'border-transparent text-black hover:border-main-light hover:bg-white'
    } ${disabled ? 'cursor-not-allowed opacity-50 hover:border-transparent hover:bg-transparent' : 'cursor-pointer'}`}
  >
    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-main-light">
      {typeof icon === 'string' ? (
        <img src={icon} alt="" width={22} height={22} />
      ) : (
        icon
      )}
    </span>
    <span className="flex flex-1 flex-col">
      <span className="font-medium">{label}</span>
      {note && <span className="text-xs text-muted-strong">{note}</span>}
    </span>
    {!disabled && (
      <span
        aria-hidden="true"
        className="text-2xl leading-none text-main transition-transform group-hover:translate-x-0.5"
      >
        ›
      </span>
    )}
  </button>
)

/** Підпис групи пунктів меню */
const MenuSection = ({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) => (
  <section className="flex flex-col gap-1">
    <h3 className="px-3 pb-1 text-xs font-semibold tracking-wider text-muted-strong uppercase">
      {title}
    </h3>
    {children}
  </section>
)

/**
 * Розділи сайту в шапці: шлях, назва (коротка — коли місця мало) і заливка активного.
 * Каталоги зберігають кольори з Figma: проєкти — жовті, організації — блакитні
 */
interface Section {
  to: string | null
  label: string
  shortLabel: string
  activeTone: string
}

const SITE_SECTIONS: Section[] = [
  {
    to: '/projects',
    label: 'Актуальні проєкти',
    shortLabel: 'Актуальні проєкти',
    activeTone: 'bg-info',
  },
  {
    to: '/organizations',
    label: 'Організації',
    shortLabel: 'Організації',
    activeTone: 'bg-main',
  },
]

// Режим організації: вкладки панелі організації (FE-201)
const ORGANIZATION_SECTIONS: Section[] = [
  {
    to: '/organization/dashboard',
    label: 'Проєкти організації',
    shortLabel: 'Наші проєкти',
    activeTone: 'bg-main-light ring-1 ring-inset ring-main',
  },
  {
    to: '/organization/dashboard?tab=members',
    label: 'Учасники організації',
    shortLabel: 'Учасники',
    activeTone: 'bg-main-light ring-1 ring-inset ring-main',
  },
]

/** Пігулка розділу в шапці; активна — із заливкою розділу */
const navPillClass =
  'flex h-9 shrink-0 items-center rounded-full px-4 text-sm font-medium whitespace-nowrap no-underline transition-colors'

/**
 * Розкладка шапки: з якої ширини все в один рядок. У режимі організації розділів удвічі
 * більше, тож вони лишаються окремим рядком до xl, інакше пошуку не лишається місця
 */
const HEADER_LAYOUT = {
  site: {
    row: 'lg:flex-nowrap lg:gap-x-6',
    nav: 'lg:order-2 lg:w-auto lg:flex-nowrap',
    search: 'lg:order-3 lg:ml-auto lg:max-w-[320px]',
    actions: 'lg:order-4',
  },
  organization: {
    row: 'xl:flex-nowrap xl:gap-x-6',
    nav: 'xl:order-2 xl:w-auto xl:flex-nowrap',
    search: 'xl:order-3 xl:ml-auto xl:max-w-[280px]',
    actions: 'xl:order-4',
  },
} as const

export const RootLayout = () => {
  const {
    isAuthenticated,
    isProfileComplete,
    isLoading: isAuthLoading,
    isUnknown: isAuthUnknown,
    isFetching: isAuthFetching,
    user,
    logout,
    refresh: refreshAuth,
  } = useAuth()
  // Увійшов через Google, але анкету ще не заповнив: профіль, меню й сповіщення
  // йому ще недоступні, тож у шапці лише кнопка завершення реєстрації
  const isRegistered = isAuthenticated && isProfileComplete
  const navigate = useNavigate()
  const location = useLocation()
  const [isMenuOpen, setIsMenuOpen] = useState(false)

  // Esc закриває меню
  useEffect(() => {
    if (!isMenuOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMenuOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isMenuOpen])

  const handleLogout = () => {
    setIsMenuOpen(false)
    // Наступний вхід завжди починається з профілю волонтера
    setProfileMode('volunteer')
    logout()
    void navigate('/login')
  }

  // Режим профілю (волонтер / організація) — лише інтерфейс
  const isOrgMode = useProfileMode() === 'organization'
  const switchToVolunteer = () => {
    setProfileMode('volunteer')
    goTo('/profile')
  }
  // Режим організації саме цієї організації (їх може бути кілька, SCRUM-158)
  const openOrganization = (organizationId: number) => {
    switchToOrganization(organizationId)
    goTo('/profile')
  }

  // Перехід із меню: закриваємо панель і відкриваємо сторінку
  const goTo = (path: string, state?: unknown) => {
    setIsMenuOpen(false)
    void navigate(path, state ? { state } : undefined)
  }

  // Активна організація й усі організації користувача (для перемикання)
  const { organization: org, organizations } = useActiveOrganization()
  const otherOrganizations = organizations.filter((o) => o.id !== org?.id)

  const hasOrgSections = isOrgMode && org != null
  const sections = hasOrgSections
    ? [...SITE_SECTIONS, ...ORGANIZATION_SECTIONS]
    : SITE_SECTIONS
  const layout = HEADER_LAYOUT[hasOrgSections ? 'organization' : 'site']

  // Адмін-панель — робочий інтерфейс: футер сайту там не потрібен, панель іде до низу екрана
  const hideFooter = location.pathname.startsWith('/admin')

  return (
    // Сітка «шапка / вміст / футер»: вміст займає решту екрана, і сторінка може
    // розтягнутися на всю цю висоту (min-h-full) без підрахунку висот шапки й футера.
    // overflow-x-clip, а не hidden: hidden робить обгортку контейнером прокрутки,
    // і sticky всередині сторінок (бічна панель адмінки) перестає працювати
    <div className="relative grid min-h-screen grid-cols-[minmax(0,1fr)] grid-rows-[auto_1fr_auto] bg-main-faint overflow-x-clip">
      {/* 1. Шапка сайту */}
      <header className="w-full border-b border-main-light bg-white">
        {/* Один рядок на широкому екрані: логотип, розділи, пошук, сповіщення, профіль і меню.
            Вужче розділи переходять на окремий рядок, а на телефоні — ще й пошук */}
        <div
          className={`${pageContainerClass} flex flex-wrap items-center gap-x-3 gap-y-3 py-3 sm:gap-x-4 ${layout.row}`}
        >
          <div className="order-1 shrink-0">
            <Logo />
          </div>

          {/* Розділи сайту; у режимі організації до каталогів додаються її власні */}
          <nav
            aria-label="Розділи"
            className={`order-4 flex w-full flex-wrap items-center gap-1.5 ${layout.nav}`}
          >
            {sections.map((item, index) => {
              // Між каталогами й розділами організації — тонкий роздільник
              const divider = index === SITE_SECTIONS.length && (
                <span
                  aria-hidden="true"
                  className="mx-1 hidden h-5 w-px bg-main-light sm:block"
                />
              )
              // Коротка назва: повну («Проєкти організації») підказує title
              const label = item.shortLabel
              // Кнопка без сторінки — заглушка
              if (!item.to) {
                return (
                  <span key={item.label} className="contents">
                    {divider}
                    <span
                      aria-disabled="true"
                      title={`${item.label}: сторінка з’явиться незабаром`}
                      className={`${navPillClass} cursor-default text-muted`}
                    >
                      {label}
                    </span>
                  </span>
                )
              }
              // Шлях разом із ?tab=…: «Учасники» і «Проєкти» — вкладки однієї сторінки
              const [itemPath, itemQuery = ''] = item.to.split('?')
              const currentTab = new URLSearchParams(location.search).get('tab')
              const itemTab = new URLSearchParams(itemQuery).get('tab')
              // Без ?tab — перша вкладка («Проєкти»): кнопки панелі не світяться разом
              const isActive =
                location.pathname.startsWith(itemPath) &&
                (currentTab ?? 'projects') === (itemTab ?? 'projects')
              return (
                <span key={item.to} className="contents">
                  {divider}
                  <Link
                    to={item.to}
                    title={item.label === label ? undefined : item.label}
                    aria-current={isActive ? 'page' : undefined}
                    className={`${navPillClass} ${
                      isActive
                        ? `${item.activeTone} text-black`
                        : 'text-muted-strong hover:bg-main-light hover:text-black'
                    }`}
                  >
                    {label}
                  </Link>
                </span>
              )
            })}
          </nav>

          <HeaderSearch
            className={`order-3 w-full sm:order-2 sm:w-auto sm:min-w-0 sm:flex-1 ${layout.search}`}
          />

          <div
            className={`order-2 ml-auto flex shrink-0 items-center gap-2 sm:order-3 sm:ml-0 ${layout.actions}`}
          >
            {/* Дзвіночок сповіщень — лише для тих, хто увійшов */}
            <NotificationBell />
            {isRegistered ? (
              <>
                {/* Аватар: відкриває профіль чи кабінет організації */}
                <Link
                  to="/profile"
                  aria-label={isOrgMode ? 'Кабінет організації' : 'Мій профіль'}
                  title={isOrgMode ? 'Кабінет організації' : 'Мій профіль'}
                  className="flex shrink-0 rounded-full ring-main/40 transition hover:ring-2"
                >
                  {/* У режимі організації — її іконка, як у картці меню, а не особистий аватар */}
                  {isOrgMode ? (
                    <OrganizationAvatar
                      avatar={org?.avatar ?? 'truck'}
                      size={40}
                    />
                  ) : (
                    <UserAvatar
                      userId={user?.id}
                      size={40}
                      className="size-10"
                    />
                  )}
                </Link>
                {/* Жовта кнопка меню (☰) */}
                <button
                  type="button"
                  onClick={() => setIsMenuOpen(true)}
                  className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-info text-black transition-colors hover:bg-info/80"
                  aria-label="Відкрити меню"
                >
                  <Menu aria-hidden="true" className="size-5" />
                </button>
              </>
            ) : isAuthenticated ? (
              <Link
                to="/register/complete"
                className={`${actionButtonClass.primary} px-4`}
              >
                Завершити реєстрацію
              </Link>
            ) : isAuthUnknown ? (
              // /auth/me не відповів (429, 5xx, мережа): сесія, можливо, дійсна, тож не
              // «Увійти», а повтор перевірки
              <button
                type="button"
                onClick={() => void refreshAuth()}
                disabled={isAuthFetching}
                title="Не вдалося перевірити вхід. Спробувати ще"
                aria-label="Не вдалося перевірити вхід. Спробувати ще"
                className={`${actionButtonClass.secondary} disabled:cursor-wait disabled:opacity-60`}
              >
                <RotateCw aria-hidden="true" className="size-4" />
                {isAuthFetching ? 'Завантаження…' : 'Спробувати ще'}
              </button>
            ) : isAuthLoading ? null : (
              // «Увійти» — лише коли /auth/me відповів 401; поки чекаємо, кнопки немає,
              // інакше вона мигне й зміниться на аватар
              <Link to="/login" className={actionButtonClass.primary}>
                Увійти
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* 2. Основний вміст сайту */}
      <main className="w-full">
        <Outlet />
      </main>

      {/* 3. Багатоколонковий футер; притиснутий донизу сіткою: рядок вмісту займає решту екрана */}
      {!hideFooter && <SiteFooter />}

      {/* 4. Бургер-меню за макетом Figma («burger profile») */}
      {isMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/30 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsMenuOpen(false)
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="menu-title"
            className="relative flex h-dvh w-full max-w-[420px] flex-col bg-main-faint shadow-2xl"
          >
            {/* Шапка меню: «Меню» і хрестик */}
            <div className="flex items-center justify-between border-b border-main-light bg-white px-5 py-4">
              <h2
                id="menu-title"
                className="font-head text-2xl font-normal text-black"
              >
                Меню
              </h2>
              <button
                type="button"
                onClick={() => setIsMenuOpen(false)}
                aria-label="Закрити меню"
                className="flex size-10 cursor-pointer items-center justify-center rounded-full bg-main-light text-black transition-colors hover:bg-main-light-hover"
              >
                <X aria-hidden="true" className="size-5" />
              </button>
            </div>

            {/* Вміст прокручується, «Вийти» завжди видно внизу */}
            {isOrgMode && org ? (
              <div className="flex flex-1 flex-col gap-6 overflow-y-auto px-5 py-6">
                {/* Картка організації */}
                <div className="flex items-center gap-4 rounded-2xl border border-main-light bg-white p-4">
                  <OrganizationAvatar avatar={org.avatar} size={56} />
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="truncate text-lg font-semibold text-black">
                      {org.name}
                    </span>
                    <span className="truncate text-sm text-muted-strong">
                      {getMembershipRoleLabel(org)}
                      {getOrgStatusLabel(org.status) &&
                        ` · ${getOrgStatusLabel(org.status)}`}
                    </span>
                    <span className={`${chipClass('info')} w-fit`}>
                      Організація
                    </span>
                  </div>
                </div>

                <MenuSection title="Профіль">
                  <MenuItem
                    icon={orgMenuIcon(org.avatar)}
                    label="Профіль організації"
                    isActive={location.pathname === '/profile'}
                    onClick={() => goTo('/profile')}
                  />
                  {canEditOrganization(org) && (
                    <MenuItem
                      icon={settingsIcon}
                      label="Редагувати організацію"
                      isActive={location.pathname === '/organization/edit'}
                      onClick={() => goTo('/organization/edit')}
                    />
                  )}
                </MenuSection>

                {/* Інші організації користувача й створення нової (SCRUM-158) */}
                <MenuSection title="Мої організації">
                  {otherOrganizations.map((o) => (
                    <MenuItem
                      key={o.id}
                      icon={orgMenuIcon(o.avatar)}
                      label={o.name}
                      note={`Переключитися · ${getMembershipRoleLabel(o)}`}
                      onClick={() => openOrganization(o.id)}
                    />
                  ))}
                  <MenuItem
                    icon={addOrganizationIcon}
                    label="Додати організацію"
                    isActive={location.pathname === '/organization/create'}
                    onClick={() => goTo('/organization/create')}
                  />
                </MenuSection>

                <MenuSection title="Акаунт">
                  <MenuItem
                    icon={profileIcon}
                    label="Переключити на волонтера"
                    note={user?.name}
                    onClick={switchToVolunteer}
                  />
                  <MenuItem
                    icon={profileIcon}
                    label="Увійти іншим акаунтом"
                    note="Вийти й обрати інший Google-акаунт"
                    onClick={() => void changeAccount()}
                  />
                </MenuSection>

                {user?.role === 'admin' && (
                  <MenuSection title="Адміністрування">
                    <MenuItem
                      icon={settingsIcon}
                      label="Адмін панель"
                      isActive={location.pathname.startsWith('/admin')}
                      onClick={() => goTo('/admin')}
                    />
                  </MenuSection>
                )}
              </div>
            ) : (
              <div className="flex flex-1 flex-col gap-6 overflow-y-auto px-5 py-6">
                {/* Картка користувача */}
                <div className="flex items-center gap-4 rounded-2xl border border-main-light bg-white p-4">
                  <UserAvatar userId={user?.id} size={56} />
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="truncate text-lg font-semibold text-black">
                      {user?.name ?? 'Користувач'}
                    </span>
                    {user?.nickname && (
                      <span className="truncate text-sm text-muted-strong">
                        @{user.nickname}
                      </span>
                    )}
                    <span className={`${chipClass('info')} w-fit`}>
                      {user?.role === 'admin' ? 'Адміністратор' : 'Волонтер'}
                    </span>
                  </div>
                </div>

                <MenuSection title="Профіль">
                  <MenuItem
                    icon={profileIcon}
                    label="Мій профіль"
                    isActive={location.pathname === '/profile'}
                    onClick={() => goTo('/profile')}
                  />
                  <MenuItem
                    icon={settingsIcon}
                    label="Редагувати профіль"
                    onClick={() => goTo('/profile', { edit: true })}
                  />
                  <MenuItem
                    icon={clockIcon}
                    label="Мої заявки"
                    note="Заявки на участь у проєктах"
                    isActive={location.pathname === '/my/applications'}
                    onClick={() => goTo('/my/applications')}
                  />
                </MenuSection>

                <MenuSection
                  title={
                    organizations.length > 1 ? 'Мої організації' : 'Організація'
                  }
                >
                  {/* Кожна організація користувача: перехід у її режим (SCRUM-158) */}
                  {organizations.length > 0 ? (
                    organizations.map((o) => (
                      <MenuItem
                        key={o.id}
                        icon={orgMenuIcon(o.avatar)}
                        label={
                          organizations.length > 1
                            ? o.name
                            : 'Переключити на організацію'
                        }
                        note={
                          organizations.length > 1
                            ? `Переключитися · ${getMembershipRoleLabel(o)}`
                            : o.name
                        }
                        onClick={() => openOrganization(o.id)}
                      />
                    ))
                  ) : (
                    <MenuItem
                      icon={orgMenuIcon('truck')}
                      label="Переключити на організацію"
                      note="Спершу додайте організацію"
                      disabled
                    />
                  )}
                  {/* Створити можна й нову, навіть якщо вже є організація */}
                  <MenuItem
                    icon={addOrganizationIcon}
                    label="Додати організацію"
                    isActive={location.pathname === '/organization/create'}
                    onClick={() => goTo('/organization/create')}
                  />
                </MenuSection>

                <MenuSection title="Акаунт">
                  {/* Вийти й одразу відкрити вхід через Google */}
                  <MenuItem
                    icon={profileIcon}
                    label="Увійти іншим акаунтом"
                    note="Вийти й обрати інший Google-акаунт"
                    onClick={() => void changeAccount()}
                  />
                </MenuSection>

                {/* Адмін-панель — лише для адміністраторів платформи */}
                {user?.role === 'admin' && (
                  <MenuSection title="Адміністрування">
                    <MenuItem
                      icon={settingsIcon}
                      label="Адмін панель"
                      isActive={location.pathname.startsWith('/admin')}
                      onClick={() => goTo('/admin')}
                    />
                  </MenuSection>
                )}
              </div>
            )}

            {/* «Вийти» завжди внизу меню, в обох режимах */}
            <div className="border-t border-main-light bg-white px-5 py-4">
              <button
                type="button"
                onClick={handleLogout}
                className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-danger bg-white text-sm font-medium text-danger-strong transition-colors hover:bg-danger-bg"
              >
                <img src={logoutIcon} alt="" width={20} height={20} />
                Вийти
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default RootLayout

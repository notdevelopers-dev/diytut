import React, { useState } from 'react'
import {
  Building2,
  ChevronsLeft,
  ChevronsRight,
  FolderKanban,
  TrendingUp,
  User,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useAuth } from '@/features/auth/hooks'
import { LoginStatsSection } from './LoginStatsSection'
import { OrganizationsSection } from './OrganizationsSection'
import { ProjectsSection } from './ProjectsSection'

type SectionKey = 'stats' | 'organizations' | 'projects'

const NAV_ITEMS: { key: SectionKey; label: string; icon: LucideIcon }[] = [
  { key: 'stats', label: 'Статистика входів', icon: TrendingUp },
  { key: 'organizations', label: 'Організації', icon: Building2 },
  { key: 'projects', label: 'Проєкти', icon: FolderKanban },
]

export const AdminPage: React.FC = () => {
  const { user } = useAuth()
  const [section, setSection] = useState<SectionKey>('stats')
  const [isCollapsed, setIsCollapsed] = useState(false)

  // На мобільних панель завжди розгорнута: згортання діє лише від md
  const hiddenWhenCollapsed = isCollapsed ? 'md:hidden' : ''

  return (
    // min-h-full: панель займає всю висоту між шапкою й футером RootLayout
    <div className="flex flex-col gap-4 bg-[#F7FBFF] p-4 font-sans text-black md:min-h-full md:flex-row">
      {/* Бічна панель */}
      <aside
        className={`flex shrink-0 flex-col gap-4 rounded-2xl border border-main-light bg-[#F7FBFF] p-3 transition-all ${
          isCollapsed ? 'md:w-16 md:px-2' : 'md:w-64'
        }`}
      >
        {/* Заголовок і меню прилипають до верху екрана */}
        <div className="flex flex-col gap-4 md:sticky md:top-4">
          <div
            className={`flex items-center justify-between gap-2 ${
              isCollapsed ? 'md:justify-center' : ''
            }`}
          >
            <span
              className={`rounded-lg bg-info/60 px-3 py-1 text-lg font-bold ${hiddenWhenCollapsed}`}
            >
              Адмін панель
            </span>
            <button
              onClick={() => setIsCollapsed((prev) => !prev)}
              aria-label={isCollapsed ? 'Розгорнути меню' : 'Згорнути меню'}
              className="hidden h-7 w-9 shrink-0 items-center justify-center rounded-md bg-main text-black md:flex"
            >
              {isCollapsed ? (
                <ChevronsRight className="h-4 w-4" />
              ) : (
                <ChevronsLeft className="h-4 w-4" />
              )}
            </button>
          </div>

          <nav className="flex flex-col gap-2 md:gap-3">
            {NAV_ITEMS.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                onClick={() => setSection(key)}
                title={label}
                className={`flex items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-bold shadow-md transition ${
                  isCollapsed ? 'md:justify-center md:px-0' : ''
                } ${
                  section === key ? 'bg-main' : 'bg-main-light hover:bg-main/50'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span className={hiddenWhenCollapsed}>{label}</span>
              </button>
            ))}
          </nav>
        </div>

        {/* Профіль адміна закріплений унизу екрана; на мобільних прихований */}
        <div
          className={`mt-auto hidden items-center gap-3 border-t border-main-light bg-[#F7FBFF] pt-4 md:sticky md:bottom-4 md:flex ${
            isCollapsed ? 'md:justify-center' : ''
          }`}
        >
          <div
            className={`flex shrink-0 items-center justify-center rounded-full bg-main ${
              isCollapsed ? 'h-10 w-10' : 'h-12 w-12'
            }`}
          >
            <User className="h-6 w-6 text-white" />
          </div>
          {!isCollapsed && (
            <div className="flex min-w-0 flex-col gap-1">
              <span className="truncate rounded-full border border-main-light bg-white px-3 py-0.5 text-center text-xs font-bold">
                {user?.name ?? 'Ім’я Прізвище'}
              </span>
              <span className="rounded-full border border-main bg-main-light px-3 py-0.5 text-center text-xs font-bold text-main">
                Адміністратор
              </span>
            </div>
          )}
        </div>
      </aside>

      {/* Вміст розділу */}
      <main className="min-w-0 flex-1">
        {section === 'stats' && <LoginStatsSection />}
        {section === 'organizations' && <OrganizationsSection />}
        {section === 'projects' && <ProjectsSection />}
      </main>
    </div>
  )
}

export default AdminPage

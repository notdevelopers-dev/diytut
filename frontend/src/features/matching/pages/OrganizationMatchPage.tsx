import { useId, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { RetryNotice } from '@/components/feedback'
import { useCities } from '@/features/cities/hooks'
import { SectionTitle } from '@/features/organizations/components/dashboard/shared'
import { useMyOrganizationProjects } from '@/features/organizations/hooks'
import { formatEventDays } from '@/features/projects/utils'
import {
  useActiveOrganization,
  useOrganizationFromUrl,
} from '@/features/users/profileMode'
import { hasOrgPermission } from '@/types/organization'
import type { Project } from '@/types/project'
import { MatchTabs } from '../components/MatchTabs'
import {
  ApplicantDeckView,
  SentInvitationsList,
  VolunteerDeckView,
} from '../components/OrganizationDecks'

type OrgMatchTab = 'applicants' | 'volunteers' | 'invitations'

const TABS: { value: OrgMatchTab; label: string }[] = [
  { value: 'applicants', label: 'Заявки' },
  { value: 'volunteers', label: 'Пошук волонтерів' },
  { value: 'invitations', label: 'Надіслані запрошення' },
]

const isTab = (value: string | null): value is OrgMatchTab =>
  TABS.some((tab) => tab.value === value)

/** Лист до запрошення: як супровідний лист заявки (бекенд — до 1000 символів) */
const MESSAGE_MAX_LENGTH = 1000

/** Проєкт ще приймає учасників: опублікований і не почався (точний час учасники бачать) */
const isOpen = (project: Project, now: number) =>
  project.status === 'published' &&
  project.starts_at !== null &&
  Date.parse(project.starts_at) > now

const Notice = ({ children }: { children: string }) => (
  <p className="rounded-[5px] border border-info bg-[#FFF8E6] p-3 text-sm text-black">
    {children}
  </p>
)

/** Вибір проєкту організації; allLabel — пункт «усі» (null) */
const ProjectSelect = ({
  projects,
  value,
  onChange,
  allLabel,
  canLoadMore,
  isLoadingMore,
  onLoadMore,
}: {
  projects: Project[]
  value: number | null
  onChange: (value: number | null) => void
  allLabel?: string
  canLoadMore: boolean
  isLoadingMore: boolean
  onLoadMore: () => void
}) => {
  const id = useId()
  // Проєкт із посилання може бути ще не завантажений (не на першій сторінці списку)
  const isKnown = value === null || projects.some((p) => p.id === value)
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-black">
        Проєкт
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <select
          id={id}
          value={value ?? ''}
          onChange={(e) => onChange(Number(e.target.value) || null)}
          className="h-9 w-full max-w-[460px] rounded-[5px] border border-main bg-[#DCECFF] px-3 text-sm text-black focus:ring-2 focus:ring-main/40 focus:outline-none"
        >
          {allLabel !== undefined && <option value="">{allLabel}</option>}
          {!isKnown && value !== null && (
            <option value={value}>Проєкт №{value}</option>
          )}
          {projects.map((project) => {
            const days = formatEventDays(project.starts_on, project.ends_on)
            return (
              <option key={project.id} value={project.id}>
                {days ? `${project.title} · ${days}` : project.title}
              </option>
            )
          })}
        </select>
        {canLoadMore && (
          <button
            type="button"
            onClick={onLoadMore}
            disabled={isLoadingMore}
            className="cursor-pointer rounded-[5px] border border-main bg-white px-3 py-1.5 text-sm text-black hover:bg-[#DCECFF] disabled:cursor-wait disabled:opacity-60"
          >
            {isLoadingMore ? 'Завантаження…' : 'Ще проєкти'}
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * Підбір в кабінеті організації (/organization/match):
 * - «Заявки» — колода заявок, що чекають розгляду: свайп праворуч приймає, ліворуч
 *   відхиляє, «Пізніше» відкладає;
 * - «Пошук волонтерів» — волонтери, відкриті до запрошень, для обраного проєкту: свайп
 *   праворуч надсилає запрошення;
 * - «Надіслані запрошення» — хто з запрошених прийняв чи відмовився.
 * Вкладка й проєкт — у URL (?tab=…&project=…). Доступно учасникам із правом розглядати
 * заявки; шукати волонтерів може лише схвалена організація.
 */
export const OrganizationMatchPage = () => {
  const [searchParams, setSearchParams] = useSearchParams()
  const tabParam = searchParams.get('tab')
  const tab: OrgMatchTab = isTab(tabParam) ? tabParam : 'applicants'
  const projectParam = Number(searchParams.get('project')) || null
  const [message, setMessage] = useState('')
  const messageId = useId()

  useOrganizationFromUrl()
  const { organization: membership } = useActiveOrganization()
  const organizationId = membership?.id
  const canReview = hasOrgPermission(membership, 'review_requests')
  const isApproved = membership?.status === 'approved'

  const { cities } = useCities()
  const cityNames = useMemo(
    () => new Map(cities.map((city) => [city.id, city.name])),
    [cities],
  )

  // Опубліковані проєкти для вибору: колоди працюють лише з тими, що ще не почалися
  const projectsQuery = useMyOrganizationProjects(
    canReview ? organizationId : undefined,
    'published',
    '',
  )
  // Момент відкриття сторінки: проєкт, що почнеться, поки вона відкрита, бекенд відхилить
  // з поясненням (project_not_open)
  const [now] = useState(() => Date.now())
  const openProjects = useMemo(
    () =>
      (projectsQuery.data?.items ?? []).filter((project) =>
        isOpen(project, now),
      ),
    [projectsQuery.data, now],
  )
  // Для пошуку й запрошень проєкт обов'язковий: без вибору — найближчий у списку
  const selectedProject = projectParam ?? openProjects[0]?.id ?? null

  const update = (patch: { tab?: OrgMatchTab; project?: number | null }) => {
    const next = new URLSearchParams(searchParams)
    if (patch.tab) {
      if (patch.tab === 'applicants') next.delete('tab')
      else next.set('tab', patch.tab)
    }
    if (patch.project !== undefined) {
      if (patch.project) next.set('project', String(patch.project))
      else next.delete('project')
    }
    setSearchParams(next, { replace: true })
  }

  const projectSelect = (allLabel?: string) => (
    <ProjectSelect
      projects={openProjects}
      value={allLabel === undefined ? selectedProject : projectParam}
      onChange={(project) => update({ project })}
      allLabel={allLabel}
      canLoadMore={Boolean(projectsQuery.hasNextPage)}
      isLoadingMore={projectsQuery.isFetchingNextPage}
      onLoadMore={() => void projectsQuery.fetchNextPage()}
    />
  )

  const body = () => {
    if (!membership || !organizationId) return null
    if (!canReview) {
      return (
        <Notice>
          Підбір доступний учасникам організації з правом розглядати заявки.
        </Notice>
      )
    }
    if (tab === 'applicants') {
      return (
        <>
          {projectSelect('Усі заявки: на вступ і на проєкти')}
          <ApplicantDeckView
            // Інший фільтр — нова колода з початку
            key={projectParam ?? 'all'}
            organizationId={organizationId}
            projectId={projectParam}
            cityNames={cityNames}
          />
        </>
      )
    }
    if (!isApproved) {
      return (
        <Notice>
          Шукати й запрошувати волонтерів можна після схвалення організації
          адміністратором платформи.
        </Notice>
      )
    }
    if (projectsQuery.isError && !projectsQuery.data) {
      return (
        <RetryNotice
          message="Не вдалося завантажити проєкти організації."
          onRetry={() => void projectsQuery.refetch()}
          isRetrying={projectsQuery.isFetching}
        />
      )
    }
    if (projectsQuery.isLoading) return null
    if (selectedProject === null) {
      return (
        <Notice>
          Немає опублікованих проєктів, що ще не почалися. Опублікуйте проєкт,
          щоб запрошувати на нього волонтерів.
        </Notice>
      )
    }
    if (tab === 'invitations') {
      return (
        <>
          {projectSelect()}
          <SentInvitationsList projectId={selectedProject} />
        </>
      )
    }
    return (
      <>
        {projectSelect()}
        <div className="flex flex-col gap-1.5">
          <label htmlFor={messageId} className="text-sm font-medium text-black">
            Лист до запрошення (необов’язково)
          </label>
          <textarea
            id={messageId}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={MESSAGE_MAX_LENGTH}
            rows={2}
            placeholder="Напр.: «Шукаємо людей на сортування гуманітарки, будемо раді вам!»"
            className="w-full rounded-[5px] border border-main bg-[#DCECFF] px-3 py-2 text-sm text-black focus:ring-2 focus:ring-main/40 focus:outline-none"
          />
          <span className="text-xs text-[#8B99AA]">
            Додається до кожного запрошення, яке ви надішлете свайпом праворуч
          </span>
        </div>
        <VolunteerDeckView
          key={selectedProject}
          projectId={selectedProject}
          message={message}
        />
      </>
    )
  }

  return (
    <div className="flex flex-col">
      <SectionTitle>Підбір волонтерів</SectionTitle>
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-5 px-3 py-4 sm:px-6">
        <MatchTabs
          tabs={TABS}
          value={tab}
          onChange={(value) => update({ tab: value })}
        />
        {body()}
      </div>
    </div>
  )
}

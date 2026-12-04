import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import avatarIcon from '@/assets/icons/menu/avatar.svg'
import circlePlusIcon from '@/assets/icons/organization/circle-plus.svg'
import facePlusIcon from '@/assets/icons/organization/face-plus.svg'
import meatballIcon from '@/assets/icons/organization/meatball.svg'
import { useCities } from '@/features/cities/hooks'
import { useOrganizationMembers } from '@/features/organizations/hooks'
import { useDebounce } from '@/hooks/useDebounce'
import type { OrgRole } from '@/types/common'
import type { OrganizationMember } from '@/types/organization'
import { InfoPill, SearchField, SectionTitle, SoonButton } from './shared'

/** Кольори ролей з макета: власник — зелений, адміністратор — жовтий, учасник — блакитний */
const ROLE_TONE: Record<OrgRole, string> = {
  owner: 'bg-[#B5F291]',
  admin: 'bg-info',
  member: 'bg-main',
}

const joinedDate = new Intl.DateTimeFormat('uk-UA', {
  timeZone: 'Europe/Kyiv',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

/** Картка учасника за макетом Figma («Учасники організації»); контактів бекенд не віддає */
const MemberCard = ({
  member,
  cityName,
  canViewCard,
}: {
  member: OrganizationMember
  cityName?: string
  canViewCard: boolean
}) => {
  const name =
    [member.user.first_name, member.user.last_name].filter(Boolean).join(' ') ||
    'Учасник'
  const subtitle = [
    member.user.nickname ? `@${member.user.nickname}` : null,
    cityName,
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <li
      data-testid="member-card"
      className="relative flex flex-col gap-3 rounded-[5px] border-2 border-[#DCECFF] bg-white p-3 sm:flex-row sm:items-center sm:gap-6"
    >
      <div className="flex min-w-0 items-center gap-2 sm:w-[260px] sm:shrink-0">
        <img
          src={avatarIcon}
          alt=""
          width={54}
          height={54}
          className="size-[54px] shrink-0"
        />
        <div className="flex min-w-0 flex-col gap-1">
          <InfoPill className="h-6 text-sm font-medium">{name}</InfoPill>
          <InfoPill className="h-5 text-xs">{subtitle || '—'}</InfoPill>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <span
          className={`flex h-8 w-[165px] items-center justify-center truncate rounded-[5px] px-2 text-base text-black ${
            member.role ? ROLE_TONE[member.role] : 'bg-[#DCECFF]'
          }`}
        >
          {member.role_name}
        </span>
        <span className="flex items-center gap-2 text-xs text-black">
          Приєднався
          <InfoPill className="h-5 text-[13px]">
            {joinedDate.format(new Date(member.joined_at))}
          </InfoPill>
        </span>
      </div>

      {/* Картку волонтера бачать ті, хто розглядає заявки (SCRUM-154) */}
      {canViewCard && (
        <Link
          to={`/volunteers/${member.user.id}`}
          data-testid="member-view"
          className="flex h-7 w-fit shrink-0 items-center rounded-[5px] border border-main bg-white px-3 text-sm text-black no-underline hover:bg-[#DCECFF] sm:ml-auto"
        >
          Переглянути
        </Link>
      )}

      {/* Керування учасником (роль, видалення) — задача SCRUM-165 */}
      <button
        type="button"
        disabled
        title="Керування учасником — незабаром"
        aria-label="Дії з учасником"
        className={`absolute top-3 right-3 flex size-10 shrink-0 cursor-not-allowed items-center justify-center rounded-full opacity-60 sm:static ${
          canViewCard ? '' : 'sm:ml-auto'
        }`}
      >
        <img src={meatballIcon} alt="" width={34} height={6} />
      </button>
    </li>
  )
}

/**
 * Учасники організації за макетом Figma: список з GET /organizations/{id}/members з
 * пошуком (на бекенді) і «Показати ще». Ті, хто розглядає заявки, відкривають картку
 * учасника (SCRUM-154); керування ролями й видалення — SCRUM-165.
 */
export const MembersSection = ({
  organizationId,
  canReview,
  requestsCount,
}: {
  organizationId: number | undefined
  canReview: boolean
  requestsCount: number
}) => {
  const [search, setSearch] = useState('')
  const query = useDebounce(search.trim(), 400)
  const {
    data,
    isLoading,
    isError,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isPlaceholderData,
  } = useOrganizationMembers(organizationId, query)
  const { cities } = useCities()
  const cityNames = useMemo(
    () => new Map(cities.map((c) => [c.id, c.name])),
    [cities],
  )
  const members = data?.items ?? []

  return (
    <section aria-label="Учасники організації" className="flex flex-col">
      <SectionTitle>Учасники організації</SectionTitle>

      <div className="mx-auto flex w-full max-w-[860px] flex-col gap-4 px-3 py-4">
        {/* Пошук ліворуч, «Вхідні запити» праворуч — як у макеті */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <SearchField
            value={search}
            onChange={setSearch}
            placeholder="Пошук учасника"
          />
          {canReview && (
            <Link
              to="/organization/dashboard?tab=requests"
              className="relative flex h-8 w-fit shrink-0 items-center gap-2 rounded-[5px] bg-info px-3 text-base text-black no-underline transition hover:brightness-95 sm:w-[222px]"
            >
              <img src={facePlusIcon} alt="" width={20} height={20} />
              Вхідні запити
              {requestsCount > 0 && (
                <span className="absolute -top-2 -right-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#E14848] px-1 text-[11px] text-white">
                  {requestsCount}
                </span>
              )}
            </Link>
          )}
        </div>

        {isLoading ? (
          <ul className="flex animate-pulse flex-col gap-5" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <li key={i} className="h-[84px] rounded-[5px] bg-[#DCECFF]" />
            ))}
          </ul>
        ) : isError ? (
          <div className="rounded-[5px] border border-red-300 bg-red-50 p-4 text-center">
            <p className="mb-2 text-sm text-black">
              Не вдалося завантажити учасників
            </p>
            <button
              type="button"
              onClick={() => void refetch()}
              className="cursor-pointer rounded-[5px] bg-main px-4 py-1.5 text-sm text-black hover:bg-main-hover"
            >
              Спробувати знову
            </button>
          </div>
        ) : members.length === 0 ? (
          <p className="py-6 text-center text-sm text-[#8B99AA]">
            {query ? 'Нікого не знайдено' : 'Учасників поки немає'}
          </p>
        ) : (
          <>
            <ul
              className={`flex flex-col gap-5 ${isPlaceholderData ? 'opacity-60' : ''}`}
            >
              {members.map((member) => (
                <MemberCard
                  key={member.user_id}
                  member={member}
                  canViewCard={canReview}
                  cityName={
                    member.user.city_id !== null
                      ? cityNames.get(member.user.city_id)
                      : undefined
                  }
                />
              ))}
            </ul>
            {hasNextPage && (
              <button
                type="button"
                onClick={() => void fetchNextPage()}
                disabled={isFetchingNextPage}
                className="mx-auto h-8 cursor-pointer rounded-[5px] bg-main px-6 text-sm text-black hover:bg-main-hover disabled:cursor-wait disabled:opacity-60"
              >
                {isFetchingNextPage ? 'Завантаження…' : 'Показати ще'}
              </button>
            )}
          </>
        )}

        <div className="flex justify-end">
          <SoonButton iconSrc={circlePlusIcon}>Запросити учасників</SoonButton>
        </div>
      </div>
    </section>
  )
}

import { Link, useNavigate } from 'react-router-dom'
import { Star } from 'lucide-react'
import logoutIcon from '@/assets/icons/menu/logout.svg'
import organizationIcon from '@/assets/icons/menu/organization.svg'
import profileIcon from '@/assets/icons/menu/profile.svg'
import {
  PageHeader,
  StatTile,
  actionButtonClass,
  cardClass,
  cardTitleClass,
  pageHeaderMutedClass,
} from '@/components/ui'
import type { MyOrganization } from '@/features/organizations/api'
import { useOrganization } from '@/features/organizations/hooks'
import {
  canEditOrganization,
  getMembershipRoleLabel,
  getOrgStatusLabel,
} from '@/features/organizations/utils'
import { pluralUk } from '@/lib/plural'
import type { OrganizationMembership } from '@/types/organization'
import { formatHoursValue } from '../level'

const STATUS_CHIP_CLASS: Record<string, string> = {
  approved: 'bg-[#B5F291]',
  pending: 'bg-white',
  rejected: 'bg-[#FDE2E2]',
  blocked: 'bg-[#FDE2E2]',
}

/** Посилання з анкети організації відкриваємо, лише якщо це справді http(s) */
const isWebLink = (value: string) => /^https?:\/\//i.test(value.trim())

const ExternalLink = ({ href }: { href: string }) =>
  isWebLink(href) ? (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="break-all text-black underline underline-offset-2 hover:text-main"
    >
      {href.replace(/^https?:\/\//i, '').replace(/\/$/, '')}
    </a>
  ) : (
    <span className="break-all">{href}</span>
  )

/**
 * Профіль у режимі організації: кремова шапка з назвою, статусом і роллю користувача,
 * нижче — цифри (для схваленої організації), опис і контакти з реквізитами.
 * Дані — з GET /organizations/me; цифри — з публічної сторінки організації.
 */
export const OrganizationCabinet = ({
  org,
  orgData,
  cityLabel,
  isLoading,
  error,
  onSwitchToVolunteer,
  onChangeAccount,
  onLogout,
}: {
  org: OrganizationMembership
  orgData: MyOrganization | null
  cityLabel: string | null
  isLoading: boolean
  error: string | null
  onSwitchToVolunteer: () => void
  onChangeAccount: () => void
  onLogout: () => void
}) => {
  const navigate = useNavigate()
  const isApproved = org.status === 'approved'
  // Волонтери, години й рейтинг є лише на публічній сторінці, а її має тільки схвалена
  // організація (інакше 404)
  const { data: publicData } = useOrganization(isApproved ? org.id : 0)

  const name = orgData?.name ?? org.name
  const meta = [orgData?.email, cityLabel].filter(Boolean).join(' · ')
  const reason = orgData?.blocked_reason || orgData?.rejection_reason
  const socialLinks = orgData?.social_links ?? []
  const reviewsCount = publicData?.reviews_count ?? 0

  return (
    <div className="flex flex-col">
      <PageHeader label="Профіль організації">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
          <div className="flex min-w-0 flex-1 items-center gap-4 sm:gap-6">
            <div className="flex size-20 shrink-0 items-center justify-center self-start rounded-full bg-main ring-4 ring-white sm:size-28 sm:self-center">
              <img
                src={organizationIcon}
                alt=""
                width={56}
                height={56}
                className="size-11 brightness-0 invert sm:size-14"
              />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <p className={`text-sm ${pageHeaderMutedClass}`}>
                Кабінет організації
              </p>
              <h1
                data-testid="org-name"
                className="font-head text-3xl break-words text-black sm:text-4xl"
              >
                {name}
              </h1>
              {meta && (
                <p className={`text-sm break-words ${pageHeaderMutedClass}`}>
                  {meta}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <span
                  className={`inline-flex h-8 items-center rounded-full px-4 text-sm text-black ${
                    STATUS_CHIP_CLASS[org.status] ?? 'bg-white'
                  }`}
                >
                  {getOrgStatusLabel(org.status) ?? 'Статус невідомий'}
                </span>
                <span className="inline-flex h-8 items-center rounded-full bg-info px-4 text-sm text-black">
                  Ваша роль: {getMembershipRoleLabel(org)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:items-end">
            <div className="flex flex-wrap gap-2 sm:justify-end">
              {canEditOrganization(org) && (
                <button
                  type="button"
                  onClick={() => void navigate('/organization/edit')}
                  className={actionButtonClass.primary}
                >
                  Редагувати організацію
                </button>
              )}
              {isApproved && (
                <Link
                  to={`/organizations/${org.id}`}
                  className={actionButtonClass.secondary}
                >
                  Публічна сторінка
                </Link>
              )}
              <button
                type="button"
                onClick={onSwitchToVolunteer}
                className={actionButtonClass.secondary}
              >
                <img src={profileIcon} alt="" width={18} height={18} />
                Переключити на волонтера
              </button>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm sm:justify-end">
              <button
                type="button"
                onClick={onChangeAccount}
                className={`cursor-pointer underline-offset-2 hover:text-black hover:underline ${pageHeaderMutedClass}`}
              >
                Змінити профіль
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="flex cursor-pointer items-center gap-1.5 text-danger underline-offset-2 hover:underline"
              >
                <img src={logoutIcon} alt="" width={14} height={14} />
                Вийти
              </button>
            </div>
          </div>
        </div>
      </PageHeader>

      <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-3 py-5 sm:px-8">
        {reason && (
          <p className="rounded-xl border border-info bg-[#FFF8E6] px-4 py-3 text-sm break-words text-black">
            {org.status === 'blocked'
              ? 'Організацію заблоковано'
              : 'Заявку відхилено'}
            : {reason}
          </p>
        )}

        {isLoading ? (
          <div
            className="grid animate-pulse gap-5 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_400px]"
            aria-busy="true"
          >
            <div className="h-48 rounded-xl bg-[#DCECFF]" />
            <div className="h-48 rounded-xl bg-[#DCECFF]" />
          </div>
        ) : error || !orgData ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-center text-sm font-medium text-red-700">
            {error ??
              'Не вдалося завантажити дані організації. Оновіть сторінку.'}
          </div>
        ) : (
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_400px]">
            <div className="flex min-w-0 flex-col gap-5">
              {publicData && (
                <section
                  aria-labelledby="org-stats-title"
                  data-testid="org-stats"
                  className={cardClass}
                >
                  <h2 id="org-stats-title" className={cardTitleClass}>
                    Організація в цифрах
                  </h2>
                  <dl className="grid grid-cols-3 gap-2">
                    <StatTile
                      label="Волонтерів"
                      value={publicData.volunteers_count}
                    />
                    <StatTile
                      label="Годин волонтерства"
                      value={formatHoursValue(publicData.volunteer_hours)}
                    />
                    <StatTile
                      label="Рейтинг"
                      value={
                        publicData.average_rating === null ? (
                          '—'
                        ) : (
                          <span className="inline-flex items-center gap-1">
                            <Star
                              aria-hidden="true"
                              width={18}
                              height={18}
                              className="fill-[#F8B26C] text-[#F8B26C]"
                            />
                            {publicData.average_rating.toLocaleString('uk-UA', {
                              maximumFractionDigits: 1,
                            })}
                          </span>
                        )
                      }
                      hint={
                        reviewsCount
                          ? `${reviewsCount} ${pluralUk(reviewsCount, 'відгук', 'відгуки', 'відгуків')}`
                          : 'Відгуків ще немає'
                      }
                    />
                  </dl>
                </section>
              )}

              <section aria-labelledby="org-about-title" className={cardClass}>
                <h2 id="org-about-title" className={cardTitleClass}>
                  Про організацію
                </h2>
                <p className="text-sm break-words whitespace-pre-wrap text-black">
                  {orgData.description || 'Опис ще не додано.'}
                </p>
              </section>
            </div>

            <section
              aria-labelledby="org-contacts-title"
              data-testid="org-contacts"
              className={cardClass}
            >
              <h2 id="org-contacts-title" className={cardTitleClass}>
                Контакти й реквізити
              </h2>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                {(
                  [
                    ['Пошта', orgData.email, true],
                    ['Телефон', orgData.phone, false],
                    ['Місто', cityLabel ?? 'Не вказано', false],
                    ['Код ЄДРПОУ', orgData.edrpou || 'Не вказано', false],
                  ] as const
                ).map(([label, value, wide]) => (
                  <div
                    key={label}
                    className={`flex min-w-0 flex-col gap-0.5 ${wide ? 'col-span-2' : ''}`}
                  >
                    <dt className="text-xs text-[#5F6F82]">{label}</dt>
                    <dd className="break-words text-black">{value}</dd>
                  </div>
                ))}
                {orgData.website && (
                  <div className="col-span-2 flex min-w-0 flex-col gap-0.5">
                    <dt className="text-xs text-[#5F6F82]">Сайт</dt>
                    <dd>
                      <ExternalLink href={orgData.website} />
                    </dd>
                  </div>
                )}
                {socialLinks.length > 0 && (
                  <div className="col-span-2 flex min-w-0 flex-col gap-0.5">
                    <dt className="text-xs text-[#5F6F82]">Соцмережі</dt>
                    <dd>
                      <ul className="flex flex-col gap-1">
                        {socialLinks.map((link) => (
                          <li key={link}>
                            <ExternalLink href={link} />
                          </li>
                        ))}
                      </ul>
                    </dd>
                  </div>
                )}
              </dl>
            </section>
          </div>
        )}
      </div>
    </div>
  )
}

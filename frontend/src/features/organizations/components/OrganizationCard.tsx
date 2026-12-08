import { Link } from 'react-router-dom'
import { ArrowRight, MapPin } from 'lucide-react'
import type { OrganizationListItem } from '@/types/organization'

interface OrganizationCardProps {
  organization: OrganizationListItem
  cityName?: string
}

/** Перша літера назви для «логотипа»: власних логотипів організації поки не мають */
const monogram = (name: string) =>
  name
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .charAt(0)
    .toUpperCase() || '?'

/**
 * Картка організації в каталозі й пошуку: літера-логотип, назва, місто й початок опису.
 * Уся картка клікабельна через посилання в назві (його ::after накриває картку)
 */
export const OrganizationCard = ({
  organization,
  cityName,
}: OrganizationCardProps) => (
  <article
    data-testid="organization-card"
    className="relative flex h-full flex-col gap-3 rounded-xl border border-main-light bg-white p-4 transition-shadow focus-within:ring-2 focus-within:ring-main/40 hover:shadow-[0_4px_16px_rgba(15,40,80,0.08)] sm:p-5"
  >
    <div className="flex items-center gap-3">
      <span
        aria-hidden="true"
        className="flex size-11 shrink-0 items-center justify-center rounded-full bg-main-light text-lg font-bold text-black"
      >
        {monogram(organization.name)}
      </span>
      <div className="flex min-w-0 flex-col gap-0.5">
        <h2 className="text-base leading-snug font-bold break-words text-black">
          <Link
            to={`/organizations/${organization.id}`}
            className="text-black no-underline after:absolute after:inset-0 after:rounded-xl hover:text-main focus-visible:outline-none"
          >
            {organization.name}
          </Link>
        </h2>
        <span className="inline-flex items-center gap-1 text-xs text-muted-strong">
          <MapPin aria-hidden="true" className="size-3.5 shrink-0" />
          {cityName ?? 'Місто не вказано'}
        </span>
      </div>
    </div>

    <p
      className={`line-clamp-3 flex-1 text-sm break-words ${
        organization.description ? 'text-muted-strong' : 'text-muted'
      }`}
    >
      {organization.description || 'Організація ще не додала опису.'}
    </p>

    <span
      aria-hidden="true"
      className="inline-flex items-center gap-1 text-sm font-medium text-black"
    >
      Переглянути
      <ArrowRight className="size-4" />
    </span>
  </article>
)

/** Заглушка картки, поки список завантажується. */
export const OrganizationCardSkeleton = () => (
  <div
    aria-hidden="true"
    className="flex h-full animate-pulse flex-col gap-3 rounded-xl border border-main-light bg-white p-4 sm:p-5"
  >
    <div className="flex items-center gap-3">
      <div className="size-11 rounded-full bg-main-light" />
      <div className="flex flex-1 flex-col gap-1.5">
        <div className="h-4 w-3/4 rounded-full bg-main-light" />
        <div className="h-3 w-1/3 rounded-full bg-main-light" />
      </div>
    </div>
    <div className="h-3 rounded-full bg-main-light" />
    <div className="h-3 w-5/6 rounded-full bg-main-light" />
    <div className="h-4 w-24 rounded-full bg-main-light" />
  </div>
)

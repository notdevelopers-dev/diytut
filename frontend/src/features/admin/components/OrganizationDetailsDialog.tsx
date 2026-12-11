import { useId } from 'react'
import { ExternalLink } from '@/features/organizations/components/ExternalLink'
import { contactName } from '../format'
import { ORG_STATUS_STYLES } from '../statuses'
import type { OrganizationRequest } from '../types'
import { AdminModal } from './AdminModal'

const linkClass = 'break-all text-black underline hover:text-main'

/**
 * Підказка про домен пошти: збіг із сайтом — довід на користь організації, розбіжність
 * (зокрема безкоштовна пошта) — привід перевірити уважніше
 */
const DOMAIN_HINTS = {
  match: {
    text: 'Домен пошти організації збігається із сайтом',
    className: 'text-success-strong',
  },
  mismatch: {
    text: 'Домен пошти не збігається із сайтом (або це безкоштовна пошта на кшталт gmail.com): перевірте організацію уважніше',
    className: 'text-danger-strong',
  },
  noWebsite: {
    text: 'Сайту немає: збіг домену пошти перевірити не можна',
    className: 'text-muted-strong',
  },
}

/** Перегляд заявки організації: контакти, сайт і соцмережі, статус, причини рішень */
export const OrganizationDetailsDialog = ({
  organization,
  onClose,
}: {
  organization: OrganizationRequest
  onClose: () => void
}) => {
  const id = useId()
  const domainHint =
    DOMAIN_HINTS[
      organization.email_domain_matches_website === null
        ? 'noWebsite'
        : organization.email_domain_matches_website
          ? 'match'
          : 'mismatch'
    ]
  return (
    <AdminModal
      labelledBy={`${id}-title`}
      onClose={onClose}
      className="max-w-md"
    >
      <h2 id={`${id}-title`} className="mb-2 text-lg font-medium">
        {organization.name}
      </h2>
      <dl className="mb-4 space-y-1 text-sm">
        <div>
          <dt className="inline text-muted-strong">ЄДРПОУ: </dt>
          <dd className="inline">{organization.edrpou ?? '—'}</dd>
        </div>
        <div>
          <dt className="inline text-muted-strong">Контакт: </dt>
          <dd className="inline">
            {contactName(organization)}, {organization.creator.email},{' '}
            {organization.creator.phone}
          </dd>
        </div>
        <div>
          <dt className="inline text-muted-strong">Пошта організації: </dt>
          <dd className="inline break-all">{organization.email}</dd>
        </div>
        <div>
          <dt className="inline text-muted-strong">Сайт: </dt>
          <dd className="inline">
            {organization.website ? (
              <ExternalLink url={organization.website} className={linkClass} />
            ) : (
              '—'
            )}
          </dd>
          <dd
            data-testid="email-domain-hint"
            className={`text-xs ${domainHint.className}`}
          >
            {domainHint.text}
          </dd>
        </div>
        <div>
          <dt className="inline text-muted-strong">Соцмережі: </dt>
          {organization.social_links.length > 0 ? (
            <dd>
              <ul className="list-inside list-disc">
                {organization.social_links.map((link) => (
                  <li key={link}>
                    <ExternalLink url={link} className={linkClass} />
                  </li>
                ))}
              </ul>
            </dd>
          ) : (
            <dd className="inline">—</dd>
          )}
        </div>
        <div>
          <dt className="inline text-muted-strong">Статус: </dt>
          <dd className="inline">
            {ORG_STATUS_STYLES[organization.status].label}
          </dd>
        </div>
        {organization.blocked_reason && (
          <div>
            <dt className="inline text-muted-strong">Причина блокування: </dt>
            <dd className="inline whitespace-pre-line">
              {organization.blocked_reason}
            </dd>
          </div>
        )}
        <div>
          <dt className="inline text-muted-strong">Коментар розгляду: </dt>
          <dd className="inline whitespace-pre-line">
            {organization.review_comment ?? '—'}
          </dd>
        </div>
      </dl>
      <div className="flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg bg-main px-4 py-2 text-sm font-bold"
        >
          Закрити
        </button>
      </div>
    </AdminModal>
  )
}

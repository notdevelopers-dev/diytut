import { Link } from 'react-router-dom'
import type { OrganizationDraft } from '@/features/organizations/api'
import { OrganizationDraftItem } from './OrganizationDraftItem'

const SHOWN_DRAFTS = 3

/** Плашка над порожньою формою: чернетки, до яких можна повернутися замість нової заявки */
export const ExistingDraftsNotice = ({
  drafts,
  total,
}: {
  drafts: OrganizationDraft[]
  total: number
}) => {
  const shown = drafts.slice(0, SHOWN_DRAFTS)
  return (
    <section
      aria-labelledby="existing-drafts-title"
      className="flex flex-col gap-2 rounded-xl border border-info bg-info-light px-4 py-3 text-sm text-black"
    >
      <h2 id="existing-drafts-title" className="text-sm font-semibold">
        {total === 1
          ? 'У вас є збережена чернетка'
          : 'У вас є збережені чернетки'}
      </h2>
      <ul className="flex flex-col gap-2">
        {shown.map((draft) => (
          <li key={draft.id} className="flex">
            <OrganizationDraftItem
              draft={draft}
              mutedClassName="text-muted-cream"
            />
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-cream">
        {total > shown.length ? (
          <>
            Усі чернетки — у{' '}
            <Link to="/profile" className="text-black underline">
              профілі
            </Link>
            . Або заповніть нову заявку нижче.
          </>
        ) : (
          `Продовжте ${total === 1 ? 'її' : 'одну з них'} або заповніть нову заявку нижче.`
        )}
      </p>
    </section>
  )
}

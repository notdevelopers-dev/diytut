import { useId } from 'react'
import { contactName } from '../format'
import { ORG_STATUS_STYLES } from '../statuses'
import type { OrganizationRequest } from '../types'
import { AdminModal } from './AdminModal'

/** Перегляд опрацьованої заявки організації: контакти, статус, причини рішень */
export const OrganizationDetailsDialog = ({
  organization,
  onClose,
}: {
  organization: OrganizationRequest
  onClose: () => void
}) => {
  const id = useId()
  return (
    <AdminModal
      labelledBy={`${id}-title`}
      onClose={onClose}
      className="max-w-md"
    >
      <h2 id={`${id}-title`} className="mb-2 text-lg font-bold">
        {organization.name}
      </h2>
      <dl className="mb-4 space-y-1 text-sm">
        <div>
          <dt className="inline font-bold">ЄДРПОУ: </dt>
          <dd className="inline">{organization.edrpou ?? '—'}</dd>
        </div>
        <div>
          <dt className="inline font-bold">Контакт: </dt>
          <dd className="inline">
            {contactName(organization)}, {organization.creator.email},{' '}
            {organization.creator.phone}
          </dd>
        </div>
        <div>
          <dt className="inline font-bold">Статус: </dt>
          <dd className="inline">
            {ORG_STATUS_STYLES[organization.status].label}
          </dd>
        </div>
        {organization.blocked_reason && (
          <div>
            <dt className="inline font-bold">Причина блокування: </dt>
            <dd className="inline whitespace-pre-line">
              {organization.blocked_reason}
            </dd>
          </div>
        )}
        <div>
          <dt className="inline font-bold">Коментар розгляду: </dt>
          <dd className="inline whitespace-pre-line">
            {organization.review_comment ?? '—'}
          </dd>
        </div>
      </dl>
      <div className="flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg bg-[#79B7FF] px-4 py-2 text-sm font-bold"
        >
          Закрити
        </button>
      </div>
    </AdminModal>
  )
}

import React, { useState } from 'react'
import { useDebounce } from '@/hooks/useDebounce'
import { getApiErrorMessage } from '@/lib/errors'
import type { OrgStatus } from '@/types/common'
import { ReasonDialog } from '../components/ReasonDialog'
import {
  SearchField,
  StatusTabs,
  TablePagination,
  TableStateRow,
} from '../components/TableControls'
import {
  useBlockOrganization,
  useOrganizationRequests,
  useReviewOrganizationRequest,
  useUnblockOrganization,
} from '../hooks'
import type { OrganizationRequest } from '../types'

const PAGE_SIZE = 10
const COLUMNS = 5

const STATUS_STYLES: Record<OrgStatus, { label: string; className: string }> = {
  approved: { label: 'Схвалено', className: 'bg-[#B5F291] text-black' },
  pending: { label: 'На розгляді', className: 'bg-[#F1D387] text-black' },
  rejected: { label: 'Відхилено', className: 'bg-[#E14848] text-white' },
  blocked: { label: 'Заблоковано', className: 'bg-[#8B99AA] text-white' },
}

const STATUS_TABS: readonly { value: OrgStatus | undefined; label: string }[] =
  [
    { value: undefined, label: 'Усі' },
    { value: 'pending', label: 'На розгляді' },
    { value: 'approved', label: 'Схвалені' },
    { value: 'blocked', label: 'Заблоковані' },
    { value: 'rejected', label: 'Відхилені' },
  ]

const formatDate = (iso: string) => new Date(iso).toLocaleDateString('uk-UA')

const contactName = (req: OrganizationRequest) =>
  [req.creator.first_name, req.creator.last_name].filter(Boolean).join(' ')

/** Причина, яку бачить адміністратор у статусі: блокування чи відмови */
const statusReason = (req: OrganizationRequest) =>
  req.status === 'blocked'
    ? req.blocked_reason
    : req.status === 'rejected'
      ? req.review_comment
      : null

/** Текст помилки рішення щодо заявки організації */
const reviewErrorText = (error: unknown) =>
  getApiErrorMessage(error, 'Не вдалося зберегти рішення. Спробуйте ще раз.', {
    messages: {
      organization_already_reviewed:
        'Цю заявку вже розглянув інший адміністратор.',
      organization_not_found: 'Заявку не знайдено.',
      comment_required: 'Вкажіть причину відмови.',
    },
    fields: { comment: 'Причина' },
  })

/** Текст помилки блокування чи розблокування; 409 — статус уже змінив інший адміністратор */
const moderationErrorText = (error: unknown) =>
  getApiErrorMessage(error, 'Не вдалося зберегти рішення. Спробуйте ще раз.', {
    messages: {
      organization_not_blockable:
        'Заблокувати можна лише схвалену організацію. Список оновлено.',
      organization_not_blocked:
        'Організацію вже розблоковано. Список оновлено.',
    },
    fields: { reason: 'Причина' },
  })

/** Рішення, що потребує вікна з причиною */
type PendingDecision = {
  kind: 'reject' | 'block' | 'unblock'
  org: OrganizationRequest
}

/** Організації: розгляд заявок на створення, блокування й розблокування (задачі 510, 311) */
export const OrgRequestsSection: React.FC = () => {
  const [searchQuery, setSearchQuery] = useState('')
  const [status, setStatus] = useState<OrgStatus | undefined>(undefined)
  const [page, setPage] = useState(1)
  const [actionError, setActionError] = useState<string | null>(null)

  const [viewing, setViewing] = useState<OrganizationRequest | null>(null)
  const [decision, setDecision] = useState<PendingDecision | null>(null)
  const [dialogError, setDialogError] = useState<string | null>(null)

  const {
    data,
    isPending: isLoading,
    isError: hasError,
    isPlaceholderData,
    refetch,
  } = useOrganizationRequests({
    status,
    // Запит іде, коли користувач перестав друкувати, а не на кожну літеру
    search: useDebounce(searchQuery.trim(), 400) || undefined,
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  })
  const pageItems = data?.items ?? []
  const total = data?.total ?? 0

  /**
   * У списку, відфільтрованому за статусом, рядок після рішення зникає. Якщо він був
   * останнім на сторінці, переходимо на попередню, щоб не лишитися на порожній
   */
  const leavePageIfEmptied = () => {
    if (status !== undefined && pageItems.length === 1 && page > 1) {
      setPage(page - 1)
    }
  }

  const review = useReviewOrganizationRequest()
  const block = useBlockOrganization()
  const unblock = useUnblockOrganization()
  const isSaving = review.isPending || block.isPending || unblock.isPending

  const approve = async (id: number) => {
    setActionError(null)
    try {
      await review.mutateAsync({
        id,
        review: { decision: 'approved', comment: null },
      })
      leavePageIfEmptied()
    } catch (error: unknown) {
      setActionError(reviewErrorText(error))
    }
  }

  const openDecision = (
    kind: PendingDecision['kind'],
    org: OrganizationRequest,
  ) => {
    setActionError(null)
    setDialogError(null)
    setDecision({ kind, org })
  }

  const closeDecision = () => {
    setDecision(null)
    setDialogError(null)
  }

  const submitDecision = async (reason: string) => {
    if (!decision) return
    const { kind, org } = decision
    setDialogError(null)
    try {
      if (kind === 'reject') {
        await review.mutateAsync({
          id: org.id,
          review: { decision: 'rejected', comment: reason },
        })
      } else if (kind === 'block') {
        await block.mutateAsync({ id: org.id, body: { reason } })
      } else {
        await unblock.mutateAsync({
          id: org.id,
          body: { reason: reason || null },
        })
      }
      closeDecision()
      leavePageIfEmptied()
    } catch (error: unknown) {
      setDialogError(
        kind === 'reject' ? reviewErrorText(error) : moderationErrorText(error),
      )
    }
  }

  return (
    <div>
      <h1 className="mb-6 inline-block rounded-lg bg-[#F1D387] px-4 py-2 text-xl font-bold shadow-sm">
        Організації
      </h1>

      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <SearchField
          value={searchQuery}
          placeholder="Пошук за назвою / ЄДРПОУ"
          onChange={(value) => {
            setSearchQuery(value)
            setPage(1)
          }}
        />
        <StatusTabs
          options={STATUS_TABS}
          value={status}
          label="Статус організації"
          onChange={(value) => {
            setStatus(value)
            setPage(1)
          }}
        />
      </div>

      {actionError && (
        <p role="alert" className="mb-3 text-sm font-bold text-[#E14848]">
          {actionError}
        </p>
      )}

      {/* Таблиця */}
      <div className="overflow-x-auto rounded-lg border border-[#79B7FF] bg-white">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="bg-[#F1D387]/60 text-xs font-bold">
              <th className="px-4 py-3">Назва організації / ЄДРПОУ</th>
              <th className="px-4 py-3">Контактна особа</th>
              <th className="px-4 py-3">Дата подачі</th>
              <th className="px-4 py-3">Статус</th>
              <th className="px-4 py-3">Дії</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#DCECFF]">
            {isLoading && (
              <TableStateRow colSpan={COLUMNS}>Завантаження...</TableStateRow>
            )}
            {hasError && !data && (
              <TableStateRow colSpan={COLUMNS} tone="error">
                Не вдалося завантажити організації.{' '}
                <button
                  type="button"
                  onClick={() => void refetch()}
                  className="underline"
                >
                  Спробувати ще раз
                </button>
              </TableStateRow>
            )}
            {data && pageItems.length === 0 && (
              <TableStateRow colSpan={COLUMNS}>
                Організацій не знайдено
              </TableStateRow>
            )}
            {pageItems.map((req) => {
              const reason = statusReason(req)
              return (
                <tr key={req.id} className="transition hover:bg-[#F7FBFF]">
                  <td className="px-4 py-3">
                    <div className="font-bold">{req.name}</div>
                    <div className="text-xs text-[#8B99AA]">
                      {req.edrpou ?? '—'}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div className="font-bold">{contactName(req)}</div>
                    <div>{req.creator.email}</div>
                    <div>{req.creator.phone}</div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {formatDate(req.created_at)}
                  </td>
                  <td className="max-w-56 px-4 py-3">
                    <span
                      className={`inline-block rounded-md px-3 py-1 text-xs font-bold ${STATUS_STYLES[req.status].className}`}
                    >
                      {STATUS_STYLES[req.status].label}
                    </span>
                    {reason && (
                      <p
                        title={reason}
                        className="mt-1 line-clamp-2 text-xs text-[#8B99AA]"
                      >
                        {reason}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-2">
                      {req.status === 'pending' ? (
                        <>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => void approve(req.id)}
                            className="rounded-md bg-[#B5F291] px-3 py-1 text-xs font-bold shadow-md transition hover:opacity-90 disabled:opacity-50"
                          >
                            Схвалити
                          </button>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => openDecision('reject', req)}
                            className="rounded-md bg-[#E14848] px-3 py-1 text-xs font-bold text-white shadow-md transition hover:opacity-90 disabled:opacity-50"
                          >
                            Відхилити
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setViewing(req)}
                          className="rounded-md border border-[#79B7FF] bg-white px-3 py-1 text-xs font-bold transition hover:bg-[#DCECFF]"
                        >
                          Переглянути
                        </button>
                      )}
                      {req.status === 'approved' && (
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => openDecision('block', req)}
                          className="rounded-md bg-[#E14848] px-3 py-1 text-xs font-bold text-white shadow-md transition hover:opacity-90 disabled:opacity-50"
                        >
                          Заблокувати
                        </button>
                      )}
                      {req.status === 'blocked' && (
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => openDecision('unblock', req)}
                          className="rounded-md bg-[#79B7FF] px-3 py-1 text-xs font-bold shadow-md transition hover:opacity-90 disabled:opacity-50"
                        >
                          Розблокувати
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>

        <TablePagination
          page={page}
          pageSize={PAGE_SIZE}
          itemsCount={pageItems.length}
          total={total}
          isPlaceholderData={isPlaceholderData}
          onPageChange={setPage}
        />
      </div>

      {decision?.kind === 'reject' && (
        <ReasonDialog
          title="Відхилити запит"
          reasonLabel="Що потрібно виправити"
          required
          confirmLabel="Відхилити"
          pendingLabel="Відхиляємо..."
          isPending={review.isPending}
          error={dialogError}
          onConfirm={(reason) => void submitDecision(reason)}
          onCancel={closeDecision}
        >
          <p>
            <b>{decision.org.name}</b>. Організація отримає причину й зможе
            виправити дані та подати запит повторно.
          </p>
        </ReasonDialog>
      )}

      {decision?.kind === 'block' && (
        <ReasonDialog
          title="Заблокувати організацію"
          reasonLabel="Причина блокування"
          required
          confirmLabel="Заблокувати"
          pendingLabel="Блокуємо..."
          isPending={block.isPending}
          error={dialogError}
          onConfirm={(reason) => void submitDecision(reason)}
          onCancel={closeDecision}
        >
          <p>
            <b>{decision.org.name}</b> зникне з каталогу разом зі своїми
            проєктами, а змінювати організацію, її склад і проєкти стане
            неможливо.
          </p>
          <p>
            Власник отримає сповіщення з причиною. Заявки й участь волонтерів не
            зміняться.
          </p>
        </ReasonDialog>
      )}

      {decision?.kind === 'unblock' && (
        <ReasonDialog
          title="Розблокувати організацію"
          reasonLabel="Коментар для власника"
          required={false}
          tone="primary"
          confirmLabel="Розблокувати"
          pendingLabel="Розблоковуємо..."
          isPending={unblock.isPending}
          error={dialogError}
          onConfirm={(reason) => void submitDecision(reason)}
          onCancel={closeDecision}
        >
          <p>
            <b>{decision.org.name}</b> знову з’явиться в каталозі, а її
            незавершені проєкти знову побачать волонтери.
          </p>
        </ReasonDialog>
      )}

      {/* Перегляд опрацьованої заявки */}
      {viewing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-lg">
            <h2 className="mb-2 text-lg font-bold">{viewing.name}</h2>
            <dl className="mb-4 space-y-1 text-sm">
              <div>
                <dt className="inline font-bold">ЄДРПОУ: </dt>
                <dd className="inline">{viewing.edrpou ?? '—'}</dd>
              </div>
              <div>
                <dt className="inline font-bold">Контакт: </dt>
                <dd className="inline">
                  {contactName(viewing)}, {viewing.creator.email},{' '}
                  {viewing.creator.phone}
                </dd>
              </div>
              <div>
                <dt className="inline font-bold">Статус: </dt>
                <dd className="inline">
                  {STATUS_STYLES[viewing.status].label}
                </dd>
              </div>
              {viewing.blocked_reason && (
                <div>
                  <dt className="inline font-bold">Причина блокування: </dt>
                  <dd className="inline whitespace-pre-line">
                    {viewing.blocked_reason}
                  </dd>
                </div>
              )}
              <div>
                <dt className="inline font-bold">Коментар розгляду: </dt>
                <dd className="inline whitespace-pre-line">
                  {viewing.review_comment ?? '—'}
                </dd>
              </div>
            </dl>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setViewing(null)}
                className="rounded-lg bg-[#79B7FF] px-4 py-2 text-sm font-bold"
              >
                Закрити
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default OrgRequestsSection

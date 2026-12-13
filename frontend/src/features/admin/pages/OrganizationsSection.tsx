import React, { useState } from 'react'
import { getApiErrorMessage, hasApiError } from '@/lib/errors'
import { OrganizationDetailsDialog } from '../components/OrganizationDetailsDialog'
import { ReasonDialog } from '../components/ReasonDialog'
import { StatusBadge } from '../components/StatusBadge'
import {
  ListError,
  ListNotice,
  SearchField,
  StatusTabs,
  TablePagination,
  TableStateRow,
} from '../components/TableControls'
import { contactName, formatDate } from '../format'
import {
  useApproveOrganization,
  useBlockOrganization,
  useOrganizationRequests,
  useRejectOrganization,
  useUnblockOrganization,
} from '../hooks'
import type { ModerationMutation } from '../hooks'
import { useAdminList, useDecision } from '../listState'
import type { DecisionConfig } from '../listState'
import { ORG_STATUS_STYLES, ORG_STATUS_TABS } from '../statuses'
import type { OrgStatus } from '@/types/common'
import type { OrganizationDecision, OrganizationRequest } from '../types'

const PAGE_SIZE = 10
const COLUMNS = 5
const LOAD_ERROR = 'Не вдалося завантажити організації.'

const BUTTON =
  'rounded-md px-3 py-1 text-xs font-bold shadow-md transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50'

const DECISIONS: Record<
  OrganizationDecision,
  DecisionConfig<OrganizationRequest>
> = {
  reject: {
    title: 'Відхилити запит',
    reasonLabel: 'Що потрібно виправити',
    required: true,
    tone: 'danger',
    confirmLabel: 'Відхилити',
    pendingLabel: 'Відхиляємо...',
    describe: (org) => (
      <p>
        <b>{org.name}</b>. Організація отримає причину й зможе виправити дані та
        подати запит повторно.
      </p>
    ),
  },
  block: {
    title: 'Заблокувати організацію',
    reasonLabel: 'Причина блокування',
    required: true,
    tone: 'danger',
    confirmLabel: 'Заблокувати',
    pendingLabel: 'Блокуємо...',
    describe: (org) => (
      <>
        <p>
          <b>{org.name}</b> зникне з каталогу разом зі своїми проєктами, а
          змінювати організацію, її склад і проєкти стане неможливо.
        </p>
        <p>
          Власник отримає сповіщення з причиною. Заявки й участь волонтерів не
          зміняться.
        </p>
      </>
    ),
  },
  unblock: {
    title: 'Розблокувати організацію',
    reasonLabel: 'Коментар для власника',
    required: false,
    tone: 'primary',
    confirmLabel: 'Розблокувати',
    pendingLabel: 'Розблоковуємо...',
    describe: (org) => (
      <p>
        <b>{org.name}</b> знову з’явиться в каталозі, а її незавершені проєкти
        знову побачать волонтери.
      </p>
    ),
  },
}

/** Причина, яку бачить адміністратор у статусі: блокування чи відмови */
const statusReason = (org: OrganizationRequest) =>
  org.status === 'blocked'
    ? org.blocked_reason
    : org.status === 'rejected'
      ? org.review_comment
      : null

/** Текст помилки рішення щодо заявки організації */
const reviewErrorText = (error: unknown) =>
  getApiErrorMessage(error, 'Не вдалося зберегти рішення. Спробуйте ще раз.', {
    messages: {
      organization_already_reviewed:
        'Цю заявку вже розглянув інший адміністратор. Список оновлено.',
      organization_not_found: 'Організацію не знайдено. Список оновлено.',
      comment_required: 'Вкажіть причину відмови.',
    },
    fields: { comment: 'Причина' },
  })

/** Текст помилки блокування чи розблокування */
const moderationErrorText = (error: unknown) =>
  getApiErrorMessage(error, 'Не вдалося зберегти рішення. Спробуйте ще раз.', {
    messages: {
      organization_not_blockable:
        'Заблокувати можна лише схвалену організацію. Список оновлено.',
      organization_not_blocked:
        'Організацію вже розблоковано. Список оновлено.',
      organization_not_found: 'Організацію не знайдено. Список оновлено.',
    },
    fields: { reason: 'Причина' },
  })

/** Статус змінив інший адміністратор чи організацію видалено: рішення вже не актуальне */
const isOutdated = (error: unknown) =>
  hasApiError(error, 'organization_already_reviewed') ||
  hasApiError(error, 'organization_not_found') ||
  hasApiError(error, 'organization_not_blockable') ||
  hasApiError(error, 'organization_not_blocked')

/** Організації: розгляд заявок на створення, блокування й розблокування (задачі 510, 311) */
export const OrganizationsSection: React.FC = () => {
  const list = useAdminList<OrgStatus>({ pageSize: PAGE_SIZE })
  const { data, isPending, isError, error, isPlaceholderData, refetch } =
    useOrganizationRequests(list.params)
  list.fitToTotal(data?.total, isPlaceholderData)
  const pageItems = data?.items ?? []

  const [viewing, setViewing] = useState<OrganizationRequest | null>(null)
  const decisions = useDecision<OrganizationDecision, OrganizationRequest>()
  const approve = useApproveOrganization()
  const mutations: Record<OrganizationDecision, ModerationMutation> = {
    reject: useRejectOrganization(),
    block: useBlockOrganization(),
    unblock: useUnblockOrganization(),
  }
  const isSaving =
    approve.isPending || Object.values(mutations).some((m) => m.isPending)

  /** Схвалення без вікна: помилку показуємо над таблицею */
  const approveOrganization = async (id: number) => {
    decisions.setNotice(null)
    try {
      await approve.mutateAsync({ id })
    } catch (error: unknown) {
      decisions.setNotice(reviewErrorText(error))
    }
  }

  const current = decisions.decision
  const config = current ? DECISIONS[current.kind] : null

  const submit = async (reason: string) => {
    if (!current) return
    const { kind, item } = current
    await decisions.submit(
      () => mutations[kind].mutateAsync({ id: item.id, reason }),
      {
        errorText: kind === 'reject' ? reviewErrorText : moderationErrorText,
        isOutdated,
      },
    )
  }

  return (
    <div>
      <h1 className="mb-6 inline-block rounded-lg bg-info px-4 py-2 text-xl font-bold shadow-sm">
        Організації
      </h1>

      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <SearchField
          value={list.searchInput}
          placeholder="Пошук за назвою / ЄДРПОУ"
          onChange={list.setSearchInput}
        />
        <StatusTabs
          options={ORG_STATUS_TABS}
          value={list.status}
          label="Статус організації"
          onChange={list.setStatus}
        />
      </div>

      {decisions.notice && <ListNotice>{decisions.notice}</ListNotice>}
      {isError && data && (
        <ListNotice>
          <ListError
            error={error}
            fallback={LOAD_ERROR}
            stale
            onRetry={() => void refetch()}
          />
        </ListNotice>
      )}

      <div className="overflow-x-auto rounded-lg border border-main bg-white">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="bg-info/60 text-xs font-bold">
              <th className="px-4 py-3">Назва організації / ЄДРПОУ</th>
              <th className="px-4 py-3">Контактна особа</th>
              <th className="px-4 py-3">Дата подачі</th>
              <th className="px-4 py-3">Статус</th>
              <th className="px-4 py-3">Дії</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-main-light">
            {isPending && (
              <TableStateRow colSpan={COLUMNS}>Завантаження...</TableStateRow>
            )}
            {isError && !data && (
              <TableStateRow colSpan={COLUMNS} tone="error">
                <ListError
                  error={error}
                  fallback={LOAD_ERROR}
                  onRetry={() => void refetch()}
                />
              </TableStateRow>
            )}
            {data && pageItems.length === 0 && (
              <TableStateRow colSpan={COLUMNS}>
                Організацій не знайдено
              </TableStateRow>
            )}
            {pageItems.map((org) => (
              <tr key={org.id} className="transition hover:bg-[#F7FBFF]">
                <td className="px-4 py-3">
                  <div className="font-bold">{org.name}</div>
                  <div className="text-xs text-muted">{org.edrpou ?? '—'}</div>
                </td>
                <td className="px-4 py-3 text-xs">
                  <div className="font-medium">{contactName(org)}</div>
                  <div className="text-muted-strong">{org.creator.email}</div>
                  <div className="text-muted-strong">{org.creator.phone}</div>
                </td>
                <td className="px-4 py-3 text-xs">
                  {formatDate(org.submitted_at)}
                </td>
                <td className="max-w-56 px-4 py-3">
                  <StatusBadge
                    {...ORG_STATUS_STYLES[org.status]}
                    reason={statusReason(org)}
                  />
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-2">
                    {org.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => void approveOrganization(org.id)}
                          className={`${BUTTON} bg-success`}
                        >
                          Схвалити
                        </button>
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => decisions.open('reject', org)}
                          className={`${BUTTON} bg-danger text-white`}
                        >
                          Відхилити
                        </button>
                      </>
                    )}
                    {/* І до рішення: сайт, соцмережі й домен пошти допомагають перевірити */}
                    <button
                      type="button"
                      onClick={() => setViewing(org)}
                      className="rounded-md border border-main bg-white px-3 py-1 text-xs font-bold transition hover:bg-main-light"
                    >
                      Переглянути
                    </button>
                    {org.status === 'approved' && (
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => decisions.open('block', org)}
                        className={`${BUTTON} bg-danger text-white`}
                      >
                        Заблокувати
                      </button>
                    )}
                    {org.status === 'blocked' && (
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => decisions.open('unblock', org)}
                        className={`${BUTTON} bg-main`}
                      >
                        Розблокувати
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <TablePagination
          page={list.page}
          pageSize={PAGE_SIZE}
          itemsCount={pageItems.length}
          total={data?.total ?? 0}
          isPlaceholderData={isPlaceholderData}
          onPageChange={list.setPage}
        />
      </div>

      {current && config && (
        <ReasonDialog
          title={config.title}
          reasonLabel={config.reasonLabel}
          required={config.required}
          tone={config.tone}
          confirmLabel={config.confirmLabel}
          pendingLabel={config.pendingLabel}
          isPending={mutations[current.kind].isPending}
          error={decisions.dialogError}
          onConfirm={(reason) => void submit(reason)}
          onCancel={decisions.close}
        >
          {config.describe(current.item)}
        </ReasonDialog>
      )}

      {viewing && (
        <OrganizationDetailsDialog
          organization={viewing}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  )
}

export default OrganizationsSection

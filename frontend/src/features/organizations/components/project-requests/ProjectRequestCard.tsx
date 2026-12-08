import { Link } from 'react-router-dom'
import { Check, X } from 'lucide-react'
import { UserAvatar, chipClass } from '@/components/ui'
import { EXPERIENCE_LABELS } from '@/features/projects/utils'
import type { ProjectJoinRequest } from '@/types/project'
import { applicantName, formatDateTime } from '../dashboard/format'
import { formatHours, REQUEST_STATUS_META } from './utils'

export type PendingAction = 'accept' | 'reject' | 'ignore' | null

const actionClass =
  'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-sm font-medium whitespace-nowrap transition disabled:cursor-not-allowed disabled:opacity-50'

/**
 * Заявка на проєкт рядком у картці: хто подав (рівень і підтверджені години, R-27),
 * супровідний лист і рішення. Контактів організатор не бачить (бекенд їх не віддає).
 * Кнопки — лише для заявок на розгляді; «Відхилити й ігнорувати» — тихіша, бо рідкісна
 * й сувора дія.
 */
export const ProjectRequestCard = ({
  request,
  cityName,
  acceptHint,
  pendingAction,
  isBusy,
  onAccept,
  onReject,
  onIgnore,
}: {
  request: ProjectJoinRequest
  cityName?: string
  /** Чому «Прийняти» неактивна (місць немає, проєкт закритий, рівень); null — можна */
  acceptHint: string | null
  /** Яка дія зараз виконується саме для цієї заявки */
  pendingAction: PendingAction
  /** Триває будь-яке рішення на сторінці: інші кнопки теж чекають */
  isBusy: boolean
  onAccept: () => void
  onReject: () => void
  onIgnore: () => void
}) => {
  const name = applicantName(request)
  const created = formatDateTime(request.created_at)
  const reviewed = request.reviewed_at
    ? formatDateTime(request.reviewed_at)
    : null
  const meta = REQUEST_STATUS_META[request.status]
  const subtitle = [
    request.user.nickname ? `@${request.user.nickname}` : null,
    cityName,
  ]
    .filter(Boolean)
    .join(' · ')
  const isPending = request.status === 'pending'
  const canAccept = acceptHint === null
  const hintId = `request-${request.id}-accept-hint`

  return (
    <li className="grid gap-3 py-4 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)] md:gap-x-5">
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <UserAvatar userId={request.user.id} size={44} className="shrink-0" />
          <div className="flex min-w-0 flex-col">
            {/* Картка волонтера (SCRUM-154); для заявки на розгляді — з кнопками рішення */}
            <Link
              to={
                isPending
                  ? `/volunteers/${request.user.id}?request=${request.id}&project=${request.project_id}`
                  : `/volunteers/${request.user.id}`
              }
              data-testid="project-request-view"
              className="truncate text-base font-medium text-black no-underline hover:underline"
            >
              {name}
            </Link>
            {subtitle && (
              <span className="truncate text-xs text-muted-strong">
                {subtitle}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className={chipClass('info')}>
            {EXPERIENCE_LABELS[request.user.experience_level]}
          </span>
          <span className={chipClass('plain')}>
            {formatHours(request.user.confirmed_hours)} волонтерства
          </span>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-muted-strong">
            Подано {created.date}, {created.time}
          </span>
          {!isPending && (
            <span
              className={`inline-flex h-6 shrink-0 items-center rounded-full px-3 text-xs whitespace-nowrap text-black ${meta.className}`}
            >
              {meta.label}
              {reviewed && ` · ${reviewed.date}`}
            </span>
          )}
        </div>

        {request.message ? (
          <p className="rounded-lg bg-main-faint px-3 py-2 text-sm break-words whitespace-pre-wrap text-black">
            {request.message}
          </p>
        ) : (
          <p className="text-sm text-muted-strong italic">
            Без супровідного листа
          </p>
        )}

        {isPending && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onAccept}
                disabled={isBusy || !canAccept}
                aria-label={`Прийняти заявку: ${name}`}
                aria-describedby={acceptHint ? hintId : undefined}
                className={`${actionClass} bg-success text-black hover:brightness-95`}
              >
                <Check aria-hidden="true" className="size-4" />
                {pendingAction === 'accept' ? 'Прийняття…' : 'Прийняти'}
              </button>
              <button
                type="button"
                onClick={onReject}
                disabled={isBusy}
                aria-label={`Відхилити заявку: ${name}`}
                className={`${actionClass} border border-danger/50 bg-white text-danger-strong hover:bg-danger-bg`}
              >
                <X aria-hidden="true" className="size-4" />
                {pendingAction === 'reject' ? 'Відхилення…' : 'Відхилити'}
              </button>
              <button
                type="button"
                onClick={onIgnore}
                disabled={isBusy}
                aria-label={`Відхилити й ігнорувати: ${name}`}
                className={`${actionClass} px-3 text-muted-strong hover:bg-danger-bg hover:text-danger-strong sm:ml-auto`}
              >
                {pendingAction === 'ignore'
                  ? 'Відхилення…'
                  : 'Відхилити й ігнорувати'}
              </button>
            </div>
            {acceptHint && (
              <p id={hintId} className="text-xs text-muted-strong">
                {acceptHint}
              </p>
            )}
          </div>
        )}
      </div>
    </li>
  )
}

import { Link } from 'react-router-dom'
import type { OrganizationJoinRequest } from '@/types/organization'
import {
  applicantName,
  formatDateTime,
  JOIN_REQUEST_GRID,
  reviewerName,
} from './format'
import { UserAvatar } from '@/components/ui/UserAvatar'

/** Підпис і колір статусу заявки (cancelled буває лише в заявок на проєкт) */
const STATUS_BADGES: Record<
  OrganizationJoinRequest['status'],
  { label: string; className: string }
> = {
  pending: { label: 'На розгляді', className: 'bg-info text-black' },
  accepted: { label: 'Схвалено', className: 'bg-[#B5F291] text-black' },
  rejected: { label: 'Відхилено', className: 'bg-[#E14848] text-white' },
  cancelled: { label: 'Скасовано', className: 'bg-[#C2D4EA] text-black' },
}

/**
 * Заявка на вступ чи на проєкт: волонтер і контакт, запит (для проєкту — його назва з
 * посиланням на сторінку його заявок), супровідний лист («Переглянути»), дата
 * подачі, статус і кнопки «Схвалити» / «Відхилити». Поки запит до бекенду триває,
 * кнопки неактивні. У розглянутої заявки замість кнопок — коли й хто ухвалив рішення.
 */
export const JoinRequestCard = ({
  request,
  cityName,
  isMessageOpen,
  onToggleMessage,
  onAccept,
  onReject,
  pendingAction,
}: {
  request: OrganizationJoinRequest
  cityName?: string
  isMessageOpen: boolean
  onToggleMessage: () => void
  onAccept: () => void
  onReject: () => void
  /** Яка дія зараз виконується для цієї заявки */
  pendingAction: 'accepted' | 'rejected' | null
}) => {
  const { date, time } = formatDateTime(request.created_at)
  const contact = [
    request.user.nickname ? `@${request.user.nickname}` : null,
    cityName,
  ]
    .filter(Boolean)
    .join(' · ')
  const isBusy = pendingAction !== null
  const name = applicantName(request)
  const isPending = request.status === 'pending'
  const badge = STATUS_BADGES[request.status]
  const reviewedAt = request.reviewed_at
    ? formatDateTime(request.reviewed_at).date
    : null
  const reviewer = reviewerName(request)

  return (
    <li className="flex flex-col">
      <div
        className={`relative grid grid-cols-1 gap-2 px-3 py-3 text-sm ${JOIN_REQUEST_GRID} ${
          isPending ? 'bg-[#F3F8FF]' : 'bg-white'
        }`}
      >
        {/* Заявки, що чекають рішення, виділені */}
        {isPending && (
          <span
            aria-hidden="true"
            className="absolute inset-y-0 left-0 w-[3px] bg-main"
          />
        )}
        <div className="flex min-w-0 items-center gap-2">
          <UserAvatar userId={request.user.id} size={36} />
          <div className="flex min-w-0 flex-col">
            {/* Картка волонтера з кнопками рішення (SCRUM-154); для заявки на проєкт — з
                project, щоб картка розглядала її як заявку на проєкт (з ігнором) */}
            <Link
              to={
                request.project
                  ? `/volunteers/${request.user.id}?request=${request.id}&project=${request.project.id}`
                  : `/volunteers/${request.user.id}?request=${request.id}`
              }
              data-testid="join-request-view"
              className="w-fit text-black underline hover:text-main"
            >
              {name}
            </Link>
            <span className="text-xs text-black">{contact || '—'}</span>
          </div>
        </div>
        <div className="flex flex-col items-start gap-1">
          {request.project ? (
            <span className="flex min-w-0 flex-col text-black">
              Участь у проєкті
              {/* Сторінка заявок проєкту: рівень і години волонтера, ігнор, місця */}
              <Link
                to={`/organization/projects/${request.project.id}/join-requests`}
                data-testid="join-request-project"
                className="w-fit text-xs break-words text-black underline hover:text-main"
              >
                {request.project.title}
              </Link>
            </span>
          ) : (
            <span className="text-black">Вступ до організації</span>
          )}
          {request.message && (
            <button
              type="button"
              onClick={onToggleMessage}
              aria-expanded={isMessageOpen}
              className="h-5 cursor-pointer rounded-[5px] border border-main bg-white px-3 text-xs text-black hover:bg-[#F3F8FF]"
            >
              {isMessageOpen ? 'Сховати' : 'Переглянути'}
            </button>
          )}
        </div>
        <div className="flex gap-2 text-black md:flex-col md:gap-0">
          <span>{date}</span>
          <span>{time}</span>
        </div>
        <div className="flex flex-col items-start gap-1">
          <span
            className={`inline-flex h-6 items-center rounded-[5px] px-3 text-xs ${badge.className}`}
          >
            {badge.label}
          </span>
          {reviewedAt && (
            <span className="text-xs text-black">{reviewedAt}</span>
          )}
        </div>
        {isPending ? (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onAccept}
              disabled={isBusy}
              aria-label={`Схвалити заявку: ${name}`}
              className="h-6 cursor-pointer rounded-[5px] bg-[#B5F291] px-3 text-xs text-black hover:brightness-95 disabled:cursor-wait disabled:opacity-60"
            >
              {pendingAction === 'accepted' ? 'Схвалення…' : 'Схвалити'}
            </button>
            <button
              type="button"
              onClick={onReject}
              disabled={isBusy}
              aria-label={`Відхилити заявку: ${name}`}
              className="h-6 cursor-pointer rounded-[5px] bg-[#E14848] px-3 text-xs text-white hover:brightness-95 disabled:cursor-wait disabled:opacity-60"
            >
              {pendingAction === 'rejected' ? 'Відхилення…' : 'Відхилити'}
            </button>
          </div>
        ) : (
          <span className="text-xs text-black">
            {reviewer ? `Рішення: ${reviewer}` : 'Рішення ухвалено'}
          </span>
        )}
      </div>
      {isMessageOpen && request.message && (
        <div className="bg-white px-3 py-3 text-sm whitespace-pre-wrap text-black">
          <span className="text-muted-strong">Мотивація: </span>
          {request.message}
        </div>
      )}
    </li>
  )
}

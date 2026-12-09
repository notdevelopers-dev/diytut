import { useState } from 'react'
import { Link } from 'react-router-dom'
import { RetryNotice, useToast } from '@/components/feedback'
import { EmptyState } from '@/features/organizations/components/dashboard/shared'
import {
  EXPERIENCE_LABELS,
  formatEventDays,
  formatEventTime,
} from '@/features/projects/utils'
import { getApiErrorMessage } from '@/lib/errors'
import { useMyInvitations, useRespondToInvitation } from '../hooks'
import type { InvitationStatus, MyInvitation } from '../types'
import { freePlacesText } from '../utils'

const STATUS_LABELS: Record<InvitationStatus, { text: string; tone: string }> =
  {
    pending: {
      text: 'Чекає відповіді',
      tone: 'border-main bg-[#DCECFF] text-[#2f6fb8]',
    },
    accepted: {
      text: 'Прийнято',
      tone: 'border-[#7BC74D] bg-[#E9F9DD] text-[#3E7A1C]',
    },
    declined: {
      text: 'Відхилено',
      tone: 'border-[#C2D4EA] bg-white text-[#5F6F82]',
    },
  }

const InvitationItem = ({
  invitation,
  cityName,
  isResponding,
  onRespond,
}: {
  invitation: MyInvitation
  cityName?: string
  isResponding: boolean
  onRespond: (accept: boolean) => void
}) => {
  const { project } = invitation
  // Запрошення ще чекає, але проєкт уже не приймає учасників
  const isClosed = invitation.status === 'pending' && !invitation.can_respond
  const status = isClosed
    ? {
        text: 'Проєкт уже не приймає учасників',
        tone: 'border-[#C2D4EA] bg-white text-[#5F6F82]',
      }
    : STATUS_LABELS[invitation.status]
  const days = formatEventDays(project.starts_on, project.ends_on)
  const time = project.details_hidden
    ? null
    : formatEventTime(project.starts_at, project.ends_at)

  return (
    <li
      data-testid="my-invitation"
      className="flex flex-col gap-2 rounded-[5px] border border-main bg-[#DCECFF] p-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <Link
            to={`/organizations/${project.organization.id}`}
            className="w-fit text-xs text-[#2f6fb8] no-underline hover:underline"
          >
            {project.organization.name}
          </Link>
          <Link
            to={`/projects/${project.id}`}
            className="text-base font-medium break-words text-black no-underline hover:underline"
          >
            {project.title}
          </Link>
        </div>
        <span
          className={`rounded-full border px-2.5 py-0.5 text-xs ${status.tone}`}
        >
          {status.text}
        </span>
      </div>
      <p className="text-xs text-[#5F6F82]">
        {[
          days && (time ? `${days}, ${time}` : days),
          project.is_online ? 'Онлайн' : cityName,
          EXPERIENCE_LABELS[project.experience_level],
          project.is_adult_only ? '18+' : null,
          freePlacesText(project.capacity, project.accepted_count),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {invitation.message && (
        <p className="rounded-[5px] bg-[#F7FBFF] px-3 py-2 text-sm break-words whitespace-pre-line text-black">
          {invitation.message}
        </p>
      )}
      {invitation.can_respond && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onRespond(true)}
            disabled={isResponding}
            className="cursor-pointer rounded-[5px] border border-[#7BC74D] bg-[#E9F9DD] px-4 py-1.5 text-sm text-[#3E7A1C] hover:brightness-95 disabled:cursor-wait disabled:opacity-60"
          >
            Прийняти
          </button>
          <button
            type="button"
            onClick={() => onRespond(false)}
            disabled={isResponding}
            className="cursor-pointer rounded-[5px] border border-[#E14848] bg-white px-4 py-1.5 text-sm text-[#B42323] hover:bg-red-50 disabled:cursor-wait disabled:opacity-60"
          >
            Відхилити
          </button>
        </div>
      )}
    </li>
  )
}

/**
 * Запрошення волонтеру, нові першими. Прийняте одразу робить його учасником проєкту
 * (схвалена заявка); про відхилене організація сповіщення не отримує.
 */
export const MyInvitationsList = ({
  cityNames,
}: {
  cityNames: Map<number, string>
}) => {
  const { showToast } = useToast()
  const {
    data,
    isLoading,
    isFetching,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useMyInvitations()
  const respond = useRespondToInvitation()
  // Запрошення, відповідь на які ще надсилається: їхні кнопки неактивні
  const [responding, setResponding] = useState<ReadonlySet<number>>(
    () => new Set(),
  )

  // mutateAsync, а не колбеки mutate: ті спрацьовують лише для останнього виклику, а
  // відповісти можна на кілька запрошень поспіль
  const onRespond = (invitation: MyInvitation, accept: boolean) => {
    setResponding((prev) => new Set(prev).add(invitation.id))
    return respond
      .mutateAsync({ id: invitation.id, accept })
      .then(() =>
        showToast(
          accept
            ? `Ви учасник проєкту «${invitation.project.title}»`
            : 'Запрошення відхилено',
        ),
      )
      .catch((err: unknown) =>
        showToast(
          getApiErrorMessage(
            err,
            'Не вдалося відповісти на запрошення. Спробуйте ще раз.',
          ),
          'error',
        ),
      )
      .finally(() =>
        setResponding((prev) => {
          const next = new Set(prev)
          next.delete(invitation.id)
          return next
        }),
      )
  }

  if (isLoading) {
    return (
      <div
        className="flex w-full animate-pulse flex-col gap-3"
        aria-busy="true"
      >
        <div className="h-28 rounded-[5px] bg-[#DCECFF]" />
        <div className="h-28 rounded-[5px] bg-[#DCECFF]" />
      </div>
    )
  }
  if (!data) {
    return (
      <RetryNotice
        message="Не вдалося завантажити запрошення."
        onRetry={() => void refetch()}
        isRetrying={isFetching}
      />
    )
  }
  if (data.items.length === 0) {
    return (
      <EmptyState
        title="Запрошень поки немає"
        text="Коли організація запросить вас на проєкт, запрошення з’явиться тут і в сповіщеннях."
      />
    )
  }

  return (
    <div className="flex w-full flex-col gap-3">
      <ul className="flex flex-col gap-3">
        {data.items.map((invitation) => (
          <InvitationItem
            key={invitation.id}
            invitation={invitation}
            cityName={
              invitation.project.city_id !== null
                ? cityNames.get(invitation.project.city_id)
                : undefined
            }
            isResponding={responding.has(invitation.id)}
            onRespond={(accept) => void onRespond(invitation, accept)}
          />
        ))}
      </ul>
      {isFetchNextPageError && (
        <RetryNotice
          variant="inline"
          message="Не вдалося завантажити ще запрошення."
          onRetry={() => void fetchNextPage()}
          isRetrying={isFetchingNextPage}
        />
      )}
      {hasNextPage && !isFetchNextPageError && (
        <button
          type="button"
          onClick={() => void fetchNextPage()}
          disabled={isFetchingNextPage}
          className="mx-auto cursor-pointer rounded-[5px] border border-main bg-white px-4 py-1.5 text-sm text-black hover:bg-[#DCECFF] disabled:cursor-wait disabled:opacity-60"
        >
          {isFetchingNextPage ? 'Завантаження…' : 'Показати ще'}
        </button>
      )}
    </div>
  )
}

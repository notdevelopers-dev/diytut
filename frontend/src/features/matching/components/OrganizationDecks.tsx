import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useIsMutating } from '@tanstack/react-query'
import { Check, Send } from 'lucide-react'
import { RetryNotice, useToast } from '@/components/feedback'
import { UserAvatar } from '@/components/ui/UserAvatar'
import { EmptyState } from '@/features/organizations/components/dashboard/shared'
import { getApiErrorMessage } from '@/lib/errors'
import { KYIV_TIME_ZONE } from '@/lib/kyiv-time'
import {
  SWIPE_MUTATION_KEY,
  useApplicantDeck,
  useDecideApplicant,
  useResetVolunteerSkips,
  useRestartApplicantDeck,
  useSentInvitations,
  useSwipeVolunteer,
  useVolunteerDeck,
  type SwipeDirection,
} from '../hooks'
import type { ApplicantDeckItem, InvitationStatus } from '../types'
import { useDismissed } from '../useDismissed'
import { isTransientError, REFILL_AT, volunteerName } from '../utils'
import type { VolunteerCard } from '@/features/volunteers/types'
import {
  ApplicationDetails,
  DeckSkeleton,
  VolunteerMatchCard,
} from './MatchCards'
import { SwipeDeck } from './SwipeDeck'

const primaryButton =
  'cursor-pointer rounded-[5px] bg-main px-4 py-2 text-sm text-black hover:bg-main-hover disabled:cursor-wait disabled:opacity-60'

/**
 * Колода заявок організації: праворуч — прийняти, ліворуч — відхилити, «Пізніше» —
 * відкласти до кінця колоди. Порції — за курсором після останньої завантаженої заявки,
 * тож відкладені не повертаються, поки колоду не почати спочатку.
 */
export const ApplicantDeckView = ({
  organizationId,
  projectId,
  cityNames,
}: {
  organizationId: number
  projectId: number | null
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
  } = useApplicantDeck(organizationId, projectId, true)
  const { mutateAsync: decide } = useDecideApplicant(organizationId)
  const restart = useRestartApplicantDeck(organizationId)
  const { dismissed, dismiss, restore, clear } = useDismissed()
  // Відкладені й розглянуті з моменту завантаження колоди
  const [deferred, setDeferred] = useState(0)
  const [decided, setDecided] = useState(0)
  const isSwiping = useIsMutating({ mutationKey: SWIPE_MUTATION_KEY }) > 0

  const items = data?.pages.flatMap((page) => page.items) ?? []
  const deck = items.filter((item) => !dismissed.has(item.join_request.id))
  const waiting = Math.max(0, (data?.pages[0]?.total ?? 0) - decided)

  useEffect(() => {
    if (deck.length > REFILL_AT || !hasNextPage) return
    if (isFetchingNextPage || isFetchNextPageError) return
    void fetchNextPage()
  }, [
    deck.length,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
  ])

  const onSwipe = (item: ApplicantDeckItem, direction: SwipeDirection) => {
    const id = item.join_request.id
    dismiss(id)
    decide({
      joinRequestId: id,
      status: direction === 'right' ? 'accepted' : 'rejected',
    })
      .then(() => {
        setDecided((n) => n + 1)
        if (direction === 'right') {
          showToast(`Заявку прийнято: ${volunteerName(item.volunteer)}`)
        }
      })
      .catch((err: unknown) => {
        // Відмову бекенду (заявку вже розглянули, місць немає) лише пояснюємо: заявка
        // лишиться серед відкладених і повернеться, коли колоду почати спочатку
        if (isTransientError(err)) restore(id)
        else setDeferred((n) => n + 1)
        showToast(
          getApiErrorMessage(
            err,
            'Не вдалося зберегти рішення. Спробуйте ще раз.',
          ),
          'error',
        )
      })
  }

  const onLater = (item: ApplicantDeckItem) => {
    dismiss(item.join_request.id)
    setDeferred((n) => n + 1)
  }

  const startOver = () => {
    clear()
    setDeferred(0)
    setDecided(0)
    void restart()
  }

  if (isLoading) return <DeckSkeleton />
  if (!data) {
    return (
      <RetryNotice
        message="Не вдалося завантажити заявки."
        onRetry={() => void refetch()}
        isRetrying={isFetching}
      />
    )
  }
  if (deck.length === 0) {
    if (isFetchNextPageError) {
      return (
        <RetryNotice
          message="Не вдалося завантажити наступні заявки."
          onRetry={() => void fetchNextPage()}
          isRetrying={isFetchingNextPage}
        />
      )
    }
    if (hasNextPage) return <DeckSkeleton />
    return deferred > 0 ? (
      <EmptyState
        title="Залишилися відкладені заявки"
        text={`Ви відклали заявок: ${deferred}. Поверніться до них, коли будете готові.`}
      >
        <button
          type="button"
          onClick={startOver}
          disabled={isSwiping}
          className={primaryButton}
        >
          Переглянути відкладені
        </button>
      </EmptyState>
    ) : (
      <EmptyState
        title="Нових заявок немає"
        text="Тут з’являються заявки на вступ до організації й на проєкти, що ще не почалися."
      />
    )
  }

  return (
    <div className="flex flex-col items-center gap-3">
      <p className="text-sm text-[#5F6F82]" aria-live="polite">
        Чекають розгляду: {waiting}
      </p>
      <SwipeDeck
        items={deck}
        getKey={(item) => item.join_request.id}
        ariaLabel="Заявки волонтерів"
        left={{ label: 'Відхилити' }}
        right={{
          label: 'Прийняти',
          icon: <Check size={18} aria-hidden="true" />,
        }}
        onSwipe={onSwipe}
        onLater={onLater}
        renderCard={(item) => (
          <VolunteerMatchCard
            volunteer={item.volunteer}
            cardPath={`/volunteers/${item.volunteer.id}?request=${item.join_request.id}${
              item.project ? `&project=${item.project.id}` : ''
            }`}
          >
            <ApplicationDetails
              project={item.project}
              message={item.join_request.message}
              cityName={
                item.project?.city_id != null
                  ? cityNames.get(item.project.city_id)
                  : undefined
              }
            />
          </VolunteerMatchCard>
        )}
      />
    </div>
  )
}

/**
 * Пошук волонтерів для проєкту: ті, хто ввімкнув «Відкритий до запрошень» і підходить
 * за віком і рівнем. Праворуч — запросити (з листом message), ліворуч — пропустити.
 */
export const VolunteerDeckView = ({
  projectId,
  message,
}: {
  projectId: number
  message: string
}) => {
  const { showToast } = useToast()
  const { data, isLoading, isFetching, refetch, error, dataUpdatedAt } =
    useVolunteerDeck(projectId)
  const { mutateAsync: swipe } = useSwipeVolunteer(projectId)
  const { dismissed, dismiss, restore, clear } = useDismissed()
  const reset = useResetVolunteerSkips(projectId, clear)
  const isSwiping = useIsMutating({ mutationKey: SWIPE_MUTATION_KEY }) > 0

  const deck = (data?.items ?? []).filter((item) => !dismissed.has(item.id))
  const unseen = data ? Math.max(0, data.total - data.items.length) : 0
  const hasMore = unseen > 0

  // Довантаження: раз на відповідь сервера, коли попередні свайпи вже збережено
  const refilledFor = useRef(0)
  useEffect(() => {
    if (!hasMore || deck.length > REFILL_AT || isFetching || isSwiping) return
    if (refilledFor.current === dataUpdatedAt) return
    refilledFor.current = dataUpdatedAt
    void refetch()
  }, [hasMore, deck.length, isFetching, isSwiping, dataUpdatedAt, refetch])

  const onSwipe = (volunteer: VolunteerCard, direction: SwipeDirection) => {
    dismiss(volunteer.id)
    swipe({ userId: volunteer.id, direction, message })
      .then(() => {
        if (direction === 'right') {
          showToast(`Запрошення надіслано: ${volunteerName(volunteer)}`)
        }
      })
      .catch((err: unknown) => {
        if (isTransientError(err)) restore(volunteer.id)
        showToast(
          getApiErrorMessage(
            err,
            direction === 'right'
              ? 'Не вдалося надіслати запрошення. Спробуйте ще раз.'
              : 'Не вдалося пропустити волонтера. Спробуйте ще раз.',
          ),
          'error',
        )
      })
  }

  if (isLoading) return <DeckSkeleton />
  if (!data) {
    // Проєкт уже почався, організацію заблоковано тощо: текст за кодом помилки
    return (
      <RetryNotice
        message={getApiErrorMessage(
          error,
          'Не вдалося завантажити волонтерів.',
        )}
        onRetry={() => void refetch()}
        isRetrying={isFetching}
      />
    )
  }
  if (deck.length === 0) {
    if (hasMore) return <DeckSkeleton />
    return (
      <EmptyState
        title="Волонтерів поки немає"
        text="Тут з’являються повнолітні волонтери, які ввімкнули «Відкритий до запрошень», підходять за рівнем і ще не подавали заявки на цей проєкт."
      >
        <button
          type="button"
          onClick={() =>
            reset.mutate(undefined, {
              onError: (err) =>
                showToast(
                  getApiErrorMessage(
                    err,
                    'Не вдалося повернути пропущених волонтерів.',
                  ),
                  'error',
                ),
            })
          }
          disabled={reset.isPending || isSwiping}
          className={primaryButton}
        >
          Показати пропущених знову
        </button>
      </EmptyState>
    )
  }

  return (
    <div className="flex flex-col items-center gap-3">
      <p className="text-sm text-[#5F6F82]" aria-live="polite">
        Волонтерів у підборі: {deck.length + unseen}
      </p>
      <SwipeDeck
        items={deck}
        getKey={(volunteer) => volunteer.id}
        ariaLabel="Волонтери для проєкту"
        left={{ label: 'Пропустити' }}
        right={{
          label: 'Запросити',
          icon: <Send size={18} aria-hidden="true" />,
        }}
        onSwipe={onSwipe}
        renderCard={(volunteer) => (
          <VolunteerMatchCard
            volunteer={volunteer}
            cardPath={`/volunteers/${volunteer.id}`}
          />
        )}
      />
    </div>
  )
}

const SENT_STATUS: Record<InvitationStatus, { text: string; tone: string }> = {
  pending: {
    text: 'Чекає відповіді',
    tone: 'border-main bg-[#DCECFF] text-[#2f6fb8]',
  },
  accepted: {
    text: 'Прийняв',
    tone: 'border-[#7BC74D] bg-[#E9F9DD] text-[#3E7A1C]',
  },
  declined: {
    text: 'Відмовився',
    tone: 'border-[#C2D4EA] bg-white text-[#5F6F82]',
  },
}

const dateFormat = new Intl.DateTimeFormat('uk-UA', {
  day: 'numeric',
  month: 'long',
  timeZone: KYIV_TIME_ZONE,
})

/** Надіслані на проєкт запрошення, нові першими, зі станом відповіді */
export const SentInvitationsList = ({ projectId }: { projectId: number }) => {
  const {
    data,
    isLoading,
    isFetching,
    refetch,
    error,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useSentInvitations(projectId)

  if (isLoading) {
    return (
      <div className="flex animate-pulse flex-col gap-2" aria-busy="true">
        <div className="h-14 rounded-[5px] bg-[#DCECFF]" />
        <div className="h-14 rounded-[5px] bg-[#DCECFF]" />
      </div>
    )
  }
  if (!data) {
    return (
      <RetryNotice
        message={getApiErrorMessage(
          error,
          'Не вдалося завантажити запрошення.',
        )}
        onRetry={() => void refetch()}
        isRetrying={isFetching}
      />
    )
  }
  if (data.items.length === 0) {
    return (
      <EmptyState
        title="Запрошень ще немає"
        text="Запросіть волонтерів у розділі «Пошук волонтерів»: свайп праворуч надсилає запрошення."
      />
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-[#5F6F82]">Усього запрошень: {data.total}</p>
      <ul className="flex flex-col gap-2">
        {data.items.map((invitation) => {
          const status = SENT_STATUS[invitation.status]
          return (
            <li
              key={invitation.id}
              data-testid="sent-invitation"
              className="flex flex-wrap items-center gap-3 rounded-[5px] border border-[#DCECFF] bg-white px-3 py-2"
            >
              <UserAvatar userId={invitation.volunteer.id} size={36} />
              <div className="flex min-w-0 flex-1 flex-col">
                <Link
                  to={`/volunteers/${invitation.volunteer.id}`}
                  className="truncate text-sm font-medium text-black no-underline hover:underline"
                >
                  {volunteerName(invitation.volunteer)}
                </Link>
                <span className="text-xs text-[#5F6F82]">
                  Надіслано {dateFormat.format(new Date(invitation.created_at))}
                </span>
              </div>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs ${status.tone}`}
              >
                {status.text}
              </span>
            </li>
          )
        })}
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

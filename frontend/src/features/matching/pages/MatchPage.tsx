import { useEffect, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useIsMutating } from '@tanstack/react-query'
import { Heart } from 'lucide-react'
import { RetryNotice, useToast } from '@/components/feedback'
import {
  EmptyState,
  SectionTitle,
} from '@/features/organizations/components/dashboard/shared'
import { projectJoinErrorText } from '@/features/projects/utils'
import { OpenToOffersToggle } from '@/features/users/components/OpenToOffersToggle'
import { useMyProfile } from '@/features/users/hooks'
import { getApiErrorMessage } from '@/lib/errors'
import { DeckSkeleton, MatchProjectCard } from '../components/MatchCards'
import { MyInvitationsList } from '../components/MyInvitationsList'
import { SwipeDeck } from '../components/SwipeDeck'
import { MatchTabs } from '../components/MatchTabs'
import {
  SWIPE_MUTATION_KEY,
  useMyInvitations,
  useProjectFeed,
  useResetProjectSkips,
  useSwipeProject,
  type SwipeDirection,
} from '../hooks'
import { useDismissed } from '../useDismissed'
import { useLookups } from '../useLookups'
import { isTransientError, REFILL_AT } from '../utils'
import type { MatchProject } from '../types'

type MatchTab = 'projects' | 'invitations'

const TABS: { value: MatchTab; label: string }[] = [
  { value: 'projects', label: 'Проєкти' },
  { value: 'invitations', label: 'Запрошення' },
]

/**
 * Стрічка проєктів: праворуч — заявка без листа, ліворуч — пропустити. Наступні проєкти
 * довантажуються, коли в колоді лишається кілька карток і жоден свайп не обробляється.
 */
const ProjectFeed = () => {
  const { showToast } = useToast()
  const { cityNames, categoryNames } = useLookups()
  const { data, isLoading, isFetching, refetch, dataUpdatedAt } =
    useProjectFeed()
  const { mutateAsync: swipe } = useSwipeProject()
  const { dismissed, dismiss, restore, clear } = useDismissed()
  const reset = useResetProjectSkips(clear)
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

  const onSwipe = (project: MatchProject, direction: SwipeDirection) => {
    dismiss(project.id)
    swipe({ projectId: project.id, direction })
      .then(() => {
        if (direction === 'right') {
          showToast(`Заявку на «${project.title}» надіслано`)
        }
      })
      .catch((err: unknown) => {
        // Мережа чи перевантаження — картка повертається; відмову бекенду (місць уже
        // немає тощо) лише пояснюємо: у стрічці такого проєкту вже не буде
        if (isTransientError(err)) restore(project.id)
        showToast(
          direction === 'right'
            ? projectJoinErrorText(err)
            : getApiErrorMessage(
                err,
                'Не вдалося пропустити проєкт. Спробуйте ще раз.',
              ),
          'error',
        )
      })
  }

  if (isLoading) return <DeckSkeleton />
  if (!data) {
    return (
      <RetryNotice
        message="Не вдалося завантажити проєкти."
        onRetry={() => void refetch()}
        isRetrying={isFetching}
      />
    )
  }
  if (deck.length === 0) {
    if (hasMore) return <DeckSkeleton />
    return (
      <EmptyState
        title="Проєкти закінчилися"
        text="Ви переглянули всі проєкти, які зараз вам підходять за віком, рівнем і вільними місцями. Нові з’являться, щойно організації їх опублікують."
      >
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() =>
              reset.mutate(undefined, {
                onError: (err) =>
                  showToast(
                    getApiErrorMessage(
                      err,
                      'Не вдалося повернути пропущені проєкти.',
                    ),
                    'error',
                  ),
              })
            }
            disabled={reset.isPending || isSwiping}
            className="cursor-pointer rounded-[5px] bg-main px-4 py-2 text-sm text-black hover:bg-main-hover disabled:cursor-wait disabled:opacity-60"
          >
            Показати пропущені знову
          </button>
          <Link
            to="/projects"
            className="rounded-[5px] border border-main bg-white px-4 py-2 text-sm text-black no-underline hover:bg-[#DCECFF]"
          >
            До каталогу
          </Link>
        </div>
      </EmptyState>
    )
  }

  return (
    <div className="flex flex-col items-center gap-3">
      <p className="text-sm text-[#5F6F82]" aria-live="polite">
        У стрічці: {deck.length + unseen}
      </p>
      <SwipeDeck
        items={deck}
        getKey={(project) => project.id}
        ariaLabel="Проєкти для вас"
        left={{ label: 'Пропустити' }}
        right={{
          label: 'Хочу долучитися',
          icon: <Heart size={18} aria-hidden="true" />,
        }}
        onSwipe={onSwipe}
        renderCard={(project) => (
          <MatchProjectCard
            project={project}
            cityName={
              project.city_id !== null
                ? cityNames.get(project.city_id)
                : undefined
            }
            categoryNames={categoryNames}
          />
        )}
      />
    </div>
  )
}

/** Запрошення від організацій і перемикач, від якого залежить, чи вони приходитимуть */
const Invitations = () => {
  const { cityNames } = useLookups()
  const { data: profile } = useMyProfile()
  return (
    <div className="flex flex-col items-center gap-5">
      {profile && <OpenToOffersToggle profile={profile} />}
      <MyInvitationsList cityNames={cityNames} />
    </div>
  )
}

/**
 * Підбір для волонтера (/match): стрічка проєктів, які гортають свайпами, і запрошення
 * від організацій (?tab=invitations, сюди ж ведуть сповіщення). Сторінка робить сталу
 * кількість запитів: стрічку порціями до 20 проєктів і першу сторінку запрошень.
 */
export const MatchPage = () => {
  const [searchParams, setSearchParams] = useSearchParams()
  const tab: MatchTab =
    searchParams.get('tab') === 'invitations' ? 'invitations' : 'projects'
  // Лічильник на вкладці: той самий запит, що й список запрошень
  const { data: invitations } = useMyInvitations()
  const waiting =
    invitations?.items.filter((item) => item.can_respond).length ?? 0

  return (
    <div className="flex flex-col">
      <SectionTitle>Підбір проєктів</SectionTitle>
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-5 px-3 py-4 sm:px-6">
        <MatchTabs
          tabs={TABS.map((item) => ({
            ...item,
            badge: item.value === 'invitations' ? waiting : 0,
          }))}
          value={tab}
          onChange={(value) =>
            setSearchParams(value === 'projects' ? {} : { tab: value }, {
              replace: true,
            })
          }
        />
        {tab === 'projects' ? <ProjectFeed /> : <Invitations />}
      </div>
    </div>
  )
}

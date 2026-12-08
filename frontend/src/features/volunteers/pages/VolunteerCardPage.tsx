import { useState } from 'react'
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom'
import { ChevronLeft, Star } from 'lucide-react'
import { RetryNotice, useToast } from '@/components/feedback'
import {
  actionButtonClass,
  cardClass,
  cardListClass,
  cardTitleClass,
  EmptyNote,
  PageHeader,
  pageContainerClass,
  pageHeaderMutedClass,
  StatTile,
} from '@/components/ui'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { UserAvatar } from '@/components/ui/UserAvatar'
import { RatingStars } from '@/features/organizations/components/OrganizationReviews'
import { formatHours } from '@/features/organizations/components/project-requests/utils'
import { useReviewJoinRequest } from '@/features/organizations/hooks'
import { formatRating, reviewsLabel } from '@/features/organizations/reviews'
import { useReviewProjectJoinRequest } from '@/features/projects/hooks'
import { EXPERIENCE_LABELS } from '@/features/projects/utils'
import { useActiveOrganization } from '@/features/users/profileMode'
import { getApiErrorMessage, getErrorStatus } from '@/lib/errors'
import {
  useJoinRequest,
  useVolunteerCard,
  useVolunteerFeedbacks,
} from '../hooks'

const reviewDate = new Intl.DateTimeFormat('uk-UA', {
  timeZone: 'Europe/Kyiv',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

type Decision = 'accept' | 'reject' | 'ignore'

/** Кнопки рішення: на всю ширину бічної картки, одна під одною */
const decisionButton =
  'flex h-11 w-full cursor-pointer items-center justify-center rounded-full px-4 text-sm font-medium text-black transition-colors disabled:cursor-wait disabled:opacity-60'

/** Повідомлення в картці рішення (заявку розглянуто, немає права тощо) */
const decisionNoteClass = 'text-sm text-black'

/**
 * Картка волонтера для організації (SCRUM-154, /volunteers/:id): шапка як у профілі
 * (аватар, ім'я, місто, рівень), цифри й відгуки організацій. Біографії й контактів
 * немає: бекенд їх у картці не віддає. Відкрита із заявки (?request=…, для заявки на
 * проєкт ще &project=…) — з карткою рішення, поки заявка волонтера чекає на розгляд.
 */
export const VolunteerCardPage = () => {
  const userId = Number(useParams().id)
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { showToast } = useToast()
  const requestId = Number(searchParams.get('request')) || null
  const projectId = Number(searchParams.get('project')) || 0
  const isProjectRequest = requestId !== null && projectId > 0

  const { organization } = useActiveOrganization()
  // Картку часто відкривають у новій вкладці: тоді «назад» в історії немає,
  // тож ведемо на явну адресу списку заявок
  const requestsHref = isProjectRequest
    ? `/organization/projects/${projectId}/join-requests`
    : requestId !== null
      ? '/organization/dashboard?tab=requests'
      : null
  const goBack = () => {
    if (location.key !== 'default') void navigate(-1)
    else
      void navigate(
        requestsHref ?? (organization ? '/organization/dashboard' : '/'),
      )
  }
  const reviewOrgRequest = useReviewJoinRequest(organization?.id)
  const reviewProjectRequest = useReviewProjectJoinRequest(projectId)
  const isDeciding =
    reviewOrgRequest.isPending || reviewProjectRequest.isPending
  const [confirm, setConfirm] = useState<'reject' | 'ignore' | null>(null)
  const [decided, setDecided] = useState<Decision | null>(null)

  const { data: card, isLoading, error, refetch } = useVolunteerCard(userId)
  const feedbacks = useVolunteerFeedbacks(userId, Boolean(card))

  // Кнопки рішення — лише для заявки цього волонтера, що ще чекає на розгляд, і того
  // ж виду, що в посиланні (заявка на проєкт — із ?project= цього проєкту)
  const pendingRequest = useJoinRequest(requestId ?? 0, requestId !== null)
  const isLookupPending = requestId !== null && pendingRequest.isPending
  const lookupStatus = getErrorStatus(pendingRequest.error)
  // 403 — немає права розглядати заявки, 404 — заявки немає чи вона чужа: повтор не допоможе
  const isLookupForbidden = lookupStatus === 403
  const isLookupFailed =
    pendingRequest.isError && !isLookupForbidden && lookupStatus !== 404
  const canDecide =
    pendingRequest.data?.user_id === userId &&
    pendingRequest.data.status === 'pending' &&
    pendingRequest.data.project_id === (isProjectRequest ? projectId : null)

  const decide = (decision: Decision) => {
    if (requestId === null) return
    const status = decision === 'accept' ? 'accepted' : 'rejected'
    const callbacks = {
      onSuccess: () => {
        setDecided(decision)
        showToast(
          decision === 'accept' ? 'Заявку прийнято' : 'Заявку відхилено',
        )
      },
      onError: (err: unknown) => {
        showToast(
          getApiErrorMessage(err, 'Не вдалося зберегти рішення'),
          'error',
        )
        // Заявку могли вже розглянути в іншій вкладці: перевіряємо, чи ще є що вирішувати
        void pendingRequest.refetch()
      },
      onSettled: () => setConfirm(null),
    }
    if (isProjectRequest) {
      reviewProjectRequest.mutate(
        { id: requestId, status, ignore: decision === 'ignore' },
        callbacks,
      )
    } else {
      reviewOrgRequest.mutate({ id: requestId, status }, callbacks)
    }
  }

  if (isLoading) {
    return (
      <div aria-busy="true" className="animate-pulse pb-10">
        <PageHeader>
          <div className="flex items-center gap-4 sm:gap-6">
            <div className="size-20 shrink-0 rounded-full bg-white/70 sm:size-28" />
            <div className="flex flex-1 flex-col gap-2">
              <div className="h-8 w-56 rounded-full bg-white/70" />
              <div className="h-4 w-32 rounded-full bg-white/70" />
            </div>
          </div>
        </PageHeader>
        <div className={`${pageContainerClass} mt-5`}>
          <div className="h-40 rounded-xl bg-white" />
        </div>
      </div>
    )
  }

  // Велика помилка — лише коли картки ще немає: невдале фонове перечитування не
  // ховає вже показаних даних
  if (!card) {
    const status = getErrorStatus(error)
    const title =
      status === 403
        ? 'Немає доступу до картки'
        : status === 404 || !(userId > 0)
          ? 'Волонтера не знайдено'
          : 'Не вдалося завантажити картку'
    const text =
      status === 403
        ? 'Картку бачать організації, до яких волонтер подавав заявку або в яких він учасник, — їхні учасники з правом розглядати заявки чи залишати відгуки.'
        : status === 404 || !(userId > 0)
          ? 'Можливо, посилання застаріло.'
          : 'Перевірте з’єднання й спробуйте ще раз.'
    const isKnown = status === 403 || status === 404 || !(userId > 0)
    return (
      <div className={`${pageContainerClass} py-8`}>
        <div
          data-testid={status === 403 ? 'forbidden-state' : 'error-state'}
          className={cardClass}
        >
          <EmptyNote title={title} text={text}>
            <button
              type="button"
              onClick={isKnown ? goBack : () => void refetch()}
              className={`${actionButtonClass.primary} mt-2`}
            >
              {isKnown ? 'Назад' : 'Спробувати знову'}
            </button>
          </EmptyNote>
        </div>
      </div>
    )
  }

  const fullName =
    [card.first_name, card.last_name].filter(Boolean).join(' ') || 'Волонтер'
  const hasRating = card.average_rating !== null && card.reviews_count > 0

  // Картка рішення щодо заявки — лише коли картку відкрито із заявки
  const decision =
    requestId === null ? null : decided ? (
      <p role="status" className={decisionNoteClass}>
        {decided === 'accept'
          ? 'Заявку прийнято.'
          : decided === 'ignore'
            ? 'Заявку відхилено, волонтера додано до списку ігнорованих.'
            : 'Заявку відхилено.'}{' '}
        {requestsHref && (
          <Link
            to={requestsHref}
            className="text-black underline underline-offset-2 hover:text-main"
          >
            Повернутися до заявок
          </Link>
        )}
      </p>
    ) : isLookupPending ? (
      <div
        aria-busy="true"
        className="h-11 animate-pulse rounded-full bg-main-light"
      />
    ) : isLookupForbidden ? (
      <p data-testid="card-request-forbidden" className={decisionNoteClass}>
        {getApiErrorMessage(
          pendingRequest.error,
          'Розглядати заявки можуть лише учасники організації з таким правом.',
        )}
      </p>
    ) : isLookupFailed ? (
      <RetryNotice
        message="Не вдалося перевірити заявку."
        onRetry={() => void pendingRequest.refetch()}
        isRetrying={pendingRequest.isFetching}
      />
    ) : !canDecide ? (
      <p data-testid="card-request-closed" className={decisionNoteClass}>
        Заявка вже не чекає на розгляд: її розглянули, скасували або посилання
        застаріло.{' '}
        {requestsHref && (
          <Link
            to={requestsHref}
            className="text-black underline underline-offset-2 hover:text-main"
          >
            До заявок
          </Link>
        )}
      </p>
    ) : (
      <div className="flex flex-col gap-2">
        <button
          type="button"
          data-testid="card-accept"
          onClick={() => decide('accept')}
          disabled={isDeciding}
          className={`${decisionButton} bg-success hover:bg-success-hover`}
        >
          Прийняти
        </button>
        <button
          type="button"
          data-testid="card-reject"
          onClick={() => setConfirm('reject')}
          disabled={isDeciding}
          className={`${decisionButton} border border-danger bg-white hover:bg-danger/10`}
        >
          Відхилити
        </button>
        {/* Ігнор буває лише для заявок на проєкт */}
        {isProjectRequest && (
          <button
            type="button"
            data-testid="card-ignore"
            onClick={() => setConfirm('ignore')}
            disabled={isDeciding}
            className="mx-auto cursor-pointer text-sm text-muted-strong underline underline-offset-2 hover:text-black disabled:cursor-wait"
          >
            Відхилити та ігнорувати
          </button>
        )}
      </div>
    )

  return (
    <div data-testid="volunteer-card-page" className="pb-10">
      <PageHeader label="Картка волонтера">
        {/* Назад — туди, звідки прийшли (зазвичай до заявок) */}
        <nav aria-label="Навігаційний ланцюжок" className="text-sm">
          <button
            type="button"
            onClick={goBack}
            className={`inline-flex cursor-pointer items-center gap-1 underline-offset-2 hover:text-black hover:underline ${pageHeaderMutedClass}`}
          >
            <ChevronLeft aria-hidden="true" className="-ml-1 size-4" />
            {requestsHref ? 'До заявок' : 'Назад'}
          </button>
        </nav>
        <div className="flex min-w-0 items-center gap-4 sm:gap-6">
          <UserAvatar
            userId={card.id}
            size={112}
            className="size-20 shrink-0 self-start rounded-full ring-4 ring-white sm:size-28 sm:self-center"
          />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <p className={`text-sm ${pageHeaderMutedClass}`}>
              Картка волонтера
            </p>
            <h1 className="font-head text-3xl break-words text-black sm:text-4xl">
              {fullName}
            </h1>
            <p className={`text-sm break-words ${pageHeaderMutedClass}`}>
              {card.nickname && `@${card.nickname} · `}
              {card.city?.name ?? 'Місто не вказано'}
            </p>
            <div className="flex flex-wrap gap-2">
              <span className="inline-flex h-8 items-center rounded-full bg-white px-4 text-sm text-black">
                Волонтер
              </span>
              <span className="inline-flex h-8 items-center rounded-full bg-info px-4 text-sm text-black">
                {EXPERIENCE_LABELS[card.experience_level]}
              </span>
            </div>
          </div>
        </div>
      </PageHeader>

      {/* На телефоні спершу цифри й рішення, з lg — праворуч від відгуків */}
      <div
        className={`${pageContainerClass} mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]`}
      >
        <aside className="flex flex-col gap-5 lg:col-start-2 lg:row-start-1">
          {decision && (
            <section
              aria-labelledby="volunteer-decision-title"
              data-testid="card-decision"
              className={cardClass}
            >
              <h2 id="volunteer-decision-title" className={cardTitleClass}>
                Заявка {isProjectRequest ? 'на проєкт' : 'на вступ'}
              </h2>
              {decision}
            </section>
          )}
          <section
            aria-labelledby="volunteer-numbers-title"
            className={cardClass}
          >
            <h2 id="volunteer-numbers-title" className={cardTitleClass}>
              Досвід
            </h2>
            {/* Рівень уже в шапці: тут лише те, чого там немає */}
            <dl className="grid grid-cols-2 gap-2">
              <StatTile
                label="Підтверджено"
                value={formatHours(card.confirmed_hours)}
              />
              <StatTile
                label="Оцінка"
                value={
                  hasRating ? (
                    <span className="flex items-center gap-1">
                      {formatRating(card.average_rating ?? 0)}
                      <Star
                        aria-hidden="true"
                        className="size-4 fill-[#F8B26C] text-[#F8B26C]"
                      />
                    </span>
                  ) : (
                    '—'
                  )
                }
                hint={
                  hasRating
                    ? reviewsLabel(card.reviews_count)
                    : 'Відгуків ще немає'
                }
              />
            </dl>
          </section>
        </aside>

        {/* Відгуки організацій про волонтера: замість біографії */}
        <section
          aria-labelledby="volunteer-reviews-title"
          className={`${cardClass} lg:col-start-1 lg:row-start-1`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="volunteer-reviews-title" className={cardTitleClass}>
              Відгуки організацій
            </h2>
            {feedbacks.data && feedbacks.data.averageRating !== null && (
              <p className="flex items-center gap-1.5 text-sm text-black">
                <RatingStars rating={feedbacks.data.averageRating} size={14} />
                {formatRating(feedbacks.data.averageRating)} ·{' '}
                {reviewsLabel(feedbacks.data.total)}
              </p>
            )}
          </div>

          {feedbacks.isLoading ? (
            <div className="flex animate-pulse flex-col gap-2" aria-busy="true">
              <div className="h-[72px] rounded-lg bg-main-light" />
              <div className="h-[72px] rounded-lg bg-main-light" />
            </div>
          ) : !feedbacks.data ? (
            // Велика помилка — лише без даних: невдале «Показати ще» не ховає
            // вже показаних відгуків
            <RetryNotice
              message="Не вдалося завантажити відгуки."
              onRetry={() => void feedbacks.refetch()}
              isRetrying={feedbacks.isFetching}
            />
          ) : feedbacks.data.total === 0 ? (
            <p
              data-testid="volunteer-reviews-empty"
              className="text-sm text-muted-strong"
            >
              Організації ще не залишали відгуків про цього волонтера.
            </p>
          ) : (
            <>
              <ul className={cardListClass}>
                {feedbacks.data.items.map((review) => (
                  <li
                    key={review.id}
                    data-testid="volunteer-review"
                    className="py-3 first:pt-0 last:pb-0"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <RatingStars rating={review.rating} />
                      <time
                        dateTime={review.created_at}
                        className="text-xs text-muted-strong"
                      >
                        {reviewDate.format(new Date(review.created_at))}
                      </time>
                    </div>
                    <p className="mt-1 text-sm font-medium break-words text-black">
                      <Link
                        to={`/organizations/${review.organization.id}`}
                        className="text-black no-underline hover:underline"
                      >
                        {review.organization.name}
                      </Link>
                    </p>
                    <p className="text-xs text-muted-strong">
                      Проєкт:{' '}
                      <Link
                        to={`/projects/${review.project.id}`}
                        className="break-words text-muted-strong underline underline-offset-2 hover:text-black"
                      >
                        {review.project.title}
                      </Link>
                    </p>
                    {review.comment && (
                      <p className="mt-1.5 text-sm break-words whitespace-pre-line text-black">
                        {review.comment}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
              {feedbacks.isFetchNextPageError && (
                <RetryNotice
                  variant="inline"
                  message="Не вдалося завантажити наступні відгуки."
                  onRetry={() => void feedbacks.fetchNextPage()}
                  isRetrying={feedbacks.isFetchingNextPage}
                />
              )}
              {feedbacks.hasNextPage && !feedbacks.isFetchNextPageError && (
                <button
                  type="button"
                  onClick={() => void feedbacks.fetchNextPage()}
                  disabled={feedbacks.isFetchingNextPage}
                  className="mx-auto h-9 cursor-pointer rounded-full border border-main bg-white px-5 text-sm text-black hover:bg-main-faint disabled:cursor-wait disabled:opacity-60"
                >
                  {feedbacks.isFetchingNextPage
                    ? 'Завантаження…'
                    : 'Показати ще'}
                </button>
              )}
            </>
          )}
        </section>
      </div>

      {confirm && (
        <ConfirmDialog
          title={
            confirm === 'ignore'
              ? 'Відхилити та ігнорувати?'
              : 'Відхилити заявку?'
          }
          confirmLabel={
            confirm === 'ignore' ? 'Відхилити та ігнорувати' : 'Відхилити'
          }
          pendingLabel="Збереження…"
          cancelLabel="Скасувати"
          isPending={isDeciding}
          onConfirm={() => decide(confirm)}
          onCancel={() => setConfirm(null)}
        >
          {confirm === 'ignore'
            ? `${fullName} більше не зможе подавати заявки на проєкти вашої організації, доки ви не знімете ігнор.`
            : `Заявку ${fullName} буде відхилено.`}
        </ConfirmDialog>
      )}
    </div>
  )
}

export default VolunteerCardPage

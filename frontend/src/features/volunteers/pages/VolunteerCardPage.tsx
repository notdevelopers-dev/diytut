import { useState } from 'react'
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom'
import avatarIcon from '@/assets/icons/menu/avatar.svg'
import { RetryNotice, useToast } from '@/components/feedback'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { useAuth } from '@/features/auth/hooks'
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

const actionButton =
  'flex h-[42px] cursor-pointer items-center justify-center rounded-[5px] px-3 text-base text-black transition hover:brightness-95 disabled:cursor-wait disabled:opacity-60'

/**
 * Картка волонтера для організації (SCRUM-154, /volunteers/:id) за макетом Figma
 * «Volunteer card»: ім'я, місто, рівень і години, відгуки організацій. Біографії й
 * контактів немає: бекенд їх у картці не віддає. Відкрита із заявки
 * (?request=…, для заявки на проєкт ще &project=…) — з кнопками рішення, поки заявка
 * цього волонтера ще чекає на розгляд.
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
  // Власну заявку розглядає інший організатор (бекенд: cannot_review_own_request)
  const { user: currentUser } = useAuth()
  const isOwnRequest = String(userId) === currentUser?.id
  const canDecide =
    !isOwnRequest &&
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
      <div aria-busy="true" className="animate-pulse">
        <div className="h-12 bg-info/60" />
        <div className="mx-auto flex w-full max-w-[851px] gap-5 px-4 py-6">
          <div className="size-[78px] shrink-0 rounded-full bg-[#DCECFF] sm:size-32" />
          <div className="flex flex-1 flex-col gap-2 pt-2">
            <div className="h-6 w-48 rounded-[5px] bg-[#DCECFF]" />
            <div className="h-4 w-28 rounded-[5px] bg-[#DCECFF]" />
          </div>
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
      <div className="mx-auto w-full max-w-[851px] px-4 py-8">
        <div
          data-testid={status === 403 ? 'forbidden-state' : 'error-state'}
          className={`rounded-[5px] border p-8 text-center ${
            isKnown ? 'border-main bg-[#DCECFF]' : 'border-red-300 bg-red-50'
          }`}
        >
          <p className="mb-1 text-base font-bold text-black">{title}</p>
          <p className="mb-4 text-sm text-black/70">{text}</p>
          {isKnown ? (
            <button
              type="button"
              onClick={goBack}
              className="cursor-pointer rounded-[5px] bg-main px-4 py-2 text-sm text-black hover:bg-main-hover"
            >
              Назад
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void refetch()}
              className="cursor-pointer rounded-[5px] bg-main px-4 py-2 text-sm text-black hover:bg-main-hover"
            >
              Спробувати знову
            </button>
          )}
        </div>
      </div>
    )
  }

  const fullName =
    [card.first_name, card.last_name].filter(Boolean).join(' ') || 'Волонтер'

  return (
    <div data-testid="volunteer-card-page" className="flex flex-col">
      {/* Жовта смуга з назвою, як у макеті */}
      <div className="bg-info/70 px-4 py-1.5">
        <h1 className="mx-auto w-full max-w-[851px] font-head text-3xl font-normal text-black sm:text-4xl">
          Картка волонтера
        </h1>
      </div>

      <div className="mx-auto flex w-full max-w-[851px] flex-col gap-6 px-4 py-6">
        {/* Волонтер ліворуч, рівень і години праворуч */}
        <section
          aria-label="Волонтер"
          className="flex flex-col gap-5 border-b-2 border-[#DCECFF] pb-6 md:flex-row md:items-start md:justify-between"
        >
          <div className="flex items-center gap-4 sm:gap-5">
            <img
              src={avatarIcon}
              alt=""
              className="size-[78px] shrink-0 sm:size-32"
            />
            <div className="flex min-w-0 flex-col gap-1.5">
              <p className="text-xl font-medium break-words text-black sm:text-2xl">
                {fullName}
              </p>
              {card.nickname && (
                <p className="text-sm text-[#5F6F82]">@{card.nickname}</p>
              )}
              <p className="text-sm text-black">
                Місто: {card.city?.name ?? 'не вказано'}
              </p>
              <span className="w-fit rounded-full border border-main bg-[#DCECFF] px-6 py-0.5 text-sm text-main">
                Волонтер
              </span>
            </div>
          </div>

          <dl className="flex flex-col gap-3 md:w-[330px] md:pt-2">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-sm text-black">Рівень волонтера</dt>
              <dd className="w-[140px] rounded-[5px] border border-[#DCECFF] bg-white px-3 py-0.5 text-sm text-black">
                {EXPERIENCE_LABELS[card.experience_level]}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-sm text-black">Кількість годин</dt>
              <dd className="w-[140px] rounded-[5px] border border-[#DCECFF] bg-white px-3 py-0.5 text-sm text-black">
                {formatHours(card.confirmed_hours)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-sm text-black">Оцінка організацій</dt>
              <dd className="flex w-[140px] items-center gap-1.5 rounded-[5px] border border-[#DCECFF] bg-white px-3 py-0.5 text-sm text-black">
                {card.average_rating !== null && card.reviews_count > 0 ? (
                  <>
                    <RatingStars rating={card.average_rating} size={12} />
                    {formatRating(card.average_rating)}
                  </>
                ) : (
                  <span className="text-[#5F6F82]">немає відгуків</span>
                )}
              </dd>
            </div>
          </dl>
        </section>

        {/* Відгуки організацій про волонтера: замість біографії з макета */}
        <section
          aria-labelledby="volunteer-reviews-title"
          className="flex flex-col gap-3"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2
              id="volunteer-reviews-title"
              className="text-xl font-normal text-black"
            >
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
            <div className="flex animate-pulse flex-col gap-3" aria-busy="true">
              <div className="h-[84px] rounded-[5px] bg-[#DCECFF]" />
              <div className="h-[84px] rounded-[5px] bg-[#DCECFF]" />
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
              className="rounded-[5px] border border-[#DCECFF] bg-white px-4 py-5 text-sm text-[#5F6F82]"
            >
              Організації ще не залишали відгуків про цього волонтера.
            </p>
          ) : (
            <>
              <ul className="flex flex-col gap-3">
                {feedbacks.data.items.map((review) => (
                  <li
                    key={review.id}
                    data-testid="volunteer-review"
                    className="rounded-[5px] border border-[#DCECFF] bg-white p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <RatingStars rating={review.rating} />
                      <time
                        dateTime={review.created_at}
                        className="text-xs text-[#5F6F82]"
                      >
                        {reviewDate.format(new Date(review.created_at))}
                      </time>
                    </div>
                    <p className="mt-1.5 text-sm font-medium break-words text-black">
                      <Link
                        to={`/organizations/${review.organization.id}`}
                        className="text-black no-underline hover:underline"
                      >
                        {review.organization.name}
                      </Link>
                    </p>
                    <p className="text-xs text-[#5F6F82]">
                      Проєкт:{' '}
                      <Link
                        to={`/projects/${review.project.id}`}
                        className="break-words text-black underline hover:text-main"
                      >
                        {review.project.title}
                      </Link>
                    </p>
                    {review.comment && (
                      <p className="mt-2 text-sm break-words whitespace-pre-line text-black">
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
                  className="mx-auto h-8 cursor-pointer rounded-[5px] bg-main px-6 text-sm text-black hover:bg-main-hover disabled:cursor-wait disabled:opacity-60"
                >
                  {feedbacks.isFetchingNextPage
                    ? 'Завантаження…'
                    : 'Показати ще'}
                </button>
              )}
            </>
          )}
        </section>

        {/* Рішення щодо заявки — лише коли картку відкрито із заявки */}
        {requestId !== null &&
          (decided ? (
            <p
              role="status"
              className="rounded-[5px] bg-[#B5F291]/60 px-4 py-3 text-sm text-black"
            >
              {decided === 'accept'
                ? 'Заявку прийнято.'
                : decided === 'ignore'
                  ? 'Заявку відхилено, волонтера додано до списку ігнорованих.'
                  : 'Заявку відхилено.'}{' '}
              {requestsHref && (
                <Link
                  to={requestsHref}
                  className="text-black underline hover:text-main"
                >
                  Повернутися до заявок
                </Link>
              )}
            </p>
          ) : isLookupPending ? (
            <div
              aria-busy="true"
              className="h-[42px] animate-pulse rounded-[5px] bg-[#DCECFF]"
            />
          ) : isLookupForbidden ? (
            <p
              data-testid="card-request-forbidden"
              className="rounded-[5px] border border-[#DCECFF] bg-white px-4 py-3 text-sm text-black"
            >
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
          ) : isOwnRequest && pendingRequest.data?.status === 'pending' ? (
            <p
              data-testid="card-request-own"
              className="rounded-[5px] border border-[#DCECFF] bg-white px-4 py-3 text-sm text-black"
            >
              Це ваша заявка: її розглядає інший організатор.
            </p>
          ) : !canDecide ? (
            <p
              data-testid="card-request-closed"
              className="rounded-[5px] border border-[#DCECFF] bg-white px-4 py-3 text-sm text-black"
            >
              Заявка вже не чекає на розгляд: її розглянули, скасували або
              посилання застаріло.{' '}
              {requestsHref && (
                <Link
                  to={requestsHref}
                  className="text-black underline hover:text-main"
                >
                  До заявок
                </Link>
              )}
            </p>
          ) : (
            <section
              aria-label="Рішення щодо заявки"
              className={`grid gap-3 ${
                isProjectRequest ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2'
              }`}
            >
              <button
                type="button"
                data-testid="card-accept"
                onClick={() => decide('accept')}
                disabled={isDeciding}
                className={`${actionButton} bg-[#B5F291]`}
              >
                Прийняти
              </button>
              <button
                type="button"
                data-testid="card-reject"
                onClick={() => setConfirm('reject')}
                disabled={isDeciding}
                className={`${actionButton} bg-[#E14848] text-white`}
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
                  className={`${actionButton} col-span-2 border border-[#E14848] bg-white sm:col-span-1`}
                >
                  Відхилити та ігнорувати
                </button>
              )}
            </section>
          ))}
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

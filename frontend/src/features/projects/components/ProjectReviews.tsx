import { Link } from 'react-router-dom'
import { RetryNotice } from '@/components/feedback'
import { RatingStars } from '@/features/organizations/components/OrganizationReviews'
import { formatRating, reviewsLabel } from '@/features/organizations/reviews'
import { useProjectFeedbacks } from '@/features/projects/feedback'

const reviewDate = new Intl.DateTimeFormat('uk-UA', {
  timeZone: 'Europe/Kyiv',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

/**
 * Відгуки волонтерів на сторінці проєкту (SCRUM-151): середня оцінка й список. Учасник
 * завершеного проєкту бачить ще й посилання на форму відгуку в історії участі профілю.
 */
export const ProjectReviews = ({
  projectId,
  canReview,
}: {
  projectId: number
  /** Схвалений учасник завершеного проєкту: може залишити відгук */
  canReview: boolean
}) => {
  const {
    data,
    isLoading,
    isFetching,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useProjectFeedbacks(projectId)

  return (
    <section
      aria-labelledby="project-reviews-title"
      className="flex flex-col gap-3 md:max-w-[673px]"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="project-reviews-title"
          className="text-xl font-normal text-black"
        >
          Відгуки волонтерів
        </h2>
        {data && data.averageRating !== null && data.total > 0 && (
          <p
            data-testid="project-rating"
            className="flex items-center gap-1.5 text-sm text-black"
          >
            <RatingStars rating={data.averageRating} size={14} />
            {formatRating(data.averageRating)} · {reviewsLabel(data.total)}
          </p>
        )}
      </div>

      {/* Учаснику — посилання на форму в історії участі (там є запис участі) */}
      {canReview && (
        <div
          data-testid="project-review-cta"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[5px] border border-main bg-[#DCECFF] px-3 py-2"
        >
          <p className="text-sm text-black">
            Ви брали участь у цьому проєкті. Як усе пройшло?
          </p>
          <Link
            to={`/profile?review=${projectId}`}
            className="h-8 rounded-[5px] bg-main px-4 text-sm leading-8 text-black no-underline hover:bg-main-hover"
          >
            Залишити відгук
          </Link>
        </div>
      )}

      {isLoading ? (
        <div className="flex animate-pulse flex-col gap-2" aria-busy="true">
          <div className="h-[72px] rounded-[5px] bg-[#DCECFF]" />
          <div className="h-[72px] rounded-[5px] bg-[#DCECFF]" />
        </div>
      ) : !data ? (
        // Велика помилка — лише без даних: невдале «Показати ще» не ховає вже
        // показаних відгуків
        <RetryNotice
          message="Не вдалося завантажити відгуки."
          onRetry={() => void refetch()}
          isRetrying={isFetching}
        />
      ) : data.total === 0 ? (
        <p
          data-testid="project-reviews-empty"
          className="rounded-[5px] border border-[#DCECFF] bg-white px-3 py-3 text-sm text-[#5F6F82]"
        >
          Відгуків поки немає. Їх залишають учасники після завершення проєкту.
        </p>
      ) : (
        <>
          <ul className="flex flex-col gap-2">
            {data.items.map((review) => (
              <li
                key={review.id}
                data-testid="project-review"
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
                <p className="mt-1 text-sm font-medium text-black">
                  {review.author?.name ?? 'Колишній користувач'}
                </p>
                {review.comment && (
                  <p className="mt-1 text-sm break-words whitespace-pre-line text-black">
                    {review.comment}
                  </p>
                )}
              </li>
            ))}
          </ul>
          {isFetchNextPageError && (
            <RetryNotice
              variant="inline"
              message="Не вдалося завантажити наступні відгуки."
              onRetry={() => void fetchNextPage()}
              isRetrying={isFetchingNextPage}
            />
          )}
          {hasNextPage && !isFetchNextPageError && (
            <button
              type="button"
              onClick={() => void fetchNextPage()}
              disabled={isFetchingNextPage}
              className="mx-auto h-8 cursor-pointer rounded-[5px] bg-main px-6 text-sm text-black hover:bg-main-hover disabled:cursor-wait disabled:opacity-60"
            >
              {isFetchingNextPage ? 'Завантаження…' : 'Показати ще'}
            </button>
          )}
        </>
      )}
    </section>
  )
}

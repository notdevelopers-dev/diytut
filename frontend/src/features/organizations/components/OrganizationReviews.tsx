import { Link } from 'react-router-dom'
import { Star } from 'lucide-react'
import { useOrganizationFeedbacks } from '@/features/organizations/hooks'
import { formatRating, reviewsLabel } from '@/features/organizations/reviews'

const reviewDate = new Intl.DateTimeFormat('uk-UA', {
  timeZone: 'Europe/Kyiv',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

/** П'ять зірок, з яких заповнено округлену оцінку */
export const RatingStars = ({
  rating,
  size = 16,
}: {
  rating: number
  size?: number
}) => {
  const filled = Math.round(rating)
  return (
    <span
      role="img"
      aria-label={`Оцінка ${formatRating(rating)} з 5`}
      className="inline-flex items-center gap-0.5"
    >
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          aria-hidden="true"
          width={size}
          height={size}
          strokeWidth={1.5}
          className={
            star <= filled
              ? 'fill-[#F8B26C] text-[#F8B26C]'
              : 'fill-white text-[#C2D4EA]'
          }
        />
      ))}
    </span>
  )
}

/**
 * Відгуки волонтерів про проєкти організації (SCRUM-156): середня оцінка з розподілом
 * і список із «Показати ще». Макета ще немає (SCRUM-142), тож вигляд — у стилі сайту.
 */
export const OrganizationReviews = ({
  organizationId,
}: {
  organizationId: number
}) => {
  const {
    data,
    isLoading,
    isError,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useOrganizationFeedbacks(organizationId)

  return (
    <section
      id="organization-reviews"
      aria-labelledby="organization-reviews-title"
      className="mt-8 scroll-mt-4 border-t-2 border-[#DCECFF] pt-1"
    >
      <h2
        id="organization-reviews-title"
        className="mb-6 text-2xl font-normal text-black sm:text-center"
      >
        Відгуки
      </h2>

      {isLoading ? (
        <div
          aria-busy="true"
          className="grid animate-pulse gap-4 md:grid-cols-[220px_minmax(0,1fr)]"
        >
          <div className="h-[200px] rounded-[11px] bg-[#DCECFF]" />
          <div className="flex flex-col gap-3">
            <div className="h-[92px] rounded-[5px] bg-[#DCECFF]" />
            <div className="h-[92px] rounded-[5px] bg-[#DCECFF]" />
          </div>
        </div>
      ) : isError || !data ? (
        <div
          data-testid="reviews-error"
          className="rounded-[5px] border border-red-300 bg-red-50 p-6 text-center"
        >
          <p className="mb-3 text-sm text-black">
            Не вдалося завантажити відгуки
          </p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="cursor-pointer rounded-[5px] bg-main px-4 py-2 text-sm text-black hover:bg-main-hover"
          >
            Спробувати знову
          </button>
        </div>
      ) : data.total === 0 || data.averageRating === null ? (
        // Без відгуків — порожній стан, а не нульова оцінка
        <div
          data-testid="reviews-empty"
          className="rounded-[5px] border border-main bg-[#DCECFF] p-6 text-center"
        >
          <p className="text-sm text-black">Відгуків поки немає</p>
          <p className="mt-1 text-xs text-black/60">
            Відгуки залишають волонтери після участі в проєктах організації.
          </p>
        </div>
      ) : (
        <div className="grid items-start gap-4 md:grid-cols-[220px_minmax(0,1fr)]">
          {/* Підсумок: середня оцінка й скільки відгуків з кожною оцінкою */}
          <div
            data-testid="reviews-summary"
            className="flex flex-col items-center gap-2 rounded-[11px] border border-main bg-[#DCECFF] p-4 md:sticky md:top-4"
          >
            <p className="font-head text-4xl text-black">
              {formatRating(data.averageRating)}
            </p>
            <RatingStars rating={data.averageRating} size={20} />
            <p className="text-xs text-black/70">{reviewsLabel(data.total)}</p>
            <ul
              className="mt-1 flex w-full flex-col gap-1"
              aria-label="Розподіл оцінок"
            >
              {[5, 4, 3, 2, 1].map((score) => {
                const count = data.distribution[String(score)] ?? 0
                const share = data.total ? (count / data.total) * 100 : 0
                return (
                  <li
                    key={score}
                    className="flex items-center gap-2 text-xs text-black"
                    aria-label={`${score} з 5: ${reviewsLabel(count)}`}
                  >
                    <span className="flex w-6 shrink-0 items-center gap-0.5">
                      {score}
                      <Star
                        aria-hidden="true"
                        width={10}
                        height={10}
                        className="fill-[#F8B26C] text-[#F8B26C]"
                      />
                    </span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-white">
                      <span
                        className="block h-full rounded-full bg-main"
                        style={{ width: `${share}%` }}
                      />
                    </span>
                    <span className="w-5 shrink-0 text-right tabular-nums">
                      {count}
                    </span>
                  </li>
                )
              })}
            </ul>
          </div>

          <div className="flex flex-col gap-3">
            <ul className="flex flex-col gap-3">
              {data.items.map((review) => (
                <li
                  key={review.id}
                  data-testid="review-card"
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
                  <p className="mt-1.5 text-sm font-medium text-black">
                    {review.author?.name ?? 'Колишній користувач'}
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
            {hasNextPage && (
              <button
                type="button"
                onClick={() => void fetchNextPage()}
                disabled={isFetchingNextPage}
                className="mx-auto h-8 cursor-pointer rounded-[5px] bg-main px-6 text-sm text-black transition-colors hover:bg-main-hover disabled:cursor-wait disabled:opacity-60"
              >
                {isFetchingNextPage ? 'Завантаження…' : 'Показати ще'}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

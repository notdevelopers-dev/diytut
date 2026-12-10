import { Link } from 'react-router-dom'
import { Star } from 'lucide-react'
import { cardClass, cardListClass, cardTitleClass } from '@/components/ui'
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
 * і список із «Показати ще» в одній картці, як відгуки на сторінці проєкту.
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
      // Відступ від списку проєктів: на сторінці організації блоки йдуть без спільного gap
      className={`${cardClass} mt-8 scroll-mt-4`}
    >
      <h2 id="organization-reviews-title" className={cardTitleClass}>
        Відгуки волонтерів
      </h2>

      {isLoading ? (
        <div
          aria-busy="true"
          className="grid animate-pulse gap-5 md:grid-cols-[220px_minmax(0,1fr)]"
        >
          <div className="h-[200px] rounded-lg bg-main-light" />
          <div className="flex flex-col gap-3">
            <div className="h-[72px] rounded-lg bg-main-light" />
            <div className="h-[72px] rounded-lg bg-main-light" />
          </div>
        </div>
      ) : isError || !data ? (
        <div
          data-testid="reviews-error"
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-lg border border-danger/40 px-4 py-3 text-sm text-black"
        >
          Не вдалося завантажити відгуки.
          <button
            type="button"
            onClick={() => void refetch()}
            className="h-8 cursor-pointer rounded-full bg-main px-4 text-sm font-medium text-black hover:bg-main-hover"
          >
            Спробувати знову
          </button>
        </div>
      ) : data.total === 0 || data.averageRating === null ? (
        // Без відгуків — порожній стан, а не нульова оцінка
        <p data-testid="reviews-empty" className="text-sm text-muted-strong">
          Відгуків поки немає. Їх залишають волонтери після участі в проєктах
          організації.
        </p>
      ) : (
        <div className="grid items-start gap-5 md:grid-cols-[220px_minmax(0,1fr)]">
          {/* Підсумок: середня оцінка й скільки відгуків з кожною оцінкою */}
          <div
            data-testid="reviews-summary"
            className="flex flex-col items-center gap-2 rounded-lg bg-main-faint p-4 md:sticky md:top-4"
          >
            <p className="text-4xl font-bold text-black">
              {formatRating(data.averageRating)}
            </p>
            <RatingStars rating={data.averageRating} size={20} />
            <p className="text-xs text-muted-strong">
              {reviewsLabel(data.total)}
            </p>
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
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-main-light">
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
            <ul className={cardListClass}>
              {data.items.map((review) => (
                <li
                  key={review.id}
                  data-testid="review-card"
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
                  <p className="mt-1 text-sm font-medium text-black">
                    {review.author?.name ?? 'Колишній користувач'}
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
            {hasNextPage && (
              <button
                type="button"
                onClick={() => void fetchNextPage()}
                disabled={isFetchingNextPage}
                className="mx-auto h-9 cursor-pointer rounded-full border border-main bg-white px-5 text-sm text-black hover:bg-main-faint disabled:cursor-wait disabled:opacity-60"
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

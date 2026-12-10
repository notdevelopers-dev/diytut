import { useRef, useState } from 'react'
import { RetryNotice } from '@/components/feedback'
import { cardClass, cardListClass, cardTitleClass } from '@/components/ui'
import { RatingStars } from '@/features/organizations/components/OrganizationReviews'
import { formatRating, reviewsLabel } from '@/features/organizations/reviews'
import { ProjectReviewForm } from '@/features/projects/components/ProjectReviewForm'
import { useProjectFeedbacks } from '@/features/projects/feedback'
import { useMyProjectAttendance } from '@/features/users/hooks'

const reviewDate = new Intl.DateTimeFormat('uk-UA', {
  timeZone: 'Europe/Kyiv',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

/**
 * Відгуки волонтерів на сторінці проєкту (SCRUM-151): середня оцінка й список. Учасник
 * завершеного проєкту, якому нараховано години й який ще не залишив відгук, бачить
 * форму відгуку тут же.
 */
export const ProjectReviews = ({
  projectId,
  projectTitle,
  isParticipant,
}: {
  projectId: number
  projectTitle: string
  /** Схвалений учасник завершеного проєкту: чи можна залишити відгук, скаже його участь */
  isParticipant: boolean
}) => {
  const { data: attendance } = useMyProjectAttendance(projectId, isParticipant)
  const [isReviewing, setIsReviewing] = useState(false)
  // Сюди повертаємо фокус після відгуку: кнопки «Залишити відгук» тоді вже немає
  const titleRef = useRef<HTMLHeadingElement>(null)
  // Відгук — лише за участь із годинами понад 0 (R-28) і лише один
  const canReview =
    isParticipant &&
    attendance != null &&
    Number(attendance.hours) > 0 &&
    !attendance.has_project_feedback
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
    // Ширина — як у колонки опису на сторінці проєкту
    <section
      aria-labelledby="project-reviews-title"
      className={`${cardClass} md:max-w-[673px]`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="project-reviews-title"
          ref={titleRef}
          tabIndex={-1}
          className={cardTitleClass}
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

      {canReview && (
        <div
          data-testid="project-review-cta"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-main-light px-4 py-3"
        >
          <p className="text-sm text-black">
            Ви брали участь у цьому проєкті. Як усе пройшло?
          </p>
          <button
            type="button"
            onClick={() => setIsReviewing(true)}
            className="h-9 cursor-pointer rounded-full bg-main px-5 text-sm font-medium text-black transition-colors hover:bg-main-hover"
          >
            Залишити відгук
          </button>
        </div>
      )}
      {isReviewing && attendance && (
        <ProjectReviewForm
          attendanceId={attendance.id}
          projectTitle={projectTitle}
          onClose={() => setIsReviewing(false)}
          fallbackFocusRef={titleRef}
        />
      )}

      {isLoading ? (
        <div className="flex animate-pulse flex-col gap-2" aria-busy="true">
          <div className="h-[72px] rounded-lg bg-main-light" />
          <div className="h-[72px] rounded-lg bg-main-light" />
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
          className="text-sm text-muted-strong"
        >
          Відгуків поки немає. Їх залишають учасники після завершення проєкту.
        </p>
      ) : (
        <>
          <ul className={cardListClass}>
            {data.items.map((review) => (
              <li
                key={review.id}
                data-testid="project-review"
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
              className="mx-auto h-9 cursor-pointer rounded-full border border-main bg-white px-5 text-sm text-black hover:bg-main-faint disabled:cursor-wait disabled:opacity-60"
            >
              {isFetchingNextPage ? 'Завантаження…' : 'Показати ще'}
            </button>
          )}
        </>
      )}
    </section>
  )
}

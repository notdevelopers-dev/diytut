import { useState } from 'react'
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
  // Відгук — лише за участь із годинами понад 0 (R-28) і лише один
  const canReview =
    isParticipant &&
    attendance != null &&
    Number(attendance.hours) > 0 &&
    !attendance.has_project_feedback
  const {
    data,
    isLoading,
    isError,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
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

      {canReview && (
        <div
          data-testid="project-review-cta"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[5px] border border-main bg-[#DCECFF] px-3 py-2"
        >
          <p className="text-sm text-black">
            Ви брали участь у цьому проєкті. Як усе пройшло?
          </p>
          <button
            type="button"
            onClick={() => setIsReviewing(true)}
            className="h-8 cursor-pointer rounded-[5px] bg-main px-4 text-sm text-black hover:bg-main-hover"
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
        />
      )}

      {isLoading ? (
        <div className="flex animate-pulse flex-col gap-2" aria-busy="true">
          <div className="h-[72px] rounded-[5px] bg-[#DCECFF]" />
          <div className="h-[72px] rounded-[5px] bg-[#DCECFF]" />
        </div>
      ) : isError || !data ? (
        <div className="flex flex-wrap items-center gap-3 rounded-[5px] border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          Не вдалося завантажити відгуки
          <button
            type="button"
            onClick={() => void refetch()}
            className="cursor-pointer rounded-[5px] bg-main px-3 py-1 text-xs text-black hover:bg-main-hover"
          >
            Спробувати знову
          </button>
        </div>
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
          {hasNextPage && (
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

import { useState } from 'react'
import { Star } from 'lucide-react'
import { useCreateVolunteerFeedback } from '@/features/projects/hooks'
import { getApiErrorMessage } from '@/lib/errors'

const MAX_COMMENT_LENGTH = 2000

const RATING_LABELS: Record<number, string> = {
  1: 'Погано',
  2: 'Так собі',
  3: 'Нормально',
  4: 'Добре',
  5: 'Чудово',
}

/**
 * Відгук організації про волонтера після нарахування годин (SCRUM-163, R-28): оцінка 1–5 і
 * необов'язковий коментар. Відкривається під рядком учасника на сторінці «Участь і години».
 */
export const VolunteerFeedbackForm = ({
  projectId,
  attendanceId,
  volunteerName,
  onDone,
  onCancel,
}: {
  projectId: number
  attendanceId: number
  volunteerName: string
  onDone: () => void
  onCancel: () => void
}) => {
  const [rating, setRating] = useState(0)
  const [hovered, setHovered] = useState(0)
  const [comment, setComment] = useState('')
  const [error, setError] = useState<string | null>(null)
  const create = useCreateVolunteerFeedback(projectId)
  const shown = hovered || rating

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (rating === 0) {
      setError('Оберіть оцінку від 1 до 5')
      return
    }
    setError(null)
    create.mutate(
      { attendanceId, rating, comment },
      {
        onSuccess: onDone,
        onError: (err) =>
          setError(
            getApiErrorMessage(
              err,
              'Не вдалося зберегти відгук. Спробуйте ще раз',
              { fields: { comment: 'Коментар', rating: 'Оцінка' } },
            ),
          ),
      },
    )
  }

  return (
    <form
      onSubmit={submit}
      aria-label={`Відгук про волонтера: ${volunteerName}`}
      className="flex w-full flex-col gap-3 rounded-xl border border-main-light bg-main-faint p-4"
    >
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-medium text-black">Оцінка</span>
        <div
          role="radiogroup"
          aria-label="Оцінка"
          className="flex items-center"
          onMouseLeave={() => setHovered(0)}
        >
          {[1, 2, 3, 4, 5].map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={rating === value}
              aria-label={`${value} з 5 — ${RATING_LABELS[value]}`}
              disabled={create.isPending}
              onClick={() => {
                setRating(value)
                setError(null)
              }}
              onMouseEnter={() => setHovered(value)}
              className="cursor-pointer p-0.5 focus-visible:rounded-[3px] focus-visible:ring-2 focus-visible:ring-main focus-visible:outline-none"
            >
              <Star
                aria-hidden="true"
                width={24}
                height={24}
                strokeWidth={1.5}
                className={
                  value <= shown
                    ? 'fill-peach text-peach'
                    : 'fill-white text-main-dim'
                }
              />
            </button>
          ))}
        </div>
        {shown > 0 && (
          <span className="text-sm text-muted-strong">
            {RATING_LABELS[shown]}
          </span>
        )}
      </div>

      <label className="flex flex-col gap-1 text-sm text-black">
        Коментар (необов’язково)
        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={MAX_COMMENT_LENGTH}
          rows={3}
          disabled={create.isPending}
          placeholder="Що вдалося волонтеру, на що звернути увагу"
          className="resize-y rounded-lg border border-main-border bg-white px-3 py-2 text-sm text-black focus:ring-2 focus:ring-main focus:outline-none"
        />
        <span className="self-end text-xs text-muted">
          {comment.length} / {MAX_COMMENT_LENGTH}
        </span>
      </label>

      <p className="text-xs text-muted-strong">
        Відгук побачать волонтер і організації, з якими він пов’язаний. Змінити
        чи видалити його потім не можна.
      </p>

      {error && (
        <p role="alert" className="text-xs font-medium text-danger-strong">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          disabled={create.isPending}
          className="h-9 cursor-pointer rounded-full bg-main px-5 text-sm font-medium text-black transition hover:bg-main-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          {create.isPending ? 'Збереження…' : 'Надіслати відгук'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={create.isPending}
          className="h-9 cursor-pointer rounded-full px-4 text-sm text-muted-strong transition hover:bg-white hover:text-black disabled:cursor-not-allowed disabled:opacity-50"
        >
          Скасувати
        </button>
      </div>
    </form>
  )
}

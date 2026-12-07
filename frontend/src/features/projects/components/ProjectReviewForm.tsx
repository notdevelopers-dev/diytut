import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react'
import { Star } from 'lucide-react'
import { useToast } from '@/components/feedback'
import { getApiErrorMessage, hasApiError } from '@/lib/errors'
import type { ApiErrorMessages } from '@/lib/errors'
import {
  FEEDBACK_COMMENT_MAX,
  useCreateProjectFeedback,
} from '@/features/projects/feedback'

const RATING_HINTS = ['', 'Погано', 'Так собі', 'Нормально', 'Добре', 'Чудово']

/**
 * Пояснення відмов бекенду (POST /attendances/{id}/feedback) за кодом, а не за статусом:
 * 409 буває і feedback_already_exists, і feedback_requires_hours (години виправили на 0),
 * 403 — not_project_feedback_author. Для кодів без власного тексту тут беремо загальні
 * з api-error-messages.ts
 */
const FEEDBACK_ERROR_MESSAGES: ApiErrorMessages = {
  feedback_already_exists: 'Ви вже залишили відгук про цей проєкт.',
  feedback_requires_hours:
    'Залишити відгук можна лише після того, як організатор нарахує вам години.',
  attendance_not_found: 'Запис про участь не знайдено.',
}

const feedbackErrorText = (error: unknown) =>
  getApiErrorMessage(error, 'Не вдалося надіслати відгук. Спробуйте ще раз.', {
    messages: FEEDBACK_ERROR_MESSAGES,
  })

/** Tab і Shift+Tab ходять по колу всередині вікна, а не по сторінці під затемненням */
const trapFocus = (e: ReactKeyboardEvent<HTMLElement>) => {
  if (e.key !== 'Tab') return
  const focusable = e.currentTarget.querySelectorAll<HTMLElement>(
    'button:not(:disabled), textarea:not(:disabled)',
  )
  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  if (!first || !last) return
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault()
    first.focus()
  }
}

/**
 * Відгук волонтера про проєкт (SCRUM-151): оцінка 1–5 і необов'язковий коментар.
 * Макета ще немає (SCRUM-142), тож вікно — як інші діалоги сайту.
 */
export const ProjectReviewForm = ({
  attendanceId,
  projectTitle,
  onClose,
  fallbackFocusRef,
}: {
  attendanceId: number
  projectTitle: string
  onClose: () => void
  /**
   * Куди перевести фокус після закриття, якщо кнопки, що відкрила форму, уже немає
   * (після відгуку її змінює «Відгук залишено»). Елемент — із tabIndex={-1}
   */
  fallbackFocusRef?: RefObject<HTMLElement | null>
}) => {
  const id = useId()
  const { showToast } = useToast()
  const [rating, setRating] = useState(0)
  const [hovered, setHovered] = useState(0)
  const [comment, setComment] = useState('')
  const [showRatingError, setShowRatingError] = useState(false)
  const create = useCreateProjectFeedback()
  const shown = hovered || rating
  const firstStarRef = useRef<HTMLButtonElement>(null)
  const formRef = useRef<HTMLFormElement>(null)

  // Фокус одразу у вікні (на першій зірці), а після закриття — знову на кнопці, що
  // відкрила форму, як у ConfirmDialog. Якщо її вже немає — на запасний елемент, щоб
  // фокус не впав на <body> і Tab не почався з початку сторінки
  useEffect(() => {
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    const fallback = fallbackFocusRef?.current ?? null
    const form = formRef.current
    firstStarRef.current?.focus()
    return () => {
      // Фокус уже перенесли свідомо кудись поза форму (після відгуку — leaveForm):
      // не чіпаємо. Фокус у формі чи на <body> (форму прибрано) — повертаємо
      const current = document.activeElement
      if (current && current !== document.body && !form?.contains(current))
        return
      if (opener?.isConnected) opener.focus()
      else if (fallback?.isConnected) fallback.focus()
    }
  }, [fallbackFocusRef])

  // Відгук залишено: кнопка, що відкрила форму, зараз зникне (одразу чи після
  // перечитування участі), тож фокус — одразу на запасний елемент
  const leaveForm = () => {
    fallbackFocusRef?.current?.focus()
    onClose()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !create.isPending) onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [create.isPending, onClose])

  const submit = () => {
    if (rating === 0) {
      setShowRatingError(true)
      return
    }
    create.mutate(
      { attendanceId, rating, comment },
      {
        onSuccess: () => {
          showToast('Дякуємо за відгук!')
          leaveForm()
        },
        onError: (error) => {
          // Відгук уже є — закриваємо: картка покаже «Відгук залишено»
          if (hasApiError(error, 'feedback_already_exists')) {
            showToast(feedbackErrorText(error), 'error')
            leaveForm()
          }
        },
      },
    )
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && !create.isPending) onClose()
      }}
    >
      <form
        ref={formRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        data-testid="review-form"
        onKeyDown={trapFocus}
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
        className="flex w-full max-w-[460px] flex-col gap-4 rounded-[5px] border border-main bg-white p-5 shadow-xl"
      >
        <div>
          <h2 id={`${id}-title`} className="text-xl font-normal text-black">
            Відгук про проєкт
          </h2>
          <p className="text-sm break-words text-[#5F6F82]">{projectTitle}</p>
        </div>

        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm text-black">Ваша оцінка</legend>
          <div
            className="flex items-center gap-1"
            onMouseLeave={() => setHovered(0)}
          >
            {[1, 2, 3, 4, 5].map((value) => (
              <button
                key={value}
                type="button"
                aria-label={`${value} з 5`}
                aria-pressed={rating === value}
                data-testid={`review-star-${value}`}
                ref={value === 1 ? firstStarRef : undefined}
                onClick={() => {
                  setRating(value)
                  setShowRatingError(false)
                }}
                onMouseEnter={() => setHovered(value)}
                className="cursor-pointer rounded-[5px] p-0.5 focus-visible:outline-2 focus-visible:outline-main"
              >
                <Star
                  aria-hidden="true"
                  width={30}
                  height={30}
                  strokeWidth={1.5}
                  className={
                    value <= shown
                      ? 'fill-[#F8B26C] text-[#F8B26C]'
                      : 'fill-white text-[#C2D4EA]'
                  }
                />
              </button>
            ))}
            <span className="ml-2 text-sm text-[#5F6F82]">
              {RATING_HINTS[shown]}
            </span>
          </div>
          {showRatingError && (
            <p role="alert" className="text-xs text-[#E14848]">
              Оберіть оцінку від 1 до 5
            </p>
          )}
        </fieldset>

        <label className="flex flex-col gap-1 text-sm text-black">
          Коментар (необов’язково)
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            maxLength={FEEDBACK_COMMENT_MAX}
            rows={4}
            placeholder="Що сподобалося, що варто покращити?"
            className="resize-y rounded-[5px] border border-[#DCECFF] bg-[#F7FBFF] px-3 py-2 text-sm text-black focus:ring-2 focus:ring-main/40 focus:outline-none"
          />
          <span className="self-end text-xs text-[#8B99AA]">
            {comment.length}/{FEEDBACK_COMMENT_MAX}
          </span>
        </label>

        {create.isError &&
          !hasApiError(create.error, 'feedback_already_exists') && (
            <p role="alert" className="text-sm text-[#E14848]">
              {feedbackErrorText(create.error)}
            </p>
          )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={create.isPending}
            className="h-8 cursor-pointer rounded-[5px] border border-main bg-white px-4 text-sm text-black hover:bg-[#F3F8FF] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Скасувати
          </button>
          <button
            type="submit"
            data-testid="review-submit"
            disabled={create.isPending}
            className="h-8 cursor-pointer rounded-[5px] bg-main px-4 text-sm text-black hover:bg-main-hover disabled:cursor-wait disabled:opacity-60"
          >
            {create.isPending ? 'Надсилання…' : 'Надіслати відгук'}
          </button>
        </div>
      </form>
    </div>
  )
}

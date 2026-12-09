import { useId, useState } from 'react'
import { useToast } from '@/components/feedback'
import { getApiErrorMessage } from '@/lib/errors'
import { kyivAge } from '@/lib/kyiv-time'
import type { VolunteerProfile } from '../api'
import { useSetOpenToOffers } from '../hooks'

/** Вік, з якого волонтера можна знайти в підборі (як ADULT_AGE на бекенді) */
const ADULT_AGE = 18

/**
 * Перемикач «Відкритий до запрошень»: організації бачать картку волонтера (рівень, години,
 * місто й оцінку, без контактів) у підборі й можуть запросити його на проєкт. Лише для
 * повнолітніх: неповнолітньому перемикач недоступний, а бекенд відповідає
 * open_to_offers_adults_only.
 */
export const OpenToOffersToggle = ({
  profile,
}: {
  profile: VolunteerProfile
}) => {
  const titleId = useId()
  const textId = useId()
  const { showToast } = useToast()
  const { mutateAsync, isPending } = useSetOpenToOffers()
  const [error, setError] = useState<string | null>(null)
  const isOn = profile.open_to_offers
  const isAdult = kyivAge(profile.birth_date) >= ADULT_AGE
  // Вимкнути можна завжди, а ввімкнути — лише повнолітньому
  const isLocked = !isOn && !isAdult

  const toggle = async () => {
    setError(null)
    try {
      const updated = await mutateAsync(!isOn)
      showToast(
        updated.open_to_offers
          ? 'Тепер організації можуть запрошувати вас на проєкти'
          : 'Організації більше не бачать вас у підборі',
      )
    } catch (err) {
      setError(
        getApiErrorMessage(
          err,
          'Не вдалося зберегти налаштування. Спробуйте ще раз.',
        ),
      )
    }
  }

  return (
    <div
      data-testid="open-to-offers"
      className="flex w-full max-w-[680px] flex-col gap-2 rounded-lg border border-[#DCECFF] bg-white p-4"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <p id={titleId} className="text-base font-bold text-black">
            Відкритий до запрошень
          </p>
          <p id={textId} className="text-sm text-ink-muted">
            Організації бачитимуть вашу картку в підборі волонтерів: рівень,
            години, місто й оцінку, без контактів. Вони зможуть запросити вас на
            проєкт, а ви самі вирішите, приймати запрошення чи ні.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={isOn}
          aria-labelledby={titleId}
          aria-describedby={textId}
          disabled={isPending || isLocked}
          onClick={() => void toggle()}
          className={`relative mt-1 inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border-2 transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            isOn
              ? 'border-[#3E7A1C] bg-[#7BC74D]'
              : 'border-[#C2D4EA] bg-[#F7FBFF]'
          }`}
        >
          <span
            aria-hidden="true"
            className={`inline-block size-5 rounded-full bg-white shadow transition-transform ${
              isOn ? 'translate-x-[22px]' : 'translate-x-0.5'
            }`}
          />
        </button>
      </div>
      {isLocked && (
        <p className="text-xs text-ink-muted">Доступно з {ADULT_AGE} років</p>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  )
}

import clockIcon from '@/assets/icons/clock.svg'
import memberCheckIcon from '@/assets/icons/member-check.svg'

/** Стан кнопки за макетом Figma (Default / Pending / Member) + «відхилено» */
export type JoinState = 'default' | 'pending' | 'member' | 'rejected'

interface JoinButtonProps {
  state: JoinState
  isLoading?: boolean
  onClick: () => void
}

const base =
  'flex h-11 min-w-48 items-center justify-center gap-2 rounded-full px-6 text-sm font-medium'

/** «Запит очікує» й «Запит відхилено»: тихі, на білому, щоб не скидалися на кнопку */
const waiting = 'border border-main-light bg-white text-muted-strong'

/** Кнопка «Стати учасником» на сторінці організації та її стани після заявки. */
export const JoinButton = ({ state, isLoading, onClick }: JoinButtonProps) => {
  if (isLoading) {
    return (
      <div aria-hidden="true" className={`${base} animate-pulse bg-white/70`} />
    )
  }

  if (state === 'pending') {
    return (
      <div
        data-testid="join-state"
        data-state="pending"
        className={`${base} ${waiting}`}
      >
        <img src={clockIcon} alt="" width={18} height={18} />
        Запит очікує
      </div>
    )
  }

  if (state === 'member') {
    return (
      <div
        data-testid="join-state"
        data-state="member"
        className={`${base} bg-success text-black`}
      >
        <img src={memberCheckIcon} alt="" width={20} height={20} />
        Ви учасник
      </div>
    )
  }

  // Після відмови бекенд дозволяє подати нову заявку на вступ (паузи, як у
  // проєктів, тут немає), тож під позначкою — «Подати знову»
  if (state === 'rejected') {
    return (
      <div className="flex flex-col items-center gap-1">
        <div
          data-testid="join-state"
          data-state="rejected"
          className={`${base} ${waiting}`}
        >
          Запит відхилено
        </div>
        <button
          type="button"
          data-testid="join-reapply"
          onClick={onClick}
          className="cursor-pointer text-sm text-muted-cream underline underline-offset-2 hover:text-black"
        >
          Подати знову
        </button>
      </div>
    )
  }

  return (
    <button
      type="button"
      data-testid="join-state"
      data-state="default"
      onClick={onClick}
      className={`${base} cursor-pointer bg-main text-black transition-colors hover:bg-main-hover`}
    >
      {/* Не «Приєднатись»: це заявка на членство, а не підписка (SCRUM-156) */}
      Стати учасником
    </button>
  )
}

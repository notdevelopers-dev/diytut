import { useEffect, useRef, useState } from 'react'
import type {
  CSSProperties,
  KeyboardEvent,
  PointerEvent,
  ReactNode,
} from 'react'
import { Clock, X } from 'lucide-react'
import type { SwipeDirection } from '../hooks'

/** На скільки пікселів треба відтягнути картку, щоб свайп зарахувався */
const SWIPE_THRESHOLD = 110
/** Скільки триває виліт картки, мс */
const FLY_OUT_MS = 220
/** Зсув, після якого натискання вважаємо перетягуванням, а не кліком */
const DRAG_START = 6

type Leaving = SwipeDirection | 'later'

interface DeckAction {
  label: string
  icon: ReactNode
}

interface SwipeDeckProps<T> {
  /** Картки колоди; перша — зверху */
  items: T[]
  getKey: (item: T) => number
  renderCard: (item: T) => ReactNode
  /** Рішення щодо верхньої картки: після анімації вильоту */
  onSwipe: (item: T, direction: SwipeDirection) => void
  /** Підписи й іконки дій: ліворуч (відмова) і праворуч (згода) */
  left: { label: string }
  right: DeckAction
  /** Третя дія без рішення («Пізніше»): кнопкою чи стрілкою вниз */
  onLater?: (item: T) => void
  laterLabel?: string
  /** Поки true, нові свайпи не приймаються (напр. колода довантажується) */
  disabled?: boolean
  ariaLabel: string
}

/** Чи просить користувач менше анімацій: тоді картка зникає одразу */
const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

/**
 * Колода карток, як у застосунках знайомств: верхню картку тягнуть мишею чи пальцем
 * праворуч (згода) або ліворуч (відмова). Ті самі дії — кнопками під колодою й стрілками
 * ← → на клавіатурі, коли колода у фокусі. Під верхньою видно наступну картку.
 *
 * Вертикальну прокрутку сторінки свайп не забирає (touch-action: pan-y), а клік по
 * посиланню в картці працює, якщо картку не тягнули.
 */
export const SwipeDeck = <T,>({
  items,
  getKey,
  renderCard,
  onSwipe,
  left,
  right,
  onLater,
  laterLabel = 'Пізніше',
  disabled = false,
  ariaLabel,
}: SwipeDeckProps<T>) => {
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const [leaving, setLeaving] = useState<Leaving | null>(null)
  const pointer = useRef<{ id: number; x: number; y: number } | null>(null)
  const dragRef = useRef<{ x: number; y: number } | null>(null)
  // Картку щойно тягнули: клік, що завершує перетягування, не має відкрити посилання
  const wasDragged = useRef(false)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const top = items[0]
  const next = items[1]

  const updateDrag = (value: { x: number; y: number } | null) => {
    dragRef.current = value
    setDrag(value)
  }

  const commit = (item: T, action: Leaving) => {
    if (action === 'later') onLater?.(item)
    else onSwipe(item, action)
  }

  const release = (action: Leaving) => {
    if (top === undefined || leaving || disabled) return
    if (action === 'later' && !onLater) return
    const item = top
    if (prefersReducedMotion()) {
      updateDrag(null)
      commit(item, action)
      return
    }
    setLeaving(action)
    timer.current = window.setTimeout(() => {
      setLeaving(null)
      updateDrag(null)
      commit(item, action)
    }, FLY_OUT_MS)
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled || leaving || e.button !== 0) return
    pointer.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
    wasDragged.current = false
  }

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const start = pointer.current
    if (!start || start.id !== e.pointerId) return
    const x = e.clientX - start.x
    const y = e.clientY - start.y
    if (!wasDragged.current) {
      if (Math.hypot(x, y) < DRAG_START) return
      wasDragged.current = true
      // Захоплюємо вказівник лише тепер: простий клік лишається кліком по посиланню
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    updateDrag({ x, y })
  }

  const onPointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    const start = pointer.current
    if (!start || start.id !== e.pointerId) return
    pointer.current = null
    const offset = dragRef.current
    if (
      e.type === 'pointerup' &&
      offset &&
      Math.abs(offset.x) > SWIPE_THRESHOLD
    ) {
      release(offset.x > 0 ? 'right' : 'left')
    } else {
      updateDrag(null)
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // Стрілки в полях і кнопках усередині колоди — не свайп
    if (e.target !== e.currentTarget) return
    const action: Leaving | null =
      e.key === 'ArrowRight'
        ? 'right'
        : e.key === 'ArrowLeft'
          ? 'left'
          : e.key === 'ArrowDown' && onLater
            ? 'later'
            : null
    if (!action) return
    e.preventDefault()
    release(action)
  }

  if (top === undefined) return null

  const dx = drag?.x ?? 0
  const progress = clamp01(Math.abs(dx) / SWIPE_THRESHOLD)
  const likeOpacity = leaving === 'right' ? 1 : dx > 0 ? progress : 0
  const nopeOpacity = leaving === 'left' ? 1 : dx < 0 ? progress : 0

  const topStyle: CSSProperties = leaving
    ? {
        transform:
          leaving === 'later'
            ? 'translateY(40%) scale(0.9)'
            : `translateX(${leaving === 'right' ? 150 : -150}%) rotate(${leaving === 'right' ? 24 : -24}deg)`,
        opacity: 0,
        transition: `transform ${FLY_OUT_MS}ms ease-in, opacity ${FLY_OUT_MS}ms ease-in`,
      }
    : drag
      ? {
          transform: `translate(${dx}px, ${drag.y * 0.25}px) rotate(${dx / 18}deg)`,
          transition: 'none',
        }
      : { transition: 'transform 200ms ease-out' }

  // Наступна картка підростає, поки верхню тягнуть
  const lift = leaving ? 1 : progress
  const nextStyle: CSSProperties = {
    transform: `translateY(${10 - 10 * lift}px) scale(${0.95 + 0.05 * lift})`,
    transition: drag && !leaving ? 'none' : 'transform 200ms ease-out',
  }

  const buttonClass =
    'flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full border-2 px-3 text-sm sm:gap-2 sm:px-4 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50'
  const isBusy = disabled || Boolean(leaving)

  return (
    <div className="flex w-full flex-col items-center gap-4">
      <div
        role="group"
        aria-roledescription="колода карток"
        aria-label={`${ariaLabel}. Стрілка праворуч — «${right.label}», ліворуч — «${left.label}»${onLater ? `, вниз — «${laterLabel}»` : ''}`}
        tabIndex={0}
        onKeyDown={onKeyDown}
        className="grid w-full max-w-[420px] rounded-[10px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-main"
      >
        {next !== undefined && (
          // Наступна картка лише видна: фокус і клік до неї не доходять
          <div
            key={getKey(next)}
            inert
            aria-hidden="true"
            style={nextStyle}
            className="pointer-events-none [grid-area:1/1]"
          >
            {renderCard(next)}
          </div>
        )}
        <div
          key={getKey(top)}
          data-testid="swipe-card"
          style={topStyle}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onClickCapture={(e) => {
            if (!wasDragged.current) return
            wasDragged.current = false
            e.preventDefault()
            e.stopPropagation()
          }}
          // Зображення не перетягуються браузером окремо, а текст не виділяється під час свайпу
          className={`relative z-10 touch-pan-y select-none [grid-area:1/1] [&_img]:pointer-events-none ${
            drag ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          {renderCard(top)}
          {/* Позначки рішення, що проступають під час перетягування */}
          <span
            aria-hidden="true"
            style={{ opacity: likeOpacity }}
            className="pointer-events-none absolute top-4 left-4 -rotate-12 rounded-[8px] border-4 border-[#3E7A1C] bg-white/85 px-3 py-1 text-xl font-bold text-[#3E7A1C] uppercase"
          >
            {right.label}
          </span>
          <span
            aria-hidden="true"
            style={{ opacity: nopeOpacity }}
            className="pointer-events-none absolute top-4 right-4 rotate-12 rounded-[8px] border-4 border-[#B42323] bg-white/85 px-3 py-1 text-xl font-bold text-[#B42323] uppercase"
          >
            {left.label}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
        <button
          type="button"
          onClick={() => release('left')}
          disabled={isBusy}
          className={`${buttonClass} border-[#E14848] bg-white text-[#B42323] hover:bg-red-50`}
        >
          <X size={18} aria-hidden="true" />
          {left.label}
        </button>
        {onLater && (
          <button
            type="button"
            onClick={() => release('later')}
            disabled={isBusy}
            className={`${buttonClass} border-[#C2D4EA] bg-white text-black hover:bg-[#F7FBFF]`}
          >
            <Clock size={18} aria-hidden="true" />
            {laterLabel}
          </button>
        )}
        <button
          type="button"
          onClick={() => release('right')}
          disabled={isBusy}
          className={`${buttonClass} border-[#7BC74D] bg-[#E9F9DD] text-[#3E7A1C] hover:brightness-95`}
        >
          {right.icon}
          {right.label}
        </button>
      </div>
      <p className="hidden text-xs text-[#8B99AA] sm:block">
        Перетягніть картку або натисніть ← →{onLater ? ' чи ↓' : ''}, коли
        колода у фокусі
      </p>
    </div>
  )
}

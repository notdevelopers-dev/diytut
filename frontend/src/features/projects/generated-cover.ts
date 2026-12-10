import { seededRandom } from '@/lib/seeded-random'
import { COVER_ASPECT } from './cover'

/**
 * Обкладинка проєкту без фото: пастельний градієнт, напівпрозорі «бульбашки» й хвиля внизу,
 * повністю визначені id проєкту (як аватари користувачів, lib/avatar.ts). Той самий проєкт
 * завжди має ту саму обкладинку на будь-якому пристрої, без запитів до бекенду й файлів.
 */

/** Розмір полотна в одиницях viewBox, у пропорціях обкладинки з фото (COVER_ASPECT) */
export const COVER_WIDTH = 260
export const COVER_HEIGHT = COVER_WIDTH / COVER_ASPECT

/** Пари кольорів градієнта: відтінки бренду (main, peach) і сусідні пастельні */
const GRADIENTS: readonly (readonly [string, string])[] = [
  ['#C9B6F2', '#F6C7D7'],
  ['#8FA8F3', '#CFC0F7'],
  ['#79B7FF', '#C7D2FE'],
  ['#F8B26C', '#F6C7D7'],
  ['#B9A6F2', '#8FC6FF'],
  ['#9EDBB8', '#BFDDFF'],
  ['#7FD1E8', '#C9B6F2'],
  ['#F4A9B8', '#FBD9B0'],
]

interface CoverBubble {
  cx: number
  cy: number
  r: number
  opacity: number
}

export interface GeneratedCover {
  from: string
  to: string
  /** Кінці вектора градієнта в частках полотна (objectBoundingBox) */
  x1: number
  y1: number
  x2: number
  y2: number
  /** Дальній шар (м'які краї) і ближній (чіткі) */
  farBubbles: readonly CoverBubble[]
  nearBubbles: readonly CoverBubble[]
  /** Шлях `d` двох хвиль: задня прозоріша, передня світліша й нижча */
  backWave: string
  frontWave: string
}

/** Округлення до `digits` знаків після коми: коротші атрибути SVG */
const round = (value: number, digits = 1) => {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

const between = (next: () => number, min: number, max: number) =>
  min + next() * (max - min)

const bubbles = (
  next: () => number,
  count: number,
  radius: readonly [number, number],
  opacity: readonly [number, number],
): CoverBubble[] =>
  Array.from({ length: count }, () => ({
    // Центри трохи виходять за межі, щоб бульбашки обрізались краєм, як на фото
    cx: round(between(next, -20, COVER_WIDTH + 20)),
    cy: round(between(next, -20, COVER_HEIGHT * 0.85)),
    r: round(between(next, ...radius)),
    opacity: round(between(next, ...opacity), 2),
  }))

/** Синусоїда від лівого краю до правого, замкнена по низу полотна */
const wave = (
  baseline: number,
  amplitude: number,
  periods: number,
  phase: number,
) => {
  const steps = 40
  const points: string[] = []
  for (let i = 0; i <= steps; i++) {
    const x = (COVER_WIDTH * i) / steps
    const y =
      baseline +
      amplitude * Math.sin((2 * Math.PI * periods * i) / steps + phase)
    points.push(`${round(x)},${round(y)}`)
  }
  return `M${points.join('L')}L${COVER_WIDTH},${COVER_HEIGHT}L0,${COVER_HEIGHT}Z`
}

/** Обкладинка для проєкту з id `projectId` */
export const generateProjectCover = (
  projectId: number | string,
): GeneratedCover => {
  const next = seededRandom(`diytut-project-cover:${projectId}`)
  const [from, to] = GRADIENTS[Math.floor(next() * GRADIENTS.length)]
  const angle = next() * 2 * Math.PI
  const dx = Math.cos(angle) / 2
  const dy = Math.sin(angle) / 2
  const phase = next() * 2 * Math.PI
  const periods = between(next, 0.6, 1.3)

  return {
    from,
    to,
    x1: round(0.5 - dx),
    y1: round(0.5 - dy),
    x2: round(0.5 + dx),
    y2: round(0.5 + dy),
    farBubbles: bubbles(
      next,
      4 + Math.floor(next() * 3),
      [22, 48],
      [0.18, 0.32],
    ),
    nearBubbles: bubbles(next, 4 + Math.floor(next() * 4), [6, 22], [0.2, 0.4]),
    backWave: wave(
      COVER_HEIGHT * between(next, 0.7, 0.78),
      between(next, 5, 10),
      periods,
      phase,
    ),
    frontWave: wave(
      COVER_HEIGHT * between(next, 0.82, 0.88),
      between(next, 3, 7),
      periods,
      phase + between(next, 0.8, 1.6),
    ),
  }
}

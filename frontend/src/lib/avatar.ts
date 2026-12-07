/**
 * Аватар користувача без завантаження файлу (R-02): симетричний візерунок 5×5 на кольоровому
 * тлі, повністю визначений id користувача. Той самий id завжди дає той самий аватар на будь-якому
 * пристрої, а запитів до бекенду й файлів не потрібно.
 *
 * Стилів аватарів у дизайні ще немає (задача 105): палітру й форму змінимо, коли вони з'являться.
 * Тоді зміниться вигляд, але не стабільність: аватар однаково залежатиме лише від id.
 */

/** Пари «тло — візерунок»: кольори бренду (main, info, peach) і кілька сусідніх відтінків */
const PALETTE: readonly { background: string; foreground: string }[] = [
  { background: '#DCECFF', foreground: '#4A90E2' },
  { background: '#FBF0D2', foreground: '#C9961C' },
  { background: '#FDE5CC', foreground: '#E07B2E' },
  { background: '#E3F8D6', foreground: '#4E9E2E' },
  { background: '#ECE4FF', foreground: '#7D5FD0' },
  { background: '#FFE1E6', foreground: '#D9536E' },
]

export const AVATAR_GRID = 5

/** Скільки клітинок візерунка заповнено щонайменше й щонайбільше, щоб він не був порожнім чи суцільним */
const MIN_FILLED = 6
const MAX_FILLED = 19

export interface GeneratedAvatar {
  background: string
  foreground: string
  /** Заповнені клітинки сітки AVATAR_GRID×AVATAR_GRID: [стовпець, рядок] */
  cells: readonly (readonly [number, number])[]
}

/** FNV-1a: 32-бітний хеш рядка; сусідні id (1, 2, 3…) дають зовсім різні значення */
const hash = (text: string) => {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** mulberry32: детермінований генератор псевдовипадкових чисел у [0, 1) із 32-бітного зерна */
const random = (seed: number) => {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const generate = (next: () => number): GeneratedAvatar => {
  const colors = PALETTE[Math.floor(next() * PALETTE.length)] ?? PALETTE[0]
  const half = Math.ceil(AVATAR_GRID / 2)
  // Ліва половина з середнім стовпцем; права — її дзеркало, тож візерунок симетричний
  const cells: [number, number][] = []
  for (let row = 0; row < AVATAR_GRID; row++) {
    for (let col = 0; col < half; col++) {
      if (next() < 0.5) continue
      cells.push([col, row])
      const mirror = AVATAR_GRID - 1 - col
      if (mirror !== col) cells.push([mirror, row])
    }
  }
  return { ...colors, cells }
}

/**
 * Аватар для користувача з id `userId`. Невдалий візерунок (майже порожній чи суцільний)
 * генерується наново з того самого генератора, тож результат однаково стабільний.
 */
export const generateAvatar = (userId: number | string): GeneratedAvatar => {
  const next = random(hash(`diytut-avatar:${userId}`))
  let avatar = generate(next)
  for (
    let attempt = 0;
    attempt < 10 &&
    (avatar.cells.length < MIN_FILLED || avatar.cells.length > MAX_FILLED);
    attempt++
  ) {
    avatar = generate(next)
  }
  return avatar
}

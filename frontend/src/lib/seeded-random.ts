/**
 * Детермінована «випадковість» для згенерованих картинок (аватари, обкладинки проєктів):
 * той самий рядок-зерно завжди дає ту саму послідовність чисел на будь-якому пристрої.
 */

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
const mulberry32 = (seed: number) => {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Генератор чисел у [0, 1), повністю визначений рядком `seed` */
export const seededRandom = (seed: string): (() => number) =>
  mulberry32(hash(seed))

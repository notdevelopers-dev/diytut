/**
 * Українська форма слова для числа n: one — 1, 21, 101 («1 запит»), few — 2–4, 22–24
 * («2 запити»), many — решта, зокрема 11–14 («5 запитів», «12 запитів»).
 * Лише для цілих n: дробові («1,5 години») узгоджуються інакше.
 */
export const pluralUk = (
  n: number,
  one: string,
  few: string,
  many: string,
): string => {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}

/**
 * Прибирає повтори за ключем, лишаючи перший. Offset-пагінація зсувається, коли між
 * сторінками список змінюється, і той самий запис може прийти двічі.
 */
export const uniqueBy = <T, K>(items: T[], key: (item: T) => K): T[] => {
  const seen = new Set<K>()
  return items.filter((item) => {
    const value = key(item)
    if (seen.has(value)) return false
    seen.add(value)
    return true
  })
}

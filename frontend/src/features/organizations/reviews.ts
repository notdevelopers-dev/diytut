/** 1 відгук, 2 відгуки, 5 відгуків */
export const reviewsLabel = (count: number) => {
  const tens = count % 100
  const units = count % 10
  if (units === 1 && tens !== 11) return `${count} відгук`
  if (units >= 2 && units <= 4 && (tens < 12 || tens > 14)) {
    return `${count} відгуки`
  }
  return `${count} відгуків`
}

/** 4.67 → «4,7» */
export const formatRating = (rating: number) =>
  rating.toLocaleString('uk-UA', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })

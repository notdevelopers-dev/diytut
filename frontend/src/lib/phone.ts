export const PHONE_PREFIX = '+380'
// Код оператора чи міста після «0» не починається з нуля, як і на бекенді
export const PHONE_PATTERN = /^\+380[1-9]\d{8}$/

/**
 * Нормалізує введення до формату +380XXXXXXXXX. Розуміє і повний номер
 * (+38 067…, 380…), і внутрішній (067…), набраний чи вставлений
 */
export const normalizePhone = (input: string): string => {
  // Стерли символ префікса +380 (або вставили +38 …): решта після нього — номер
  const value =
    input.startsWith('+') && !input.startsWith(PHONE_PREFIX)
      ? input.slice(PHONE_PREFIX.length - 1)
      : input
  let digits = value.replace(/\D/g, '')
  if (digits.startsWith('380')) digits = digits.slice(3)
  // Номер, вставлений після префікса +380 у полі, дає префікс двічі
  while (digits.length > 9 && digits.startsWith('380')) digits = digits.slice(3)
  // Внутрішній формат 0XX…: нуль уже є в +380
  digits = digits.replace(/^0+/, '')
  return PHONE_PREFIX + digits.slice(0, 9)
}

export const isValidPhone = (phone: string): boolean =>
  PHONE_PATTERN.test(phone)

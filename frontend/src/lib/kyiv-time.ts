/**
 * Київський час незалежно від часового поясу браузера. Платформа показує й рахує час подій
 * і статистику за Києвом (NF-08), тож волонтер чи адміністратор за кордоном мають бачити
 * ті самі дні й години, що й бекенд.
 */
export const KYIV_TIME_ZONE = 'Europe/Kyiv'

const partsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: KYIV_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

/** Київський календарний час моменту instant, складений як UTC (для порівняння) */
const kyivWallClockAsUtc = (instant: number) => {
  const parts = Object.fromEntries(
    partsFormatter
      .formatToParts(new Date(instant))
      .map((part) => [part.type, Number(part.value)]),
  )
  // Не Date.UTC(year, …) напряму: роки 0–99 він трактує як 1900–1999
  const date = new Date(
    Date.UTC(
      2000,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    ),
  )
  date.setUTCFullYear(parts.year)
  return date.getTime()
}

/** Зсув Києва від UTC у мілісекундах у момент instant (+2 год узимку, +3 влітку) */
const kyivOffset = (instant: number) =>
  kyivWallClockAsUtc(instant) - Math.floor(instant / 1000) * 1000

/** Поточна година доби за Києвом, 0–23 */
export const kyivHour = (now = Date.now()) =>
  new Date(now + kyivOffset(now)).getUTCHours()

/** Сьогоднішня дата за Києвом, «2026-12-02» */
export const kyivToday = (now = Date.now()) =>
  new Date(now + kyivOffset(now)).toISOString().slice(0, 10)

/**
 * Повних років на сьогодні за Києвом для дати народження «2010-03-01» — так само, як
 * рахує бекенд (app.schemas.users._years_between)
 */
export const kyivAge = (birthDate: string, now = Date.now()) => {
  const [birthYear, birthMonth, birthDay] = birthDate.split('-').map(Number)
  const [year, month, day] = kyivToday(now).split('-').map(Number)
  const beforeBirthday =
    month < birthMonth || (month === birthMonth && day < birthDay)
  return year - birthYear - (beforeBirthday ? 1 : 0)
}

/** «2026-12-02» + n днів (календарних, без часових поясів) */
export const addDays = (isoDate: string, n: number) => {
  const date = new Date(`${isoDate}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + n)
  return date.toISOString().slice(0, 10)
}

/**
 * Дата й час за Києвом → ISO 8601 в UTC: «2026-12-05», «10:00» → «2026-12-05T08:00:00.000Z».
 * time — «HH:MM» або «HH:MM:SS.mmm». null, якщо дата чи час некоректні.
 */
export const kyivToIso = (isoDate: string, time: string): string | null => {
  const wallClock = Date.parse(`${isoDate}T${time}Z`)
  if (Number.isNaN(wallClock)) return null
  // Зсув беремо в момент, що вийде: на межі переходу на літній чи зимовий час він інший
  let instant = wallClock - kyivOffset(wallClock)
  instant = wallClock - kyivOffset(instant)
  return new Date(instant).toISOString()
}

/**
 * Момент ISO 8601 → значення поля datetime-local за київським часом:
 * «2026-12-05T08:00:00Z» → «2026-12-05T10:00». Обернене до kyivToIso; null для
 * некоректної дати
 */
export const isoToKyivInput = (iso: string): string | null => {
  const instant = Date.parse(iso)
  if (Number.isNaN(instant)) return null
  return new Date(kyivWallClockAsUtc(instant)).toISOString().slice(0, 16)
}

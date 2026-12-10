/** Спільний вигляд карток (профіль, участь і години): білі картки на світло-блакитному тлі сторінки */
export const cardClass =
  'flex flex-col gap-4 rounded-xl border border-main-light bg-white p-4 sm:p-5'

export const cardTitleClass = 'text-lg font-medium text-black'

/**
 * Ширина вмісту сторінок у новому стилі: шапка сторінки, картки, а також шапка й підвал
 * сайту. Вужча за екран, щоб рядки тексту й порожні картки не розтягувалися
 */
export const pageContainerClass = 'mx-auto w-full max-w-[1200px] px-3 sm:px-8'

/** Дві колонки сторінки: основна й бічна картка (з lg); бічна вужча, щоб основній лишалося місце */
export const pageColumnsClass =
  'grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]'

const chipBase =
  'inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-3 text-xs whitespace-nowrap'

/**
 * Тони «пігулки»: тло й колір тексту задає лише тон, тож вони не перебивають одне одного.
 * plain — нейтральне значення, muted — другорядне (стан, дата), info — категорія чи рівень,
 * success — години й підтверджене, waiting — очікує дії, danger — обмеження (18+)
 */
const chipTones = {
  plain: 'border-main-light bg-white text-black',
  muted: 'border-main-light bg-white text-muted-strong',
  info: 'border-transparent bg-main-light text-black',
  success: 'border-transparent bg-success text-black',
  waiting: 'border-transparent bg-info/60 text-black',
  danger: 'border-danger bg-white text-black',
} as const

export type ChipTone = keyof typeof chipTones

/** Класи «пігулки» для span, li чи посилання; для span є компонент Chip */
export const chipClass = (tone: ChipTone = 'plain') =>
  `${chipBase} ${chipTones[tone]}`

/** Рядки списку всередині картки: розділені тонкою лінією, без окремих рамок */
export const cardListClass = 'flex flex-col divide-y divide-main-light'

/** Головна й другорядна дії в шапці сторінки чи картці */
export const actionButtonClass = {
  primary:
    'flex h-10 cursor-pointer items-center gap-2 rounded-full bg-main px-5 text-sm font-medium text-black no-underline transition hover:bg-main-hover disabled:cursor-not-allowed disabled:opacity-50',
  secondary:
    'flex h-10 cursor-pointer items-center gap-2 rounded-full border border-main/40 bg-main-light px-4 text-sm font-medium text-black no-underline transition-colors hover:bg-main-light-hover',
}

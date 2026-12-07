/** Спільний вигляд карток (профіль, участь і години): білі картки на світло-блакитному тлі сторінки */
export const cardClass =
  'flex flex-col gap-4 rounded-xl border border-[#DCECFF] bg-white p-4 sm:p-5'

export const cardTitleClass = 'text-lg font-bold text-black'

/** Маленька «пігулка» зі значенням (дата, години, статус); колір задає варіант нижче */
const chipBase =
  'inline-flex h-6 shrink-0 items-center rounded-full border px-3 text-xs whitespace-nowrap'

export const chipClass = {
  plain: `${chipBase} border-[#DCECFF] bg-white text-black`,
  muted: `${chipBase} border-[#DCECFF] bg-white text-[#5F6F82]`,
  role: `${chipBase} border-transparent bg-[#DCECFF] text-black`,
  hours: `${chipBase} border-transparent bg-[#B5F291] text-black`,
}

/** Рядки списку всередині картки: розділені тонкою лінією, без окремих рамок */
export const cardListClass = 'flex flex-col divide-y divide-[#DCECFF]'

/** Головна й другорядна дії в шапці сторінки чи картці */
export const actionButtonClass = {
  primary:
    'flex h-10 cursor-pointer items-center gap-2 rounded-full bg-main px-5 text-sm font-medium text-black no-underline transition hover:bg-main-hover disabled:cursor-not-allowed disabled:opacity-50',
  secondary:
    'flex h-10 cursor-pointer items-center gap-2 rounded-full border border-main/40 bg-[#DCECFF] px-4 text-sm font-medium text-black no-underline transition-colors hover:bg-[#cde2fe]',
}

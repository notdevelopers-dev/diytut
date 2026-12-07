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

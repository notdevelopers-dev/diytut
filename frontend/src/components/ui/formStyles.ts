const base =
  'w-full rounded-[5px] text-xs text-black outline outline-1 outline-offset-[-1px]'

/** Класи текстового поля; invalid підсвічує помилку червоним. */
export const inputClass = (size: 'sm' | 'md' = 'sm', invalid = false) =>
  [
    base,
    size === 'sm' ? 'h-8' : 'h-9',
    'px-3',
    invalid
      ? 'bg-red-50 outline-red-500'
      : 'bg-[#DCECFF] outline-sky-300 focus:outline-blue-500',
  ].join(' ')

/** Класи для <select> (менші горизонтальні відступи). */
export const selectClass = (size: 'sm' | 'md' = 'sm') =>
  inputClass(size).replace('px-3', 'px-2')

export const textareaClass = `${base} bg-[#DCECFF] p-3 outline-sky-300 focus:outline-blue-500`

const fieldBase =
  'h-10 w-full border border-main-border bg-white text-sm text-black transition-colors placeholder:text-muted-strong focus:border-main focus:ring-2 focus:ring-main/30 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50'

/** Поле в новому стилі (каталоги, фільтри): біле, з тонкою рамкою й синім кільцем у фокусі */
export const fieldClass = `${fieldBase} rounded-lg px-3`

/** Те саме поле «пігулкою» — поруч із пошуком */
export const pillFieldClass = `${fieldBase} rounded-full px-4`

/** Дата й час: менші відступи, щоб у вузькій картці влізли значення й значок */
export const compactFieldClass = `${fieldBase} rounded-lg px-2`

/** Пошук із лупою: «пігулка», у яку вкладено іконку й поле без власної рамки */
export const searchFieldClass =
  'flex h-10 w-full items-center gap-2 rounded-full border border-main-border bg-white px-4 transition-colors focus-within:border-main focus-within:ring-2 focus-within:ring-main/30'

/** Саме поле всередині searchFieldClass */
export const searchInputClass =
  'h-full min-w-0 flex-1 bg-transparent text-sm text-black placeholder:text-muted-strong focus:outline-none'

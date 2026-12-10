/** Затемнення під модальним вікном; клік по ньому закриває вікно */
export const dialogOverlayClass =
  'fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4 backdrop-blur-xs'

/** Саме вікно: біла картка з тінню. Ширину задає вікно (max-w-…) */
export const dialogPanelClass =
  'flex max-h-[calc(100dvh-2rem)] w-full flex-col gap-4 overflow-y-auto rounded-2xl bg-white p-5 shadow-xl sm:p-6'

export const dialogTitleClass = 'text-lg font-medium text-black'

/**
 * Ряд кнопок унизу вікна: на телефоні головна дія зверху на всю ширину. Підписи — в один
 * рядок; кнопки заповнюють ширину вікна, а довгі, що не влазять поруч, переходять на наступний рядок
 */
export const dialogActionsClass =
  'flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:flex-wrap-reverse sm:justify-end'

const dialogButtonBase =
  'flex h-10 grow cursor-pointer items-center justify-center rounded-full px-5 text-sm font-medium whitespace-nowrap transition-colors disabled:opacity-60 aria-disabled:opacity-60'

/**
 * Кнопки вікна: cancel — тиха, primary — блакитна, danger — темно-червона з білим текстом.
 * Вимкнений вигляд — і для disabled, і для aria-disabled (ConfirmDialog лишає кнопки у фокусі)
 */
export const dialogButtonClass = {
  cancel: `${dialogButtonBase} border border-main-border bg-white text-black hover:bg-main-faint disabled:cursor-not-allowed aria-disabled:cursor-not-allowed`,
  primary: `${dialogButtonBase} bg-main text-black hover:bg-main-hover disabled:cursor-wait aria-disabled:cursor-wait`,
  danger: `${dialogButtonBase} bg-danger-strong text-white hover:bg-red-800 disabled:cursor-wait aria-disabled:cursor-wait`,
}

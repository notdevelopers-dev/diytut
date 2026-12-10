import type { ReactNode } from 'react'

interface TextProps {
  children: ReactNode
  className?: string
}

const join = (...parts: (string | undefined)[]) =>
  parts.filter(Boolean).join(' ')

/** Підпис поля форми. */
export const FieldLabel = ({ children, className }: TextProps) => (
  <label
    className={join(
      'flex items-center text-xs font-medium text-black',
      className,
    )}
  >
    {children}
  </label>
)

/** Червона зірочка обов'язкового поля. */
export const RequiredMark = () => <span className="ml-1 text-red-500">*</span>

/** Текст помилки під полем. */
export const FieldError = ({
  children,
  className,
  id,
}: TextProps & { id?: string }) => (
  <span id={id} className={join('text-[10px] text-red-500', className)}>
    {children}
  </span>
)

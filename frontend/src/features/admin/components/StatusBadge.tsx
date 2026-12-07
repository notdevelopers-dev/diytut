/** Статус у таблиці адмінки й, якщо є, причина рішення під ним (обрізана, повна — у підказці) */
export const StatusBadge = ({
  label,
  className,
  reason,
}: {
  label: string
  className: string
  reason?: string | null
}) => (
  <>
    <span
      className={`inline-block rounded-md px-3 py-1 text-xs font-bold ${className}`}
    >
      {label}
    </span>
    {reason && (
      <p title={reason} className="mt-1 line-clamp-2 text-xs text-[#8B99AA]">
        {reason}
      </p>
    )}
  </>
)

import { KYIV_TIME_ZONE } from '@/lib/kyiv-time'
import type { OrganizationRequest } from './types'

// Дні статистики й події бекенд рахує за київським часом, тож і в адмінці час за ним

const dateFormat = new Intl.DateTimeFormat('uk-UA', {
  timeZone: KYIV_TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

const dateTimeFormat = new Intl.DateTimeFormat('uk-UA', {
  timeZone: KYIV_TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

/** «06.12.2026» */
export const formatDate = (iso: string) => dateFormat.format(new Date(iso))

/** «06.12.2026, 09:10»; без дати (чернетка) — «—» */
export const formatDateTime = (iso: string | null) =>
  iso ? dateTimeFormat.format(new Date(iso)) : '—'

/** Ім'я й прізвище того, хто подав заявку організації */
export const contactName = (org: OrganizationRequest) =>
  [org.creator.first_name, org.creator.last_name].filter(Boolean).join(' ')

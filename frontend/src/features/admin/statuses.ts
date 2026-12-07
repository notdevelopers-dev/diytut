import type { OrgStatus } from '@/types/common'
import type { AdminProject, AdminProjectStatus } from './types'

/** Назва й колір статусу для бейджа */
export interface StatusStyle {
  label: string
  className: string
}

/** Вкладка фільтра; undefined — «Усі» */
export interface StatusTab<T extends string> {
  value: T | undefined
  label: string
}

export const ORG_STATUS_STYLES: Record<OrgStatus, StatusStyle> = {
  approved: { label: 'Схвалено', className: 'bg-success text-black' },
  pending: { label: 'На розгляді', className: 'bg-info text-black' },
  rejected: { label: 'Відхилено', className: 'bg-danger text-white' },
  blocked: { label: 'Заблоковано', className: 'bg-muted text-white' },
}

export const ORG_STATUS_TABS: readonly StatusTab<OrgStatus>[] = [
  { value: undefined, label: 'Усі' },
  { value: 'pending', label: 'На розгляді' },
  { value: 'approved', label: 'Схвалені' },
  { value: 'blocked', label: 'Заблоковані' },
  { value: 'rejected', label: 'Відхилені' },
]

/** Статус організації проєкту, якщо вона не схвалена: тоді проєкт не видно публічно */
export const ORG_STATUS_NOTES: Partial<Record<OrgStatus, string>> = {
  pending: 'Організація на розгляді',
  rejected: 'Організацію відхилено',
  blocked: 'Організацію заблоковано',
}

export const PROJECT_STATUS_STYLES: Record<AdminProjectStatus, StatusStyle> = {
  draft: { label: 'Чернетка', className: 'bg-main-light text-black' },
  published: { label: 'Опубліковано', className: 'bg-success text-black' },
  completed: { label: 'Завершено', className: 'bg-main text-black' },
  cancelled: { label: 'Скасовано', className: 'bg-muted text-white' },
  hidden: { label: 'Приховано', className: 'bg-danger text-white' },
}

export const PROJECT_STATUS_TABS: readonly StatusTab<AdminProjectStatus>[] = [
  { value: undefined, label: 'Усі' },
  { value: 'published', label: 'Опубліковані' },
  { value: 'hidden', label: 'Приховані' },
  { value: 'draft', label: 'Чернетки' },
  { value: 'completed', label: 'Завершені' },
  { value: 'cancelled', label: 'Скасовані' },
]

/**
 * Публічну сторінку проєкту бекенд віддає лише опублікованому чи завершеному проєкту
 * схваленої організації; інакше адміністратор отримав би 404
 */
export const isPubliclyVisible = (project: AdminProject) =>
  (project.status === 'published' || project.status === 'completed') &&
  project.organization.status === 'approved'

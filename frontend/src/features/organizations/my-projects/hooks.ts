import { useQuery } from '@tanstack/react-query'
import { USER_SCOPED_META } from '@/lib/query-client'
import { fetchOrganizationProjects } from './api'

/** Проєкти організації для кабінету (з чернетками, завершеними й скасованими) */
export const useOrganizationProjects = (
  organizationId: number | undefined,
  enabled: boolean,
) =>
  useQuery({
    queryKey: ['organizations', 'my-projects', organizationId],
    queryFn: () => fetchOrganizationProjects(organizationId as number),
    // Чернетки бачать лише учасники організації: після виходу прибираємо з кешу
    meta: USER_SCOPED_META,
    enabled: enabled && Boolean(organizationId),
    retry: false,
  })

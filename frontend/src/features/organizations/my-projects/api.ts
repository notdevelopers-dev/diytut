import { apiClient } from '@/lib/api-client'
import type { Project, ProjectStatus } from '@/types/project'

/** Відповідь GET /organizations/me/projects (ProjectPage) */
export interface OrganizationProjectsPage {
  items: Project[]
  total: number
}

/** Максимум проєктів за один запит (ліміт бекенду) */
export const ORGANIZATION_PROJECTS_LIMIT = 100

/**
 * Усі проєкти організації для її учасників: чернетки, опубліковані, завершені й
 * скасовані. Без статусу бекенд віддає всі.
 */
export const fetchOrganizationProjects = async (
  organizationId: number,
  status?: ProjectStatus,
): Promise<OrganizationProjectsPage> => {
  const { data } = await apiClient.get<OrganizationProjectsPage>(
    '/organizations/me/projects',
    {
      params: {
        organization_id: organizationId,
        limit: ORGANIZATION_PROJECTS_LIMIT,
        ...(status ? { status } : {}),
      },
    },
  )
  return data
}

import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Breadcrumbs, PageHeader, pageHeaderMutedClass } from '@/components/ui'
import { organizationDashboardPath } from '@/features/organizations/utils'
import { formatEventMeta } from '@/features/projects/utils'
import type { ProjectDetail } from '@/types/project'

/**
 * Шапка сторінок проєкту в кабінеті організації (заявки, участь і години): ланцюжок
 * «Проєкти організації › …», назва проєкту з посиланням на його сторінку, позначки
 * й рядок про подію. Поки проєкт вантажиться — «Завантаження…», а якщо його немає —
 * назва самої сторінки. Ланцюжок веде в кабінет саме організації проєкту.
 */
export const OrgProjectHeader = ({
  page,
  project,
  cityName,
  isLoading,
  chips,
  organizationId,
}: {
  /** Назва сторінки в ланцюжку: «Вхідні запити», «Участь і години» */
  page: string
  project: ProjectDetail | undefined
  cityName: string | null | undefined
  isLoading: boolean
  /** Позначки поруч із назвою проєкту (статус, місця) */
  chips?: ReactNode
  /** Організація з посилання (?organization_id=), поки проєкту немає */
  organizationId?: number
}) => {
  const eventMeta = project ? formatEventMeta(project, cityName) : ''
  return (
    <PageHeader>
      <Breadcrumbs
        items={[
          {
            label: 'Проєкти організації',
            to: organizationDashboardPath(
              project?.organization_id ?? organizationId,
            ),
          },
          { label: page },
        ]}
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="font-head text-3xl font-normal break-words text-black sm:text-4xl">
          {project ? (
            <Link
              to={`/projects/${project.id}`}
              className="text-black no-underline hover:underline"
            >
              {project.title}
            </Link>
          ) : isLoading ? (
            'Завантаження…'
          ) : (
            page
          )}
        </h1>
        {project && chips}
      </div>
      {eventMeta && (
        <p className={`text-sm ${pageHeaderMutedClass}`}>{eventMeta}</p>
      )}
    </PageHeader>
  )
}

import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { RetryNotice } from '@/components/feedback'
import { Breadcrumbs, PageHeader, pageContainerClass } from '@/components/ui'
import { useAuth } from '@/features/auth/hooks'
import { OrganizationEditForm } from '@/features/organizations/components/OrganizationEditForm'
import { OrganizationFormSkeleton } from '@/features/organizations/components/OrganizationFormControls'
import { useMyOrganization } from '@/features/organizations/hooks'
import { canEditOrganization } from '@/features/organizations/utils'
import {
  useActiveOrganization,
  useOrganizationFromUrl,
} from '@/features/users/profileMode'
import { getErrorStatus } from '@/lib/errors'

/**
 * Редагування активної організації (або названої в посиланні сповіщення) у вигляді форми
 * створення: дані ліворуч, етапи перевірки праворуч. Без організації сторінка веде на
 * створення, без права редагування (учасник, заблокована) — у профіль
 */
export const EditOrganizationPage = () => {
  const navigate = useNavigate()
  const { user, isLoading: isAuthLoading } = useAuth()
  useOrganizationFromUrl()
  const { organization, isLoading: isOrgsLoading } = useActiveOrganization()
  const isLoading = isAuthLoading || isOrgsLoading
  // Організацію видаляють: сторінка ще мить змонтована (перехід у профіль іде як
  // transition), а дані вже без організації, тож перенаправлення нижче не потрібні
  const [isExiting, setIsExiting] = useState(false)

  useEffect(() => {
    if (isLoading || !user || isExiting) return
    if (!organization) {
      void navigate('/organization/create', { replace: true })
    } else if (!canEditOrganization(organization)) {
      void navigate('/profile', { replace: true })
    }
  }, [user, organization, isLoading, isExiting, navigate])

  const orgQuery = useMyOrganization(Boolean(organization), organization?.id)
  const isNotFound = getErrorStatus(orgQuery.error) === 404

  useEffect(() => {
    if (isNotFound && !isExiting)
      void navigate('/organization/create', { replace: true })
  }, [isNotFound, isExiting, navigate])

  let content
  if (orgQuery.data) {
    content = (
      <OrganizationEditForm
        key={orgQuery.data.id}
        organization={orgQuery.data}
        onExit={() => setIsExiting(true)}
      />
    )
  } else if (orgQuery.isError && !isNotFound) {
    content = (
      <RetryNotice
        message="Не вдалося завантажити дані організації."
        onRetry={() => void orgQuery.refetch()}
        isRetrying={orgQuery.isFetching}
      />
    )
  } else {
    content = <OrganizationFormSkeleton />
  }

  return (
    <div className="flex flex-col">
      <PageHeader>
        <Breadcrumbs
          items={[
            { label: 'Кабінет організації', to: '/organization/dashboard' },
            {
              label: orgQuery.data?.name ?? organization?.name ?? 'Організація',
            },
          ]}
        />
        <h1 className="font-head text-3xl text-black sm:text-4xl">
          Редагування організації
        </h1>
      </PageHeader>
      <div className={`${pageContainerClass} py-5 sm:py-6`}>{content}</div>
    </div>
  )
}

export default EditOrganizationPage

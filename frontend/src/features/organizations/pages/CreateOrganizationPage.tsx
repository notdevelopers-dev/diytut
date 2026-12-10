import { useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { RetryNotice } from '@/components/feedback'
import {
  Breadcrumbs,
  PageHeader,
  pageColumnsClass,
  pageContainerClass,
} from '@/components/ui'
import { OrganizationCreateForm } from '@/features/organizations/components/OrganizationCreateForm'
import { formButtonClass } from '@/features/organizations/components/organizationFormStyles'
import { useOrganizationDraft } from '@/features/organizations/hooks'
import { keptFormKey } from '@/features/organizations/useOrganizationCreateForm'
import { getErrorStatus } from '@/lib/errors'

/** id чернетки з `?draft=`; щось інше — форма без чернетки */
const parseDraftId = (raw: string | null) => {
  if (raw === null || !/^\d{1,15}$/.test(raw)) return null
  const id = Number(raw)
  return id > 0 ? id : null
}

const Header = ({ draftName }: { draftName?: string }) => (
  <PageHeader>
    <Breadcrumbs
      items={[
        { label: 'Організації', to: '/organizations' },
        { label: draftName || 'Нова організація' },
      ]}
    />
    <h1 className="font-head text-3xl text-black sm:text-4xl">
      Створення організації
    </h1>
  </PageHeader>
)

const FormSkeleton = () => (
  <div className={pageColumnsClass} aria-busy="true">
    <div className="flex h-[640px] animate-pulse flex-col gap-4 rounded-xl border border-main-light bg-white p-6">
      <div className="h-6 w-48 rounded bg-main-light" />
      <div className="h-11 rounded-lg bg-main-faint" />
      <div className="h-11 rounded-lg bg-main-faint" />
      <div className="h-11 rounded-lg bg-main-faint" />
    </div>
    <div className="h-48 animate-pulse rounded-xl border border-main-light bg-white" />
  </div>
)

/** Чернетки нема: її подали на перевірку чи видалили (зокрема в іншій вкладці) */
const DraftNotFound = () => (
  <div className="flex max-w-xl flex-col gap-3 rounded-xl border border-main-light bg-white p-5 sm:p-6">
    <h2 className="text-lg font-bold text-black">Чернетку не знайдено</h2>
    <p className="text-sm text-muted-strong">
      Можливо, її вже подали на перевірку чи видалили. Подані заявки видно в
      профілі, у «Моїх організаціях».
    </p>
    <div className="flex flex-wrap gap-3">
      <Link
        to="/organization/create"
        className={`${formButtonClass.primary} no-underline`}
      >
        Нова заявка
      </Link>
      <Link
        to="/profile"
        className={`${formButtonClass.secondary} no-underline`}
      >
        До профілю
      </Link>
    </div>
  </div>
)

/**
 * Створення організації за макетом Figma (дві колонки: дані й «Етапи перевірки»). Заявку
 * можна надіслати одразу або зберегти чернеткою й повернутися до неї з профілю:
 * `?draft=<id>` відкриває збережену чернетку
 */
export const CreateOrganizationPage = () => {
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const draftId = parseDraftId(searchParams.get('draft'))

  // Кожен перехід на сторінку відкриває форму заново, крім тих, якими форма сама змінила
  // адресу: вони несуть у стані ключ цієї форми (див. keptFormKey)
  const [formKey, setFormKey] = useState(location.key)
  const [seenLocationKey, setSeenLocationKey] = useState(location.key)
  if (location.key !== seenLocationKey) {
    setSeenLocationKey(location.key)
    if (keptFormKey(location.state) !== formKey) setFormKey(location.key)
  }
  // Форма вже знає свою чернетку: не чекаємо запиту, навіть якщо кеш її ще не має
  const keepsCurrentForm = keptFormKey(location.state) === formKey

  const draftQuery = useOrganizationDraft(draftId)

  let content
  if (draftId === null || keepsCurrentForm || draftQuery.data) {
    content = (
      <OrganizationCreateForm
        key={formKey}
        formKey={formKey}
        initialDraft={draftId === null ? null : (draftQuery.data ?? null)}
      />
    )
  } else if (getErrorStatus(draftQuery.error) === 404) {
    content = <DraftNotFound />
  } else if (draftQuery.isError) {
    content = (
      <RetryNotice
        message="Не вдалося завантажити чернетку."
        onRetry={() => void draftQuery.refetch()}
        isRetrying={draftQuery.isFetching}
      />
    )
  } else {
    content = <FormSkeleton />
  }

  return (
    <div className="flex flex-col">
      <Header
        draftName={draftId === null ? undefined : draftQuery.data?.name}
      />
      <div className={`${pageContainerClass} py-5 sm:py-6`}>{content}</div>
    </div>
  )
}

export default CreateOrganizationPage

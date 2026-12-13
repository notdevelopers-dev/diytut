import { useCallback, useMemo, useState } from 'react'
import { useCities } from '@/features/cities/hooks'
import { INCOMING_REQUESTS_PAGE_SIZE as PAGE_SIZE } from '@/features/organizations/api'
import {
  DEFAULT_INCOMING_REQUESTS_PARAMS,
  useIncomingJoinRequests,
  useReviewJoinRequest,
} from '@/features/organizations/hooks'
import { useSearchQuery } from '@/hooks/useSearchQuery'
import { getApiErrorMessage } from '@/lib/errors'
import { pluralUk } from '@/lib/plural'
import type {
  JoinRequestDecision,
  JoinRequestsSort,
  OrganizationJoinRequest,
  OrganizationJoinRequestsFilter,
  OrganizationJoinRequestsTarget,
} from '@/types/organization'
import { ConfirmRejectDialog } from './ConfirmRejectDialog'
import { applicantName, JOIN_REQUEST_GRID } from './format'
import { JoinRequestCard } from './JoinRequestCard'
import { EmptyState, SearchField } from './shared'

/** «1 новий запит», «2 нові запити», «5 нових запитів» */
const pluralRequests = (n: number) =>
  `${n} ${pluralUk(n, 'новий запит чекає', 'нові запити чекають', 'нових запитів чекають')}`

type Feedback = { tone: 'success' | 'error'; text: string }

/** Порожня вкладка без пошуку */
const EMPTY_TEXTS: Record<OrganizationJoinRequestsFilter, string> = {
  all: 'Запитів поки немає',
  pending: 'Нових запитів немає',
  processed: 'Опрацьованих запитів поки немає',
}

/** Вид запитів: на вступ до організації, на участь у її проєктах чи обидва */
const TARGET_OPTIONS: {
  value: OrganizationJoinRequestsTarget
  label: string
}[] = [
  { value: 'all', label: 'Усі запити' },
  { value: 'organization', label: 'Вступ до організації' },
  { value: 'project', label: 'Участь у проєктах' },
]

/**
 * Пояснення відмов бекенду на рішення щодо запиту на вступ чи на проєкт
 * (PATCH /api/join-requests/{id})
 */
const reviewErrorText = (err: unknown): string =>
  getApiErrorMessage(err, 'Не вдалося зберегти рішення. Спробуйте ще раз.', {
    messages: {
      project_full:
        'Вільних місць у проєкті немає: заявку не прийнято. Список оновлено.',
      project_not_open:
        'Проєкт уже не приймає учасників (почався чи завершився).',
      project_cancelled: 'Проєкт скасовано. Список оновлено.',
      join_request_already_reviewed:
        'Цю заявку вже розглянув інший адміністратор. Список оновлено.',
      join_request_cancelled:
        'Волонтер уже скасував цю заявку. Список оновлено.',
      applicant_already_member:
        'Волонтер уже є учасником організації. Список оновлено.',
      organization_blocked:
        'Організацію заблоковано, розглядати заявки не можна.',
      not_join_request_reviewer:
        'Розглядати заявки можуть лише учасники організації з таким правом.',
      join_request_not_found: 'Заявку не знайдено. Список оновлено.',
    },
  })

/**
 * Вхідні запити за макетом Figma «Сповіщення організації»: заявки на вступ до організації
 * й на участь у її проєктах. Вкладки «Усі», «На розгляді» й «Опрацьовані» (схвалені й
 * відхилені), вид запитів, пошук, сортування й таблиця заявок. Фільтр, пошук і
 * пагінація — на бекенді, по сторінці за запит. «Схвалити» додає волонтера до
 * організації чи до проєкту, «Відхилити» — після підтвердження; розглянута заявка одразу
 * показує новий статус і переходить до «Опрацьованих». Ігнор волонтера, його рівень і
 * години — на сторінці заявок проєкту, куди веде назва проєкту в рядку.
 */
export const RequestsSection = ({
  organizationId,
  canReview,
}: {
  organizationId: number | undefined
  canReview: boolean
}) => {
  const { cities } = useCities()
  const cityNames = useMemo(
    () => new Map(cities.map((c) => [c.id, c.name])),
    [cities],
  )
  const [tab, setTab] = useState<OrganizationJoinRequestsFilter>(
    DEFAULT_INCOMING_REQUESTS_PARAMS.status,
  )
  const [search, setSearch] = useState('')
  const searchQuery = useSearchQuery(search)
  const [sort, setSort] = useState<JoinRequestsSort>(
    DEFAULT_INCOMING_REQUESTS_PARAMS.sort,
  )
  const [target, setTarget] = useState<OrganizationJoinRequestsTarget>(
    DEFAULT_INCOMING_REQUESTS_PARAMS.target,
  )
  const [page, setPage] = useState(0)
  const [openId, setOpenId] = useState<number | null>(null)
  const [rejectTarget, setRejectTarget] =
    useState<OrganizationJoinRequest | null>(null)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const review = useReviewJoinRequest(organizationId)
  const { data, isLoading, isError, isPlaceholderData } =
    useIncomingJoinRequests(
      organizationId,
      {
        status: tab,
        target,
        search: searchQuery,
        sort,
        offset: page * PAGE_SIZE,
      },
      canReview,
    )
  const requests = data?.items ?? []
  const total = data?.total ?? 0
  // Лічильники лише з відповіді бекенду: без неї (завантаження, помилка) не показуємо нулі
  const counts = data?.counts
  const pendingCount = counts?.pending ?? 0
  const processedCount = counts?.processed ?? 0

  // Остання сторінка спорожніла (заявки розглянули): переходимо на останню непорожню
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  if (data && page >= pageCount) setPage(pageCount - 1)

  const decide = (
    request: OrganizationJoinRequest,
    status: JoinRequestDecision,
  ) => {
    setFeedback(null)
    review.mutate(
      { id: request.id, status, projectId: request.project?.id },
      {
        onSuccess: () => {
          const name = applicantName(request)
          setFeedback({
            tone: 'success',
            text:
              status === 'rejected'
                ? `Заявку ${name} відхилено`
                : request.project
                  ? `${name} тепер учасник проєкту «${request.project.title}»`
                  : `${name} тепер учасник вашої організації`,
          })
        },
        onError: (err) =>
          setFeedback({ tone: 'error', text: reviewErrorText(err) }),
        onSettled: () => setRejectTarget(null),
      },
    )
  }
  const closeRejectDialog = useCallback(() => setRejectTarget(null), [])

  /** Яка дія виконується для заявки (кнопки цієї заявки неактивні) */
  const pendingActionFor = (id: number) =>
    review.isPending && review.variables?.id === id
      ? review.variables.status
      : null

  const tabs: {
    id: OrganizationJoinRequestsFilter
    label: string
    count: number
  }[] = [
    { id: 'all', label: 'Усі', count: pendingCount + processedCount },
    { id: 'pending', label: 'На розгляді', count: pendingCount },
    { id: 'processed', label: 'Опрацьовані', count: processedCount },
  ]

  if (!canReview) {
    return (
      <div className="mx-auto w-full max-w-[860px] px-3 py-6">
        <EmptyState
          title="Розгляд заявок недоступний"
          text="Заявки на вступ і на проєкти розглядають власник і адміністратори організації."
        />
      </div>
    )
  }

  return (
    <section
      aria-label="Вхідні запити"
      className="mx-auto flex w-full max-w-[860px] flex-col gap-4 px-3 py-5"
    >
      <div className="flex flex-col gap-1">
        <h1 className="w-fit rounded-[5px] bg-info px-3 py-1 text-3xl font-normal text-black">
          Вхідні запити
        </h1>
        {counts && (
          <p className="text-sm text-black">
            {pendingCount > 0
              ? `${pluralRequests(pendingCount)} на ваш розгляд`
              : 'Нових запитів немає'}
          </p>
        )}
      </div>

      {feedback && (
        <p
          role={feedback.tone === 'error' ? 'alert' : 'status'}
          className={`rounded-[5px] px-3 py-2 text-sm text-black ${
            feedback.tone === 'success' ? 'bg-[#B5F291]/60' : 'bg-[#E14848]/15'
          }`}
        >
          {feedback.text}
        </p>
      )}

      {/* Вкладки з лічильниками */}
      <div
        role="tablist"
        aria-label="Фільтр запитів"
        className="flex flex-wrap gap-2 border-b border-[#DCECFF]"
      >
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => {
              setTab(t.id)
              setPage(0)
            }}
            className={`-mb-px flex cursor-pointer items-center gap-3 border-b-2 px-3 py-1.5 text-sm text-black ${
              tab === t.id
                ? 'border-main bg-[#DCECFF]'
                : 'border-transparent hover:bg-[#F3F8FF]'
            }`}
          >
            {t.label}
            {counts && (
              <span className="rounded-[5px] bg-[#DCECFF] px-1.5 text-xs">
                {t.count}
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <SearchField
          value={search}
          onChange={(v) => {
            setSearch(v)
            setPage(0)
          }}
          placeholder="Пошук за ім'ям або запитом"
        />
        <select
          value={target}
          onChange={(e) => {
            setTarget(e.target.value as OrganizationJoinRequestsTarget)
            setPage(0)
          }}
          aria-label="Вид запитів"
          data-testid="requests-target"
          className="h-8 rounded-[5px] border border-main bg-[#DCECFF] px-3 text-sm text-black focus:ring-2 focus:ring-main/40 focus:outline-none sm:w-[205px]"
        >
          {TARGET_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <select
          value={sort}
          onChange={(e) => {
            setSort(e.target.value as JoinRequestsSort)
            setPage(0)
          }}
          aria-label="Сортування"
          className="h-8 rounded-[5px] border border-main bg-[#DCECFF] px-3 text-sm text-black focus:ring-2 focus:ring-main/40 focus:outline-none sm:w-[205px]"
        >
          <option value="newest">Спочатку нові</option>
          <option value="oldest">Спочатку старі</option>
        </select>
      </div>

      <div className="overflow-hidden rounded-[5px] border border-main bg-white">
        {/* Заголовки таблиці (на телефоні — картки) */}
        <div
          className={`hidden gap-3 bg-info px-3 py-2 text-sm text-black md:grid ${JOIN_REQUEST_GRID}`}
        >
          <span>Волонтер / контакт</span>
          <span>Запит</span>
          <span>Дата подачі</span>
          <span>Статус</span>
          <span>Дії</span>
        </div>

        {isLoading ? (
          <p className="px-4 py-8 text-center text-sm text-[#8B99AA]">
            Завантаження запитів...
          </p>
        ) : isError && !data ? (
          <p className="px-4 py-8 text-center text-sm text-red-700">
            Не вдалося завантажити запити
          </p>
        ) : requests.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-[#8B99AA]">
            {searchQuery ? 'Нічого не знайдено' : EMPTY_TEXTS[tab]}
          </p>
        ) : (
          // Поки вантажиться інша сторінка, вкладка чи пошук — попередні рядки приглушені
          <ul
            aria-busy={isPlaceholderData}
            className={`divide-y divide-[#DCECFF] transition-opacity ${
              isPlaceholderData ? 'opacity-50' : ''
            }`}
          >
            {requests.map((r) => (
              <JoinRequestCard
                key={r.id}
                request={r}
                cityName={
                  r.user.city_id !== null
                    ? cityNames.get(r.user.city_id)
                    : undefined
                }
                isMessageOpen={openId === r.id}
                onToggleMessage={() => setOpenId(openId === r.id ? null : r.id)}
                onAccept={() => decide(r, 'accepted')}
                onReject={() => setRejectTarget(r)}
                pendingAction={pendingActionFor(r.id)}
              />
            ))}
          </ul>
        )}

        <div className="flex items-center justify-between gap-3 border-t border-[#DCECFF] px-3 py-2 text-xs text-black">
          <span>
            {isPlaceholderData
              ? 'Завантаження…'
              : total > 0 && requests.length > 0
                ? `Показано ${page * PAGE_SIZE + 1}–${page * PAGE_SIZE + requests.length} із ${total} запитів`
                : 'Показано 0 запитів'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage(page - 1)}
              disabled={page === 0}
              aria-label="Попередня сторінка"
              className="h-6 w-8 cursor-pointer rounded-[5px] bg-[#C2D4EA] text-sm disabled:cursor-default disabled:opacity-50"
            >
              ←
            </button>
            <span className="flex h-6 min-w-7 items-center justify-center rounded-[5px] bg-[#DCECFF] px-2">
              {page + 1}
            </span>
            <button
              type="button"
              onClick={() => setPage(page + 1)}
              disabled={page >= pageCount - 1}
              aria-label="Наступна сторінка"
              className="h-6 w-8 cursor-pointer rounded-[5px] bg-[#C2D4EA] text-sm disabled:cursor-default disabled:opacity-50"
            >
              →
            </button>
          </div>
        </div>
      </div>

      {rejectTarget && (
        <ConfirmRejectDialog
          applicantName={applicantName(rejectTarget)}
          isPending={review.isPending}
          onConfirm={() => decide(rejectTarget, 'rejected')}
          onCancel={closeRejectDialog}
        />
      )}
    </section>
  )
}

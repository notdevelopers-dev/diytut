import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { getErrorStatus } from '@/lib/errors'
import { useProject } from '../hooks'
import { EditProjectForm } from './CreateProjectPage'

const Notice = ({
  title,
  text,
  link,
}: {
  title: string
  text: string
  link: { to: string; label: string }
}) => (
  <div className="mx-auto w-full max-w-xl p-4 text-black">
    <div
      data-testid="project-edit-notice"
      className="rounded-lg border border-main bg-[#DCECFF] p-6 text-center"
    >
      <p className="mb-1 text-base font-medium">{title}</p>
      <p className="mb-4 text-sm text-black/70">{text}</p>
      <Link
        to={link.to}
        className="inline-block rounded-lg bg-main px-4 py-2 text-sm font-medium text-black no-underline hover:bg-main-hover"
      >
        {link.label}
      </Link>
    </div>
  </div>
)

/** Чому проєкт уже не змінити: завершений, скасований, прихований чи вже розпочатий */
const LOCK_REASONS: Record<string, string> = {
  completed: 'Проєкт завершено: редагувати його не можна.',
  cancelled: 'Проєкт скасовано: редагувати його не можна.',
  hidden: 'Проєкт приховав адміністратор платформи: редагувати його не можна.',
  started: 'Проєкт уже розпочався: редагувати його не можна.',
}

/**
 * /organization/projects/:id/edit: редагування чернетки з публікацією (SCRUM-160) і
 * опублікованого проєкту до його початку, а також скасування (SCRUM-161). Чернетку бачать
 * лише учасники її організації: для решти бекенд відповідає 404. Змінювати можуть ті, кому
 * дозволено створювати проєкти; це перевіряє сама форма.
 */
export const EditProjectPage = () => {
  const { id } = useParams()
  const projectId = Number(id)
  const isValidId = Number.isInteger(projectId) && projectId > 0
  const {
    data: project,
    isLoading,
    error,
  } = useProject(isValidId ? projectId : 0)
  // Момент відкриття сторінки: з ним порівнюється початок проєкту
  const [now] = useState(() => Date.now())

  if (isValidId && isLoading) {
    return (
      <div className="mx-auto w-full max-w-5xl p-4 text-sm text-[#8B99AA]">
        Завантаження...
      </div>
    )
  }

  if (!isValidId || getErrorStatus(error) === 404) {
    return (
      <Notice
        title="Проєкт не знайдено"
        text="Проєкт не існує або належить іншій організації."
        link={{ to: '/organization/dashboard', label: 'До кабінету' }}
      />
    )
  }

  if (error || !project) {
    return (
      <Notice
        title="Не вдалося завантажити проєкт"
        text="Оновіть сторінку або спробуйте пізніше."
        link={{ to: '/organization/dashboard', label: 'До кабінету' }}
      />
    )
  }

  // Бекенд не дає змінювати опублікований проєкт після початку (project_already_started)
  const hasStarted =
    project.status === 'published' &&
    project.starts_at !== null &&
    Date.parse(project.starts_at) <= now
  if (
    project.status !== 'draft' &&
    (project.status !== 'published' || hasStarted)
  ) {
    return (
      <Notice
        title="Редагування недоступне"
        text={LOCK_REASONS[hasStarted ? 'started' : project.status] ?? ''}
        link={{ to: `/projects/${project.id}`, label: 'До проєкту' }}
      />
    )
  }

  return <EditProjectForm project={project} />
}

export default EditProjectPage

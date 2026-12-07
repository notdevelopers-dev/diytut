import { Link, useParams } from 'react-router-dom'
import { getErrorStatus } from '@/lib/errors'
import { useProject } from '../hooks'
import { DraftFormPage } from './CreateProjectPage'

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
    <div className="rounded-lg border border-main bg-[#DCECFF] p-6 text-center">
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

/**
 * Редагування чернетки (SCRUM-160): /organization/projects/:id/edit. Чернетку бачать
 * лише учасники її організації: для решти бекенд відповідає 404. Змінювати можуть ті, кому
 * дозволено створювати проєкти; це перевіряє сама форма.
 */
export const EditDraftPage = () => {
  const { id } = useParams()
  const projectId = Number(id)
  const isValidId = Number.isInteger(projectId) && projectId > 0
  const {
    data: project,
    isLoading,
    error,
  } = useProject(isValidId ? projectId : 0)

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
        title="Чернетку не знайдено"
        text="Можливо, її вже опубліковано або вона належить іншій організації."
        link={{ to: '/organization/dashboard', label: 'До кабінету' }}
      />
    )
  }

  if (error || !project) {
    return (
      <Notice
        title="Не вдалося завантажити чернетку"
        text="Оновіть сторінку або спробуйте пізніше."
        link={{ to: '/organization/dashboard', label: 'До кабінету' }}
      />
    )
  }

  // Опублікований проєкт змінює окрема форма редагування (SCRUM-161)
  if (project.status !== 'draft') {
    return (
      <Notice
        title="Проєкт уже не чернетка"
        text="Тут редагуються лише чернетки. Цей проєкт можна переглянути на його сторінці."
        link={{ to: `/projects/${project.id}`, label: 'До проєкту' }}
      />
    )
  }

  return <DraftFormPage draft={project} />
}

export default EditDraftPage

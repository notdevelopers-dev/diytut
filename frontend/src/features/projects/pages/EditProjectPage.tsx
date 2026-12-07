import { Link, useParams } from 'react-router-dom'
import { useProject } from '../hooks'
import { CreateProjectPage } from './CreateProjectPage'

/** /organization/projects/:id/edit: завантажує проєкт і відкриває форму в режимі редагування */
export const EditProjectPage = () => {
  const { id } = useParams()
  const projectId = Number(id)
  const {
    data: project,
    isLoading,
    isError,
  } = useProject(Number.isInteger(projectId) ? projectId : 0)

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-5xl p-4 text-sm text-[#8B99AA]">
        Завантаження проєкту...
      </div>
    )
  }

  if (isError || !project) {
    return (
      <div className="mx-auto w-full max-w-xl p-4 text-black">
        <div className="rounded-lg border border-main bg-[#DCECFF] p-6 text-center">
          <p className="mb-1 text-base font-medium">Проєкт не знайдено</p>
          <p className="mb-4 text-sm text-black/70">
            Проєкт не існує або у вас немає доступу до нього.
          </p>
          <Link
            to="/organization/dashboard"
            className="inline-block rounded-lg bg-main px-4 py-2 text-sm font-medium text-black no-underline hover:bg-main-hover"
          >
            До кабінету організації
          </Link>
        </div>
      </div>
    )
  }

  return <CreateProjectPage key={project.id} project={project} />
}

export default EditProjectPage

import type { AdminProject, ProjectDecision } from '../../types'

const BUTTON =
  'rounded-md px-3 py-1 text-xs font-bold shadow-md transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50'

/** Кнопки рішень щодо проєкту; поки якесь рішення зберігається, усі неактивні */
export const ProjectActions = ({
  project,
  isSaving,
  onView,
  onDecide,
}: {
  project: AdminProject
  isSaving: boolean
  /** Без нього кнопки «Переглянути» немає: напр. у самому вікні перегляду */
  onView?: () => void
  onDecide: (kind: ProjectDecision) => void
}) => (
  <div className="flex flex-wrap gap-2">
    {onView && (
      <button
        type="button"
        onClick={onView}
        className="rounded-md border border-[#79B7FF] bg-white px-3 py-1 text-xs font-bold transition hover:bg-[#DCECFF]"
      >
        Переглянути
      </button>
    )}
    {project.status === 'published' && (
      <button
        type="button"
        disabled={isSaving}
        onClick={() => onDecide('hide')}
        className={`${BUTTON} bg-[#F1D387]`}
      >
        Приховати
      </button>
    )}
    {project.status === 'hidden' && (
      <button
        type="button"
        disabled={isSaving}
        onClick={() => onDecide('unhide')}
        className={`${BUTTON} bg-[#79B7FF]`}
      >
        Повернути
      </button>
    )}
    {project.cover_url && (
      <button
        type="button"
        disabled={isSaving}
        onClick={() => onDecide('photo')}
        className={`${BUTTON} border border-[#E14848] bg-white text-[#E14848]`}
      >
        Видалити фото
      </button>
    )}
    <button
      type="button"
      disabled={isSaving}
      onClick={() => onDecide('delete')}
      className={`${BUTTON} bg-[#E14848] text-white`}
    >
      Видалити
    </button>
  </div>
)

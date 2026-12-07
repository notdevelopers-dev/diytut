import { ImageOff } from 'lucide-react'
import type { AdminProject } from '../../types'

/** Мініатюра чи прев’ю обкладинки; фото роздає nginx з /media/, поза лімітом API */
export const ProjectCover = ({
  project,
  size,
}: {
  project: AdminProject
  size: 'sm' | 'lg'
}) => {
  const box = size === 'sm' ? 'h-12 w-12' : 'h-48 w-full'
  if (!project.cover_url) {
    return (
      <div
        className={`${box} flex shrink-0 items-center justify-center rounded-md bg-[#DCECFF] text-[#8B99AA]`}
        title="Без фото"
      >
        <ImageOff className="h-5 w-5" aria-hidden="true" />
        <span className="sr-only">Без фото</span>
      </div>
    )
  }
  return (
    <a
      href={project.cover_url}
      target="_blank"
      rel="noopener noreferrer"
      title="Відкрити фото"
      className={`${box} block shrink-0 overflow-hidden rounded-md bg-[#DCECFF]`}
    >
      <img
        src={project.cover_url}
        alt={`Обкладинка проєкту «${project.title}»`}
        loading="lazy"
        className="h-full w-full object-cover"
      />
    </a>
  )
}

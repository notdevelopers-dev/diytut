import { useId, useMemo, useState } from 'react'
import {
  COVER_HEIGHT,
  COVER_WIDTH,
  generateProjectCover,
} from '@/lib/project-cover'

interface ProjectCoverProps {
  /** cover_url проєкту; null — обкладинка, згенерована з id */
  url: string | null
  projectId: number
  /** Розмір і пропорції блоку задає сторінка */
  className: string
  /** У каталозі обкладинки нижче першого екрана вантажаться, лише коли до них докрутять */
  isLazy?: boolean
}

/**
 * Обкладинка проєкту (R-13). Без фото чи якщо файл не завантажився — візерунок, згенерований
 * з id проєкту (lib/project-cover.ts). Файли роздає nginx із /media/ поза лімітом запитів API,
 * тож багато карток не витрачають його.
 */
export const ProjectCover = ({
  url,
  projectId,
  className,
  isLazy = false,
}: ProjectCoverProps) => {
  // Адреса, яку не вдалося завантажити: для нової (заміна фото) знову пробуємо показати
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const frame = `overflow-hidden rounded-[5px] border border-[#8B99AA] bg-[#C2D4EA] ${className}`

  if (url && url !== failedUrl) {
    return (
      <div className={frame}>
        <img
          src={url}
          alt=""
          loading={isLazy ? 'lazy' : 'eager'}
          decoding="async"
          onError={() => setFailedUrl(url)}
          className="h-full w-full object-cover"
        />
      </div>
    )
  }

  return (
    <div className={frame}>
      <GeneratedCoverImage projectId={projectId} />
    </div>
  )
}

/** Векторна обкладинка; декоративна, як і фото: назва проєкту завжди поруч */
const GeneratedCoverImage = ({ projectId }: { projectId: number }) => {
  const cover = useMemo(() => generateProjectCover(projectId), [projectId])
  // id градієнтів унікальні на сторінці, де карток багато
  const id = useId()
  const gradientId = `cover-gradient-${id}`
  const softId = `cover-soft-${id}`

  return (
    <svg
      viewBox={`0 0 ${COVER_WIDTH} ${COVER_HEIGHT}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
      className="block h-full w-full"
    >
      <defs>
        <linearGradient
          id={gradientId}
          x1={cover.x1}
          y1={cover.y1}
          x2={cover.x2}
          y2={cover.y2}
        >
          <stop offset="0" stopColor={cover.from} />
          <stop offset="1" stopColor={cover.to} />
        </linearGradient>
        {/* М'які краї дальніх бульбашок градієнтом, а не фільтром розмиття: фільтр у кожній
            з десятків карток помітно гальмує прокрутку на слабких телефонах */}
        <radialGradient id={softId}>
          <stop offset="0.75" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect
        width={COVER_WIDTH}
        height={COVER_HEIGHT}
        fill={`url(#${gradientId})`}
      />
      <g fill={`url(#${softId})`}>
        {cover.farBubbles.map((bubble, index) => (
          <circle key={index} {...bubble} />
        ))}
      </g>
      <g fill="#FFFFFF">
        {cover.nearBubbles.map((bubble, index) => (
          <circle key={index} {...bubble} />
        ))}
      </g>
      <path d={cover.backWave} fill="#FFFFFF" opacity={0.3} />
      <path d={cover.frontWave} fill="#FFFFFF" opacity={0.45} />
    </svg>
  )
}

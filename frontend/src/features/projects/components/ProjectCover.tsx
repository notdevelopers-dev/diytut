import { useState } from 'react'
import cameraIcon from '@/assets/icons/camera.svg'

interface ProjectCoverProps {
  /** cover_url проєкту; null — заглушка з камерою */
  url: string | null
  /** Розмір і пропорції блоку задає сторінка */
  className: string
  iconSize: number
  /** У каталозі обкладинки нижче першого екрана вантажаться, лише коли до них докрутять */
  isLazy?: boolean
}

/**
 * Обкладинка проєкту (R-13) або заглушка, якщо фото немає чи файл не завантажився. Файли
 * роздає nginx із /media/ поза лімітом запитів API, тож багато карток не витрачають його.
 */
export const ProjectCover = ({
  url,
  className,
  iconSize,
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
    <div className={`flex items-center justify-center ${frame}`}>
      <img src={cameraIcon} alt="" width={iconSize} height={iconSize} />
    </div>
  )
}

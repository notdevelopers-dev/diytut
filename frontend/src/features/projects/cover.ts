/**
 * Пропорції обкладинки проєкту (ширина / висота). Організація обирає кадр саме в цих
 * пропорціях, тож картка в каталозі, сторінка проєкту й форма показують фото без обрізання.
 * Мінімум бекенду — 800×400 (MIN_IMAGE_WIDTH/HEIGHT у app/storage.py), теж 2:1.
 */
export const COVER_ASPECT = 2

/** Найменший кадр у пікселях оригіналу: менший бекенд не прийме */
export const COVER_MIN_WIDTH = 800

/** Найбільша ширина обрізаного фото: бекенд однаково зменшує до 1600 (MAX_IMAGE_SIDE) */
const COVER_MAX_WIDTH = 1600

/** Кадр у пікселях оригіналу (як його показує браузер, з урахуванням повороту з EXIF) */
export interface CropArea {
  x: number
  y: number
  width: number
  height: number
}

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('decode failed'))
    image.src = src
  })

const canvasToBlob = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.92))

/**
 * Вирізає кадр з фото й повертає новий файл для POST /projects/{id}/photo. JPEG: прозорі
 * ділянки PNG стають білими (на обкладинці вони однаково виглядали б плямами)
 */
export const cropCover = async (
  src: string,
  area: CropArea,
  name: string,
): Promise<File> => {
  const image = await loadImage(src)
  const width = Math.round(Math.min(area.width, COVER_MAX_WIDTH))
  const height = Math.round(width / COVER_ASPECT)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('canvas unavailable')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, width, height)
  context.imageSmoothingQuality = 'high'
  context.drawImage(
    image,
    area.x,
    area.y,
    area.width,
    area.height,
    0,
    0,
    width,
    height,
  )
  const blob = await canvasToBlob(canvas, 'image/jpeg')
  if (!blob) throw new Error('encode failed')
  const baseName = name.replace(/\.[^.]+$/, '') || 'cover'
  return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' })
}

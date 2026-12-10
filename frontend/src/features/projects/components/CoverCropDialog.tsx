import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { ConfirmDialog } from '@/components/ui'
import { COVER_ASPECT, COVER_MIN_WIDTH } from '../cover'
import type { CropArea } from '../cover'

/** Кадр, яким його лишили: щоб «Змінити кадр» відкривав рамку там само */
export interface CropState {
  zoom: number
  centerX: number
  centerY: number
}

interface CoverCropDialogProps {
  /** blob:-адреса оригіналу */
  src: string
  /** Розміри оригіналу так, як його показує браузер (з поворотом за EXIF) */
  imageWidth: number
  imageHeight: number
  initial?: CropState | null
  isPending?: boolean
  onConfirm: (area: CropArea, state: CropState) => void
  onCancel: () => void
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max)

/**
 * Вибір кадру обкладинки в пропорціях COVER_ASPECT: фото перетягують у рамці, масштаб —
 * повзунком, коліщатком або клавішами +/−, зсув — стрілками. Найбільший масштаб обмежено,
 * щоб кадр лишався не меншим за мінімум бекенду (800×400 пікселів оригіналу).
 */
export const CoverCropDialog = ({
  src,
  imageWidth,
  imageHeight,
  initial,
  isPending = false,
  onConfirm,
  onCancel,
}: CoverCropDialogProps) => {
  // Найбільший кадр потрібних пропорцій, що вміщується у фото (масштаб 1)
  const baseWidth = Math.min(imageWidth, imageHeight * COVER_ASPECT)
  const baseHeight = baseWidth / COVER_ASPECT
  const maxZoom = Math.max(1, baseWidth / COVER_MIN_WIDTH)

  const [state, setState] = useState<CropState>(
    () =>
      initial ?? {
        zoom: 1,
        centerX: imageWidth / 2,
        centerY: imageHeight / 2,
      },
  )
  const frameRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{
    pointerX: number
    pointerY: number
    centerX: number
    centerY: number
  } | null>(null)

  const cropWidth = baseWidth / state.zoom
  const cropHeight = baseHeight / state.zoom

  /** Новий кадр з центром у межах фото */
  const place = (zoom: number, centerX: number, centerY: number) => {
    const nextZoom = clamp(zoom, 1, maxZoom)
    const width = baseWidth / nextZoom
    const height = baseHeight / nextZoom
    setState({
      zoom: nextZoom,
      centerX: clamp(centerX, width / 2, imageWidth - width / 2),
      centerY: clamp(centerY, height / 2, imageHeight - height / 2),
    })
  }

  const zoomBy = (factor: number) =>
    place(state.zoom * factor, state.centerX, state.centerY)

  // Коліщатко: React додає onWheel пасивним, і без preventDefault прокручувалася б сторінка
  const onWheel = useEffectEvent((event: WheelEvent) => {
    event.preventDefault()
    zoomBy(Math.exp(-event.deltaY * 0.002))
  })
  useEffect(() => {
    const frame = frameRef.current
    if (!frame) return
    const listener = (event: WheelEvent) => onWheel(event)
    frame.addEventListener('wheel', listener, { passive: false })
    return () => frame.removeEventListener('wheel', listener)
  }, [])

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      centerX: state.centerX,
      centerY: state.centerY,
    }
  }

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag) return
    // Скільки пікселів оригіналу в одному пікселі рамки на екрані
    const scale = cropWidth / event.currentTarget.getBoundingClientRect().width
    place(
      state.zoom,
      drag.centerX - (event.clientX - drag.pointerX) * scale,
      drag.centerY - (event.clientY - drag.pointerY) * scale,
    )
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = 0.1
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-cropWidth * step, 0],
      ArrowRight: [cropWidth * step, 0],
      ArrowUp: [0, -cropHeight * step],
      ArrowDown: [0, cropHeight * step],
    }
    const move = moves[event.key]
    if (move) {
      event.preventDefault()
      place(state.zoom, state.centerX + move[0], state.centerY + move[1])
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault()
      zoomBy(1.1)
    } else if (event.key === '-') {
      event.preventDefault()
      zoomBy(1 / 1.1)
    }
  }

  const left = state.centerX - cropWidth / 2
  const top = state.centerY - cropHeight / 2

  return (
    <ConfirmDialog
      title="Оберіть кадр обкладинки"
      confirmLabel="Готово"
      pendingLabel="Обрізаємо..."
      tone="primary"
      isPending={isPending}
      onConfirm={() =>
        onConfirm(
          { x: left, y: top, width: cropWidth, height: cropHeight },
          state,
        )
      }
      onCancel={onCancel}
    >
      <div className="flex flex-col gap-3">
        <p className="text-black/70">
          Так фото виглядатиме в каталозі й на сторінці проєкту. Перетягніть
          його, щоб обрати, що буде в кадрі.
        </p>
        <div
          ref={frameRef}
          role="group"
          tabIndex={0}
          aria-label="Кадр обкладинки: стрілки зсувають фото, плюс і мінус змінюють масштаб"
          data-testid="cover-crop-frame"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={() => (dragRef.current = null)}
          onPointerCancel={() => (dragRef.current = null)}
          onKeyDown={handleKeyDown}
          className="relative aspect-[2/1] cursor-grab touch-none overflow-hidden rounded-[5px] bg-main-light select-none focus-visible:ring-2 focus-visible:ring-main focus-visible:outline-none active:cursor-grabbing"
        >
          <img
            src={src}
            alt=""
            draggable={false}
            className="pointer-events-none absolute max-w-none"
            style={{
              width: `${(imageWidth / cropWidth) * 100}%`,
              height: `${(imageHeight / cropHeight) * 100}%`,
              left: `${(-left / cropWidth) * 100}%`,
              top: `${(-top / cropHeight) * 100}%`,
            }}
          />
        </div>
        {maxZoom > 1 ? (
          <label className="flex items-center gap-3 text-xs text-black/70">
            Масштаб
            <input
              type="range"
              min={1}
              max={maxZoom}
              step={0.01}
              value={state.zoom}
              onChange={(e) =>
                place(Number(e.target.value), state.centerX, state.centerY)
              }
              className="flex-1 accent-main"
            />
          </label>
        ) : (
          <p className="text-xs text-black/70">
            Фото невелике, тому збільшити його не можна: менший кадр був би
            розмитим.
          </p>
        )}
      </div>
    </ConfirmDialog>
  )
}

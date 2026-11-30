'use client'

import { Button, PlusIcon, useTranslation } from '@payloadcms/ui'
import type { FocalPoint } from 'payload'
import type { PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { EditorNumberInput } from './AssetCrop'

function clampCoordinate(value: number) {
  return Math.min(100, Math.max(0, value))
}

export function AssetFocalPoint({
  active,
  controls,
  onActivate,
  onChange,
  point,
  resetPoint,
  surface,
}: {
  active: boolean
  controls: HTMLElement
  onActivate: () => void
  onChange: (point: FocalPoint) => void
  point: FocalPoint
  resetPoint: FocalPoint
  surface: HTMLElement
}) {
  const { t } = useTranslation()
  const moveMarker = (event: PointerEvent<HTMLButtonElement>) => {
    const box = surface.getBoundingClientRect()
    if (box.width <= 0 || box.height <= 0) return
    onChange({
      x: clampCoordinate(((event.clientX - box.left) / box.width) * 100),
      y: clampCoordinate(((event.clientY - box.top) / box.height) * 100),
    })
  }
  return (
    <>
      {createPortal(
        <button
          aria-label={t('upload:setFocalPoint')}
          className='edit-upload__draggable edit-upload__focalPoint pss-editor-focal-marker'
          disabled={!active}
          onKeyDown={(event) => {
            const step = event.shiftKey ? 5 : 1
            const offsets: Record<string, FocalPoint> = {
              ArrowLeft: { x: -step, y: 0 },
              ArrowRight: { x: step, y: 0 },
              ArrowUp: { x: 0, y: -step },
              ArrowDown: { x: 0, y: step },
            }
            const offset = offsets[event.key]
            if (!offset) return
            event.preventDefault()
            onChange({
              x: clampCoordinate(point.x + offset.x),
              y: clampCoordinate(point.y + offset.y),
            })
          }}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) moveMarker(event)
          }}
          style={{ left: `${point.x}%`, top: `${point.y}%` }}
          type='button'
        >
          <PlusIcon />
        </button>,
        surface
      )}
      {createPortal(
        <>
          <div className='edit-upload__titleWrap'>
            <h3>
              <Button
                buttonStyle='none'
                className='pss-editor-mode'
                extraButtonProps={{ 'aria-pressed': active }}
                margin={false}
                onClick={onActivate}
                type='button'
              >
                {t('upload:focalPoint')}
              </Button>
            </h3>
            <Button
              buttonStyle='none'
              className='edit-upload__reset'
              onClick={() => {
                onActivate()
                onChange(resetPoint)
              }}
              type='button'
            >
              {t('general:reset')}
            </Button>
          </div>
          <span className='edit-upload__description'>{t('upload:focalPointDescription')}</span>
          <div className='edit-upload__inputsWrap'>
            {(['x', 'y'] as const).map((axis) => (
              <EditorNumberInput
                key={axis}
                label={`${axis.toUpperCase()} %`}
                max={100}
                min={0}
                onCommit={(value) => {
                  onActivate()
                  onChange({ ...point, [axis]: clampCoordinate(value) })
                }}
                value={point[axis]}
              />
            ))}
          </div>
        </>,
        controls
      )}
    </>
  )
}

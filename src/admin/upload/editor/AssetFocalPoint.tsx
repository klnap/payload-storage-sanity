'use client'

import { Button, PlusIcon, useTranslation } from '@payloadcms/ui'
import type { FocalPoint } from 'payload'
import { type PointerEvent, useRef } from 'react'
import { createPortal } from 'react-dom'
import { EditorNumberInput } from './AssetCrop'

type FocalBounds = { x: number; y: number; width: number; height: number }

export function keepFocalInBounds(point: FocalPoint, bounds: FocalBounds): FocalPoint {
  return {
    x: Math.min(bounds.x + bounds.width, Math.max(bounds.x, point.x)),
    y: Math.min(bounds.y + bounds.height, Math.max(bounds.y, point.y)),
  }
}

export function AssetFocalPoint({
  bounds,
  controls,
  onChange,
  point,
  resetPoint,
  surface,
}: {
  bounds: FocalBounds
  controls: HTMLElement
  onChange: (point: FocalPoint) => void
  point: FocalPoint
  resetPoint: FocalPoint
  surface: HTMLElement
}) {
  const { t } = useTranslation()
  const drag = useRef<{ pointerId: number; offsetX: number; offsetY: number }>(undefined)
  const moveMarker = (event: PointerEvent<HTMLButtonElement>) => {
    const start = drag.current
    if (start?.pointerId !== event.pointerId) return
    const box = surface.getBoundingClientRect()
    if (box.width <= 0 || box.height <= 0) return
    onChange(
      keepFocalInBounds(
        {
          x: ((event.clientX - box.left - start.offsetX) / box.width) * 100,
          y: ((event.clientY - box.top - start.offsetY) / box.height) * 100,
        },
        bounds
      )
    )
  }
  return (
    <>
      {createPortal(
        <button
          aria-label={t('upload:setFocalPoint')}
          className='edit-upload__draggable edit-upload__focalPoint pss-editor-focal-marker'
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
            onChange(
              keepFocalInBounds(
                {
                  x: point.x + offset.x,
                  y: point.y + offset.y,
                },
                bounds
              )
            )
          }}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            const box = surface.getBoundingClientRect()
            drag.current = {
              pointerId: event.pointerId,
              offsetX: event.clientX - (box.left + (box.width * point.x) / 100),
              offsetY: event.clientY - (box.top + (box.height * point.y) / 100),
            }
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onLostPointerCapture={(event) => {
            if (drag.current?.pointerId === event.pointerId) drag.current = undefined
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
            <h3>{t('upload:focalPoint')}</h3>
            <Button
              buttonStyle='none'
              className='edit-upload__reset'
              onClick={() => onChange(resetPoint)}
              type='button'
            >
              {t('general:reset')}
            </Button>
          </div>
          <span className='edit-upload__description'>{t('upload:focalPointDescription')}</span>
          <div className='edit-upload__inputsWrap pss-editor-focal-inputs'>
            {(['x', 'y'] as const).map((axis) => (
              <EditorNumberInput
                key={axis}
                label={`${axis.toUpperCase()} (%)`}
                max={100}
                min={0}
                onCommit={(value) =>
                  onChange(keepFocalInBounds({ ...point, [axis]: value }, bounds))
                }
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

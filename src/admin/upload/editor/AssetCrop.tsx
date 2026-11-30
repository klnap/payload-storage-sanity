'use client'

import { Button, CheckboxInput, SelectInput, useTranslation } from '@payloadcms/ui'
import { useId, useState } from 'react'
import { createPortal } from 'react-dom'
import ReactCrop, {
  convertToPercentCrop,
  convertToPixelCrop,
  type PercentCrop,
} from 'react-image-crop'
import {
  SANITY_STORAGE_I18N_KEYS as K,
  type SanityStorageTranslateFn,
  sanityStorageTranslate,
} from '@/core/i18n'

export const fullCrop: PercentCrop = { unit: '%', x: 0, y: 0, width: 100, height: 100 }

const presets = [
  { label: '1:1', ratio: 1 },
  { label: '4:3', ratio: 4 / 3 },
  { label: '3:2', ratio: 3 / 2 },
  { label: '4:5', ratio: 4 / 5 },
  { label: '16:9', ratio: 16 / 9 },
  { label: '9:16', ratio: 9 / 16 },
] as const

export type CropSource = { width: number; height: number }

function clamp(value: number, min: number, max: number) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min
}

export function boundCrop(crop: PercentCrop, source: CropSource, minimum: number): PercentCrop {
  const minWidth = Math.min(100, (100 * minimum) / source.width)
  const minHeight = Math.min(100, (100 * minimum) / source.height)
  const width = clamp(crop.width, minWidth, 100)
  const height = clamp(crop.height, minHeight, 100)
  return {
    unit: '%',
    width,
    height,
    x: clamp(crop.x, 0, 100 - width),
    y: clamp(crop.y, 0, 100 - height),
  }
}

export function editorCropPixels(crop: PercentCrop, source: CropSource) {
  const pixels = convertToPixelCrop(crop, source.width, source.height)
  const x = Math.round(pixels.x)
  const y = Math.round(pixels.y)
  return {
    unit: 'px' as const,
    x,
    y,
    width: Math.min(Math.round(pixels.width), source.width - x),
    height: Math.min(Math.round(pixels.height), source.height - y),
  }
}

export function EditorNumberInput({
  label,
  value,
  max,
  min,
  onCommit,
}: {
  label: string
  value: number
  max: number
  min: number
  onCommit: (value: number) => void
}) {
  const [draft, setDraft] = useState<string>()
  return (
    <label className='edit-upload__input'>
      {label}
      <input
        max={max}
        min={Math.min(max, min)}
        onBlur={() => setDraft(undefined)}
        onChange={(event) => {
          const input = event.currentTarget
          setDraft(input.value)
          if (Number.isFinite(input.valueAsNumber)) onCommit(input.valueAsNumber)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            event.currentTarget.blur()
          }
        }}
        step={1}
        type='number'
        value={draft ?? Math.round(value)}
      />
    </label>
  )
}

export function AssetCrop({
  controls,
  crop,
  minimum,
  onChange,
  resolveOutput,
  source,
  surface,
}: {
  controls: HTMLElement
  crop: PercentCrop
  minimum: number
  onChange: (crop: PercentCrop) => void
  resolveOutput?: (crop: PercentCrop, source: CropSource) => CropSource | undefined
  source: CropSource
  surface: HTMLElement
}) {
  const { t } = useTranslation()
  const id = useId()
  const [preset, setPreset] = useState('free')
  const [customAspect, setCustomAspect] = useState<number>()
  const aspect =
    presets.find((option) => option.label === preset)?.ratio ??
    (preset === 'custom' ? customAspect : undefined)
  const pixels = convertToPixelCrop(crop, source.width, source.height)
  const { width: outputWidth, height: outputHeight } =
    resolveOutput?.(crop, source) ?? editorCropPixels(crop, source)
  let divisor = outputWidth
  let remainder = outputHeight
  while (remainder) [divisor, remainder] = [remainder, divisor % remainder]
  const updateCrop = (next: PercentCrop, ratio = aspect) => {
    if (!ratio) {
      onChange(boundCrop(next, source, minimum))
      return
    }
    const maxHeight = Math.min(source.height, source.width / ratio)
    const minHeight = Math.min(maxHeight, Math.max(minimum, minimum / ratio))
    const height = clamp(((next.width / 100) * source.width) / ratio, minHeight, maxHeight)
    onChange(
      boundCrop(
        {
          ...next,
          width: ((height * ratio) / source.width) * 100,
          height: (height / source.height) * 100,
        },
        source,
        minimum
      )
    )
  }
  const updatePixels = (width: number, height: number, x = pixels.x, y = pixels.y) =>
    updateCrop(
      convertToPercentCrop({ unit: 'px', x, y, width, height }, source.width, source.height)
    )

  const changeDimension = (dimension: 'width' | 'height', value: number) => {
    if (dimension === 'width') updatePixels(value, pixels.height)
    else updatePixels(aspect ? value * aspect : pixels.width, value)
  }

  const choosePreset = (label: unknown) => {
    const next = presets.find((option) => option.label === label)
    if (label === 'custom') return
    setPreset(next?.label ?? 'free')
    if (!next) return

    const height = Math.min(source.height, source.width / next.ratio)
    const width = height * next.ratio
    const selected = convertToPercentCrop(
      {
        unit: 'px',
        x: pixels.x + (pixels.width - width) / 2,
        y: pixels.y + (pixels.height - height) / 2,
        width,
        height,
      },
      source.width,
      source.height
    )
    updateCrop(selected, next.ratio)
  }

  return (
    <>
      {createPortal(
        <ReactCrop
          aspect={aspect}
          className='edit-upload__reactCrop pss-editor-crop'
          crop={crop}
          keepSelection
          onChange={(_, next) => updateCrop(next)}
        >
          <span aria-hidden='true' className='pss-editor-crop-surface' />
        </ReactCrop>,
        surface
      )}
      {createPortal(
        <>
          <div className='edit-upload__titleWrap'>
            <h3>{t('upload:crop')}</h3>
            <Button
              buttonStyle='none'
              className='edit-upload__reset'
              onClick={() => {
                setCustomAspect(undefined)
                setPreset('free')
                onChange(fullCrop)
              }}
              type='button'
            >
              {t('general:reset')}
            </Button>
          </div>
          <span className='edit-upload__description'>{t('upload:cropToolDescription')}</span>
          <div className='edit-upload__inputsWrap'>
            <EditorNumberInput
              label={`${t('upload:width')} (px)`}
              max={source.width}
              min={minimum}
              onCommit={(value) => changeDimension('width', value)}
              value={pixels.width}
            />
            <EditorNumberInput
              label={`${t('upload:height')} (px)`}
              max={source.height}
              min={minimum}
              onCommit={(value) => changeDimension('height', value)}
              value={pixels.height}
            />
          </div>
          <p className='pss-editor-crop-output'>
            {sanityStorageTranslate(t as SanityStorageTranslateFn, K.cropOutputSummary, {
              source: `${source.width} × ${source.height}`,
              output: `${outputWidth} × ${outputHeight}`,
              ratio: `${outputWidth / divisor}:${outputHeight / divisor}`,
            })}
          </p>
          <div className='pss-editor-crop-options'>
            <SelectInput
              isClearable={false}
              label={sanityStorageTranslate(t as SanityStorageTranslateFn, K.cropAspectRatio)}
              name={`${id}-aspect`}
              onChange={(option) => choosePreset(!Array.isArray(option) && option?.value)}
              options={[
                {
                  label: sanityStorageTranslate(t as SanityStorageTranslateFn, K.cropAspectFree),
                  value: 'free',
                },
                ...presets.map(({ label }) => ({ label, value: label })),
                ...(preset === 'custom'
                  ? [
                      {
                        label: sanityStorageTranslate(
                          t as SanityStorageTranslateFn,
                          K.cropAspectCustom
                        ),
                        value: 'custom',
                      },
                    ]
                  : []),
              ]}
              path={`${id}-aspect`}
              value={preset}
            />
            <CheckboxInput
              checked={aspect !== undefined}
              id={`${id}-lock`}
              label={sanityStorageTranslate(t as SanityStorageTranslateFn, K.cropAspectLock)}
              name={`${id}-lock`}
              onToggle={(event) => {
                if (event.currentTarget.checked) {
                  setCustomAspect(pixels.width / pixels.height)
                  setPreset('custom')
                } else choosePreset('free')
              }}
            />
          </div>
        </>,
        controls
      )}
    </>
  )
}

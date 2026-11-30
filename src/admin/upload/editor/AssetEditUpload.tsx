'use client'

import { EditUpload } from '@payloadcms/ui'
import type { FocalPoint } from 'payload'
import { type ComponentProps, type CSSProperties, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { convertToPercentCrop, type PercentCrop } from 'react-image-crop'
import { AssetCrop, boundCrop, type CropSource, editorCropPixels, fullCrop } from './AssetCrop'
import { AssetEditorActions } from './AssetEditorActions'
import { AssetFocalPoint } from './AssetFocalPoint'

export function AssetEditUpload({
  canApply = true,
  drawerSlug,
  minimumCropSize = 1,
  onClose,
  onCropChange,
  posterChanged = false,
  resolveOutput,
  ...props
}: ComponentProps<typeof EditUpload> & {
  canApply?: boolean
  drawerSlug: string
  minimumCropSize?: number
  onClose: () => void
  posterChanged?: boolean
  resolveOutput?: (crop: PercentCrop, source: CropSource) => CropSource | undefined
  onCropChange?: (crop: PercentCrop) => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const [header, setHeader] = useState<HTMLElement | null>(null)
  const [mounts, setMounts] = useState<{
    surface: HTMLElement
    crop?: HTMLElement
    focal?: HTMLElement
  }>()
  const [source, setSource] = useState<CropSource & { src: string; initialCrop: PercentCrop }>()
  const [crop, setCrop] = useState(fullCrop)
  const [initialFocal] = useState<FocalPoint>(() => props.initialFocalPoint ?? { x: 50, y: 50 })
  const [focal, setFocal] = useState(initialFocal)
  const [mode, setMode] = useState<'crop' | 'focal'>()
  const activeMode = props.showCrop ? (mode ?? 'crop') : 'focal'
  const cropSource = props.showCrop && source?.src === props.fileSrc ? source : undefined
  const pixelCrop = cropSource && editorCropPixels(crop, cropSource)
  const initialPixels = cropSource && editorCropPixels(cropSource.initialCrop, cropSource)
  const cropChanged = Boolean(
    pixelCrop &&
      initialPixels &&
      (['x', 'y', 'width', 'height'] as const).some(
        (axis) => pixelCrop[axis] !== initialPixels[axis]
      )
  )
  const dirty =
    cropChanged ||
    posterChanged ||
    (Boolean(props.showFocalPoint) && (focal.x !== initialFocal.x || focal.y !== initialFocal.y))
  const ready = source?.src === props.fileSrc

  useLayoutEffect(() => {
    setHeader(root.current?.querySelector<HTMLElement>('.edit-upload__header') ?? null)
  }, [])

  useLayoutEffect(() => {
    if (!props.showCrop && !props.showFocalPoint) return
    const surface = root.current?.querySelector<HTMLElement>('.edit-upload__focal-wrapper')
    const workspace = root.current?.querySelector('.edit-upload__toolWrap')
    if (!surface || !workspace) return

    const sidebar = document.createElement('div')
    sidebar.className = 'edit-upload__sidebar'
    workspace.append(sidebar)
    const addGroup = () => {
      const group = document.createElement('div')
      group.className = 'edit-upload__groupWrap'
      sidebar.append(group)
      return group
    }
    setMounts({
      surface,
      crop: props.showCrop ? addGroup() : undefined,
      focal: props.showFocalPoint ? addGroup() : undefined,
    })
    return () => sidebar.remove()
  }, [props.showCrop, props.showFocalPoint])

  return (
    <div
      className='pss-asset-edit-upload'
      onLoadCapture={({ target }) => {
        if (!(target instanceof HTMLImageElement) || target.getAttribute('src') !== props.fileSrc) {
          return
        }
        const { naturalWidth: width, naturalHeight: height } = target
        if (width > 0 && height > 0 && source?.src !== props.fileSrc) {
          const nextSource = { src: props.fileSrc, width, height }
          const initial = props.initialCrop
          const nextCrop =
            initial && [initial.x, initial.y, initial.width, initial.height].every(Number.isFinite)
              ? boundCrop(convertToPercentCrop(initial, width, height), nextSource, minimumCropSize)
              : fullCrop
          setSource({ ...nextSource, initialCrop: nextCrop })
          setCrop(nextCrop)
          onCropChange?.(nextCrop)
        }
      }}
      ref={root}
      style={
        cropSource
          ? ({ '--pss-editor-source-ratio': cropSource.width / cropSource.height } as CSSProperties)
          : undefined
      }
    >
      <EditUpload {...props} showCrop={false} showFocalPoint={false} />
      {mounts?.crop && cropSource && (
        <AssetCrop
          active={activeMode === 'crop'}
          controls={mounts.crop}
          crop={crop}
          key={cropSource.src}
          minimum={minimumCropSize}
          onActivate={() => setMode('crop')}
          onChange={(next) => {
            setCrop(next)
            onCropChange?.(next)
          }}
          resolveOutput={resolveOutput}
          source={cropSource}
          surface={mounts.surface}
        />
      )}
      {mounts?.focal && props.showFocalPoint && ready && (
        <AssetFocalPoint
          active={activeMode === 'focal'}
          controls={mounts.focal}
          onActivate={() => setMode('focal')}
          onChange={setFocal}
          point={focal}
          resetPoint={
            cropSource
              ? { x: crop.x + crop.width / 2, y: crop.y + crop.height / 2 }
              : { x: 50, y: 50 }
          }
          surface={mounts.surface}
        />
      )}
      {header &&
        createPortal(
          <>
            <h2 className='pss-asset-edit-title' title={props.fileName}>
              {props.fileName}
            </h2>
            <AssetEditorActions
              canApply={ready && canApply}
              dirty={dirty}
              drawerSlug={drawerSlug}
              onApply={() =>
                props.onSave?.({
                  focalPoint: focal,
                  ...(pixelCrop && {
                    crop: pixelCrop,
                    heightInPixels: pixelCrop.height,
                    widthInPixels: pixelCrop.width,
                  }),
                })
              }
              onClose={onClose}
            />
          </>,
          header
        )}
    </div>
  )
}

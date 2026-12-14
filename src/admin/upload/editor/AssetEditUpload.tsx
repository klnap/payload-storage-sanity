'use client'

import { EditUpload } from '@payloadcms/ui'
import type { FocalPoint } from 'payload'
import { type ComponentProps, type CSSProperties, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { convertToPercentCrop, type PercentCrop } from 'react-image-crop'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { AssetCrop, boundCrop, type CropSource, editorCropPixels, fullCrop } from './AssetCrop'
import { AssetEditorActions } from './AssetEditorActions'
import { AssetFocalPoint, keepFocalInBounds } from './AssetFocalPoint'
import { type EditorChanges, editorChanges } from './editorChanges'
import { MediaEditorStatus } from './MediaEditorDrawer'

export function AssetEditUpload({
  canApply = true,
  drawerSlug,
  minimumCropSize = 1,
  onClose,
  onCropChange,
  onSave,
  posterChanged = false,
  waitForImage = false,
  ...props
}: Omit<ComponentProps<typeof EditUpload>, 'onSave'> & {
  canApply?: boolean
  drawerSlug: string
  minimumCropSize?: number
  onClose: () => void
  posterChanged?: boolean
  onCropChange?: (crop: PercentCrop) => void
  onSave?: (
    edits: Parameters<NonNullable<ComponentProps<typeof EditUpload>['onSave']>>[0],
    changes: EditorChanges
  ) => void
  waitForImage?: boolean
}) {
  const root = useRef<HTMLDivElement>(null)
  const [header, setHeader] = useState<HTMLElement | null>(null)
  const [preview, setPreview] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [mounts, setMounts] = useState<{
    surface: HTMLElement
    crop?: HTMLElement
    focal?: HTMLElement
  }>()
  const [source, setSource] = useState<CropSource & { src: string; initialCrop: PercentCrop }>()
  const [crop, setCrop] = useState(fullCrop)
  const [initialFocal] = useState<FocalPoint>(() => props.initialFocalPoint ?? { x: 50, y: 50 })
  const [focal, setFocal] = useState(initialFocal)
  const cropSource = props.showCrop && source?.src === props.fileSrc ? source : undefined
  const focalBounds = cropSource ? crop : fullCrop
  const visibleFocal = props.showFocalPoint ? keepFocalInBounds(focal, focalBounds) : focal
  const pixelCrop = cropSource && editorCropPixels(crop, cropSource)
  const initialPixels = cropSource && editorCropPixels(cropSource.initialCrop, cropSource)
  const physicalCrop =
    pixelCrop &&
    (pixelCrop.x ||
      pixelCrop.y ||
      pixelCrop.width !== cropSource?.width ||
      pixelCrop.height !== cropSource.height)
      ? pixelCrop
      : undefined
  const changes = editorChanges({
    crop: pixelCrop,
    initialCrop: initialPixels,
    focal: props.showFocalPoint ? focal : undefined,
    initialFocal,
    poster: posterChanged,
  })
  const ready = source?.src === props.fileSrc && (!waitForImage || preview === 'ready')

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

  const initializing = waitForImage && !ready
  return (
    <>
      {initializing && (
        <MediaEditorStatus
          failed={preview === 'failed'}
          label={props.fileName ?? ''}
          message={preview === 'failed' ? K.uploadImageUnavailable : K.uploadImageLoading}
          onClose={onClose}
        />
      )}
      <div
        className='pss-asset-edit-upload'
        data-editor-initializing={initializing || undefined}
        inert={initializing}
        onErrorCapture={({ target }) => {
          if (
            waitForImage &&
            target instanceof HTMLImageElement &&
            target.getAttribute('src') === props.fileSrc
          ) {
            setPreview('failed')
          }
        }}
        onLoadCapture={({ target }) => {
          if (
            !(target instanceof HTMLImageElement) ||
            target.getAttribute('src') !== props.fileSrc
          ) {
            return
          }
          const { naturalWidth: width, naturalHeight: height } = target
          if (width > 0 && height > 0 && source?.src !== props.fileSrc) {
            const nextSource = { src: props.fileSrc, width, height }
            const initial = props.initialCrop
            const nextCrop =
              initial &&
              [initial.x, initial.y, initial.width, initial.height].every(Number.isFinite)
                ? boundCrop(
                    convertToPercentCrop(initial, width, height),
                    nextSource,
                    minimumCropSize
                  )
                : fullCrop
            setSource({ ...nextSource, initialCrop: nextCrop })
            setCrop(nextCrop)
            onCropChange?.(nextCrop)
          }
          if (!waitForImage) return
          void target.decode().then(
            () => {
              if (target.isConnected) setPreview('ready')
            },
            () => {
              if (target.isConnected) setPreview('failed')
            }
          )
        }}
        ref={root}
        style={
          cropSource
            ? ({
                '--pss-editor-source-ratio': cropSource.width / cropSource.height,
              } as CSSProperties)
            : undefined
        }
      >
        <EditUpload {...props} showCrop={false} showFocalPoint={false} />
        {mounts?.crop && cropSource && (
          <AssetCrop
            controls={mounts.crop}
            crop={crop}
            key={cropSource.src}
            minimum={minimumCropSize}
            onChange={(next) => {
              setCrop(next)
              onCropChange?.(next)
            }}
            source={cropSource}
            surface={mounts.surface}
          />
        )}
        {mounts?.focal && props.showFocalPoint && ready && (
          <AssetFocalPoint
            bounds={focalBounds}
            controls={mounts.focal}
            onChange={setFocal}
            point={visibleFocal}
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
              <h2 className='pss-asset-edit-title'>{props.fileName}</h2>
              <AssetEditorActions
                canApply={ready && canApply}
                dirty={changes.crop || changes.focal || changes.poster}
                drawerSlug={drawerSlug}
                onApply={() =>
                  onSave?.(
                    {
                      focalPoint: visibleFocal,
                      ...(physicalCrop && {
                        crop: physicalCrop,
                        heightInPixels: physicalCrop.height,
                        widthInPixels: physicalCrop.width,
                      }),
                    },
                    changes
                  )
                }
                onClose={onClose}
              />
            </>,
            header
          )}
      </div>
    </>
  )
}

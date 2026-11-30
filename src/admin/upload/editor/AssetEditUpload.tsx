'use client'

import { EditUpload } from '@payloadcms/ui'
import {
  type ComponentProps,
  type CSSProperties,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { convertToPercentCrop, type PercentCrop } from 'react-image-crop'
import { AssetCrop, boundCrop, type CropSource, fullCrop } from './AssetCrop'

export function AssetEditUpload({
  minimumCropSize = 1,
  onCropChange,
  ...props
}: ComponentProps<typeof EditUpload> & {
  minimumCropSize?: number
  onCropChange?: (crop: PercentCrop) => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const [header, setHeader] = useState<HTMLElement | null>(null)
  const [mounts, setMounts] = useState<{ surface: HTMLElement; controls: HTMLElement }>()
  const [source, setSource] = useState<CropSource & { src: string }>()
  const [crop, setCrop] = useState(fullCrop)
  const cropSource = props.showCrop && source?.src === props.fileSrc ? source : undefined

  useEffect(() => {
    setHeader(root.current?.querySelector<HTMLElement>('.edit-upload__header') ?? null)
  }, [])

  useLayoutEffect(() => {
    if (!props.showCrop) return
    const surface = root.current?.querySelector<HTMLElement>('.edit-upload__focal-wrapper')
    const workspace = root.current?.querySelector('.edit-upload__toolWrap')
    if (!surface || !workspace) return

    // Keep Payload's focal point, header, and actions. Mount the controlled crop
    // alongside the focal tool, since EditUpload has no controlled crop API.
    const existingSidebar = props.showFocalPoint
      ? workspace.querySelector('.edit-upload__sidebar')
      : null
    const sidebar = existingSidebar ?? document.createElement('div')
    if (!existingSidebar) {
      sidebar.className = 'edit-upload__sidebar'
      workspace.append(sidebar)
    }
    const controls = document.createElement('div')
    controls.className = 'edit-upload__groupWrap'
    sidebar.prepend(controls)
    setMounts({ controls, surface })
    return () => {
      controls.remove()
      if (!existingSidebar) sidebar.remove()
    }
  }, [props.showCrop, props.showFocalPoint])

  return (
    <div
      className='pss-asset-edit-upload'
      onLoadCapture={({ target }) => {
        if (!(target instanceof HTMLImageElement) || target.getAttribute('src') !== props.fileSrc) {
          return
        }
        const { naturalWidth: width, naturalHeight: height } = target
        if (props.showCrop && width > 0 && height > 0 && source?.src !== props.fileSrc) {
          const nextSource = { src: props.fileSrc, width, height }
          const initial = props.initialCrop
          const nextCrop =
            initial && [initial.x, initial.y, initial.width, initial.height].every(Number.isFinite)
              ? boundCrop(convertToPercentCrop(initial, width, height), nextSource, minimumCropSize)
              : fullCrop
          setSource(nextSource)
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
      <EditUpload
        {...props}
        showCrop={false}
        onSave={(edits) =>
          props.onSave?.({
            ...edits,
            ...(cropSource && {
              crop,
              heightInPixels: Math.round((crop.height / 100) * cropSource.height),
              widthInPixels: Math.round((crop.width / 100) * cropSource.width),
            }),
          })
        }
      />
      {mounts && cropSource && (
        <AssetCrop
          {...mounts}
          crop={crop}
          key={cropSource.src}
          minimum={minimumCropSize}
          onChange={(next) => {
            setCrop(next)
            onCropChange?.(next)
          }}
          source={cropSource}
        />
      )}
      {header &&
        createPortal(
          <h2 className='pss-asset-edit-title' title={props.fileName}>
            {props.fileName}
          </h2>,
          header
        )}
    </div>
  )
}

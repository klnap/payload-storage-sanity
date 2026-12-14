'use client'

import type { ComponentProps } from 'react'
import { AssetEditUpload } from './AssetEditUpload'

type EditorProps = ComponentProps<typeof AssetEditUpload>

/** The crop and focal point editor for an image, after the drawer opens. */
export function ImageEditor({
  initialCrop,
  initialFocalPoint,
  label,
  onClose,
  onSave,
  onSourceLoad,
  showCrop,
  showFocalPoint,
  slug,
  source,
}: {
  initialCrop: EditorProps['initialCrop']
  initialFocalPoint: EditorProps['initialFocalPoint']
  label: string
  onClose: () => void
  onSave: EditorProps['onSave']
  /** Reports the natural size of the source once the editor has loaded it. */
  onSourceLoad: (size: { src: string; width: number; height: number }) => void
  showCrop: boolean
  showFocalPoint: boolean
  slug: string
  source: string
}) {
  return (
    <div className='pss-image-editor-drawer'>
      {/* Payload sizes the crop area relative to the editor's parent. */}
      <div
        className='pss-image-editor-body'
        onLoadCapture={(event) => {
          const image = event.target
          if (image instanceof HTMLImageElement && image.getAttribute('src') === source) {
            onSourceLoad({ src: source, width: image.naturalWidth, height: image.naturalHeight })
          }
        }}
      >
        <AssetEditUpload
          drawerSlug={slug}
          fileName={label}
          fileSrc={source}
          initialCrop={initialCrop}
          initialFocalPoint={initialFocalPoint}
          key={source}
          onClose={onClose}
          onSave={onSave}
          showCrop={showCrop}
          showFocalPoint={showFocalPoint}
          waitForImage
        />
      </div>
    </div>
  )
}

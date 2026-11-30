'use client'

import { EditUpload } from '@payloadcms/ui'
import { type ComponentProps, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export function AssetEditUpload(props: ComponentProps<typeof EditUpload>) {
  const root = useRef<HTMLDivElement>(null)
  const [header, setHeader] = useState<HTMLElement | null>(null)

  useEffect(() => {
    setHeader(root.current?.querySelector<HTMLElement>('.edit-upload__header') ?? null)
  }, [])

  return (
    <div className='pss-asset-edit-upload' ref={root}>
      <EditUpload {...props} />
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

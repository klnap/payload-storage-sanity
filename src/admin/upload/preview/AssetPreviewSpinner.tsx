import type { ReactNode } from 'react'

function AssetPreviewSpinner({ label }: { label: string }) {
  return <span aria-label={label} className='pss-preview-spinner' role='status' />
}

export function AssetPreviewMessage({ children }: { children: ReactNode }) {
  return (
    <p className='pss-asset-preview__message' role='status'>
      {children}
    </p>
  )
}

export function AssetPreviewLoading({ label }: { label: string }) {
  return (
    <div className='pss-asset-preview__loading'>
      <AssetPreviewSpinner label={label} />
    </div>
  )
}

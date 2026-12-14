'use client'

import { Banner, Drawer, Spinner, useTranslation } from '@payloadcms/ui'
import { XIcon } from '@payloadcms/ui/icons/X'
import { type ReactNode, Suspense } from 'react'
import type { SanityStorageI18nKey } from '@/core/i18n'
import { MediaLoadBoundary } from '../../MediaLoadBoundary'
import { useMediaTranslation } from '../../useMediaTranslation'

type EditorStatusProps = {
  label: string
  onClose: () => void
  message: SanityStorageI18nKey
  failed?: boolean
}

export function MediaEditorStatus({ label, onClose, message, failed }: EditorStatusProps) {
  const { t } = useTranslation()
  const mt = useMediaTranslation()
  if (!failed) {
    return (
      <div
        aria-label={mt(message)}
        className='pss-editor-status pss-editor-status--loading'
        role='status'
      >
        <Spinner loadingText={null} size='lg' />
      </div>
    )
  }
  return (
    <div className='pss-editor-status'>
      <div className='edit-upload__header'>
        <h2 className='pss-asset-edit-title'>{label}</h2>
        <button
          aria-label={t('general:close')}
          className='drawer__header__close'
          onClick={onClose}
          type='button'
        >
          <XIcon />
        </button>
      </div>
      <div className='pss-editor-status__body'>
        <Banner type='error'>{mt(message)}</Banner>
      </div>
    </div>
  )
}

export function MediaEditorDrawer({
  children,
  close,
  error,
  label,
  loading,
  slug,
  source,
}: {
  children: ReactNode
  close: () => void
  error: SanityStorageI18nKey
  label: string
  loading: SanityStorageI18nKey
  slug: string
  source: string
}) {
  return (
    <Drawer className='pss-media-editor-drawer' Header={null} slug={slug}>
      <MediaLoadBoundary
        fallback={<MediaEditorStatus failed label={label} message={error} onClose={close} />}
        key={source}
      >
        <Suspense fallback={<MediaEditorStatus label={label} message={loading} onClose={close} />}>
          {children}
        </Suspense>
      </MediaLoadBoundary>
    </Drawer>
  )
}

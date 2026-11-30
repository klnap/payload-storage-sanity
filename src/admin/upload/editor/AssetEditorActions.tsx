'use client'

import { Button, ConfirmationModal, useModal, useTranslation } from '@payloadcms/ui'
import { useEffect } from 'react'
import {
  SANITY_STORAGE_I18N_KEYS as K,
  type SanityStorageTranslateFn,
  sanityStorageTranslate,
} from '@/core/i18n'

export function AssetEditorActions({
  canApply,
  dirty,
  drawerSlug,
  onApply,
  onClose,
}: {
  canApply: boolean
  dirty: boolean
  drawerSlug: string
  onApply: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { modalState, openModal } = useModal()
  const discardSlug = `${drawerSlug}-discard`

  useEffect(() => {
    const stopDismissal = (event: Event) => {
      event.preventDefault()
      event.stopImmediatePropagation()
      if (dirty) openModal(discardSlug)
      else onClose()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const drawer = modalState[drawerSlug]
      if (
        !drawer?.isOpen ||
        modalState[discardSlug]?.isOpen ||
        Object.values(modalState).some(
          (modal) => modal.isOpen && (modal.openedOn ?? 0) > (drawer.openedOn ?? 0)
        )
      )
        return
      if (
        event.target instanceof Element &&
        event.target.closest('[role="combobox"][aria-expanded="true"]')
      )
        return
      stopDismissal(event)
    }
    const onClick = (event: MouseEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest('button.drawer__close')?.id === `close-drawer__${drawerSlug}`
      ) {
        stopDismissal(event)
      }
    }
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('click', onClick, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('click', onClick, true)
    }
  }, [dirty, discardSlug, drawerSlug, modalState, onClose, openModal])

  const close = t('general:close')
  return (
    <>
      <Button
        aria-label={close}
        buttonStyle='icon-label'
        className='pss-asset-editor-close'
        extraButtonProps={{ title: undefined }}
        icon='x'
        iconStyle='none'
        margin={false}
        onClick={() => (dirty ? openModal(discardSlug) : onClose())}
        size='large'
        tooltip={close}
        type='button'
      />
      <Button
        className='pss-asset-editor-apply'
        disabled={!dirty || !canApply}
        onClick={onApply}
        type='button'
      >
        {t('general:applyChanges')}
      </Button>
      <ConfirmationModal
        body={sanityStorageTranslate(t as SanityStorageTranslateFn, K.editorDiscardBody)}
        cancelLabel={sanityStorageTranslate(t as SanityStorageTranslateFn, K.editorKeepEditing)}
        confirmLabel={sanityStorageTranslate(t as SanityStorageTranslateFn, K.editorDiscardChanges)}
        heading={sanityStorageTranslate(t as SanityStorageTranslateFn, K.editorDiscardHeading)}
        modalSlug={discardSlug}
        onConfirm={onClose}
      />
    </>
  )
}

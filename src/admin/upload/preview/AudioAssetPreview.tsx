'use client'

import { useState } from 'react'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { useMediaTranslation } from '../../useMediaTranslation'
import { AssetPreviewLoading, AssetPreviewMessage } from './AssetPreviewSpinner'

export function AudioAssetPreview({ src }: { src?: string }) {
  const mt = useMediaTranslation()
  const [failedSrc, setFailedSrc] = useState<string>()
  const [readySrc, setReadySrc] = useState<string>()
  return (
    <div className='pss-audio-preview-content'>
      {!src || failedSrc === src ? (
        <AssetPreviewMessage>{mt(K.uploadAudioSourceUnavailable)}</AssetPreviewMessage>
      ) : (
        <audio
          className='pss-audio-preview__player'
          controls
          onError={() => setFailedSrc(src)}
          onLoadedMetadata={() => setReadySrc(src)}
          preload='metadata'
          src={src}
        />
      )}
      {src && failedSrc !== src && readySrc !== src ? (
        <AssetPreviewLoading label={mt(K.uploadAudioLoading)} />
      ) : null}
    </div>
  )
}

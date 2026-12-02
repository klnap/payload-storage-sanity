import { Button, CopyIcon, toast, useTranslation } from '@payloadcms/ui'
import { formatFilesize } from 'payload/shared'
import { type ReactNode, useState } from 'react'
import type { SanityMediaDocument } from '@/assets/document'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MetaIcon, type MetaIconName } from '../../file-type/MetaIcon'
import { useMediaTranslation } from '../../useMediaTranslation'

function CopyAssetUrl({ url }: { url: string }) {
  const mt = useMediaTranslation()
  const { t } = useTranslation()
  const [copied, setCopied] = useState<string>()
  const copyLabel = mt(K.uploadCopyUrl)
  return (
    <Button
      aria-label={copyLabel}
      buttonStyle='icon-label'
      className='pss-file-metadata__copy-url'
      extraButtonProps={{ title: undefined }}
      icon={<CopyIcon />}
      iconStyle='none'
      margin={false}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url)
          setCopied(url)
        } catch {
          toast.error(mt(K.uploadCopyUrlFailed))
        }
      }}
      tooltip={copied === url ? t('general:copied') : copyLabel}
    />
  )
}

function MetaItem({ icon, label, value }: { icon: MetaIconName; label: string; value: string }) {
  return (
    <span className='pss-file-metadata__item' title={label}>
      <MetaIcon label={label} name={icon} />
      {value}
    </span>
  )
}

export function AssetMetadata({
  data,
  selectedFile,
  onReplace,
  replaceFileLabel,
  video,
  urlActions,
}: {
  data?: SanityMediaDocument | null
  selectedFile?: File
  onReplace?: () => void
  replaceFileLabel?: string
  urlActions?: ReactNode
  video?: { width?: number; height?: number; duration?: number }
}) {
  const mt = useMediaTranslation()
  const filename =
    selectedFile?.name ?? (typeof data?.filename === 'string' ? data.filename : undefined)
  const url = typeof data?.url === 'string' ? data.url : undefined
  const size = selectedFile
    ? formatFilesize(selectedFile.size)
    : typeof data?.filesize === 'number'
      ? formatFilesize(data.filesize)
      : undefined
  const width = video?.width ?? data?.width
  const height = video?.height ?? data?.height
  const dimensions =
    typeof width === 'number' && typeof height === 'number' && width > 0 && height > 0
      ? `${width} × ${height}`
      : undefined
  const divisor =
    typeof width === 'number' &&
    typeof height === 'number' &&
    width > 0 &&
    height > 0 &&
    Number.isInteger(width) &&
    Number.isInteger(height)
      ? gcd(width, height)
      : undefined
  const ratio = divisor && width && height ? `${width / divisor}:${height / divisor}` : undefined
  const seconds = video?.duration
  const duration =
    typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0
      ? `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
      : undefined
  const type =
    selectedFile?.type || (typeof data?.mimeType === 'string' ? data.mimeType : undefined)
  const details: { icon: MetaIconName; label: string; value: string }[] = [
    ...(size ? [{ icon: 'size' as const, label: mt(K.uploadMetadataSize), value: size }] : []),
    ...(dimensions
      ? [{ icon: 'dimensions' as const, label: mt(K.uploadMetadataDimensions), value: dimensions }]
      : []),
    ...(ratio ? [{ icon: 'ratio' as const, label: mt(K.uploadMetadataRatio), value: ratio }] : []),
    ...(duration
      ? [{ icon: 'duration' as const, label: mt(K.uploadMetadataDuration), value: duration }]
      : []),
    ...(type ? [{ icon: 'type' as const, label: mt(K.usageType), value: type }] : []),
  ]

  return (
    <div className='pss-asset-metadata'>
      {url ? (
        <div className='pss-file-metadata__url-row'>
          <a className='pss-file-metadata__url' href={url} rel='noreferrer' target='_blank'>
            {url}
          </a>
          <CopyAssetUrl url={url} />
          {urlActions}
        </div>
      ) : filename ? (
        <span className='pss-file-metadata__filename'>{filename}</span>
      ) : (
        <div
          aria-label={mt(K.uploadMetadataLoading)}
          className='pss-file-metadata__skeleton pss-file-metadata__skeleton--wide'
          role='status'
        />
      )}
      {!url && urlActions}
      {details.length > 0 ? (
        <div className='pss-file-metadata__items'>
          {details.map((detail) => (
            <MetaItem key={detail.label} {...detail} />
          ))}
        </div>
      ) : (
        <div
          aria-hidden='true'
          className='pss-file-metadata__skeleton pss-file-metadata__skeleton--short'
        />
      )}
      {onReplace && replaceFileLabel ? (
        <Button
          aria-label={replaceFileLabel}
          buttonStyle='icon-label'
          extraButtonProps={{ title: undefined }}
          icon='x'
          iconStyle='none'
          margin={false}
          onClick={onReplace}
          size='medium'
          tooltip={replaceFileLabel}
        />
      ) : null}
    </div>
  )
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b)
}

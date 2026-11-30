import { Button, CopyIcon, ExternalLinkIcon, toast, useTranslation } from '@payloadcms/ui'
import { formatFilesize } from 'payload/shared'
import { useState } from 'react'
import type { SanityMediaDocument } from '@/assets/document'
import {
  SANITY_STORAGE_I18N_KEYS as K,
  type SanityStorageTranslateFn,
  sanityStorageTranslate,
} from '@/core/i18n'
import { MetaIcon, type MetaIconName } from '../../file-type/MetaIcon'
import { safeAssetHref } from './safe-asset-href'

function AssetUrlActions({ url, filename }: { url: string; filename?: string }) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState<string>()
  const href = safeAssetHref(url)
  const download = href ? new URL(href) : undefined
  if (download) download.searchParams.set('dl', filename ?? '')
  const copyLabel = sanityStorageTranslate(t as SanityStorageTranslateFn, K.uploadCopyUrl)
  const openLabel = sanityStorageTranslate(t as SanityStorageTranslateFn, K.uploadOpenAsset)
  const downloadLabel = sanityStorageTranslate(t as SanityStorageTranslateFn, K.uploadDownloadAsset)
  return (
    <div className='pss-file-metadata__url-actions'>
      <Button
        aria-label={copyLabel}
        buttonStyle='icon-label'
        extraButtonProps={{ title: undefined }}
        icon={<CopyIcon />}
        iconStyle='none'
        margin={false}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url)
            setCopied(url)
          } catch {
            toast.error(
              sanityStorageTranslate(t as SanityStorageTranslateFn, K.uploadCopyUrlFailed)
            )
          }
        }}
        size='xsmall'
        tooltip={copied === url ? t('general:copied') : copyLabel}
      />
      {href && download && (
        <>
          <Button
            aria-label={openLabel}
            buttonStyle='icon-label'
            el='anchor'
            extraButtonProps={{ title: undefined }}
            icon={<ExternalLinkIcon />}
            iconStyle='none'
            margin={false}
            newTab
            size='xsmall'
            tooltip={openLabel}
            url={href}
          />
          <Button
            aria-label={downloadLabel}
            buttonStyle='icon-label'
            el='anchor'
            extraButtonProps={{ download: filename ?? '', title: undefined }}
            icon={
              <svg aria-hidden='true' fill='none' viewBox='0 0 24 24'>
                <path
                  d='M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4'
                  stroke='currentColor'
                  strokeWidth='1.5'
                />
              </svg>
            }
            iconStyle='none'
            margin={false}
            size='xsmall'
            tooltip={downloadLabel}
            url={download.href}
          />
        </>
      )}
    </div>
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
}: {
  data?: SanityMediaDocument | null
  selectedFile?: File
  onReplace?: () => void
  replaceFileLabel?: string
  video?: { width?: number; height?: number; duration?: number }
}) {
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
    ...(size ? [{ icon: 'size' as const, label: 'Size', value: size }] : []),
    ...(dimensions
      ? [{ icon: 'dimensions' as const, label: 'Dimensions', value: dimensions }]
      : []),
    ...(ratio ? [{ icon: 'ratio' as const, label: 'Aspect ratio', value: ratio }] : []),
    ...(duration ? [{ icon: 'duration' as const, label: 'Duration', value: duration }] : []),
    ...(type ? [{ icon: 'type' as const, label: 'Type', value: type }] : []),
  ]

  return (
    <div className='pss-asset-metadata'>
      {url ? (
        <div className='pss-file-metadata__url-row'>
          <a
            className='pss-file-metadata__url'
            href={safeAssetHref(url)}
            rel='noopener noreferrer'
            target='_blank'
          >
            {url}
          </a>
          <AssetUrlActions filename={filename} url={url} />
        </div>
      ) : filename ? (
        <span className='pss-file-metadata__filename'>{filename}</span>
      ) : (
        <div
          aria-label='Loading media details'
          className='pss-file-metadata__skeleton pss-file-metadata__skeleton--wide'
          role='status'
        />
      )}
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

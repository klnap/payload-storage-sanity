import { Button, CopyToClipboard } from '@payloadcms/ui'
import { formatFilesize } from 'payload/shared'
import type { SanityMediaDocument } from '@/assets/document'
import { MetaIcon, type MetaIconName } from '../../file-type/MetaIcon'
import { presentMedia } from '../../gallery/asset'
import { safeAssetHref } from './safe-asset-href'

/** Rendered inside Payload's native file card: original name, link, then metadata icons. */
export function NativeFileMetadata({ data }: { data?: SanityMediaDocument | null }) {
  const media = presentMedia((data ?? {}) as Record<string, unknown>)
  const url = typeof data?.url === 'string' ? data.url : undefined
  const name =
    media.originalName || (typeof data?.filename === 'string' ? data.filename : undefined)
  const type = typeof data?.mimeType === 'string' ? data.mimeType : undefined

  return (
    <div className='pss-native-file__metadata' data-pss-file-meta=''>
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
          <CopyToClipboard defaultMessage='Copy URL' value={url} />
        </div>
      ) : null}
      {name ? <OriginalFilenameMetadata value={name} /> : null}
      <div className='pss-file-metadata__items'>
        {typeof data?.filesize === 'number' ? (
          <MetaItem icon='size' label='Size' value={formatFilesize(data.filesize)} />
        ) : null}
        {type ? <MetaItem icon='type' label='Type' value={type} /> : null}
      </div>
    </div>
  )
}

function MetaItem({
  icon,
  label,
  strong,
  value,
}: {
  icon: MetaIconName
  label: string
  strong?: boolean
  value: string
}) {
  return (
    <span
      className={`pss-file-metadata__item${strong ? ' pss-file-metadata__item--strong' : ''}`}
      title={label}
    >
      <MetaIcon label={label} name={icon} />
      {value}
    </span>
  )
}

function OriginalFilenameMetadata({ value }: { value: string }) {
  return (
    <div className='pss-file-metadata__original-name'>
      <span className='pss-file-metadata__label'>Original filename</span>
      <span className='pss-file-metadata__value'>{value}</span>
    </div>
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
  const originalFilename =
    selectedFile?.name ??
    (presentMedia((data ?? {}) as Record<string, unknown>).originalName || filename)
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
          <CopyToClipboard defaultMessage='Copy URL' value={url} />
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
      {originalFilename && (url || selectedFile) ? (
        <OriginalFilenameMetadata value={originalFilename} />
      ) : null}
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
          icon='x'
          iconStyle='none'
          margin={false}
          onClick={onReplace}
          size='medium'
        />
      ) : null}
    </div>
  )
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b)
}

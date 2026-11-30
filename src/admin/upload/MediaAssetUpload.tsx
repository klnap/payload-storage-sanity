'use client'

import {
  Button,
  CopyToClipboard,
  Drawer,
  EditUpload,
  TextInput,
  Upload,
  useConfig,
  useDocumentInfo,
  useDrawerSlug,
  useField,
  useForm,
  useFormModified,
  useLocale,
  useModal,
  useTranslation,
  useUploadEdits,
  useUploadHandlers,
} from '@payloadcms/ui'
import type { ClientCollectionConfig, SanitizedCollectionConfig, UploadEdits } from 'payload'
import { formatFilesize } from 'payload/shared'
import {
  type ChangeEvent,
  type ComponentType,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import {
  SANITY_STORAGE_I18N_KEYS,
  type SanityStorageTranslateFn,
  sanityStorageTranslate,
} from '@/core/i18n'
import { applyImageParams } from '@/features/media/cdn'
import type { SanityMediaDocument } from '@/features/media/document'
import { resolveLocalizedAlt } from '@/features/media/populate/metadata'
import { getSanityAssetId, getSanityAssetMetadata } from '@/sanity/assets'
import { isPersistedHttpUrl, isSanityCompatibleHost } from '@/sanity/cdn'
import { FileTypeIcon } from '../file-type/FileTypeIcon'
import { MetaIcon, type MetaIconName } from '../file-type/MetaIcon'
import { presentMedia } from '../gallery/media'
import { resolveUploadMediaType } from './mediaType'
import {
  createPhysicallyCroppedImage,
  hasPhysicalImageCrop,
  isImageCrop,
  MAX_CROP_SOURCE_BYTES,
  remapFocalPointToCrop,
} from './physicalImageCrop'
import { type LocalPosterPreview, resolvePosterPreviewUrl } from './posterPreview'
import { canBindPosterSource, isPosterSourceCurrent, type PendingPoster } from './posterSource'
import { safeAssetHref } from './safe-asset-href'
import { type ConfirmedPosterFrame, VideoPosterSelector } from './VideoPosterSelector'
import { cropVideoFile, type VideoCropRect } from './videoCrop'
import { resolveSanityVideoUrl } from './videoUrl'

type UploadConfig = Exclude<SanitizedCollectionConfig['upload'], undefined | boolean>

function asUploadConfig(value: unknown): UploadConfig | null {
  if (value == null || value === true || value === false || typeof value !== 'object') {
    return null
  }
  return value as UploadConfig
}

export function canEditAssetPreview(
  isSVG: boolean,
  uploadConfig: Pick<UploadConfig, 'crop' | 'focalPoint'>
): boolean {
  return !isSVG && Boolean(uploadConfig.crop || uploadConfig.focalPoint)
}

export function shouldRenderAssetPreview(
  id: unknown,
  src: string | undefined,
  replacing = false
): boolean {
  return id != null && Boolean(src) && !replacing
}

export function shouldShowBlurPlaceholder(loading: boolean, failed: boolean): boolean {
  return loading && !failed
}

export function shouldHideNativeUpload(mimeType: string | undefined): boolean {
  return mimeType?.startsWith('image/') ?? false
}

export function canReplaceAssetFile(
  canUpdate: boolean | undefined,
  hideRemoveFile: boolean | undefined
): boolean {
  return Boolean(canUpdate) && !hideRemoveFile
}

export function extractDuplicateMediaId(message: string | undefined): string | undefined {
  return message?.match(/^This file is already in your media library \(ID ([^)]+)\)\./)?.[1]
}

async function readBoundedImageResponse(response: Response, signal?: AbortSignal): Promise<Blob> {
  if (signal?.aborted) throw new DOMException('Image processing cancelled.', 'AbortError')
  const declaredSize = Number(response.headers.get('content-length'))
  if (Number.isFinite(declaredSize) && declaredSize > MAX_CROP_SOURCE_BYTES) {
    throw new Error('This image is too large for browser cropping. The original file is unchanged.')
  }
  if (!response.body) throw new Error('The image response did not contain readable bytes.')
  const reader = response.body.getReader()
  const chunks: ArrayBuffer[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (signal?.aborted) throw new DOMException('Image processing cancelled.', 'AbortError')
      size += value.byteLength
      if (size > MAX_CROP_SOURCE_BYTES) {
        await reader.cancel('Image exceeds the browser crop limit.')
        throw new Error(
          'This image is too large for browser cropping. The original file is unchanged.'
        )
      }
      const copy = new Uint8Array(value.byteLength)
      copy.set(value)
      chunks.push(copy.buffer)
    }
  } finally {
    reader.releaseLock()
  }
  return new Blob(chunks, { type: response.headers.get('content-type')?.split(';', 1)[0] })
}

const previewMimes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/svg+xml',
])

function resolveCropRect(
  crop: UploadEdits['crop'] | undefined,
  sourceWidth: number,
  sourceHeight: number
) {
  if (!crop || sourceWidth <= 0 || sourceHeight <= 0) return undefined
  const scaleX = crop.unit === 'px' ? 1 : sourceWidth / 100
  const scaleY = crop.unit === 'px' ? 1 : sourceHeight / 100
  const left = Math.max(0, Math.min(sourceWidth - 1, Math.round(crop.x * scaleX)))
  const top = Math.max(0, Math.min(sourceHeight - 1, Math.round(crop.y * scaleY)))
  const width = Math.max(1, Math.min(sourceWidth - left, Math.round(crop.width * scaleX)))
  const height = Math.max(1, Math.min(sourceHeight - top, Math.round(crop.height * scaleY)))
  return { left, top, width, height }
}

function AssetPreview({
  alt,
  height,
  lqip,
  canEdit,
  canReplace,
  isReplacing,
  onEdit,
  onReplace,
  replaceFileLabel,
  src,
  width,
}: {
  alt: string
  height?: number
  lqip?: string
  canEdit: boolean
  canReplace: boolean
  isReplacing: boolean
  onEdit: () => void
  onReplace: () => void
  replaceFileLabel: string
  src?: string
  width?: number
}) {
  const [failed, setFailed] = useState(false)
  const [displayedSrc, setDisplayedSrc] = useState(src)
  const [loadedSrc, setLoadedSrc] = useState<string>()
  const imageRef = useRef<HTMLImageElement>(null)

  useEffect(() => {
    const image = imageRef.current
    if (displayedSrc && image?.complete && image.naturalWidth > 0 && image.naturalHeight > 0) {
      setLoadedSrc(displayedSrc)
    }
  }, [displayedSrc])

  useEffect(() => {
    if (!src || src === displayedSrc) return

    const nextImage = new Image()
    setFailed(false)
    nextImage.onload = () => {
      setDisplayedSrc(src)
      setLoadedSrc(src)
      setFailed(false)
    }
    nextImage.onerror = () => setFailed(true)
    nextImage.src = src

    return () => {
      nextImage.onload = null
      nextImage.onerror = null
    }
  }, [displayedSrc, src])
  const loading = Boolean(src && loadedSrc !== src && !failed)
  const showBlur = !loadedSrc && lqip && shouldShowBlurPlaceholder(loading, failed)

  return (
    <div className='group relative isolate my-4 flex h-[min(360px,45svh)] w-full min-w-0 flex-col overflow-hidden bg-[var(--theme-elevation-50)] md:h-[min(600px,60svh)]'>
      {/* Controls sit in their own row, so the image area below never reaches them. */}
      <div className='flex h-12 shrink-0 items-center justify-between px-2'>
        {displayedSrc && canReplace ? (
          <Button
            aria-label={isReplacing ? 'Revert replacement' : replaceFileLabel}
            buttonStyle='icon-label'
            icon={isReplacing ? 'x' : 'swap'}
            iconStyle='none'
            margin={false}
            onClick={onReplace}
            size='large'
          />
        ) : (
          <span />
        )}
        {displayedSrc && canEdit ? (
          <Button
            aria-label='Edit image'
            buttonStyle='icon-label'
            icon='edit'
            iconStyle='none'
            margin={false}
            onClick={onEdit}
            size='large'
          />
        ) : null}
      </div>
      <div className='relative flex min-h-0 flex-1 items-center justify-center p-4'>
        {displayedSrc && !failed ? (
          <div className='relative flex h-full max-h-full max-w-full items-center justify-center'>
            {showBlur ? (
              <img
                alt=''
                aria-hidden='true'
                className='absolute inset-0 size-full object-cover blur-xl'
                src={lqip}
              />
            ) : null}
            {/* Height and width auto keep the intrinsic ratio inside the padded area; no aspect box can overflow it. */}
            <img
              alt={alt}
              className={`relative z-10 block h-auto max-h-full w-auto max-w-full object-contain ${!loading && loadedSrc === displayedSrc ? 'opacity-100' : 'opacity-0'}`}
              decoding='async'
              height={height}
              loading='eager'
              onError={() => {
                if (displayedSrc === src) setFailed(true)
              }}
              onLoad={() => {
                setLoadedSrc(displayedSrc)
                setFailed(false)
              }}
              ref={imageRef}
              src={displayedSrc}
              width={width}
            />
          </div>
        ) : failed ? (
          <p className='m-0 px-3 py-4 text-sm text-[var(--theme-elevation-700)]'>
            Image preview unavailable.
          </p>
        ) : null}
        {loading && !showBlur ? (
          <span
            aria-label='Loading image'
            className='absolute size-8 animate-spin rounded-full border-2 border-(--theme-elevation-500) border-t-transparent motion-reduce:animate-none'
            role='status'
          />
        ) : null}
      </div>
    </div>
  )
}

/** Rendered inside Payload's native file card: original name, link, then metadata icons. */
function NativeFileMeta({ data }: { data?: SanityMediaDocument | null }) {
  const media = presentMedia((data ?? {}) as Record<string, unknown>)
  const url = typeof data?.url === 'string' ? data.url : undefined
  const name =
    media.originalName || (typeof data?.filename === 'string' ? data.filename : undefined)
  const type = typeof data?.mimeType === 'string' ? data.mimeType : undefined

  return (
    <div className='flex min-w-0 flex-col' style={{ gap: 12 }} data-pss-file-meta=''>
      {url ? (
        <div className='flex min-w-0 items-start gap-2 text-base'>
          <a
            className='min-w-0 break-all text-base font-medium text-(--theme-elevation-700) no-underline'
            href={safeAssetHref(url)}
            rel='noopener noreferrer'
            target='_blank'
          >
            {url}
          </a>
          <CopyToClipboard defaultMessage='Copy URL' value={url} />
        </div>
      ) : null}
      {name ? (
        <span className='break-all text-base text-(--theme-elevation-700)'>{name}</span>
      ) : null}
      <div
        className='text-sm text-(--theme-elevation-700)'
        style={{ display: 'flex', flexWrap: 'wrap', columnGap: 32, rowGap: 8, marginTop: 12 }}
      >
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
      className={`inline-flex items-center ${strong ? 'break-all text-base font-medium text-(--theme-elevation-900)' : ''}`}
      style={{ gap: 8 }}
      title={label}
    >
      <MetaIcon label={label} name={icon} />
      {value}
    </span>
  )
}

function AssetMetadata({
  data,
  selectedFile,
  onReplace,
  replaceFileLabel,
}: {
  data?: SanityMediaDocument | null
  selectedFile?: File
  onReplace?: () => void
  replaceFileLabel?: string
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
  const dimensions =
    typeof data?.width === 'number' && typeof data?.height === 'number'
      ? `${data.width} × ${data.height}`
      : undefined
  const ratio =
    typeof data?.width === 'number' &&
    typeof data?.height === 'number' &&
    Number.isInteger(data.width) &&
    Number.isInteger(data.height) &&
    data.width > 0 &&
    data.height > 0
      ? `${data.width / gcd(data.width, data.height)}:${data.height / gcd(data.width, data.height)}`
      : undefined
  const type =
    selectedFile?.type || (typeof data?.mimeType === 'string' ? data.mimeType : undefined)
  const details: { icon: MetaIconName; label: string; value: string }[] = [
    ...(size ? [{ icon: 'size' as const, label: 'Size', value: size }] : []),
    ...(dimensions
      ? [{ icon: 'dimensions' as const, label: 'Dimensions', value: dimensions }]
      : []),
    ...(ratio ? [{ icon: 'ratio' as const, label: 'Aspect ratio', value: ratio }] : []),
    ...(type ? [{ icon: 'type' as const, label: 'Type', value: type }] : []),
  ]

  return (
    <div
      className='-mx-[var(--gutter-h)] w-[calc(100%+var(--gutter-h)+var(--gutter-h))] px-[var(--gutter-h)] py-4'
      style={{ display: 'flex', flexDirection: 'column', gap: 24 }}
    >
      {url ? (
        <div className='flex min-w-0 items-start gap-3'>
          <a
            className='min-w-0 break-all text-base font-medium text-(--theme-elevation-700) no-underline'
            href={safeAssetHref(url)}
            rel='noopener noreferrer'
            target='_blank'
          >
            {url}
          </a>
          <CopyToClipboard defaultMessage='Copy URL' value={url} />
        </div>
      ) : filename ? (
        <span className='font-medium text-(--theme-elevation-900)'>{filename}</span>
      ) : (
        <div
          aria-label='Loading image details'
          className='h-4 w-64 animate-pulse rounded-sm bg-(--theme-elevation-150)'
          role='status'
        />
      )}
      {originalFilename && (url || selectedFile) ? (
        <div className='break-all text-base text-(--theme-elevation-700)'>{originalFilename}</div>
      ) : null}
      {details.length > 0 ? (
        <div
          className='flex flex-wrap text-base text-(--theme-elevation-700)'
          style={{ columnGap: 32, rowGap: 8 }}
        >
          {details.map((detail) => (
            <MetaItem key={detail.label} {...detail} />
          ))}
        </div>
      ) : (
        <div
          aria-hidden='true'
          className='mt-2 h-3 w-40 animate-pulse rounded-sm bg-(--theme-elevation-100)'
        />
      )}
      {onReplace && replaceFileLabel ? (
        <Button
          aria-label={replaceFileLabel}
          buttonStyle='icon-label'
          icon='swap'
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

function useLocalImagePreview(file: File | undefined): string | undefined {
  const [preview, setPreview] = useState<{ file: File; src: string }>()

  useEffect(() => {
    if (!file?.type.startsWith('image/')) return

    const src = URL.createObjectURL(file)
    setPreview({ file, src })
    return () => URL.revokeObjectURL(src)
  }, [file])

  return preview && preview.file === file ? preview.src : undefined
}

function useLocalVideoPreview(file: File | undefined): string | undefined {
  const [preview, setPreview] = useState<{ file: File; src: string }>()
  useEffect(() => {
    if (!file?.type.startsWith('video/')) return
    const src = URL.createObjectURL(file)
    setPreview({ file, src })
    return () => URL.revokeObjectURL(src)
  }, [file])
  return file && preview?.file === file ? preview.src : undefined
}

function AssetTitleInput({ label }: { label: string }) {
  const { disabled, setValue, showError, value } = useField<string>({ path: 'title' })

  return (
    <TextInput
      label={label}
      onChange={(event: ChangeEvent<HTMLInputElement>) => setValue(event.target.value)}
      path='title'
      readOnly={disabled}
      showError={showError}
      value={value ?? ''}
    />
  )
}

/** Keep Payload's native upload UI and add a large preview to the media detail view. */
export function MediaAssetUpload({
  cdnBaseUrl,
  titleInput = false,
  VideoPlayer,
}: {
  cdnBaseUrl?: string
  titleInput?: boolean
  VideoPlayer?: ComponentType<{ src: string; poster?: string; className?: string }>
} = {}) {
  const { collectionSlug, data, docPermissions, id, initialState, docConfig } = useDocumentInfo()
  const {
    config: {
      custom,
      routes: { api: apiRoute },
      serverURL,
    },
    getEntityConfig,
  } = useConfig()
  const { setUploadHandler } = useUploadHandlers()
  const { code } = useLocale()
  const { t } = useTranslation()
  const { uploadEdits, resetUploadEdits, updateUploadEdits } = useUploadEdits()
  const { getData, setModified } = useForm()
  const { openModal, closeModal } = useModal()
  const imageEditDrawerSlug = useDrawerSlug('sanity-image-edit')
  const videoPosterDrawerSlug = useDrawerSlug('sanity-video-poster')
  const focalX = useField<number>({ path: 'focalX' })
  const focalY = useField<number>({ path: 'focalY' })
  const formModified = useFormModified()
  const [replacingFile, setReplacingFile] = useState(false)
  const [imageProcessing, setImageProcessing] = useState(false)
  const [imageProcessingError, setImageProcessingError] = useState('')
  const imageProcessingAbort = useRef<AbortController | undefined>(undefined)
  const imageSourceRef = useRef<File | string | undefined>(undefined)
  const [videoProcessing, setVideoProcessing] = useState(false)
  const [videoProcessingProgress, setVideoProcessingProgress] = useState(0)
  const videoProcessingAbort = useRef<AbortController | undefined>(undefined)
  const activeVideoSourceRef = useRef<string | undefined>(undefined)
  const [uploadKey, setUploadKey] = useState(0)
  const {
    errorMessage,
    setValue: setFileValue,
    showError,
    value: fileValue,
  } = useField<File | null>({ path: 'file' })
  const uploadRoot = useRef<HTMLDivElement>(null)
  const nativeRemoveClick = useRef(false)
  const [metaHost, setMetaHost] = useState<Element | null>(null)
  const [thumbHost, setThumbHost] = useState<Element | null>(null)
  const clientUploadConfig = custom?.sanityStorageUpload as
    | {
        endpoint: string
        protocolVersion: number
        ticketPath: string
      }
    | undefined
  useEffect(() => {
    if (!clientUploadConfig || !collectionSlug || !serverURL) return
    setUploadHandler({
      collectionSlug,
      handler: async ({ file }) => {
        const mimeType = file.type || 'application/octet-stream'
        const ticketResponse = await fetch(
          `${serverURL.replace(/\/+$/, '')}${apiRoute}${clientUploadConfig.ticketPath}`,
          {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            redirect: 'error',
            body: JSON.stringify({
              collection: collectionSlug,
              ...(id == null ? {} : { documentId: id }),
              filename: file.name,
              mimeType,
              operation: id == null ? 'create' : 'update',
              size: file.size,
            }),
          }
        )
        if (!ticketResponse.ok) {
          throw new Error(`Upload ticket request failed (${ticketResponse.status}).`)
        }
        const ticketResult = (await ticketResponse.json()) as {
          endpoint?: unknown
          protocolVersion?: unknown
          ticket?: unknown
        }
        if (
          ticketResult.endpoint !== clientUploadConfig.endpoint ||
          ticketResult.protocolVersion !== clientUploadConfig.protocolVersion ||
          typeof ticketResult.ticket !== 'string'
        ) {
          throw new Error('Upload ticket response does not match the configured transport.')
        }
        const uploadResponse = await fetch(clientUploadConfig.endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${ticketResult.ticket}`,
            'Content-Type': mimeType,
          },
          body: file,
          redirect: 'error',
        })
        if (!uploadResponse.ok) {
          throw new Error(`External upload failed (${uploadResponse.status}).`)
        }
        const uploadResult = (await uploadResponse.json()) as { receipt?: unknown }
        if (typeof uploadResult.receipt !== 'string') {
          throw new Error('External upload response has no signed receipt.')
        }
        return {
          sanityUpload: {
            protocolVersion: clientUploadConfig.protocolVersion,
            receipt: uploadResult.receipt,
            ticket: ticketResult.ticket,
          },
        }
      },
    })
  }, [apiRoute, clientUploadConfig, collectionSlug, id, serverURL, setUploadHandler])
  useEffect(() => {
    const root = uploadRoot.current
    if (!root) return
    // Payload owns the native card's DOM; we only append our metadata into its meta slot.
    const find = () => {
      setMetaHost(root.querySelector('.file-details .file-meta'))
      setThumbHost(root.querySelector('.file-details__thumbnail'))
    }
    find()
    const observer = new MutationObserver(find)
    observer.observe(root, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [])
  const duplicateId = showError ? extractDuplicateMediaId(errorMessage) : undefined
  const selectedFile =
    typeof File !== 'undefined' && fileValue instanceof File ? fileValue : undefined
  const imageProcessingSource =
    selectedFile ?? (typeof data?.url === 'string' ? data.url : undefined)
  const imageProcessingSourceRef = useRef(imageProcessingSource)
  const localPreviewSrc = useLocalImagePreview(selectedFile)
  const localVideoPreviewSrc = useLocalVideoPreview(selectedFile)
  const [pendingPoster, setPendingPoster] = useState<PendingPoster>()
  const [localPosterPreview, setLocalPosterPreview] = useState<LocalPosterPreview>()
  const [posterSaving, setPosterSaving] = useState(false)
  const [posterError, setPosterError] = useState('')
  const savedEdits = useRef(JSON.stringify(uploadEdits ?? {}))
  const editsBeforeReplace = useRef(uploadEdits)
  const pristineBeforeReplace = useRef(false)
  const dataBeforeReplace = useRef('')
  const savedUpdatedAt = useRef(data?.updatedAt)
  const openNativeEditor = useCallback(() => {
    openModal(imageEditDrawerSlug)
  }, [imageEditDrawerSlug, openModal])
  const openFileReplacement = useCallback(() => {
    if (replacingFile && id != null) {
      const { file: _file, ...otherData } = getData()
      setFileValue(undefined, true)
      resetUploadEdits()
      updateUploadEdits(editsBeforeReplace.current)
      setReplacingFile(false)
      setUploadKey((key) => key + 1)
      if (
        pristineBeforeReplace.current &&
        JSON.stringify(otherData) === dataBeforeReplace.current
      ) {
        setModified(false)
      }
      return
    }
    const { file: _file, ...otherData } = getData()
    pristineBeforeReplace.current = !formModified
    dataBeforeReplace.current = JSON.stringify(otherData)
    editsBeforeReplace.current = uploadEdits
    setReplacingFile(true)
    const selector = selectedFile ? '.file-field__remove' : '.file-details__remove'
    uploadRoot.current?.querySelector<HTMLButtonElement>(selector)?.click()
    if (!formModified && id != null) setModified(false)
  }, [
    formModified,
    getData,
    id,
    replacingFile,
    resetUploadEdits,
    selectedFile,
    setFileValue,
    setModified,
    updateUploadEdits,
    uploadEdits,
  ])

  useEffect(() => {
    if (!formModified) {
      savedEdits.current = JSON.stringify(uploadEdits ?? {})
    }
  }, [formModified, uploadEdits])

  useEffect(() => {
    if (savedUpdatedAt.current !== data?.updatedAt) {
      savedUpdatedAt.current = data?.updatedAt
      setReplacingFile(false)
    }
  }, [data?.updatedAt])

  const entityConfig =
    typeof collectionSlug === 'string' ? getEntityConfig({ collectionSlug }) : null
  const uploadConfig =
    asUploadConfig(
      docConfig && 'upload' in docConfig ? (docConfig as ClientCollectionConfig).upload : undefined
    ) ??
    asUploadConfig(entityConfig && 'upload' in entityConfig ? entityConfig.upload : undefined) ??
    ({} as UploadConfig)

  const pendingSourceAssetId = getSanityAssetId(data as SanityMediaDocument)
  const currentVideoAssetId = pendingSourceAssetId
  useEffect(() => {
    if (
      pendingPoster &&
      !pendingPoster.boundAssetId &&
      canBindPosterSource(pendingPoster, {
        assetId: pendingSourceAssetId,
        updatedAt: data?.updatedAt,
        filename: data?.filename,
        filesize: data?.filesize,
        selectedFile,
      })
    ) {
      setPendingPoster((current) =>
        current && !current.boundAssetId
          ? { ...current, boundAssetId: pendingSourceAssetId ?? undefined }
          : current
      )
    }
  }, [
    pendingPoster,
    pendingSourceAssetId,
    data?.updatedAt,
    data?.filename,
    data?.filesize,
    selectedFile,
  ])
  useEffect(() => {
    if (localPosterPreview && localPosterPreview.assetId !== currentVideoAssetId) {
      setLocalPosterPreview(undefined)
    }
  }, [currentVideoAssetId, localPosterPreview])
  useEffect(
    () => () => {
      if (localPosterPreview) URL.revokeObjectURL(localPosterPreview.url)
    },
    [localPosterPreview]
  )
  useEffect(() => () => videoProcessingAbort.current?.abort(), [])
  useEffect(() => () => imageProcessingAbort.current?.abort(), [])
  useEffect(() => {
    if (imageProcessingSourceRef.current !== imageProcessingSource) {
      imageProcessingSourceRef.current = imageProcessingSource
      imageProcessingAbort.current?.abort()
    }
  }, [imageProcessingSource])

  if (!collectionSlug) return null

  const mime = typeof data?.mimeType === 'string' ? data.mimeType.toLowerCase() : ''
  const videoUrl = resolveSanityVideoUrl(data?.url, cdnBaseUrl)
  const activeVideoSource = localVideoPreviewSrc ?? videoUrl
  activeVideoSourceRef.current = activeVideoSource
  const uploadMediaType = resolveUploadMediaType(selectedFile, data?.mediaMetadata?.mediaType)
  const isVideo = uploadMediaType === 'video'
  const isAudio = uploadMediaType === 'audio'
  const url: unknown = data?.url
  const safeUrl =
    isPersistedHttpUrl(url) ||
    (typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') && !url.includes('\\'))
  const original = safeUrl && previewMimes.has(mime) ? url : undefined
  const isSVG =
    mime === 'image/svg+xml' || /\.svg(?:$|[?#\s])/i.test(`${data?.filename ?? ''} ${url ?? ''}`)
  const lqip =
    getSanityAssetMetadata(data as SanityMediaDocument)?.lqip?.trim() ||
    (typeof data?.lqip === 'string' ? data.lqip : undefined) ||
    (typeof data?.thumbnailURL === 'string' ? data.thumbnailURL : undefined)
  const hasPendingEdits = formModified && JSON.stringify(uploadEdits ?? {}) !== savedEdits.current
  const cropRect =
    hasPendingEdits && typeof data?.width === 'number' && typeof data?.height === 'number'
      ? resolveCropRect(uploadEdits?.crop, data.width, data.height)
      : undefined
  const previewSrc =
    original && mime !== 'image/svg+xml' && isSanityCompatibleHost(original, { cdnBaseUrl })
      ? applyImageParams(original, {
          width: 1920,
          height: 1200,
          fit: 'max',
          autoFormat: mime !== 'image/gif',
          ...(cropRect ? { rect: cropRect } : {}),
        })
      : original
  const imageEditorSource =
    localPreviewSrc ??
    (typeof original === 'string' && isSanityCompatibleHost(original, { cdnBaseUrl })
      ? original
      : undefined)
  imageSourceRef.current = selectedFile ?? imageEditorSource
  const saveImageEdits = async (edits: UploadEdits) => {
    // Do not allow a second Apply (including a focal-only/reset edit) to mutate
    // form state while a previous physical crop is still being prepared.
    if (imageProcessingAbort.current) return
    setImageProcessingError('')
    const cropValue = edits.crop
    if (cropValue != null && !isImageCrop(cropValue)) {
      setImageProcessingError('The selected crop is invalid. The original file is unchanged.')
      return
    }
    const crop = isImageCrop(cropValue) ? cropValue : undefined
    const focal = {
      x: typeof edits.focalPoint?.x === 'number' ? edits.focalPoint.x : 50,
      y: typeof edits.focalPoint?.y === 'number' ? edits.focalPoint.y : 50,
    }

    if (!hasPhysicalImageCrop(crop)) {
      focalX.setValue(focal.x)
      focalY.setValue(focal.y)
      setModified(true)
      closeModal(imageEditDrawerSlug)
      return
    }

    setImageProcessing(true)
    const controller = new AbortController()
    imageProcessingAbort.current = controller
    const sourceIdentity = selectedFile ?? imageEditorSource
    try {
      let source: Blob | undefined = selectedFile
      const filename = selectedFile?.name ?? String(data?.filename ?? 'image')
      if (!source) {
        if (typeof original !== 'string' || !isSanityCompatibleHost(original, { cdnBaseUrl })) {
          throw new Error('The current Sanity image URL is not trusted for cropping.')
        }
        const response = await fetch(original, {
          credentials: 'omit',
          redirect: 'error',
          signal: controller.signal,
        })
        if (controller.signal.aborted) {
          throw new DOMException('Image processing cancelled.', 'AbortError')
        }
        if (!response.ok) throw new Error(`Could not load the original image (${response.status}).`)
        source = await readBoundedImageResponse(response, controller.signal)
      }
      const cropped = await createPhysicallyCroppedImage(source, filename, crop, controller.signal)
      if (controller.signal.aborted) {
        throw new DOMException('Image processing cancelled.', 'AbortError')
      }
      if (imageProcessingAbort.current !== controller) {
        throw new DOMException('Image processing cancelled.', 'AbortError')
      }
      if (!sourceIdentity || imageSourceRef.current !== sourceIdentity) {
        throw new Error('The image source changed during processing. Select the crop again.')
      }
      const nextFocal = remapFocalPointToCrop(
        focal,
        crop,
        cropped.sourceDimensions.width,
        cropped.sourceDimensions.height
      )
      setFileValue(cropped.file, true)
      focalX.setValue(nextFocal.x)
      focalY.setValue(nextFocal.y)
      resetUploadEdits()
      setModified(true)
      closeModal(imageEditDrawerSlug)
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') return
      setImageProcessingError(
        cause instanceof Error
          ? cause.message
          : 'Image processing failed. The original file is unchanged.'
      )
    } finally {
      if (imageProcessingAbort.current === controller) imageProcessingAbort.current = undefined
      setImageProcessing(false)
    }
  }
  const replaceFileLabel = sanityStorageTranslate(
    t as SanityStorageTranslateFn,
    SANITY_STORAGE_I18N_KEYS.uploadReplaceFile
  )
  const canReplace = canReplaceAssetFile(docPermissions?.update, uploadConfig.hideRemoveFile)
  const hasPreview = shouldRenderAssetPreview(id, previewSrc, replacingFile)
  const posterOwnerReady =
    id != null &&
    isPosterSourceCurrent(pendingPoster, {
      assetId: currentVideoAssetId,
      url: videoUrl,
      updatedAt: data?.updatedAt,
      filename: data?.filename,
      filesize: data?.filesize,
      selectedFile,
    })
  const pendingPosterMatchesSource = Boolean(
    pendingPoster &&
      ((pendingPoster.sourceFile === selectedFile &&
        pendingPoster.sourceFileName === selectedFile?.name &&
        pendingPoster.sourceFileSize === selectedFile?.size &&
        pendingPoster.sourceFileLastModified === selectedFile?.lastModified) ||
        pendingPoster.sourceUrl === activeVideoSource ||
        isPosterSourceCurrent(pendingPoster, {
          assetId: currentVideoAssetId,
          url: videoUrl,
          updatedAt: data?.updatedAt,
          filename: data?.filename,
          filesize: data?.filesize,
          selectedFile,
        }))
  )
  const currentPosterTimestamp = pendingPosterMatchesSource
    ? (pendingPoster?.timestamp ?? 0)
    : selectedFile
      ? 0
      : (data?.mediaMetadata?.poster?.timestamp ?? 0)
  const hasCurrentPoster = Boolean(
    pendingPosterMatchesSource ||
      (!selectedFile &&
        ((localPosterPreview && localPosterPreview.assetId === currentVideoAssetId) ||
          data?.mediaMetadata?.poster?.asset))
  )
  // Every other file type (text, office, audio, video, archives…) gets an icon panel instead of a blank area.
  const hasFilePanel = id != null && !replacingFile && safeUrl && !original
  const showPreview =
    hasPreview || Boolean(localPreviewSrc) || Boolean(videoUrl) || Boolean(localVideoPreviewSrc)
  const selectedImage = shouldHideNativeUpload(selectedFile?.type)
  const uploadRootClass = [
    'relative',
    hasFilePanel ? 'pss-native-file' : '[&_.file-details]:hidden',
    hasFilePanel && isVideo && '[&_.file-details]:hidden',
    duplicateId && '[&_.field-error]:pr-10',
    selectedImage && String.raw`[&_.file-field\_\_upload]:hidden`,
    !showPreview && '[&_.file-field]:!my-4',
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <>
      {titleInput && (
        <div className='mb-4'>
          <AssetTitleInput
            label={sanityStorageTranslate(
              t as SanityStorageTranslateFn,
              SANITY_STORAGE_I18N_KEYS.fieldAssetTitleLabel
            )}
          />
        </div>
      )}
      {(hasPreview || localPreviewSrc || (videoUrl && isVideo) || localVideoPreviewSrc) &&
        (isVideo ? (
          <div className='group relative my-4 flex h-[min(360px,45svh)] w-full min-w-0 flex-col overflow-hidden bg-[var(--theme-elevation-50)] md:h-[min(600px,60svh)]'>
            <div className='flex h-12 shrink-0 items-center justify-between px-2'>
              {id != null && canReplace ? (
                <Button
                  aria-label={replacingFile ? 'Revert replacement' : replaceFileLabel}
                  buttonStyle='icon-label'
                  icon={replacingFile ? 'x' : 'swap'}
                  iconStyle='none'
                  margin={false}
                  onClick={openFileReplacement}
                  size='large'
                />
              ) : (
                <span />
              )}
              {videoUrl || localVideoPreviewSrc ? (
                <Button
                  aria-label='Choose video poster frame'
                  buttonStyle='icon-label'
                  icon='edit'
                  iconStyle='none'
                  margin={false}
                  onClick={() => openModal(videoPosterDrawerSlug)}
                  size='large'
                />
              ) : null}
            </div>
            <div className='relative flex min-h-0 flex-1 items-center justify-center p-4'>
              <div className='aspect-video max-h-full w-full max-w-5xl overflow-hidden'>
                {VideoPlayer ? (
                  <VideoPlayer
                    className='h-full w-full object-contain'
                    poster={resolvePosterPreviewUrl(
                      currentVideoAssetId,
                      localPosterPreview,
                      data?.mediaMetadata?.poster?.asset?.url ?? undefined
                    )}
                    src={localVideoPreviewSrc ?? videoUrl ?? ''}
                  />
                ) : (
                  <video
                    className='h-full w-full object-contain'
                    controls
                    playsInline
                    poster={resolvePosterPreviewUrl(
                      currentVideoAssetId,
                      localPosterPreview,
                      data?.mediaMetadata?.poster?.asset?.url ?? undefined
                    )}
                    preload='metadata'
                    src={localVideoPreviewSrc ?? videoUrl}
                  />
                )}
              </div>
            </div>
          </div>
        ) : (
          <AssetPreview
            alt={
              localPreviewSrc
                ? selectedFile?.name || 'Asset preview'
                : resolveLocalizedAlt(data?.alt, { locale: code }) ||
                  data?.filename ||
                  'Asset preview'
            }
            height={
              localPreviewSrc
                ? undefined
                : (cropRect?.height ?? (typeof data?.height === 'number' ? data.height : undefined))
            }
            lqip={localPreviewSrc ? undefined : lqip}
            canEdit={canEditAssetPreview(
              localPreviewSrc ? selectedFile?.type === 'image/svg+xml' : isSVG,
              uploadConfig
            )}
            canReplace={id != null ? canReplace : !uploadConfig.hideRemoveFile}
            isReplacing={replacingFile && id != null}
            onEdit={openNativeEditor}
            onReplace={openFileReplacement}
            replaceFileLabel={replaceFileLabel}
            src={localPreviewSrc ?? previewSrc}
            width={
              localPreviewSrc
                ? undefined
                : (cropRect?.width ?? (typeof data?.width === 'number' ? data.width : undefined))
            }
          />
        ))}
      {isVideo ? (
        <div className='mb-4 grid gap-4'>
          <div className='flex flex-wrap gap-8 text-sm text-(--theme-elevation-700)'>
            {data?.width && data.height ? (
              <MetaItem
                icon='dimensions'
                label='Dimensions'
                value={`${data.width} × ${data.height}`}
              />
            ) : null}
            {typeof data?.mediaMetadata?.duration === 'number' ? (
              <MetaItem
                icon='type'
                label='Duration'
                value={`${Math.floor(data.mediaMetadata.duration / 60)}:${String(Math.floor(data.mediaMetadata.duration % 60)).padStart(2, '0')}`}
              />
            ) : null}
          </div>
        </div>
      ) : null}
      {isAudio && safeUrl && typeof url === 'string' ? (
        <div className='my-4 flex min-h-24 items-center justify-center rounded-sm bg-(--theme-elevation-50) p-6'>
          <audio className='w-full max-w-2xl' controls preload='metadata' src={url} />
        </div>
      ) : null}
      <VideoPosterSelector
        duration={data?.mediaMetadata?.duration ?? undefined}
        fileName={selectedFile?.name ?? String(data?.filename ?? 'video')}
        hasPoster={hasCurrentPoster}
        isProcessing={videoProcessing}
        processingProgress={videoProcessingProgress}
        initialFocalPoint={{
          x: typeof focalX.value === 'number' ? focalX.value : (data?.focalX ?? 50),
          y: typeof focalY.value === 'number' ? focalY.value : (data?.focalY ?? 50),
        }}
        initialTimestamp={currentPosterTimestamp}
        slug={videoPosterDrawerSlug}
        src={localVideoPreviewSrc ?? videoUrl ?? ''}
        onCancel={() => {
          videoProcessingAbort.current?.abort()
          closeModal(videoPosterDrawerSlug)
        }}
        onApply={async (
          frame: ConfirmedPosterFrame | undefined,
          point,
          crop?: { rect: VideoCropRect; sourceWidth: number; sourceHeight: number }
        ) => {
          const currentFrameSource = activeVideoSource
          if (frame && (!currentFrameSource || frame.source !== currentFrameSource)) return
          if (crop) {
            if (!frame || !currentFrameSource)
              throw new Error('Select a poster frame before cropping.')
            const controller = new AbortController()
            videoProcessingAbort.current = controller
            setVideoProcessing(true)
            setVideoProcessingProgress(0)
            try {
              const processed = await cropVideoFile({
                source: selectedFile ?? { url: currentFrameSource },
                crop: crop.rect,
                signal: controller.signal,
                onProgress: ({ progress }) => setVideoProcessingProgress(progress),
              })
              if (controller.signal.aborted) {
                throw new DOMException('Video processing cancelled.', 'AbortError')
              }
              if (activeVideoSourceRef.current !== currentFrameSource) {
                throw new Error(
                  'The video source changed during processing. Select the crop again.'
                )
              }
              const poster = await createPhysicallyCroppedImage(
                frame.blob,
                'poster.jpg',
                {
                  unit: 'px',
                  x: processed.crop.left,
                  y: processed.crop.top,
                  width: processed.crop.width,
                  height: processed.crop.height,
                },
                controller.signal
              )
              if (controller.signal.aborted) {
                throw new DOMException('Video processing cancelled.', 'AbortError')
              }
              if (activeVideoSourceRef.current !== currentFrameSource) {
                throw new Error(
                  'The video source changed during processing. Select the crop again.'
                )
              }
              const nextPoint = remapFocalPointToCrop(
                point,
                {
                  unit: 'px',
                  x: processed.crop.left,
                  y: processed.crop.top,
                  width: processed.crop.width,
                  height: processed.crop.height,
                },
                crop.sourceWidth,
                crop.sourceHeight
              )
              setFileValue(processed.file, true)
              focalX.setValue(nextPoint.x)
              focalY.setValue(nextPoint.y)
              setPendingPoster({
                blob: poster.file,
                timestamp: frame.timestamp,
                sourceFile: processed.file,
                sourceFileName: processed.file.name,
                sourceFileSize: processed.file.size,
                sourceFileLastModified: processed.file.lastModified,
                priorAssetId: currentVideoAssetId ?? undefined,
              })
              setPosterError('')
              setModified(true)
              closeModal(videoPosterDrawerSlug)
            } finally {
              if (videoProcessingAbort.current === controller)
                videoProcessingAbort.current = undefined
              setVideoProcessing(false)
            }
            return
          }
          if (frame && currentFrameSource) {
            setPendingPoster({
              blob: frame.blob,
              timestamp: frame.timestamp,
              sourceUrl: frame.source,
              sourceAssetId: selectedFile ? undefined : (currentVideoAssetId ?? undefined),
              sourceFile: selectedFile,
              sourceFileName: selectedFile?.name,
              sourceFileSize: selectedFile?.size,
              sourceFileLastModified: selectedFile?.lastModified,
              priorAssetId: selectedFile ? (currentVideoAssetId ?? undefined) : undefined,
              boundAssetId: selectedFile ? undefined : (currentVideoAssetId ?? undefined),
            })
          }
          focalX.setValue(point.x)
          focalY.setValue(point.y)
          setPosterError('')
          closeModal(videoPosterDrawerSlug)
        }}
      />
      {pendingPoster ? (
        <div className='my-4 flex flex-wrap items-center gap-3 border-t border-(--theme-elevation-150) pt-4'>
          <p className='m-0 text-sm text-(--theme-elevation-700)'>
            Poster frame selected at {pendingPoster.timestamp.toFixed(2)}s. Save the document to
            persist focal point changes.
          </p>
          {!posterOwnerReady ? (
            <span className='text-sm text-(--theme-elevation-700)'>
              Save the video before saving its poster.
            </span>
          ) : (
            <Button
              disabled={posterSaving}
              onClick={async () => {
                if (!collectionSlug || id == null) return
                const sourceAssetId = pendingPoster.boundAssetId
                if (!sourceAssetId) return
                setPosterSaving(true)
                setPosterError('')
                try {
                  const blob = pendingPoster.blob
                  const posterFile = new File([blob], 'poster.jpg', { type: 'image/jpeg' })
                  const headers = {
                    'Content-Type': 'image/jpeg',
                    'x-sanity-poster-timestamp': String(pendingPoster.timestamp),
                    'x-sanity-video-asset-id': sourceAssetId,
                  }
                  const posterPath = `${serverURL.replace(/\/+$/, '')}${apiRoute}/${collectionSlug}/${encodeURIComponent(String(id))}/poster`
                  if (clientUploadConfig) {
                    if (clientUploadConfig.protocolVersion !== 2)
                      throw new Error(
                        'Poster uploads require the configured transport protocol version 2.'
                      )
                    const ticketResponse = await fetch(
                      `${serverURL.replace(/\/+$/, '')}${apiRoute}${clientUploadConfig.ticketPath}`,
                      {
                        method: 'POST',
                        credentials: 'include',
                        headers: { 'Content-Type': 'application/json' },
                        redirect: 'error',
                        body: JSON.stringify({
                          collection: collectionSlug,
                          documentId: id,
                          filename: posterFile.name,
                          mimeType: posterFile.type,
                          operation: 'update',
                          size: posterFile.size,
                          role: 'poster',
                          posterTimestamp: pendingPoster.timestamp,
                          sourceAssetId,
                        }),
                      }
                    )
                    if (!ticketResponse.ok)
                      throw new Error(`Poster ticket request failed (${ticketResponse.status}).`)
                    const ticket = (await ticketResponse.json()) as {
                      ticket?: string
                      endpoint?: string
                      protocolVersion?: number
                    }
                    if (
                      !ticket.ticket ||
                      ticket.endpoint !== clientUploadConfig.endpoint ||
                      ticket.protocolVersion !== 2
                    )
                      throw new Error(
                        'Poster ticket response did not match the configured transport.'
                      )
                    const upload = await fetch(clientUploadConfig.endpoint, {
                      method: 'POST',
                      headers: {
                        Authorization: `Bearer ${ticket.ticket}`,
                        'Content-Type': posterFile.type,
                      },
                      body: posterFile,
                      redirect: 'error',
                    })
                    if (!upload.ok) throw new Error(`Poster upload failed (${upload.status}).`)
                    const receipt = (await upload.json()) as { receipt?: string }
                    if (!receipt.receipt) throw new Error('Poster transport returned no receipt.')
                    const done = await fetch(posterPath, {
                      method: 'POST',
                      credentials: 'include',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        protocolVersion: 2,
                        ticket: ticket.ticket,
                        receipt: receipt.receipt,
                      }),
                    })
                    if (!done.ok) throw new Error(`Poster save failed (${done.status}).`)
                  } else {
                    const response = await fetch(posterPath, {
                      method: 'POST',
                      credentials: 'include',
                      headers,
                      body: blob,
                    })
                    if (!response.ok) throw new Error(`Poster save failed (${response.status}).`)
                  }
                  setLocalPosterPreview({
                    assetId: sourceAssetId,
                    url: URL.createObjectURL(blob),
                  })
                  setPendingPoster(undefined)
                } catch (cause) {
                  setPosterError(cause instanceof Error ? cause.message : 'Poster save failed.')
                } finally {
                  setPosterSaving(false)
                }
              }}
              type='button'
            >
              {posterSaving ? 'Saving poster…' : 'Save poster'}
            </Button>
          )}
          {posterError ? (
            <span className='text-sm text-error' role='alert'>
              {posterError}
            </span>
          ) : null}
        </div>
      ) : null}
      {id != null && !replacingFile && !hasFilePanel && (
        <AssetMetadata
          data={data as SanityMediaDocument | null | undefined}
          onReplace={canReplace && !hasPreview ? openFileReplacement : undefined}
          replaceFileLabel={replaceFileLabel}
        />
      )}
      <div
        className={uploadRootClass}
        onClickCapture={(event) => {
          // Native X must go through the replacement flow so it can be reverted and keeps the form unmodified.
          if (
            hasFilePanel &&
            !nativeRemoveClick.current &&
            (event.target as HTMLElement).closest('.file-details__remove')
          ) {
            event.preventDefault()
            event.stopPropagation()
            nativeRemoveClick.current = true
            openFileReplacement()
            nativeRemoveClick.current = false
          }
        }}
        ref={uploadRoot}
      >
        {replacingFile && !showPreview && id != null ? (
          <div className='mb-2 flex justify-start'>
            <Button
              aria-label='Revert replacement'
              buttonStyle='icon-label'
              icon='x'
              iconStyle='none'
              margin={false}
              onClick={openFileReplacement}
              size='medium'
              type='button'
            />
          </div>
        ) : null}
        <Upload
          key={uploadKey}
          collectionSlug={collectionSlug}
          initialState={initialState}
          uploadConfig={uploadConfig}
        />
        {hasFilePanel && thumbHost
          ? createPortal(
              <span data-pss-icon='' className='flex items-center justify-center'>
                <FileTypeIcon
                  extension={presentMedia((data ?? {}) as Record<string, unknown>).extension}
                  family={presentMedia((data ?? {}) as Record<string, unknown>).family}
                  size={64}
                />
              </span>,
              thumbHost
            )
          : null}
        {hasFilePanel && metaHost
          ? createPortal(
              <NativeFileMeta data={data as SanityMediaDocument | null | undefined} />,
              metaHost
            )
          : null}
        {duplicateId ? (
          <div className='absolute right-1 z-10' style={{ top: 'calc(var(--base) * -1.25 - 6px)' }}>
            <CopyToClipboard value={duplicateId} />
          </div>
        ) : null}
      </div>
      {(id == null && selectedFile) || (replacingFile && selectedFile) ? (
        <AssetMetadata selectedFile={selectedFile} />
      ) : null}
      {imageEditorSource ? (
        <Drawer Header={null} slug={imageEditDrawerSlug}>
          <div
            onClickCapture={(event) => {
              if ((event.target as HTMLElement).closest('.edit-upload__cancel')) {
                imageProcessingAbort.current?.abort()
                setImageProcessingError('')
                closeModal(imageEditDrawerSlug)
              }
            }}
          >
            {imageProcessing ? (
              <p className='m-0 p-6 text-(--theme-elevation-700)' role='status'>
                Processing cropped image…
              </p>
            ) : null}
            <EditUpload
              fileName={selectedFile?.name ?? String(data?.filename ?? 'image')}
              fileSrc={imageEditorSource}
              initialCrop={uploadEdits?.crop ?? undefined}
              initialFocalPoint={
                uploadEdits?.focalPoint ?? {
                  x: typeof focalX.value === 'number' ? focalX.value : (data?.focalX ?? 50),
                  y: typeof focalY.value === 'number' ? focalY.value : (data?.focalY ?? 50),
                }
              }
              onSave={(edits) => void saveImageEdits(edits)}
              showCrop={uploadConfig.crop !== false}
              showFocalPoint={Boolean(uploadConfig.focalPoint)}
            />
            {imageProcessingError ? (
              <p className='m-0 p-4 text-(--theme-error-500)' role='alert'>
                {imageProcessingError}
              </p>
            ) : null}
          </div>
        </Drawer>
      ) : null}
    </>
  )
}

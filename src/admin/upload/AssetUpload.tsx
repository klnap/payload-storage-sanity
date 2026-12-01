'use client'

import {
  Button,
  CopyToClipboard,
  Drawer,
  TextInput,
  toast,
  Upload,
  useConfig,
  useDocumentInfo,
  useDocumentTitle,
  useDrawerSlug,
  useField,
  useForm,
  useFormModified,
  useFormProcessing,
  useFormSubmitted,
  useLocale,
  useModal,
  useTranslation,
  useUploadEdits,
  useUploadHandlers,
} from '@payloadcms/ui'
import type { ClientCollectionConfig, SanitizedCollectionConfig, UploadEdits } from 'payload'
import {
  type ChangeEvent,
  type ComponentType,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { applyImageParams, resolvePublicUrl } from '@/assets/delivery'
import type { SanityMediaDocument } from '@/assets/document'
import { resolveLocalizedAlt } from '@/assets/projection/resolveLocalizedAlt'
import type {
  ResolvedImageOptimization,
  ResolvedVideoOptimization,
} from '@/core/config/assetOptimization'
import { POSTER_DRAFT_FIELD, type PosterDraft } from '@/core/contracts'
import { mediaEndpointPath, payloadApiPath, SANITY_STORAGE_PATHS } from '@/core/endpointPaths'
import {
  SANITY_STORAGE_I18N_KEYS,
  type SanityStorageTranslateFn,
  sanityStorageTranslate,
} from '@/core/i18n'
import { getSanityAssetFromMedia, getSanityAssetId, getSanityAssetMetadata } from '@/sanity/assets'
import { isPersistedHttpUrl, isSanityCompatibleHost } from '@/sanity/cdn'
import { resolveVideoDimensions } from '../videoDimensions'
import { resolveUploadMediaType } from './assetKind'
import { AssetEditUpload } from './editor/AssetEditUpload'
import {
  type ConfirmedPosterFrame,
  type VideoEditorEdits,
  VideoPosterSelector,
} from './editor/VideoPosterSelector'
import {
  createPhysicallyCroppedImage,
  hasPhysicalImageCrop,
  isImageCrop,
  remapFocalPointToCrop,
  resolvePhysicalImageCrop,
} from './physicalImageCrop'
import { AssetMetadata } from './preview/AssetMetadata'
import { AssetPreviewFrame } from './preview/AssetPreviewFrame'
import { DocumentAssetPreview, DocumentDownload } from './preview/DocumentAssetPreview'
import { documentFormat, resolveDocumentLinks } from './preview/documentPreview'
import { ImageAssetPreview, resolveCropRect } from './preview/ImageAssetPreview'
import { RevertReplacementIcon } from './preview/RevertReplacementIcon'
import { VideoAssetPreview, type VideoPreviewPlayerProps } from './preview/VideoAssetPreview'
import { createExternalAssetUploadHandler } from './save/externalAssetUpload'
import { MediaSavePreparation } from './save/MediaSavePreparation'
import { trackMediaPreparation } from './save/mediaPreparationStatus'
import { prepareCroppedVideo } from './save/prepareCroppedVideo'
import { createPosterDraft, hashVideoFile } from './save/preparePosterDraft'
import { createUploadProgressSender } from './save/uploadProgress'
import type { VideoProcessingResult } from './videoCrop'
import { normalizeVideoCrop } from './videoCropGeometry'
import { captureFirstVideoFrame, readLocalVideoMetadata } from './videoFrame'
import { VideoProcessingError } from './videoOptimization'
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

const previewMimes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/svg+xml',
])

function useLocalImagePreview(file: Blob | undefined): string | undefined {
  const [preview, setPreview] = useState<{ file: Blob; src: string }>()

  useEffect(() => {
    if (!file?.type.startsWith('image/')) return

    const src = URL.createObjectURL(file)
    setPreview({ file, src })
    return () => URL.revokeObjectURL(src)
  }, [file])

  return preview && preview.file === file ? preview.src : undefined
}

type PendingVideoCrop = VideoEditorEdits & {
  source: File | string
  originalAssetId: string | null
  frame: ConfirmedPosterFrame
  point: { x: number; y: number }
  processed: Extract<VideoProcessingResult, { file: File }>
  result: Awaited<ReturnType<typeof prepareCroppedVideo>>
}

function sameVideoEdit(first: VideoEditorEdits, second: VideoEditorEdits) {
  return (
    first.rect?.left === second.rect?.left &&
    first.rect?.top === second.rect?.top &&
    first.rect?.width === second.rect?.width &&
    first.rect?.height === second.rect?.height
  )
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
export function AssetUpload({
  cdnBaseUrl,
  deferLocalImageCrop = false,
  filenameTitleFallback = false,
  savePosterWithDocument = false,
  serveVideoSource = false,
  titleInput = false,
  imageOptimization = false,
  imageMaxOutputBytes,
  videoOptimization = false,
  videoMaxOutputBytes,
  VideoPlayer,
}: {
  cdnBaseUrl?: string
  deferLocalImageCrop?: boolean
  filenameTitleFallback?: boolean
  savePosterWithDocument?: boolean
  serveVideoSource?: boolean
  titleInput?: boolean
  imageOptimization?: ResolvedImageOptimization
  imageMaxOutputBytes?: number
  videoOptimization?: ResolvedVideoOptimization
  videoMaxOutputBytes?: number
  VideoPlayer?: ComponentType<VideoPreviewPlayerProps>
} = {}) {
  const { collectionSlug, data, docPermissions, id, initialState, docConfig } = useDocumentInfo()
  const { title: documentTitle, setDocumentTitle } = useDocumentTitle()
  const {
    config: {
      admin: { custom },
      routes: { api: apiRoute },
      serverURL,
    },
    getEntityConfig,
  } = useConfig()
  const { setUploadHandler } = useUploadHandlers()
  const { code } = useLocale()
  const { t } = useTranslation()
  const { uploadEdits, resetUploadEdits, updateUploadEdits } = useUploadEdits()
  const { formRef, getData, setModified } = useForm()
  const { openModal, closeModal, modalState } = useModal()
  const imageEditDrawerSlug = useDrawerSlug('sanity-image-edit')
  const videoPosterDrawerSlug = useDrawerSlug('sanity-video-poster')
  const { value: titleValue } = useField<string>({ path: 'title' })
  const focalX = useField<number>({ path: 'focalX' })
  const focalY = useField<number>({ path: 'focalY' })
  const formModified = useFormModified()
  const formProcessing = useFormProcessing()
  const formSubmitted = useFormSubmitted()
  const { setValue: setPosterDraft } = useField<PosterDraft>({ path: POSTER_DRAFT_FIELD })
  const [replacingFile, setReplacingFile] = useState(false)
  const [imageProcessing, setImageProcessing] = useState(false)
  const [cropEditorFocal, setCropEditorFocal] = useState<{ x: number; y: number }>()
  const [preparingImageSave, setPreparingImageSave] = useState(false)
  const preparedImage = useRef<{ source: File; file?: File }>(undefined)
  const drawerImageAbort = useRef<AbortController | undefined>(undefined)
  const imageProcessingAbort = useRef<AbortController | undefined>(undefined)
  const imageSourceRef = useRef<File | string | undefined>(undefined)
  const imageEditorDimensions = useRef<{ src: string; width: number; height: number }>(undefined)
  const [localCropSource, setLocalCropSource] = useState<{
    file: File
    width: number
    height: number
  }>()
  const [pendingVideoCrop, setPendingVideoCrop] = useState<PendingVideoCrop>()
  const warnedPosterFile = useRef<File | undefined>(undefined)
  const preparedOptimization = useRef<{ source: File; result: VideoProcessingResult }>(undefined)
  const [preparingSave, setPreparingSave] = useState(false)
  const [videoProgress, setVideoProgress] = useState<number>()
  const [measuredVideo, setMeasuredVideo] = useState<{
    src: string
    dimensions?: { width: number; height: number }
    duration?: number
  }>()
  const [videoProcessing, setVideoProcessing] = useState(false)
  const videoProcessingAbort = useRef<AbortController | undefined>(undefined)
  const drawerVideoAbort = useRef<AbortController | undefined>(undefined)
  const activeVideoSourceRef = useRef<string | undefined>(undefined)
  const posterSelectionGeneration = useRef(0)
  const [uploadKey, setUploadKey] = useState(0)
  const {
    errorMessage,
    setValue: setFileValue,
    showError,
    value: fileValue,
  } = useField<File | null>({ path: 'file' })
  const uploadRoot = useRef<HTMLDivElement>(null)
  const clientUploadConfig = custom?.sanityStorageUpload as
    | {
        endpoint: string
        maxSizeBytes?: number
        protocolVersion: number
        ticketPath: string
      }
    | undefined
  const transportEndpoint = clientUploadConfig?.endpoint
  const transportProtocol = clientUploadConfig?.protocolVersion
  const transportTicketPath = clientUploadConfig?.ticketPath
  useEffect(() => {
    if (
      !transportEndpoint ||
      !transportProtocol ||
      !transportTicketPath ||
      !collectionSlug ||
      !serverURL
    )
      return
    setUploadHandler({
      collectionSlug,
      handler: createExternalAssetUploadHandler({
        collection: collectionSlug,
        documentId: id,
        endpoint: transportEndpoint,
        protocolVersion: transportProtocol,
        sendFile: createUploadProgressSender(t as SanityStorageTranslateFn),
        ticketURL: `${serverURL.replace(/\/+$/, '')}${payloadApiPath(apiRoute, transportTicketPath)}`,
      }),
    })
  }, [
    apiRoute,
    collectionSlug,
    id,
    serverURL,
    setUploadHandler,
    t,
    transportEndpoint,
    transportProtocol,
    transportTicketPath,
  ])
  const duplicateId = showError ? extractDuplicateMediaId(errorMessage) : undefined
  const selectedFile =
    typeof File !== 'undefined' && fileValue instanceof File ? fileValue : undefined
  const selectedFileRef = useRef(selectedFile)
  selectedFileRef.current = selectedFile
  useEffect(() => {
    if (preparedOptimization.current?.source !== selectedFile) {
      preparedOptimization.current = undefined
    }
    if (preparedImage.current?.source !== selectedFile) preparedImage.current = undefined
    return () => {
      videoProcessingAbort.current?.abort()
      imageProcessingAbort.current?.abort()
    }
  }, [selectedFile])
  const videoDrawerOpen = Boolean(modalState[videoPosterDrawerSlug]?.isOpen)
  useLayoutEffect(() => {
    if (!videoDrawerOpen) return
    return () => {
      drawerVideoAbort.current?.abort()
      posterSelectionGeneration.current++
    }
  }, [videoDrawerOpen])
  const imageDrawerOpen = Boolean(modalState[imageEditDrawerSlug]?.isOpen)
  useLayoutEffect(() => {
    if (!imageDrawerOpen) return
    return () => drawerImageAbort.current?.abort()
  }, [imageDrawerOpen])
  const title = titleValue ?? data?.title
  const originalFilename = getSanityAssetFromMedia(data as SanityMediaDocument)?.originalFilename
  useEffect(() => {
    if (
      filenameTitleFallback &&
      id != null &&
      documentTitle === String(id) &&
      !title &&
      typeof originalFilename === 'string' &&
      originalFilename.trim()
    ) {
      setDocumentTitle(originalFilename.trim())
    }
  }, [documentTitle, filenameTitleFallback, id, originalFilename, setDocumentTitle, title])
  const editDrawerLabel =
    (typeof title === 'string' && title.trim()) ||
    selectedFile?.name.trim() ||
    (typeof originalFilename === 'string' && originalFilename.trim()) ||
    (typeof data?.filename === 'string' && data.filename.trim()) ||
    (id == null ? 'asset' : String(id))
  const imageProcessingSource =
    selectedFile ?? (typeof data?.url === 'string' ? data.url : undefined)
  const imageProcessingSourceRef = useRef(imageProcessingSource)
  const localPreviewSrc = useLocalImagePreview(selectedFile)
  const localVideoPreviewSrc = useLocalVideoPreview(selectedFile)
  const [pendingPoster, setPendingPoster] = useState<{
    blob: Blob
    timestamp: number
    source: File | string
    previousPosterId?: string
    previousPosterTimestamp?: number | null
  }>()
  const pendingPosterUrl = useLocalImagePreview(pendingPoster?.blob)
  const pendingVideoCropPosterUrl = useLocalImagePreview(pendingVideoCrop?.result.previewPoster)
  const clearPosterDraft = useCallback(() => {
    posterSelectionGeneration.current++
    setPendingPoster(undefined)
    setPosterDraft(undefined, true)
  }, [setPosterDraft])
  const savedEdits = useRef(JSON.stringify(uploadEdits ?? {}))
  const editsBeforeReplace = useRef(uploadEdits)
  const pristineBeforeReplace = useRef(false)
  const dataBeforeReplace = useRef('')
  const savedUpdatedAt = useRef(data?.updatedAt)
  const openNativeEditor = useCallback(() => {
    openModal(imageEditDrawerSlug)
  }, [imageEditDrawerSlug, openModal])
  const openFileReplacement = useCallback(() => {
    clearPosterDraft()
    setPendingVideoCrop(undefined)
    videoProcessingAbort.current?.abort()
    imageProcessingAbort.current?.abort()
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
    clearPosterDraft,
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
  const deferredSourceAssetId = (
    uploadEdits as (UploadEdits & { sourceAssetId?: string }) | undefined
  )?.sourceAssetId
  useEffect(() => {
    if (deferredSourceAssetId && deferredSourceAssetId !== pendingSourceAssetId && !formModified) {
      resetUploadEdits()
      setCropEditorFocal(undefined)
    }
  }, [deferredSourceAssetId, pendingSourceAssetId, formModified, resetUploadEdits])

  const currentVideoAssetId = pendingSourceAssetId
  const currentVideoCrop =
    pendingVideoCrop?.source === (selectedFile ?? currentVideoAssetId) &&
    pendingVideoCrop?.originalAssetId === currentVideoAssetId
      ? pendingVideoCrop
      : undefined
  useEffect(() => {
    if (pendingVideoCrop && !currentVideoCrop) setPendingVideoCrop(undefined)
    const canRetry =
      currentVideoCrop ||
      (selectedFile &&
        (preparedOptimization.current?.source === selectedFile ||
          preparedImage.current?.source === selectedFile))
    if (canRetry && formSubmitted && !formProcessing) setModified(true)
  }, [currentVideoCrop, formProcessing, formSubmitted, pendingVideoCrop, selectedFile, setModified])
  const processedVideoSrc = useLocalVideoPreview(currentVideoCrop?.result.file)
  const storedPoster = data?.poster
  useEffect(() => {
    if (!pendingPoster) return
    const activeSource = selectedFile ?? currentVideoAssetId
    const savedPoster =
      storedPoster?.sanity?.asset?._id &&
      storedPoster.timestamp === pendingPoster.timestamp &&
      (storedPoster.sanity.asset._id !== pendingPoster.previousPosterId ||
        storedPoster.timestamp !== pendingPoster.previousPosterTimestamp)
    if (savedPoster || (!formProcessing && activeSource !== pendingPoster.source)) {
      clearPosterDraft()
    } else if (formSubmitted && !formProcessing) {
      // Keep Save available after Payload rejects an upload or poster write.
      setModified(true)
    }
  }, [
    clearPosterDraft,
    currentVideoAssetId,
    formProcessing,
    formSubmitted,
    pendingPoster,
    selectedFile,
    setModified,
    storedPoster,
  ])
  useEffect(() => {
    if (imageProcessingSourceRef.current !== imageProcessingSource) {
      imageProcessingSourceRef.current = imageProcessingSource
      imageProcessingAbort.current?.abort()
    }
  }, [imageProcessingSource])

  if (!collectionSlug) return null

  const mime = typeof data?.mimeType === 'string' ? data.mimeType.toLowerCase() : ''
  const publicVideoUrl = resolveSanityVideoUrl(data?.url, cdnBaseUrl)
  const videoUrl =
    serveVideoSource &&
    id != null &&
    currentVideoAssetId?.startsWith('file-') &&
    mime.startsWith('video/')
      ? `${payloadApiPath(apiRoute, mediaEndpointPath(SANITY_STORAGE_PATHS.videoSource, collectionSlug, id))}?${new URLSearchParams({ asset: currentVideoAssetId })}`
      : publicVideoUrl
  const activeVideoSource = selectedFile
    ? localVideoPreviewSrc
    : replacingFile
      ? undefined
      : videoUrl
  activeVideoSourceRef.current = activeVideoSource
  const uploadMediaType = resolveUploadMediaType(selectedFile, mime)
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
  const savedWidth = typeof data?.width === 'number' ? data.width : undefined
  const savedHeight = typeof data?.height === 'number' ? data.height : undefined
  const localCropMatches = Boolean(localCropSource && localCropSource.file === selectedFile)
  const sourceWidth = selectedFile
    ? localCropMatches
      ? localCropSource?.width
      : undefined
    : savedWidth
  const sourceHeight = selectedFile
    ? localCropMatches
      ? localCropSource?.height
      : undefined
    : savedHeight
  const cropRect =
    hasPendingEdits &&
    (selectedFile ? localCropMatches : deferredSourceAssetId === pendingSourceAssetId) &&
    sourceWidth &&
    sourceHeight
      ? resolveCropRect(uploadEdits?.crop, sourceWidth, sourceHeight)
      : undefined
  const previewCrop =
    cropRect && sourceWidth && sourceHeight ? { ...cropRect, sourceWidth, sourceHeight } : undefined
  const previewSrc =
    original && mime !== 'image/svg+xml' && isSanityCompatibleHost(original, { cdnBaseUrl })
      ? applyImageParams(original, {
          width: 1920,
          height: 1200,
          fit: 'max',
          autoFormat: mime !== 'image/gif',
        })
      : original
  const imageEditorSource =
    localPreviewSrc ??
    (typeof original === 'string' && isSanityCompatibleHost(original, { cdnBaseUrl })
      ? original
      : undefined)
  imageSourceRef.current = selectedFile ?? imageEditorSource
  const maxPreparedImageBytes = Math.min(
    imageMaxOutputBytes ?? Infinity,
    clientUploadConfig?.maxSizeBytes ?? Infinity
  )
  const saveImageEdits = async (edits: UploadEdits) => {
    // Do not allow a second Apply (including a focal-only/reset edit) to mutate
    // form state while a previous physical crop is still being prepared.
    if (imageProcessingAbort.current) return
    const cropValue = edits.crop
    if (cropValue != null && !isImageCrop(cropValue)) {
      toast.error('The selected crop is invalid. The original file is unchanged.')
      return
    }
    const crop = isImageCrop(cropValue) ? cropValue : undefined
    const focal = {
      x: typeof edits.focalPoint?.x === 'number' ? edits.focalPoint.x : 50,
      y: typeof edits.focalPoint?.y === 'number' ? edits.focalPoint.y : 50,
    }

    if (!hasPhysicalImageCrop(crop)) {
      resetUploadEdits()
      setCropEditorFocal(undefined)
      setLocalCropSource(undefined)
      focalX.setValue(focal.x)
      focalY.setValue(focal.y)
      setModified(true)
      closeModal(imageEditDrawerSlug)
      return
    }

    if (!selectedFile || (deferLocalImageCrop && !clientUploadConfig && !imageOptimization)) {
      const localDimensions = imageEditorDimensions.current
      const width = selectedFile ? localDimensions?.width : savedWidth
      const height = selectedFile ? localDimensions?.height : savedHeight
      if (
        !width ||
        !height ||
        (selectedFile ? localDimensions?.src !== localPreviewSrc : !pendingSourceAssetId)
      ) {
        toast.error('The original image details are missing. Reload the media and try again.')
        return
      }
      try {
        const rect = resolvePhysicalImageCrop(crop, width, height)
        const pixelCrop = {
          unit: 'px',
          x: rect.left,
          y: rect.top,
          width: rect.width,
          height: rect.height,
        }
        const nextFocal = remapFocalPointToCrop(focal, pixelCrop, width, height)
        const draftEdits: UploadEdits & { sourceAssetId?: string } = {
          // Payload's Save pipeline reads offsets as percentages and sizes as pixels.
          crop: {
            unit: '%',
            x: (rect.left / width) * 100,
            y: (rect.top / height) * 100,
            width: (rect.width / width) * 100,
            height: (rect.height / height) * 100,
          },
          widthInPixels: rect.width,
          heightInPixels: rect.height,
          focalPoint: nextFocal,
          ...(!selectedFile && pendingSourceAssetId ? { sourceAssetId: pendingSourceAssetId } : {}),
        }
        resetUploadEdits()
        updateUploadEdits(draftEdits)
        setLocalCropSource(selectedFile ? { file: selectedFile, width, height } : undefined)
        setCropEditorFocal(focal)
        focalX.setValue(nextFocal.x)
        focalY.setValue(nextFocal.y)
        setModified(true)
        closeModal(imageEditDrawerSlug)
      } catch (cause) {
        toast.error(cause instanceof Error ? cause.message : 'The selected crop is invalid.')
      }
      return
    }

    setImageProcessing(true)
    const controller = new AbortController()
    imageProcessingAbort.current = controller
    drawerImageAbort.current = controller
    const sourceIdentity = selectedFile
    try {
      const cropped = imageOptimization
        ? await (await import('./imageOptimization')).prepareImageFile({
            source: selectedFile,
            crop,
            maxLongEdge: imageOptimization.maxLongEdge,
            maxOutputBytes: maxPreparedImageBytes,
            signal: controller.signal,
          })
        : await createPhysicallyCroppedImage(
            selectedFile,
            selectedFile.name,
            crop,
            controller.signal
          )
      if (!cropped) throw new Error('The browser did not produce the requested crop.')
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
      if (imageOptimization) preparedImage.current = { source: cropped.file, file: cropped.file }
      setFileValue(cropped.file, true)
      focalX.setValue(nextFocal.x)
      focalY.setValue(nextFocal.y)
      resetUploadEdits()
      setModified(true)
      closeModal(imageEditDrawerSlug)
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') return
      toast.error(
        cause instanceof Error
          ? cause.message
          : 'Image processing failed. The original file is unchanged.'
      )
    } finally {
      if (drawerImageAbort.current === controller) drawerImageAbort.current = undefined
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
  const pendingPosterMatchesSource = Boolean(
    pendingPoster && pendingPoster.source === (selectedFile ?? currentVideoAssetId)
  )
  const currentPosterTimestamp =
    currentVideoCrop?.frame.timestamp ??
    (pendingPosterMatchesSource
      ? (pendingPoster?.timestamp ?? 0)
      : selectedFile
        ? 0
        : (storedPoster?.timestamp ?? 0))
  const hasCurrentPoster =
    Boolean(currentVideoCrop) ||
    pendingPosterMatchesSource ||
    Boolean(!selectedFile && storedPoster?.sanity?.asset)
  const persistedPosterSrc =
    !selectedFile && !replacingFile && storedPoster?.sanity?.asset
      ? resolvePublicUrl({ sanity: { asset: storedPoster.sanity.asset } } as SanityMediaDocument, {
          cdnBaseUrl,
        })
      : undefined
  const posterSrc = currentVideoCrop
    ? pendingVideoCropPosterUrl
    : pendingPosterMatchesSource
      ? pendingPosterUrl
      : persistedPosterSrc
  const videoDimensions = selectedFile ? undefined : resolveVideoDimensions(data)
  const videoMeasurement = measuredVideo?.src === activeVideoSource ? measuredVideo : undefined
  const videoDetails = isVideo
    ? {
        ...(currentVideoCrop?.result.measurement ??
          videoMeasurement?.dimensions ??
          videoDimensions),
        duration: currentVideoCrop?.processed.duration ?? videoMeasurement?.duration,
      }
    : undefined

  const stagePoster = async (
    blob: Blob,
    timestamp: number,
    source: File | string,
    expectedVideoSource: string
  ) => {
    const generation = ++posterSelectionGeneration.current
    if (!savePosterWithDocument)
      throw new Error('Saving posters is unavailable for this collection.')
    const { draft, poster } = await createPosterDraft(blob, timestamp, source)
    if (generation !== posterSelectionGeneration.current) {
      throw new DOMException('Poster selection cancelled.', 'AbortError')
    }
    if (activeVideoSourceRef.current !== expectedVideoSource) {
      throw new Error('The video changed. Select its poster again.')
    }
    setPosterDraft(draft)
    setPendingPoster({
      blob: poster,
      timestamp,
      source,
      previousPosterId: storedPoster?.sanity?.asset?._id,
      previousPosterTimestamp: storedPoster?.timestamp,
    })
  }

  const maxPreparedVideoBytes = Math.min(
    videoMaxOutputBytes ?? Infinity,
    clientUploadConfig?.maxSizeBytes ?? Infinity
  )
  const stageVideoEdit = async (
    edits: VideoEditorEdits,
    frame: ConfirmedPosterFrame,
    point: { x: number; y: number },
    source: File | string
  ) => {
    if (videoProcessingAbort.current) {
      throw new DOMException('Processing already in progress.', 'AbortError')
    }
    const controller = new AbortController()
    videoProcessingAbort.current = controller
    drawerVideoAbort.current = controller
    setVideoProgress(undefined)
    setVideoProcessing(true)
    try {
      const rect =
        edits.rect && normalizeVideoCrop(edits.rect, edits.sourceWidth, edits.sourceHeight)
      const operation = { ...edits, rect }
      const { cropVideoFile } = await import('./videoCrop')
      const processed =
        currentVideoCrop && sameVideoEdit(currentVideoCrop, operation)
          ? currentVideoCrop.processed
          : await cropVideoFile({
              source: selectedFile ?? { url: new URL(frame.source, window.location.href).href },
              filename: selectedFile?.name || originalFilename || data?.filename || undefined,
              crop: rect,
              optimization: videoOptimization || undefined,
              maxOutputBytes: maxPreparedVideoBytes,
              signal: controller.signal,
              onProgress: ({ progress }) =>
                setVideoProgress((previous) => Math.max(previous ?? 0, Math.round(progress * 100))),
            })
      controller.signal.throwIfAborted()
      if (activeVideoSourceRef.current !== frame.source) {
        throw new DOMException('Processing cancelled.', 'AbortError')
      }
      if (!processed.file)
        throw new VideoProcessingError(SANITY_STORAGE_I18N_KEYS.videoProcessingFailed)
      const result = await prepareCroppedVideo({
        processed,
        sourceWidth: edits.sourceWidth,
        sourceHeight: edits.sourceHeight,
        frame,
        point,
        signal: controller.signal,
      })
      if (activeVideoSourceRef.current !== frame.source) {
        throw new DOMException('Processing cancelled.', 'AbortError')
      }
      setPendingVideoCrop({
        ...operation,
        frame,
        point,
        source,
        originalAssetId: currentVideoAssetId,
        processed,
        result,
      })
      setModified(true)
      return true
    } finally {
      if (drawerVideoAbort.current === controller) drawerVideoAbort.current = undefined
      if (videoProcessingAbort.current === controller) {
        videoProcessingAbort.current = undefined
        setVideoProcessing(false)
        setVideoProgress(undefined)
      }
    }
  }
  const processUploadVideo = async (file: File) => {
    if (!videoOptimization) return
    const controller = new AbortController()
    videoProcessingAbort.current = controller
    const stopTracking = trackMediaPreparation(formRef, controller)
    setPreparingSave(true)
    setVideoProgress(undefined)
    try {
      let result =
        preparedOptimization.current?.source === file
          ? preparedOptimization.current.result
          : undefined
      if (!result) {
        const { cropVideoFile } = await import('./videoCrop')
        result = await cropVideoFile({
          source: file,
          optimization: videoOptimization,
          maxOutputBytes: maxPreparedVideoBytes,
          signal: controller.signal,
          onProgress: ({ progress }) => setVideoProgress(Math.round(progress * 100)),
        })
        controller.signal.throwIfAborted()
        if (selectedFileRef.current !== file)
          throw new DOMException('Processing cancelled.', 'AbortError')
        preparedOptimization.current = { source: file, result }
      }
      if (!result.file) return
      const prepared = await prepareCroppedVideo({
        processed: result,
        sourceWidth: result.width,
        sourceHeight: result.height,
        frame: { timestamp: currentPosterTimestamp },
        point: {
          x: typeof focalX.value === 'number' ? focalX.value : (data?.focalX ?? 50),
          y: typeof focalY.value === 'number' ? focalY.value : (data?.focalY ?? 50),
        },
        signal: controller.signal,
      })
      if (selectedFileRef.current !== file)
        throw new DOMException('Processing cancelled.', 'AbortError')
      return prepared
    } finally {
      stopTracking()
      if (videoProcessingAbort.current === controller) {
        videoProcessingAbort.current = undefined
        setPreparingSave(false)
        setVideoProgress(undefined)
      }
    }
  }
  const processUploadImage = async (file: File) => {
    if (!imageOptimization) return
    if (selectedFileRef.current !== file) {
      throw new Error('The selected image changed. Save again to prepare the current file.')
    }
    const cached = preparedImage.current
    if (cached?.source === file) return cached.file ? { file: cached.file } : undefined
    const controller = new AbortController()
    imageProcessingAbort.current = controller
    let stopTracking: (() => void) | undefined
    try {
      const { prepareImageFile } = await import('./imageOptimization')
      const result = await prepareImageFile({
        source: file,
        maxLongEdge: imageOptimization.maxLongEdge,
        maxOutputBytes: maxPreparedImageBytes,
        signal: controller.signal,
        onProcessing: () => {
          stopTracking = trackMediaPreparation(formRef, controller)
          setPreparingImageSave(true)
        },
      })
      controller.signal.throwIfAborted()
      if (selectedFileRef.current !== file) {
        throw new Error('The selected image changed. Save again to prepare the current file.')
      }
      preparedImage.current = { source: file, file: result?.file }
      return result
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new Error('Image preparation cancelled. Save to retry.', { cause: error })
      }
      throw error
    } finally {
      stopTracking?.()
      if (imageProcessingAbort.current === controller) {
        imageProcessingAbort.current = undefined
        setPreparingImageSave(false)
      }
    }
  }
  const tr = (key: Parameters<typeof sanityStorageTranslate>[1], vars?: Record<string, string>) =>
    sanityStorageTranslate(t as SanityStorageTranslateFn, key, vars)
  const documentLinks =
    uploadMediaType === 'file' && id != null && !replacingFile && !selectedFile && data
      ? resolveDocumentLinks(data as SanityMediaDocument, cdnBaseUrl)
      : undefined
  const documentFilename =
    typeof originalFilename === 'string' && originalFilename
      ? originalFilename
      : typeof data?.filename === 'string'
        ? data.filename
        : editDrawerLabel
  const previewFormat =
    documentLinks &&
    documentFormat(
      mime,
      documentFilename.includes('.') ? documentFilename : new URL(documentLinks.preview).pathname
    )
  const showDocument = Boolean(documentLinks && previewFormat)
  const showPreview = isVideo
    ? Boolean(activeVideoSource) || (id != null && !replacingFile)
    : showDocument || hasPreview || Boolean(localPreviewSrc)
  const hasLocalVideoPreview = isVideo && Boolean(localVideoPreviewSrc)
  const hideNativeUpload =
    shouldHideNativeUpload(selectedFile?.type) || hasLocalVideoPreview || showDocument
  const uploadRootClass = [
    'pss-asset-upload',
    duplicateId && 'pss-asset-upload--duplicate-warning',
    hideNativeUpload && 'pss-asset-upload--hide-native-upload',
    !showPreview && 'pss-asset-upload--empty',
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <>
      {preparingSave && (
        <div className='pss-video-processing__progress' role='status'>
          <span>
            {videoProgress === undefined
              ? tr(SANITY_STORAGE_I18N_KEYS.videoProcessingPreparing)
              : tr(SANITY_STORAGE_I18N_KEYS.videoProcessingProgress, {
                  percent: String(videoProgress),
                })}
          </span>
          <progress
            aria-label={tr(SANITY_STORAGE_I18N_KEYS.videoProcessingPreparing)}
            max={100}
            value={videoProgress}
          />
          <Button
            buttonStyle='secondary'
            margin={false}
            size='small'
            type='button'
            onClick={() => videoProcessingAbort.current?.abort()}
          >
            {tr(SANITY_STORAGE_I18N_KEYS.videoCancelProcessing)}
          </Button>
        </div>
      )}
      {preparingImageSave && (
        <div className='pss-video-processing__progress' role='status'>
          <span>{tr(SANITY_STORAGE_I18N_KEYS.imageProcessingPreparing)}</span>
          <progress aria-label={tr(SANITY_STORAGE_I18N_KEYS.imageProcessingPreparing)} />
          <Button
            buttonStyle='secondary'
            margin={false}
            size='small'
            type='button'
            onClick={() => imageProcessingAbort.current?.abort()}
          >
            {tr(SANITY_STORAGE_I18N_KEYS.videoCancelProcessing)}
          </Button>
        </div>
      )}
      {(currentVideoCrop || savePosterWithDocument || imageOptimization) && (
        <MediaSavePreparation
          prepare={async (file, hasPosterDraft) => {
            if (videoProcessingAbort.current || imageProcessingAbort.current)
              throw new Error('Apply or cancel the media edit before saving.')
            if (currentVideoCrop) {
              if (
                activeVideoSourceRef.current !== currentVideoCrop.frame.source ||
                (selectedFile ? file !== selectedFile : file instanceof File)
              )
                throw new Error('The video source changed. Apply the edit again.')
              return currentVideoCrop.result
            }
            if (!(file instanceof File)) return
            const kind = resolveUploadMediaType(file)
            if (kind === 'image') return processUploadImage(file)
            if (kind !== 'video' || !savePosterWithDocument) return
            if (file !== selectedFile) {
              if (videoOptimization)
                throw new Error(tr(SANITY_STORAGE_I18N_KEYS.videoProcessingCancelled))
              return
            }
            try {
              const optimized = await processUploadVideo(selectedFile)
              if (optimized) return optimized
            } catch (error) {
              if (error instanceof DOMException && error.name === 'AbortError') {
                throw new Error(tr(SANITY_STORAGE_I18N_KEYS.videoProcessingCancelled))
              }
              throw new Error(
                error instanceof VideoProcessingError
                  ? tr(error.key, error.vars)
                  : tr(SANITY_STORAGE_I18N_KEYS.videoProcessingFailed),
                { cause: error }
              )
            }

            const known = videoMeasurement?.dimensions
            const metadata =
              known ?? (await readLocalVideoMetadata(selectedFile).catch(() => undefined))
            let poster: PosterDraft | undefined
            if (!hasPosterDraft && !pendingPosterMatchesSource) {
              try {
                const frame = await captureFirstVideoFrame(selectedFile)
                const { draft } = await createPosterDraft(frame, 0, selectedFile)
                poster = draft
              } catch {
                if (warnedPosterFile.current !== selectedFile) {
                  warnedPosterFile.current = selectedFile
                  toast.warning(
                    sanityStorageTranslate(
                      t as SanityStorageTranslateFn,
                      SANITY_STORAGE_I18N_KEYS.videoPosterSkipped
                    )
                  )
                }
              }
            }
            const sourceHash =
              poster && 'sourceHash' in poster
                ? poster.sourceHash
                : metadata && selectedFile.size <= 64 * 1024 * 1024
                  ? await hashVideoFile(selectedFile).catch(() => undefined)
                  : undefined
            if (selectedFileRef.current !== selectedFile) {
              throw new Error(tr(SANITY_STORAGE_I18N_KEYS.videoProcessingCancelled))
            }
            return {
              poster,
              measurement: metadata && { ...metadata, fileSize: selectedFile.size, sourceHash },
            }
          }}
        />
      )}
      {titleInput && (
        <div className='pss-asset-title'>
          <AssetTitleInput
            label={sanityStorageTranslate(
              t as SanityStorageTranslateFn,
              SANITY_STORAGE_I18N_KEYS.fieldAssetTitleLabel
            )}
          />
        </div>
      )}
      {documentLinks && previewFormat && (
        <DocumentAssetPreview
          key={`${previewFormat}:${documentLinks.preview}`}
          filename={documentFilename}
          format={previewFormat}
          links={documentLinks}
          onReplace={canReplace ? openFileReplacement : undefined}
          replaceLabel={replaceFileLabel}
        />
      )}
      {showPreview &&
        !showDocument &&
        (isVideo ? (
          <AssetPreviewFrame
            fitViewport
            startAction={
              (id != null ? canReplace : hasLocalVideoPreview && !uploadConfig.hideRemoveFile) ? (
                <Button
                  aria-label={replacingFile && id != null ? 'Revert replacement' : replaceFileLabel}
                  buttonStyle='icon-label'
                  icon={replacingFile && id != null ? <RevertReplacementIcon /> : 'x'}
                  iconStyle='none'
                  margin={false}
                  onClick={openFileReplacement}
                  size='large'
                  extraButtonProps={{ title: undefined }}
                  tooltip={replacingFile && id != null ? 'Revert replacement' : replaceFileLabel}
                />
              ) : null
            }
            endAction={
              activeVideoSource ? (
                <Button
                  aria-label='Choose video poster frame'
                  buttonStyle='icon-label'
                  icon='edit'
                  iconStyle='none'
                  margin={false}
                  onClick={() => openModal(videoPosterDrawerSlug)}
                  size='large'
                  extraButtonProps={{ title: undefined }}
                  tooltip='Choose video poster frame'
                />
              ) : null
            }
          >
            <VideoAssetPreview
              dimensions={currentVideoCrop?.result.measurement ?? videoDimensions}
              onLoadedMetadata={({ currentTarget }) => {
                if (!activeVideoSource || processedVideoSrc) return
                const { videoWidth: width, videoHeight: height, duration } = currentTarget
                setMeasuredVideo({
                  src: activeVideoSource,
                  dimensions: width > 0 && height > 0 ? { width, height } : undefined,
                  duration: Number.isFinite(duration) && duration >= 0 ? duration : undefined,
                })
              }}
              Player={VideoPlayer}
              poster={posterSrc ?? undefined}
              src={processedVideoSrc ?? activeVideoSource}
            />
          </AssetPreviewFrame>
        ) : (
          <ImageAssetPreview
            alt={
              localPreviewSrc
                ? selectedFile?.name || 'Asset preview'
                : resolveLocalizedAlt(data?.alt, { locale: code }) ||
                  data?.filename ||
                  'Asset preview'
            }
            height={localPreviewSrc ? undefined : sourceHeight}
            crop={previewCrop}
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
            width={localPreviewSrc ? undefined : sourceWidth}
          />
        ))}
      {isAudio && safeUrl && typeof url === 'string' ? (
        <div className='pss-audio-preview'>
          <audio className='pss-audio-preview__player' controls preload='metadata' src={url} />
        </div>
      ) : null}
      {isVideo && activeVideoSource && (
        <VideoPosterSelector
          Player={VideoPlayer}
          fileName={editDrawerLabel}
          hasPoster={hasCurrentPoster}
          isProcessing={videoProcessing}
          progress={videoProgress}
          onCancelProcessing={() => videoProcessingAbort.current?.abort()}
          initialCrop={
            currentVideoCrop?.rect && {
              unit: '%',
              x: (currentVideoCrop.rect.left / currentVideoCrop.sourceWidth) * 100,
              y: (currentVideoCrop.rect.top / currentVideoCrop.sourceHeight) * 100,
              width: (currentVideoCrop.rect.width / currentVideoCrop.sourceWidth) * 100,
              height: (currentVideoCrop.rect.height / currentVideoCrop.sourceHeight) * 100,
            }
          }
          initialFocalPoint={
            currentVideoCrop?.point ?? {
              x: typeof focalX.value === 'number' ? focalX.value : (data?.focalX ?? 50),
              y: typeof focalY.value === 'number' ? focalY.value : (data?.focalY ?? 50),
            }
          }
          initialTimestamp={currentPosterTimestamp}
          slug={videoPosterDrawerSlug}
          src={activeVideoSource}
          onCancel={() => {
            posterSelectionGeneration.current++
            videoProcessingAbort.current?.abort()
            closeModal(videoPosterDrawerSlug)
          }}
          onApply={async (frame, point, edits) => {
            const currentFrameSource = activeVideoSource
            if (frame && (!currentFrameSource || frame.source !== currentFrameSource)) {
              throw new Error('The video changed. Select its poster again.')
            }
            if (frame && !savePosterWithDocument)
              throw new Error('Saving posters is unavailable for this collection.')
            const source = selectedFile ?? currentVideoAssetId
            if (edits.rect) {
              if (!frame || !source) throw new Error('The video source is unavailable.')
              const staged = await stageVideoEdit(
                edits,
                {
                  ...frame,
                  blob: frame.blob ?? currentVideoCrop?.frame.blob,
                  selected: frame.selected || currentVideoCrop?.frame.selected === true,
                },
                point,
                source
              )
              if (staged) {
                closeModal(videoPosterDrawerSlug)
                return
              }
            }
            const selectedPoster = frame?.selected
              ? frame
              : currentVideoCrop?.frame.selected
                ? currentVideoCrop.frame
                : undefined
            if (selectedPoster?.blob && currentFrameSource) {
              const posterSource = selectedFile ?? currentVideoAssetId
              if (!posterSource) throw new Error('The video source is unavailable.')
              await stagePoster(
                selectedPoster.blob,
                selectedPoster.timestamp,
                posterSource,
                currentFrameSource
              )
            }
            setPendingVideoCrop(undefined)
            focalX.setValue(point.x)
            focalY.setValue(point.y)
            closeModal(videoPosterDrawerSlug)
          }}
        />
      )}
      {pendingPosterMatchesSource ? (
        <p className='pss-poster-save-notice'>Poster frame selected. Save to apply it.</p>
      ) : null}
      {id != null && !replacingFile && (
        <AssetMetadata
          data={data as SanityMediaDocument | null | undefined}
          onReplace={canReplace && !showPreview ? openFileReplacement : undefined}
          urlActions={
            documentLinks && !showDocument ? (
              <DocumentDownload href={documentLinks.download} />
            ) : undefined
          }
          replaceFileLabel={replaceFileLabel}
          video={videoDetails}
        />
      )}
      {(id == null || replacingFile) && selectedFile ? (
        <AssetMetadata selectedFile={selectedFile} video={videoDetails} />
      ) : null}
      <div className={uploadRootClass} ref={uploadRoot}>
        {replacingFile && !showPreview && id != null ? (
          <div className='pss-file-replacement-actions'>
            <Button
              aria-label='Revert replacement'
              buttonStyle='icon-label'
              icon={<RevertReplacementIcon />}
              iconStyle='none'
              margin={false}
              onClick={openFileReplacement}
              size='medium'
              extraButtonProps={{ title: undefined }}
              tooltip='Revert replacement'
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
        {duplicateId ? (
          <div className='pss-file-copy-action'>
            <CopyToClipboard value={duplicateId} />
          </div>
        ) : null}
      </div>
      {imageEditorSource ? (
        <Drawer Header={null} slug={imageEditDrawerSlug}>
          <div className='pss-image-editor-drawer'>
            {imageProcessing ? (
              <p className='pss-image-editor-status' role='status'>
                Processing cropped image…
              </p>
            ) : null}
            {/* Payload sizes the crop area relative to the editor's parent. */}
            <div
              className='pss-image-editor-body'
              onLoadCapture={(event) => {
                const image = event.target
                if (
                  image instanceof HTMLImageElement &&
                  image.getAttribute('src') === imageEditorSource
                ) {
                  imageEditorDimensions.current = {
                    src: imageEditorSource,
                    width: image.naturalWidth,
                    height: image.naturalHeight,
                  }
                }
              }}
            >
              <AssetEditUpload
                canApply={!imageProcessing}
                drawerSlug={imageEditDrawerSlug}
                key={imageEditorSource}
                fileName={editDrawerLabel}
                fileSrc={imageEditorSource}
                initialCrop={uploadEdits?.crop ?? undefined}
                initialFocalPoint={
                  (previewCrop ? cropEditorFocal : undefined) ??
                  uploadEdits?.focalPoint ?? {
                    x: typeof focalX.value === 'number' ? focalX.value : (data?.focalX ?? 50),
                    y: typeof focalY.value === 'number' ? focalY.value : (data?.focalY ?? 50),
                  }
                }
                onClose={() => {
                  imageProcessingAbort.current?.abort()
                  closeModal(imageEditDrawerSlug)
                }}
                onSave={(edits) => void saveImageEdits(edits)}
                showCrop={uploadConfig.crop !== false}
                showFocalPoint={Boolean(uploadConfig.focalPoint)}
              />
            </div>
          </div>
        </Drawer>
      ) : null}
    </>
  )
}

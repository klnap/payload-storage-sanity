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
import { formatAdminURL, uploadRequiresServerValidation, validateMimeType } from 'payload/shared'
import {
  type ChangeEvent,
  type ComponentType,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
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
import { mediaEndpointPath, SANITY_STORAGE_PATHS } from '@/core/endpointPaths'
import {
  SANITY_STORAGE_I18N_KEYS as K,
  type SanityStorageTranslateFn,
  sanityStorageTranslate,
} from '@/core/i18n'
import { MediaError, mediaErrorText } from '@/core/processing/error'
import { nativeMediaLimit } from '@/core/processing/nativeLimits'
import type { ProcessingMode } from '@/core/processing/options'
import { getSanityAssetFromMedia, getSanityAssetId, getSanityAssetMetadata } from '@/sanity/assets'
import { isPersistedHttpUrl, isSanityCompatibleHost } from '@/sanity/cdn'
import { useMediaTranslation } from '../useMediaTranslation'
import { resolveVideoDimensions } from '../videoDimensions'
import { resolveUploadMediaType } from './assetKind'
import {
  canEditAssetPreview,
  canReplaceAssetFile,
  duplicateMediaIdPlaceholder,
  extractDuplicateMediaId,
  shouldHideNativeUpload,
  shouldRenderAssetPreview,
} from './assetUploadRules'
import { AssetEditUpload } from './editor/AssetEditUpload'
import { type EditorChanges, posterTimestampChanged } from './editor/editorChanges'
import { imageApplyMode, isPendingCropCurrent } from './editor/pendingImageCrop'
import { VideoPosterSelector } from './editor/VideoPosterSelector'
import {
  hasPhysicalImageCrop,
  isImageCrop,
  remapFocalPointToCrop,
  resolvePhysicalImageCrop,
} from './physicalImageCrop'
import { AssetMetadata } from './preview/AssetMetadata'
import { AssetPreview } from './preview/AssetPreview'
import { AudioAssetPreview } from './preview/AudioAssetPreview'
import { DocumentAssetPreview } from './preview/DocumentAssetPreview'
import { documentFormat, resolveDocumentLinks } from './preview/documentPreview'
import { FileAssetPreview } from './preview/FileAssetPreview'
import { ImageAssetPreview, resolveCropRect } from './preview/ImageAssetPreview'
import { RevertReplacementIcon } from './preview/RevertReplacementIcon'
import { useDraftVideoPoster } from './preview/useDraftVideoPoster'
import { useObjectUrl } from './preview/useObjectUrl'
import { VideoAssetPreview, type VideoPreviewPlayerProps } from './preview/VideoAssetPreview'
import { createBrowserPreparation } from './save/browserPreparation'
import { createExternalAssetUploadHandler } from './save/externalAssetUpload'
import { createExternalUploadSender } from './save/externalUploadRequest'
import { MediaSavePreparation } from './save/MediaSavePreparation'
import { trackMediaPreparation } from './save/mediaPreparationStatus'
import { nativePreparation } from './save/nativePreparation'
import {
  executePreparation,
  type PendingImageCrop,
  type PendingVideoEdit,
  type PreparationRuntime,
} from './save/preparationContract'
import {
  createPreparedResults,
  discardStaleResults,
  hasReusableResult,
} from './save/preparedResults'
import { planSavePreparation } from './save/savePlan'
import { createServerPreparation } from './save/serverPreparation'
import { createUploadProgressToast } from './save/uploadProgressToast'
import { normalizeVideoCrop } from './videoCropGeometry'
import { resolveSanityVideoUrl } from './videoUrl'

type UploadConfig = Exclude<SanitizedCollectionConfig['upload'], undefined | boolean>

function asUploadConfig(value: unknown): UploadConfig | null {
  if (value == null || value === true || value === false || typeof value !== 'object') {
    return null
  }
  return value as UploadConfig
}

const previewMimes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/svg+xml',
])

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
  processing,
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
  processing?: Record<'image' | 'video', ProcessingMode>
  VideoPlayer?: ComponentType<VideoPreviewPlayerProps>
} = {}) {
  const { collectionSlug, data, docPermissions, id, initialState, docConfig } = useDocumentInfo()
  const { title: documentTitle, setDocumentTitle } = useDocumentTitle()
  const {
    config: {
      admin: { custom },
      routes: { api: apiRoute },
    },
    getEntityConfig,
  } = useConfig()
  const { setUploadHandler } = useUploadHandlers()
  const { code } = useLocale()
  const { t } = useTranslation()
  const mt = useMediaTranslation()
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
  const [replacingFile, setReplacingFile] = useState(false)
  const [cropEditorFocal, setCropEditorFocal] = useState<{ x: number; y: number }>()
  const preparedResults = useMemo(createPreparedResults, [])
  const drawerImageAbort = useRef<AbortController | undefined>(undefined)
  const imageProcessingAbort = useRef<AbortController | undefined>(undefined)
  const imageSourceRef = useRef<File | string | undefined>(undefined)
  const imageEditorDimensions = useRef<{ src: string; width: number; height: number }>(undefined)
  const [localCropSource, setLocalCropSource] = useState<{
    file: File
    width: number
    height: number
  }>()
  const [stagedCrop, setStagedCrop] = useState<PendingImageCrop>()
  const [pendingVideoEdit, setPendingVideoEdit] = useState<PendingVideoEdit>()
  const warnedPosterFile = useRef<File | undefined>(undefined)
  const [measuredVideo, setMeasuredVideo] = useState<{
    src: string
    dimensions?: { width: number; height: number }
    duration?: number
  }>()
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
  const clientUploadConfig = custom?.sanityStorageUpload as
    | {
        endpoint: string
        maxSizeBytes?: number
        protocolVersion: number
        ticketPath: `/${string}`
      }
    | undefined
  const transportEndpoint = clientUploadConfig?.endpoint
  const uploadProgress = useMemo(
    () =>
      createUploadProgressToast({
        submitting: t('general:submitting'),
        text: (phase, percent) =>
          phase === 'upload'
            ? percent === undefined
              ? t('general:uploading')
              : `${t('general:uploading')} (${percent}%)`
            : percent === undefined
              ? sanityStorageTranslate(t as SanityStorageTranslateFn, K.processing)
              : sanityStorageTranslate(t as SanityStorageTranslateFn, K.processingProgress, {
                  percent: String(percent),
                }),
      }),
    [t]
  )
  const trackPreparation = (controller: AbortController) => {
    const stopTracking = trackMediaPreparation(formRef, controller)
    uploadProgress.begin()
    uploadProgress.progress(undefined, 'processing')
    return () => {
      stopTracking()
      uploadProgress.release()
    }
  }
  const uploadSender = useMemo(
    () => createExternalUploadSender(t as SanityStorageTranslateFn, uploadProgress),
    [t, uploadProgress]
  )
  const transportProtocol = clientUploadConfig?.protocolVersion
  const transportTicketPath = clientUploadConfig?.ticketPath
  useEffect(() => {
    if (!transportEndpoint || !transportProtocol || !transportTicketPath || !collectionSlug) return
    const upload = createExternalAssetUploadHandler({
      collection: collectionSlug,
      documentId: id,
      endpoint: transportEndpoint,
      protocolVersion: transportProtocol,
      sendFile: uploadSender,
      ticketURL: formatAdminURL({ apiRoute, path: transportTicketPath }),
    })
    setUploadHandler({
      collectionSlug,
      handler: async (args) => {
        try {
          return await upload(args)
        } catch (error) {
          // Payload displays the message in the toast and logs the error with its cause.
          const cancelled = error instanceof MediaError && error.key === K.uploadRequestAborted
          throw new Error(mt(cancelled ? K.uploadRequestAborted : K.externalUploadFailed), {
            cause: error instanceof MediaError ? error : undefined,
          })
        }
      },
    })
  }, [
    apiRoute,
    collectionSlug,
    id,
    mt,
    setUploadHandler,
    uploadSender,
    transportEndpoint,
    transportProtocol,
    transportTicketPath,
  ])
  const duplicateId = showError
    ? extractDuplicateMediaId(
        errorMessage,
        mt(K.uploadDuplicateBlock, { existingId: duplicateMediaIdPlaceholder })
      )
    : undefined
  const selectedFile =
    typeof File !== 'undefined' && fileValue instanceof File ? fileValue : undefined
  const selectedFileRef = useRef(selectedFile)
  selectedFileRef.current = selectedFile
  useEffect(() => {
    discardStaleResults(preparedResults, selectedFile)
    return () => {
      videoProcessingAbort.current?.abort()
      imageProcessingAbort.current?.abort()
    }
  }, [preparedResults, selectedFile])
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
    (id == null ? mt(K.fieldAssetTab) : String(id))
  const imageProcessingSource =
    selectedFile ?? (typeof data?.url === 'string' ? data.url : undefined)
  const imageProcessingSourceRef = useRef(imageProcessingSource)
  const localKind = selectedFile?.type.split('/')[0]
  const localPreviewSrc = useObjectUrl(localKind === 'image' ? selectedFile : undefined)
  const localVideoPreviewSrc = useObjectUrl(localKind === 'video' ? selectedFile : undefined)
  const localFilePreviewSrc = useObjectUrl(
    localKind !== 'image' && localKind !== 'video' ? selectedFile : undefined
  )
  const savedEdits = useRef(JSON.stringify(uploadEdits ?? {}))
  const editsBeforeReplace = useRef(uploadEdits)
  const pristineBeforeReplace = useRef(false)
  const dataBeforeReplace = useRef('')
  const savedUpdatedAt = useRef(data?.updatedAt)
  const openNativeEditor = useCallback(() => {
    openModal(imageEditDrawerSlug)
  }, [imageEditDrawerSlug, openModal])
  const openFileReplacement = useCallback(() => {
    setPendingVideoEdit(undefined)
    setStagedCrop(undefined)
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
  const editedSource = selectedFile ?? pendingSourceAssetId
  const activeStagedCrop =
    stagedCrop?.source === editedSource && stagedCrop?.updatedAt === data?.updatedAt
      ? stagedCrop?.upload
      : undefined
  const pendingCrop =
    stagedCrop &&
    !stagedCrop.upload &&
    isPendingCropCurrent(stagedCrop, editedSource, data?.updatedAt)
      ? stagedCrop
      : undefined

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
  const videoEdit =
    pendingVideoEdit?.source === (selectedFile ?? currentVideoAssetId) &&
    pendingVideoEdit?.updatedAt === data?.updatedAt
      ? pendingVideoEdit
      : undefined
  useEffect(() => {
    if (pendingVideoEdit && !videoEdit) setPendingVideoEdit(undefined)
    const canRetry =
      activeStagedCrop ||
      pendingCrop ||
      videoEdit ||
      hasReusableResult(preparedResults, selectedFile)
    if (canRetry && formSubmitted && !formProcessing) setModified(true)
  }, [
    activeStagedCrop,
    pendingCrop,
    videoEdit,
    formProcessing,
    formSubmitted,
    pendingVideoEdit,
    preparedResults,
    selectedFile,
    setModified,
  ])
  const storedPoster = data?.poster
  const persistedPosterSrc =
    !selectedFile && !replacingFile && storedPoster?.sanity?.asset
      ? resolvePublicUrl({ sanity: { asset: storedPoster.sanity.asset } } as SanityMediaDocument, {
          cdnBaseUrl,
        })
      : undefined
  const draftPoster = useDraftVideoPoster(
    videoEdit?.frame?.preview ?? persistedPosterSrc ?? undefined,
    videoEdit
  )
  useEffect(() => {
    if (imageProcessingSourceRef.current !== imageProcessingSource) {
      imageProcessingSourceRef.current = imageProcessingSource
      imageProcessingAbort.current?.abort()
    }
  }, [imageProcessingSource])

  const imageDrawerOpen = Boolean(modalState[imageEditDrawerSlug]?.isOpen)
  useLayoutEffect(() => {
    if (!imageDrawerOpen) return
    return () => drawerImageAbort.current?.abort()
  }, [imageDrawerOpen])

  if (!collectionSlug) return null

  const mime = typeof data?.mimeType === 'string' ? data.mimeType.toLowerCase() : ''
  const publicVideoUrl = resolveSanityVideoUrl(data?.url, cdnBaseUrl)
  const videoUrl =
    serveVideoSource &&
    id != null &&
    currentVideoAssetId?.startsWith('file-') &&
    mime.startsWith('video/')
      ? `${formatAdminURL({ apiRoute, path: mediaEndpointPath(SANITY_STORAGE_PATHS.videoSource, collectionSlug, id) })}?${new URLSearchParams({ asset: currentVideoAssetId })}`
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
    pendingCrop && sourceWidth && sourceHeight
      ? resolveCropRect(pendingCrop.crop, sourceWidth, sourceHeight)
      : hasPendingEdits &&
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
  const saveImageEdits = async (edits: UploadEdits, changes: EditorChanges) => {
    // Do not allow a second Apply (including a focal-only/reset edit) to mutate
    // form state while a previous physical crop is still being prepared.
    if (imageProcessingAbort.current) return
    const cropValue = edits.crop
    if (cropValue != null && !isImageCrop(cropValue)) {
      toast.error(mt(K.uploadInvalidCropUnchanged))
      return
    }
    const crop = isImageCrop(cropValue) ? cropValue : undefined
    const focal = {
      x: typeof edits.focalPoint?.x === 'number' ? edits.focalPoint.x : 50,
      y: typeof edits.focalPoint?.y === 'number' ? edits.focalPoint.y : 50,
    }

    if (!changes.crop) {
      if (!changes.focal) return
      const staged = (activeStagedCrop || pendingCrop) && stagedCrop
      const dimensions = selectedFile
        ? imageEditorDimensions.current
        : { width: savedWidth, height: savedHeight }
      const mapped =
        (staged || previewCrop) && crop && dimensions?.width && dimensions.height
          ? remapFocalPointToCrop(focal, crop, dimensions.width, dimensions.height)
          : focal
      if (staged) setStagedCrop({ ...staged, point: focal })
      if (previewCrop && !staged) {
        setCropEditorFocal(focal)
        updateUploadEdits({ ...uploadEdits, focalPoint: mapped })
      }
      focalX.setValue(mapped.x)
      focalY.setValue(mapped.y)
      setModified(true)
      closeModal(imageEditDrawerSlug)
      return
    }

    if (!hasPhysicalImageCrop(crop)) {
      resetUploadEdits()
      if (processing?.image === 'server') setStagedCrop(undefined)
      setCropEditorFocal(undefined)
      setLocalCropSource(undefined)
      focalX.setValue(focal.x)
      focalY.setValue(focal.y)
      setModified(true)
      closeModal(imageEditDrawerSlug)
      return
    }

    const mode = imageApplyMode({
      serverProcessing: processing?.image === 'server',
      localFile: Boolean(selectedFile),
      nativePipelineCrop: deferLocalImageCrop && !clientUploadConfig && !imageOptimization,
    })
    if (mode === 'pending-crop' && editedSource) {
      // Apply only records the requested crop for the unsaved preview; Save executes it.
      const width = selectedFile ? imageEditorDimensions.current?.width : savedWidth
      const height = selectedFile ? imageEditorDimensions.current?.height : savedHeight
      if (!width || !height) {
        toast.error(mt(K.uploadOriginalImageMissing))
        return
      }
      try {
        const rect = resolvePhysicalImageCrop(crop, width, height)
        const point = remapFocalPointToCrop(
          focal,
          { unit: 'px', x: rect.left, y: rect.top, width: rect.width, height: rect.height },
          width,
          height
        )
        resetUploadEdits()
        setStagedCrop({
          source: editedSource,
          updatedAt: data?.updatedAt,
          rect,
          crop: { ...crop, unit: crop.unit === 'px' ? 'px' : '%' },
          point: focal,
        })
        setLocalCropSource(selectedFile ? { file: selectedFile, width, height } : undefined)
        focalX.setValue(point.x)
        focalY.setValue(point.y)
        setModified(true)
        closeModal(imageEditDrawerSlug)
      } catch (cause) {
        toast.error(mediaErrorText(mt, cause, K.uploadInvalidCrop))
      }
      return
    }

    {
      const localDimensions = imageEditorDimensions.current
      const width = selectedFile ? localDimensions?.width : savedWidth
      const height = selectedFile ? localDimensions?.height : savedHeight
      if (
        !width ||
        !height ||
        (selectedFile ? localDimensions?.src !== localPreviewSrc : !pendingSourceAssetId)
      ) {
        toast.error(mt(K.uploadOriginalImageMissing))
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
        toast.error(mediaErrorText(mt, cause, K.uploadInvalidCrop))
      }
      return
    }
  }
  const replaceFileLabel = mt(K.uploadReplaceFile)
  const canReplace = canReplaceAssetFile(docPermissions?.update, uploadConfig.hideRemoveFile)
  const canEditPreview = id == null || Boolean(docPermissions?.update)
  const hasPreview = shouldRenderAssetPreview(id, previewSrc, replacingFile)
  const currentPosterTimestamp =
    videoEdit?.frame?.timestamp ?? (selectedFile ? 0 : (storedPoster?.timestamp ?? 0))
  const videoDimensions = selectedFile ? undefined : resolveVideoDimensions(data)
  const videoMeasurement = measuredVideo?.src === activeVideoSource ? measuredVideo : undefined
  const storedVideoDuration =
    selectedFile || replacingFile
      ? undefined
      : getSanityAssetMetadata(data as SanityMediaDocument)?.duration
  const videoDetails = isVideo
    ? {
        ...(videoEdit?.rect ?? videoMeasurement?.dimensions ?? videoDimensions),
        duration: videoMeasurement?.duration ?? storedVideoDuration,
      }
    : undefined
  const maxPreparedVideoBytes = Math.min(
    videoMaxOutputBytes ?? Infinity,
    clientUploadConfig?.maxSizeBytes ?? Infinity
  )
  const storedAsset = getSanityAssetFromMedia(data as SanityMediaDocument)
  const storedFilename = [originalFilename, data?.filename].find(
    (name): name is string => typeof name === 'string' && name.length > 0
  )
  const isSelected = (file: File) => selectedFileRef.current === file
  const videoPreparation = {
    activeSource: activeVideoSource,
    isActiveSource: (source: string | undefined) => activeVideoSourceRef.current === source,
    savePosterWithDocument,
    hasStoredPoster: Boolean(persistedPosterSrc),
    currentPosterTimestamp,
  }
  const warnTimecodeOmitted = () => toast.warning(mt(K.videoCropTimecodeOmitted))
  const preparation: PreparationRuntime = {
    engines: {
      browser: createBrowserPreparation({
        translate: mt,
        results: preparedResults,
        selectedFile,
        isSelected,
        image: { optimization: imageOptimization, maxOutputBytes: maxPreparedImageBytes },
        video: {
          ...videoPreparation,
          optimization: videoOptimization,
          maxOutputBytes: maxPreparedVideoBytes,
          acceptsMP4: validateMimeType('video/mp4', uploadConfig.mimeTypes ?? []),
          focalPoint: {
            x: typeof focalX.value === 'number' ? focalX.value : (data?.focalX ?? 50),
            y: typeof focalY.value === 'number' ? focalY.value : (data?.focalY ?? 50),
          },
          measuredDimensions: videoMeasurement?.dimensions,
          filename: storedFilename,
        },
        warnPosterSkipped: (file) => {
          if (warnedPosterFile.current === file) return
          warnedPosterFile.current = file
          toast.warning(mt(K.videoPosterSkipped))
        },
        warnTimecodeOmitted,
      }),
      server: createServerPreparation({
        prepareNative: nativePreparation,
        apiRoute,
        collection: collectionSlug,
        documentId: id,
        transport: clientUploadConfig,
        sendFile: uploadSender,
        selectedFile,
        isSelected,
        storedSource:
          pendingSourceAssetId &&
          typeof storedAsset?.size === 'number' &&
          typeof storedAsset.mimeType === 'string'
            ? {
                assetId: pendingSourceAssetId,
                filename:
                  typeof storedAsset.originalFilename === 'string'
                    ? storedAsset.originalFilename
                    : String(data?.filename ?? 'media'),
                mimeType: storedAsset.mimeType,
                size: storedAsset.size,
              }
            : undefined,
        removeAudio: Boolean((videoOptimization || undefined)?.removeAudio),
        video: videoPreparation,
        rememberStagedCrop: (pending, upload) => setStagedCrop({ ...pending, upload }),
        warnTimecodeOmitted,
      }),
    },
    slots: { image: imageProcessingAbort, video: videoProcessingAbort },
    track: trackPreparation,
    progress: (fraction, phase) => uploadProgress.progress(fraction, phase),
  }
  const documentLinks =
    uploadMediaType === 'file' && id != null && !replacingFile && !selectedFile && data
      ? resolveDocumentLinks(data as SanityMediaDocument, cdnBaseUrl)
      : undefined
  const documentFilename =
    selectedFile?.name ||
    (typeof originalFilename === 'string' && originalFilename
      ? originalFilename
      : typeof data?.filename === 'string'
        ? data.filename
        : editDrawerLabel)
  const documentPreviewSrc = documentLinks?.preview ?? localFilePreviewSrc
  const documentDownloadSrc = documentLinks?.download ?? localFilePreviewSrc
  const previewFormat =
    (documentLinks || selectedFile) &&
    documentFormat(
      selectedFile?.type || mime,
      documentFilename.includes('.')
        ? documentFilename
        : documentPreviewSrc
          ? new URL(documentPreviewSrc).pathname
          : documentFilename
    )
  const showDocument = Boolean(documentPreviewSrc && previewFormat)
  const documentOpenLink =
    documentLinks && new URL(documentLinks.preview).origin !== window.location.origin
      ? { label: mt(K.documentPreviewOpen), href: documentLinks.preview }
      : undefined
  const isImage = uploadMediaType === 'image'
  const hasDetailRecord = id != null && !replacingFile
  const showPreview = isVideo
    ? Boolean(activeVideoSource) || hasDetailRecord
    : isImage
      ? Boolean(localPreviewSrc) || hasPreview || hasDetailRecord
      : isAudio
        ? Boolean(localFilePreviewSrc) || hasDetailRecord
        : showDocument || Boolean(selectedFile) || hasDetailRecord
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
      {(activeStagedCrop ||
        pendingCrop ||
        videoEdit?.rect ||
        videoEdit?.frame ||
        savePosterWithDocument ||
        videoOptimization ||
        imageOptimization) && (
        <MediaSavePreparation
          prepare={(file, hasPosterDraft) =>
            executePreparation(
              {
                plan: planSavePreparation({
                  busy: Boolean(videoProcessingAbort.current || imageProcessingAbort.current),
                  submitted: file,
                  selectedFile,
                  stagedUploadReady: Boolean(activeStagedCrop),
                  pendingImageCrop: Boolean(pendingCrop),
                  pendingVideoEdit: Boolean(videoEdit?.rect || videoEdit?.frame),
                  staleStagedCrop: Boolean(stagedCrop && stagedCrop.source === editedSource),
                  processing,
                  imageOptimization: Boolean(imageOptimization),
                  videoOptimization: videoOptimization || undefined,
                  hasPosterDraft,
                  unsupportedByNative: (candidate) =>
                    candidate.size > nativeMediaLimit(candidate.type) ||
                    uploadRequiresServerValidation({
                      allowRestrictedFileTypes: uploadConfig.allowRestrictedFileTypes,
                      filename: candidate.name,
                      mimeType: candidate.type,
                    }),
                }),
                submitted: file,
                stagedUpload: activeStagedCrop,
                pendingImageCrop: pendingCrop,
                videoEdit,
                videoEngine: processing?.video ?? 'browser',
                hasPosterDraft,
              },
              preparation
            )
          }
        />
      )}
      {titleInput && (
        <div className='pss-asset-title'>
          <AssetTitleInput label={mt(K.fieldAssetTitleLabel)} />
        </div>
      )}
      {showPreview ? (
        <AssetPreview.Root
          actions={{
            edit:
              canEditPreview &&
              isImage &&
              (localPreviewSrc ?? previewSrc) &&
              canEditAssetPreview(
                localPreviewSrc ? selectedFile?.type === 'image/svg+xml' : isSVG,
                uploadConfig
              )
                ? { label: mt(K.uploadEditImage), onClick: openNativeEditor }
                : canEditPreview && isVideo && activeVideoSource
                  ? {
                      label: mt(K.uploadEditVideoPoster),
                      onClick: () => openModal(videoPosterDrawerSlug),
                    }
                  : undefined,
            replace:
              (id != null ? canReplace : !uploadConfig.hideRemoveFile) &&
              (Boolean(selectedFile) ||
                Boolean(previewSrc) ||
                Boolean(activeVideoSource) ||
                hasDetailRecord)
                ? {
                    label:
                      replacingFile && id != null
                        ? mt(K.uploadRevertReplacement)
                        : replaceFileLabel,
                    onClick: openFileReplacement,
                    revert: replacingFile && id != null,
                  }
                : undefined,
            open: showDocument ? documentOpenLink : undefined,
            download:
              documentDownloadSrc && previewFormat
                ? {
                    label: mt(K.documentPreviewDownload),
                    href: documentDownloadSrc,
                  }
                : undefined,
          }}
        >
          <AssetPreview.Frame>
            <AssetPreview.Actions>
              <AssetPreview.ActionGroup>
                <AssetPreview.Edit />
                <AssetPreview.Open />
                <AssetPreview.Download />
              </AssetPreview.ActionGroup>
              <AssetPreview.ActionGroup>
                <AssetPreview.Replace />
              </AssetPreview.ActionGroup>
            </AssetPreview.Actions>
            <AssetPreview.Content>
              {isImage ? (
                <ImageAssetPreview
                  alt={
                    localPreviewSrc
                      ? selectedFile?.name || mt(K.uploadAssetPreview)
                      : resolveLocalizedAlt(data?.alt, { locale: code }) ||
                        data?.filename ||
                        mt(K.uploadAssetPreview)
                  }
                  height={
                    activeStagedCrop?.preview?.height ??
                    (localPreviewSrc ? undefined : sourceHeight)
                  }
                  crop={previewCrop}
                  lqip={localPreviewSrc ? undefined : lqip}
                  src={activeStagedCrop?.preview?.url ?? localPreviewSrc ?? previewSrc}
                  width={
                    activeStagedCrop?.preview?.width ?? (localPreviewSrc ? undefined : sourceWidth)
                  }
                />
              ) : isVideo ? (
                <VideoAssetPreview
                  key={`${activeVideoSource}:${videoEdit?.revision ?? 0}:${draftPoster ?? ''}`}
                  dimensions={videoDimensions}
                  draftCrop={videoEdit}
                  draftFocal={
                    videoEdit && {
                      x: typeof focalX.value === 'number' ? focalX.value : 50,
                      y: typeof focalY.value === 'number' ? focalY.value : 50,
                      edited: Boolean(videoEdit.focalEdited),
                    }
                  }
                  onLoadedMetadata={({ currentTarget }) => {
                    if (!activeVideoSource) return
                    const { videoWidth: width, videoHeight: height, duration } = currentTarget
                    setMeasuredVideo({
                      src: activeVideoSource,
                      dimensions: width > 0 && height > 0 ? { width, height } : undefined,
                      duration: Number.isFinite(duration) && duration >= 0 ? duration : undefined,
                    })
                  }}
                  Player={VideoPlayer}
                  poster={draftPoster}
                  preload={draftPoster && (videoEdit || videoDimensions) ? 'none' : 'metadata'}
                  src={activeVideoSource}
                />
              ) : showDocument && documentPreviewSrc && previewFormat ? (
                <DocumentAssetPreview
                  key={`${previewFormat}:${documentPreviewSrc}`}
                  filename={documentFilename}
                  format={previewFormat}
                  external={Boolean(documentLinks)}
                  preview={documentPreviewSrc}
                />
              ) : isAudio ? (
                <AudioAssetPreview
                  src={
                    localFilePreviewSrc ?? (safeUrl && typeof url === 'string' ? url : undefined)
                  }
                />
              ) : (
                <FileAssetPreview filename={documentFilename} />
              )}
            </AssetPreview.Content>
          </AssetPreview.Frame>
          <AssetPreview.Footer>
            {id != null && !replacingFile ? (
              <AssetMetadata
                data={data as SanityMediaDocument | null | undefined}
                video={videoDetails}
              />
            ) : selectedFile ? (
              <AssetMetadata selectedFile={selectedFile} video={videoDetails} />
            ) : null}
          </AssetPreview.Footer>
        </AssetPreview.Root>
      ) : null}
      {isVideo && activeVideoSource && (
        <VideoPosterSelector
          Player={VideoPlayer}
          fileName={editDrawerLabel}
          poster={persistedPosterSrc ?? undefined}
          videoMetadata={{
            dimensions: videoMeasurement?.dimensions ?? videoDimensions,
            duration: videoMeasurement?.duration ?? storedVideoDuration,
          }}
          isProcessing={formProcessing}
          pendingFrame={videoEdit?.frame}
          initialCrop={
            videoEdit?.rect && {
              unit: 'px',
              x: videoEdit.rect.left,
              y: videoEdit.rect.top,
              width: videoEdit.rect.width,
              height: videoEdit.rect.height,
            }
          }
          initialFocalPoint={
            videoEdit?.point ?? {
              x: typeof focalX.value === 'number' ? focalX.value : (data?.focalX ?? 50),
              y: typeof focalY.value === 'number' ? focalY.value : (data?.focalY ?? 50),
            }
          }
          initialTimestamp={currentPosterTimestamp}
          slug={videoPosterDrawerSlug}
          src={activeVideoSource}
          onCancel={() => closeModal(videoPosterDrawerSlug)}
          onApply={(frame, point, edits, changes) => {
            if (activeVideoSourceRef.current !== activeVideoSource)
              throw new MediaError(K.uploadPosterSourceChanged)
            if (frame && !savePosterWithDocument) throw new MediaError(K.uploadPosterUnavailable)
            const nextFrame = frame
              ? posterTimestampChanged(
                  frame.timestamp,
                  storedPoster?.timestamp ?? 0,
                  Boolean(persistedPosterSrc)
                )
                ? frame
                : undefined
              : videoEdit?.frame
            const rect =
              changes.crop && edits.rect
                ? normalizeVideoCrop(edits.rect, edits.sourceWidth, edits.sourceHeight)
                : changes.crop
                  ? undefined
                  : videoEdit?.rect
            const source = selectedFile ?? currentVideoAssetId
            if ((rect || nextFrame) && !source)
              throw new MediaError(K.uploadPosterSourceUnavailable)
            setPendingVideoEdit(
              source && (rect || nextFrame || changes.focal || videoEdit?.focalEdited)
                ? {
                    ...edits,
                    rect,
                    frame: nextFrame,
                    point,
                    source,
                    updatedAt: data?.updatedAt,
                    focalEdited: changes.focal || videoEdit?.focalEdited,
                    revision: (videoEdit?.revision ?? 0) + (changes.crop || frame ? 1 : 0),
                  }
                : undefined
            )
            const focal = rect
              ? remapFocalPointToCrop(
                  point,
                  { unit: 'px', x: rect.left, y: rect.top, width: rect.width, height: rect.height },
                  edits.sourceWidth,
                  edits.sourceHeight
                )
              : point
            focalX.setValue(focal.x)
            focalY.setValue(focal.y)
            setModified(true)
            closeModal(videoPosterDrawerSlug)
          }}
        />
      )}
      <div className={uploadRootClass} ref={uploadRoot}>
        {replacingFile && !showPreview && id != null ? (
          <div className='pss-file-replacement-actions'>
            <Button
              aria-label={mt(K.uploadRevertReplacement)}
              buttonStyle='icon-label'
              icon={<RevertReplacementIcon />}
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
        {duplicateId ? (
          <div className='pss-file-copy-action'>
            <CopyToClipboard value={duplicateId} />
          </div>
        ) : null}
      </div>
      {imageEditorSource ? (
        <Drawer className='pss-media-editor-drawer' Header={null} slug={imageEditDrawerSlug}>
          <div className='pss-image-editor-drawer'>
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
                drawerSlug={imageEditDrawerSlug}
                key={imageEditorSource}
                fileName={editDrawerLabel}
                fileSrc={imageEditorSource}
                initialCrop={
                  ((activeStagedCrop || pendingCrop) && stagedCrop ? stagedCrop.crop : undefined) ??
                  uploadEdits?.crop ??
                  undefined
                }
                initialFocalPoint={
                  ((activeStagedCrop || pendingCrop) && stagedCrop
                    ? stagedCrop.point
                    : undefined) ??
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
                onSave={(edits, changes) => void saveImageEdits(edits, changes)}
                showCrop={uploadConfig.crop !== false}
                showFocalPoint={Boolean(uploadConfig.focalPoint)}
                waitForImage
              />
            </div>
          </div>
        </Drawer>
      ) : null}
    </>
  )
}

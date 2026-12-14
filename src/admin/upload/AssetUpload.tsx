'use client'

import {
  Button,
  CopyToClipboard,
  TextInput,
  toast,
  Upload,
  useConfig,
  useDocumentInfo,
  useDocumentTitle,
  useDrawerSlug,
  useField,
  useForm,
  useFormProcessing,
  useFormSubmitted,
  useLocale,
  useModal,
} from '@payloadcms/ui'
import type { ClientCollectionConfig, SanitizedCollectionConfig } from 'payload'
import { uploadRequiresServerValidation, validateMimeType } from 'payload/shared'
import {
  type ChangeEvent,
  type ComponentType,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { resolvePublicUrl } from '@/assets/delivery'
import type { SanityMediaDocument } from '@/assets/document'
import { resolveLocalizedAlt } from '@/assets/projection/resolveLocalizedAlt'
import type {
  ResolvedImageOptimization,
  ResolvedVideoOptimization,
} from '@/core/config/assetOptimization'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { nativeMediaLimit } from '@/core/processing/nativeLimits'
import type { ProcessingMode } from '@/core/processing/options'
import { getSanityAssetFromMedia, getSanityAssetMetadata } from '@/sanity/assets'
import { useMediaTranslation } from '../useMediaTranslation'
import { resolveVideoDimensions } from '../videoDimensions'
import { resolveUploadMediaType } from './assetKind'
import {
  canEditAssetPreview,
  canReplaceAssetFile,
  duplicateMediaIdPlaceholder,
  extractDuplicateMediaId,
  previewEditAction,
  resolveUploadPreviewState,
  shouldRenderAssetPreview,
  uploadRootClassName,
} from './assetUploadRules'
import { MediaEditorDrawer } from './editor/MediaEditorDrawer'
import { useImageEditSession } from './editor/useImageEditSession'
import { planVideoEdit } from './editor/videoEditPlan'
import { AssetMetadata } from './preview/AssetMetadata'
import { AssetPreview } from './preview/AssetPreview'
import { AudioAssetPreview } from './preview/AudioAssetPreview'
import { resolveAmbientBackdrop } from './preview/ambientBackdrop'
import { DocumentAssetPreview } from './preview/DocumentAssetPreview'
import { resolveDocumentLinks } from './preview/documentPreview'
import { FileAssetPreview } from './preview/FileAssetPreview'
import { ImageAssetPreview } from './preview/ImageAssetPreview'
import { RevertReplacementIcon } from './preview/RevertReplacementIcon'
import { useDraftVideoPoster } from './preview/useDraftVideoPoster'
import { useObjectUrl } from './preview/useObjectUrl'
import { VideoAssetPreview, type VideoPreviewPlayerProps } from './preview/VideoAssetPreview'
import { createBrowserPreparation } from './save/browserPreparation'
import { MediaSavePreparation } from './save/MediaSavePreparation'
import { trackMediaPreparation } from './save/mediaPreparationStatus'
import { nativePreparation } from './save/nativePreparation'
import {
  executePreparation,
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
import {
  type ClientUploadConfig,
  useExternalUploadTransport,
} from './save/useExternalUploadTransport'
import {
  resolveDocumentPreview,
  resolveSavedImage,
  resolveSavedVideoUrl,
} from './uploadPreviewSources'
import { useFileReplacement } from './useFileReplacement'

const ImageEditor = lazy(() =>
  import('./editor/ImageEditor').then(({ ImageEditor }) => ({ default: ImageEditor }))
)
const VideoPosterEditor = lazy(() =>
  import('./editor/VideoPosterSelector').then(({ VideoPosterEditor }) => ({
    default: VideoPosterEditor,
  }))
)

type UploadConfig = Exclude<SanitizedCollectionConfig['upload'], undefined | boolean>

function asUploadConfig(value: unknown): UploadConfig | null {
  if (value == null || value === true || value === false || typeof value !== 'object') {
    return null
  }
  return value as UploadConfig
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
  /** @deprecated Admin crops use the selected processing engine. */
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
  const { code } = useLocale()
  const mt = useMediaTranslation()
  const { formRef, setModified } = useForm()
  const { openModal, closeModal } = useModal()
  const imageEditDrawerSlug = useDrawerSlug('sanity-image-edit')
  const videoPosterDrawerSlug = useDrawerSlug('sanity-video-poster')
  const { value: titleValue } = useField<string>({ path: 'title' })
  const focalX = useField<number>({ path: 'focalX' })
  const focalY = useField<number>({ path: 'focalY' })
  const formProcessing = useFormProcessing()
  const formSubmitted = useFormSubmitted()
  const preparedResults = useMemo(createPreparedResults, [])
  const [previewOrigin, setPreviewOrigin] = useState<string>()
  useEffect(() => setPreviewOrigin(window.location.origin), [])
  const [pendingVideoEdit, setPendingVideoEdit] = useState<PendingVideoEdit>()
  const warnedPosterFile = useRef<File | undefined>(undefined)
  const [measuredVideo, setMeasuredVideo] = useState<{
    src: string
    dimensions?: { width: number; height: number }
    duration?: number
  }>()
  const videoProcessingAbort = useRef<AbortController | undefined>(undefined)
  const activeVideoSourceRef = useRef<string | undefined>(undefined)
  const {
    errorMessage,
    setValue: setFileValue,
    showError,
    value: fileValue,
  } = useField<File | null>({ path: 'file' })
  const clientUploadConfig = custom?.sanityStorageUpload as ClientUploadConfig | undefined
  const { progress: uploadProgress, sender: uploadSender } = useExternalUploadTransport({
    apiRoute,
    collectionSlug,
    config: clientUploadConfig,
    documentId: id,
  })
  const trackPreparation = (controller: AbortController) => {
    const stopTracking = trackMediaPreparation(formRef, controller)
    uploadProgress.begin()
    uploadProgress.progress(undefined, 'processing')
    return () => {
      stopTracking()
      uploadProgress.release()
    }
  }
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
  const mime = typeof data?.mimeType === 'string' ? data.mimeType.toLowerCase() : ''
  const { editorSource, isSVG, lqip, previewSrc, safeUrl, url } = resolveSavedImage({
    cdnBaseUrl,
    data,
    mime,
  })
  const imageEditorSource = localPreviewSrc ?? editorSource
  const localVideoPreviewSrc = useObjectUrl(localKind === 'video' ? selectedFile : undefined)
  const localFilePreviewSrc = useObjectUrl(
    localKind !== 'image' && localKind !== 'video' ? selectedFile : undefined
  )
  const {
    activeStagedCrop,
    applyEdits: saveImageEdits,
    editedSource,
    initialCrop: imageEditorCrop,
    initialFocalPoint: imageEditorFocalPoint,
    pendingCrop,
    isCurrentCrop,
    previewCrop,
    processingAbort: imageProcessingAbort,
    rememberEditorSize,
    setStagedCrop,
    sourceAssetId: pendingSourceAssetId,
    sourceHeight,
    sourceWidth,
    stagedCrop,
  } = useImageEditSession({
    closeEditor: () => closeModal(imageEditDrawerSlug),
    editorSource: imageEditorSource,
    selectedFile,
  })
  useEffect(() => {
    discardStaleResults(preparedResults, selectedFile)
    return () => {
      videoProcessingAbort.current?.abort()
      imageProcessingAbort.current?.abort()
    }
  }, [imageProcessingAbort, preparedResults, selectedFile])
  const openNativeEditor = useCallback(() => {
    openModal(imageEditDrawerSlug)
  }, [imageEditDrawerSlug, openModal])
  const discardPendingEdits = useCallback(() => {
    setPendingVideoEdit(undefined)
    setStagedCrop(undefined)
    videoProcessingAbort.current?.abort()
    imageProcessingAbort.current?.abort()
  }, [imageProcessingAbort, setStagedCrop])
  const {
    replacing: replacingFile,
    root: uploadRoot,
    toggle: openFileReplacement,
    uploadKey,
  } = useFileReplacement({
    documentId: id,
    onStart: discardPendingEdits,
    selectedFile,
    setFileValue,
    updatedAt: data?.updatedAt,
  })

  const entityConfig =
    typeof collectionSlug === 'string' ? getEntityConfig({ collectionSlug }) : null
  const uploadConfig =
    asUploadConfig(
      docConfig && 'upload' in docConfig ? (docConfig as ClientCollectionConfig).upload : undefined
    ) ??
    asUploadConfig(entityConfig && 'upload' in entityConfig ? entityConfig.upload : undefined) ??
    ({} as UploadConfig)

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
  }, [imageProcessingAbort, imageProcessingSource])

  if (!collectionSlug) return null

  const videoUrl = resolveSavedVideoUrl({
    apiRoute,
    assetId: currentVideoAssetId,
    cdnBaseUrl,
    collectionSlug,
    data,
    documentId: id,
    mime,
    serveSource: serveVideoSource,
  })
  const activeVideoSource = selectedFile
    ? localVideoPreviewSrc
    : replacingFile
      ? undefined
      : videoUrl
  activeVideoSourceRef.current = activeVideoSource
  const uploadMediaType = resolveUploadMediaType(selectedFile, mime)
  const isVideo = uploadMediaType === 'video'
  const isAudio = uploadMediaType === 'audio'
  const maxPreparedImageBytes = Math.min(
    imageMaxOutputBytes ?? Infinity,
    clientUploadConfig?.maxSizeBytes ?? Infinity
  )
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
        image: {
          optimization: imageOptimization,
          maxOutputBytes: maxPreparedImageBytes,
          storedSource:
            !selectedFile && editorSource && pendingSourceAssetId
              ? {
                  id: pendingSourceAssetId,
                  url: editorSource,
                  filename: storedFilename ?? 'image',
                  mimeType: mime,
                }
              : undefined,
          isCurrentCrop,
        },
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
  const documentPreview = resolveDocumentPreview({
    links: documentLinks,
    localSrc: localFilePreviewSrc,
    mime,
    origin: previewOrigin,
    selectedFile,
    storedFilename:
      typeof originalFilename === 'string' && originalFilename
        ? originalFilename
        : typeof data?.filename === 'string'
          ? data.filename
          : editDrawerLabel,
  })
  const showDocument = documentPreview.show
  const isImage = uploadMediaType === 'image'
  const ambientBackdrop =
    (isImage && !isSVG) || isVideo
      ? resolveAmbientBackdrop({
          kind: isVideo ? 'video' : 'image',
          lqip: localPreviewSrc ? undefined : lqip,
          image: localPreviewSrc ?? previewSrc,
          poster: draftPoster,
          mime: selectedFile ? selectedFile.type : mime,
          hasAlpha: selectedFile
            ? undefined
            : getSanityAssetMetadata(data as SanityMediaDocument)?.hasAlpha,
        })
      : undefined
  const hasDetailRecord = id != null && !replacingFile
  const editAction = previewEditAction({
    canEdit: canEditPreview,
    imageEditable:
      Boolean(localPreviewSrc ?? previewSrc) &&
      canEditAssetPreview(
        localPreviewSrc ? selectedFile?.type === 'image/svg+xml' : isSVG,
        uploadConfig
      ),
    kind: uploadMediaType,
    videoSource: Boolean(activeVideoSource),
  })
  const { show: showPreview, hideNativeUpload } = resolveUploadPreviewState({
    kind: uploadMediaType,
    hasDetailRecord,
    selected: Boolean(selectedFile),
    localImage: Boolean(localPreviewSrc),
    localVideo: Boolean(localVideoPreviewSrc),
    localFile: Boolean(localFilePreviewSrc),
    savedImage: hasPreview,
    videoSource: Boolean(activeVideoSource),
    document: showDocument,
    selectedMimeType: selectedFile?.type,
  })
  const uploadRootClass = uploadRootClassName({
    duplicate: Boolean(duplicateId),
    hideNativeUpload,
    show: showPreview,
  })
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
            edit: editAction
              ? {
                  label: mt(editAction === 'image' ? K.uploadEditImage : K.uploadEditVideoPoster),
                  onClick:
                    editAction === 'image'
                      ? openNativeEditor
                      : () => openModal(videoPosterDrawerSlug),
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
            open:
              showDocument && documentPreview.openHref
                ? { label: mt(K.documentPreviewOpen), href: documentPreview.openHref }
                : undefined,
            download:
              documentPreview.downloadSrc && documentPreview.format
                ? {
                    label: mt(K.documentPreviewDownload),
                    href: documentPreview.downloadSrc,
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
            <AssetPreview.Content backdrop={ambientBackdrop}>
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
                  preload={draftPoster ? 'none' : 'metadata'}
                  src={activeVideoSource}
                />
              ) : showDocument && documentPreview.previewSrc && documentPreview.format ? (
                <DocumentAssetPreview
                  key={`${documentPreview.format}:${documentPreview.previewSrc}`}
                  filename={documentPreview.filename}
                  format={documentPreview.format}
                  external={Boolean(documentLinks)}
                  preview={documentPreview.previewSrc}
                />
              ) : isAudio ? (
                <AudioAssetPreview
                  src={
                    localFilePreviewSrc ?? (safeUrl && typeof url === 'string' ? url : undefined)
                  }
                />
              ) : (
                <FileAssetPreview filename={documentPreview.filename} />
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
        <MediaEditorDrawer
          close={() => closeModal(videoPosterDrawerSlug)}
          error={K.uploadVideoCannotPlay}
          label={editDrawerLabel}
          loading={K.uploadVideoLoading}
          slug={videoPosterDrawerSlug}
          source={activeVideoSource}
        >
          <VideoPosterEditor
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
              const { pending, focal } = planVideoEdit({
                frame,
                point,
                edits,
                changes,
                sourceChanged: activeVideoSourceRef.current !== activeVideoSource,
                savePosterWithDocument,
                storedPosterTimestamp: storedPoster?.timestamp ?? 0,
                hasStoredPoster: Boolean(persistedPosterSrc),
                current: videoEdit,
                source: selectedFile ?? currentVideoAssetId,
                updatedAt: data?.updatedAt,
              })
              setPendingVideoEdit(pending)
              focalX.setValue(focal.x)
              focalY.setValue(focal.y)
              setModified(true)
              closeModal(videoPosterDrawerSlug)
            }}
          />
        </MediaEditorDrawer>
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
        <MediaEditorDrawer
          close={() => closeModal(imageEditDrawerSlug)}
          error={K.uploadImageUnavailable}
          label={editDrawerLabel}
          loading={K.uploadImageLoading}
          slug={imageEditDrawerSlug}
          source={imageEditorSource}
        >
          <ImageEditor
            initialCrop={imageEditorCrop}
            initialFocalPoint={imageEditorFocalPoint}
            label={editDrawerLabel}
            onClose={() => closeModal(imageEditDrawerSlug)}
            onSave={saveImageEdits}
            onSourceLoad={rememberEditorSize}
            showCrop={uploadConfig.crop !== false}
            showFocalPoint={Boolean(uploadConfig.focalPoint)}
            slug={imageEditDrawerSlug}
            source={imageEditorSource}
          />
        </MediaEditorDrawer>
      ) : null}
    </>
  )
}

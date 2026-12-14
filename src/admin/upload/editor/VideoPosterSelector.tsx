'use client'

import { toast } from '@payloadcms/ui'
import type { UploadEdits } from 'payload'
import {
  type ComponentType,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { isMediaCancellation, mediaErrorText } from '@/core/processing/error'
import { useMediaTranslation } from '../../useMediaTranslation'
import { VideoAssetPreview, type VideoPreviewPlayerProps } from '../preview/VideoAssetPreview'
import type { VideoCropRect } from '../videoCrop'
import { posterPreviewLayout } from '../videoCropGeometry'
import { drawVideoFrame } from '../videoFrame'
import { AssetEditUpload } from './AssetEditUpload'
import {
  createPosterPreviewQueue,
  type EditorChanges,
  posterTimestampChanged,
  videoEditorOperation,
} from './editorChanges'
import { MediaEditorStatus } from './MediaEditorDrawer'
import { nearestStripIndex } from './posterStrip'
import { parsePosterTime } from './posterTime'
import { useHiddenPosterVideo, usePosterStrip, useSizingImageSrc } from './useVideoPosterSources'
import { PosterFrameSidebar } from './VideoPosterControls'
import { captureFrame, paintCanvas, seekFrame } from './videoPosterFrames'
import {
  type FrameDimensions,
  getVideoCrop,
  type PosterFrame,
  posterTimeline,
  resolveCropOutput,
  selectPreviews,
  timelineReadout,
} from './videoPosterModel'

export type ConfirmedPosterFrame = {
  preview?: HTMLCanvasElement
  timestamp: number
  source: string
}

type FocalPoint = { x: number; y: number }

// Payload renders an <img> before the video metadata is available.
const EMPTY_FRAME_SRC =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
const PREVIEW_MAX_EDGE = 960

export type VideoEditorEdits = {
  rect?: VideoCropRect
  sourceWidth: number
  sourceHeight: number
}

type VideoPosterSelectorProps = {
  Player?: ComponentType<VideoPreviewPlayerProps>
  fileName: string
  poster?: string
  pendingFrame?: ConfirmedPosterFrame
  videoMetadata?: { dimensions?: FrameDimensions; duration?: number }
  isProcessing?: boolean
  initialCrop?: UploadEdits['crop']
  initialFocalPoint: FocalPoint
  initialTimestamp: number
  onApply: (
    frame: ConfirmedPosterFrame | undefined,
    focalPoint: FocalPoint,
    edits: VideoEditorEdits,
    changes: EditorChanges
  ) => void | Promise<void>
  onCancel: () => void
  slug: string
  src: string
}

const SCRUB_COMMIT_MS = 150

export function VideoPosterEditor({
  Player,
  fileName,
  poster,
  pendingFrame,
  videoMetadata,
  isProcessing,
  initialCrop,
  initialFocalPoint,
  initialTimestamp,
  onApply,
  onCancel,
  slug,
  src,
}: VideoPosterSelectorProps) {
  const mt = useMediaTranslation()
  const posterPreviewRef = useRef<HTMLCanvasElement>(null)
  const editorRef = useRef<HTMLDivElement>(null)
  const [previewQueue] = useState(createPosterPreviewQueue)
  const scrubPointer = useRef<number | null>(null)
  const scrubTarget = useRef<number | undefined>(undefined)
  const mainPlaying = useRef(false)
  const requestedScrub = useRef<number | undefined>(undefined)
  const scrubTimer = useRef<number | undefined>(undefined)
  const cancelWait = useRef<(() => void) | undefined>(undefined)
  const [playhead, setPlayhead] = useState<number>()
  const [length, setLength] = useState(videoMetadata?.duration ?? 0)
  const [selection, setSelection] = useState<number>()
  const [previewHost, setPreviewHost] = useState<HTMLElement | null>(null)
  const [dimensions, setDimensions] = useState(videoMetadata?.dimensions)
  const [editorCrop, setEditorCrop] = useState<UploadEdits['crop']>()
  const cropImageSrc = useSizingImageSrc(dimensions)
  const [loadedCropImageSrc, setLoadedCropImageSrc] = useState<string>()
  const [posterLoaded, setPosterLoaded] = useState<string>()
  const [initialized, setInitialized] = useState(false)
  const [initializationFailed, setInitializationFailed] = useState(false)
  const [sampling, setSampling] = useState(false)
  const [sidebar, setSidebar] = useState<HTMLElement | null>(null)
  const [frame, setFrame] = useState<PosterFrame>()
  const [scrubbing, setScrubbing] = useState(false)
  const [entryText, setEntryText] = useState<string>()
  const [applying, setApplying] = useState(false)
  const applyingRef = useRef(false)
  const { video: posterVideo, failed: videoFailed } = useHiddenPosterVideo(src)
  const strip = usePosterStrip(sampling ? src : undefined, length, mainPlaying, scrubTarget)
  const hasCropImage = Boolean(cropImageSrc)
  const { lastTimestamp, initialPosition, position } = posterTimeline({
    length,
    initialTimestamp,
    selection,
  })
  const posterChanged = posterTimestampChanged(
    selection,
    initialPosition,
    Boolean(poster || pendingFrame)
  )
  const { selectedPreview, visiblePreview } = selectPreviews({
    frame,
    pendingFrame,
    position,
    posterChanged,
  })
  const layout = dimensions
    ? posterPreviewLayout(resolveCropOutput(editorCrop, dimensions), dimensions)
    : undefined
  const showingVideoFrame = playhead !== undefined || Boolean(visiblePreview)
  const { currentTime, progress } = timelineReadout({ playhead, position, lastTimestamp })
  const finalizedPoster = !showingVideoFrame && poster
  const resourcesReady = Boolean(
    cropImageSrc &&
      loadedCropImageSrc === cropImageSrc &&
      sidebar &&
      previewHost &&
      length > 0 &&
      posterVideo &&
      (visiblePreview || (finalizedPoster && posterLoaded === finalizedPoster))
  )
  const failed = videoFailed || initializationFailed
  const initializing = !initialized
  const canSelectFrame = lastTimestamp > 0 && !applying && !isProcessing
  const canApply = initialized && !scrubbing && !applying && !isProcessing

  useLayoutEffect(() => {
    if (resourcesReady && !failed) setInitialized(true)
  }, [resourcesReady, failed])

  useEffect(() => {
    if (!scrubbing) return

    const finishScrub = () => {
      scrubPointer.current = null
      setScrubbing(false)
    }
    const finishPointer = (event: PointerEvent) => {
      if (event.pointerId === scrubPointer.current) finishScrub()
    }
    // A drag can end outside the range input or the window.
    window.addEventListener('pointerup', finishPointer, true)
    window.addEventListener('pointercancel', finishPointer, true)
    window.addEventListener('blur', finishScrub)
    return () => {
      window.removeEventListener('pointerup', finishPointer, true)
      window.removeEventListener('pointercancel', finishPointer, true)
      window.removeEventListener('blur', finishScrub)
    }
  }, [scrubbing])

  useEffect(() => {
    if (!posterVideo) return
    const { videoWidth: width, videoHeight: height, duration } = posterVideo
    if (Number.isFinite(duration)) setLength(duration)
    if (width > 0 && height > 0) setDimensions({ width, height })
    else setInitializationFailed(true)
  }, [posterVideo])

  // The canvas lives in the sidebar portal, which mounts after the dimensions are known.
  // biome-ignore lint/correctness/useExhaustiveDependencies: sidebar only signals that the canvas exists
  useLayoutEffect(() => {
    const target = posterPreviewRef.current
    if (!target || !visiblePreview || playhead !== undefined) return
    paintCanvas(target, visiblePreview)
  }, [playhead, visiblePreview, sidebar])

  useEffect(() => {
    setPreviewHost(
      editorRef.current?.querySelector<HTMLElement>('.edit-upload__focal-wrapper') ?? null
    )
  }, [])

  useEffect(() => {
    setSidebar(
      hasCropImage
        ? (editorRef.current?.querySelector<HTMLElement>('.edit-upload__sidebar') ?? null)
        : null
    )
  }, [hasCropImage])

  const cancelPreview = useCallback(() => {
    previewQueue.invalidate()
    cancelWait.current?.()
    cancelWait.current = undefined
  }, [previewQueue])

  useLayoutEffect(() => cancelPreview, [cancelPreview])

  const seekPoster = (video: HTMLVideoElement, target: number, isCurrent: () => boolean) =>
    seekFrame(video, target, isCurrent, cancelWait)

  const previewFrame = (target: number) => {
    cancelPreview()
    setSelection(target)
    previewQueue.enqueue((request) => {
      const video = posterVideo
      if (!video) return
      const isCurrent = () => previewQueue.isCurrent(request) && video.isConnected
      void seekPoster(video, target, isCurrent)
        .then((ready) => {
          if (!ready || !isCurrent()) return
          if (
            !posterTimestampChanged(target, initialPosition, Boolean(poster || pendingFrame)) &&
            (!pendingFrame || pendingFrame.preview)
          )
            return
          setFrame({ timestamp: target, canvas: captureFrame(video, PREVIEW_MAX_EDGE) })
        })
        .catch(() => {
          if (isCurrent() && !initialized) setInitializationFailed(true)
        })
        .finally(() => {
          // The live scrub frame stays on screen until the exact frame has replaced it.
          if (isCurrent()) setPlayhead(undefined)
        })
    })
  }

  // Rebuild the preview of a confirmed frame that was kept without its canvas.
  // biome-ignore lint/correctness/useExhaustiveDependencies: run once the poster video is ready
  useEffect(() => {
    if (posterVideo && pendingFrame && !pendingFrame.preview && !frame)
      previewFrame(pendingFrame.timestamp)
  }, [posterVideo])

  const seekForScrub = (video: HTMLVideoElement, target: number) => {
    requestedScrub.current = target
    try {
      // Keyframe seeks are near-instant; the exact frame is selected when the drag ends.
      if (video.fastSeek) video.fastSeek(target)
      else video.currentTime = target
    } catch {
      // The exact preview after the drag reports seek problems.
    }
  }
  const commitScrub = () => {
    window.clearTimeout(scrubTimer.current)
    const target = scrubTarget.current
    scrubTarget.current = undefined
    requestedScrub.current = undefined
    if (target !== undefined) previewFrame(target)
  }
  const scrubTo = (target: number) => {
    setSampling(true)
    const video = posterVideo
    if (!video) return previewFrame(target)
    cancelPreview()
    scrubTarget.current = target
    setSelection(target)
    setPlayhead(target)
    const sampled = strip.current
    const nearest = sampled?.frames[nearestStripIndex(target, sampled.layout)]
    const canvas = posterPreviewRef.current
    if (nearest && canvas) paintCanvas(canvas, nearest)
    if (!video.seeking) seekForScrub(video, target)
    window.clearTimeout(scrubTimer.current)
    scrubTimer.current = window.setTimeout(commitScrub, SCRUB_COMMIT_MS)
  }
  // Draw every seek result straight into the poster canvas and follow the latest slider value.
  // biome-ignore lint/correctness/useExhaustiveDependencies: seekForScrub only reads refs
  useEffect(() => {
    if (!posterVideo) return
    const onSeeked = () => {
      const target = scrubTarget.current
      if (target === undefined) return
      const canvas = posterPreviewRef.current
      if (
        canvas &&
        posterVideo.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
        posterVideo.videoWidth > 0
      )
        drawVideoFrame(posterVideo, canvas, PREVIEW_MAX_EDGE)
      if (requestedScrub.current !== target) seekForScrub(posterVideo, target)
    }
    posterVideo.addEventListener('seeked', onSeeked)
    return () => posterVideo.removeEventListener('seeked', onSeeked)
  }, [posterVideo])
  // biome-ignore lint/correctness/useExhaustiveDependencies: commitScrub only reads refs and calls previewFrame
  useEffect(() => {
    if (!scrubbing) commitScrub()
  }, [scrubbing])
  useEffect(() => () => window.clearTimeout(scrubTimer.current), [])

  // Without a saved or chosen poster the poster is the first frame; show it straight away.
  const needsInitialFrame = !poster && !pendingFrame && !frame && selection === undefined
  // biome-ignore lint/correctness/useExhaustiveDependencies: seekPoster only uses refs and its arguments
  useEffect(() => {
    if (!posterVideo || !needsInitialFrame || !(length > 0)) return
    let cancelled = false
    const isCurrent = () => !cancelled && posterVideo.isConnected
    void seekPoster(posterVideo, initialPosition, isCurrent)
      .then((ready) => {
        if (!ready || !isCurrent()) return
        const canvas = captureFrame(posterVideo, PREVIEW_MAX_EDGE)
        setFrame((current) => current ?? { timestamp: initialPosition, canvas })
      })
      .catch(() => {
        if (isCurrent()) setInitializationFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [posterVideo, needsInitialFrame, length, initialPosition])

  const commitEntry = () => {
    const typed = entryText === undefined ? undefined : parsePosterTime(entryText)
    setEntryText(undefined)
    if (typed === undefined || !canSelectFrame) return
    previewFrame(Math.min(Math.max(typed, 0), lastTimestamp))
  }
  const startScrub = (event: ReactPointerEvent<HTMLInputElement>) => {
    if (!event.isPrimary || event.button !== 0 || scrubPointer.current !== null) return
    scrubPointer.current = event.pointerId
    setScrubbing(true)
  }
  const apply = async ({ crop, focalPoint }: UploadEdits, changes: EditorChanges) => {
    if (!dimensions || !canApply || applyingRef.current || scrubPointer.current !== null) return
    const selectedCrop = getVideoCrop(crop, dimensions)
    const operation = videoEditorOperation(changes, selectedCrop?.rect)
    if (operation === 'none') return
    const edits: VideoEditorEdits = {
      rect: selectedCrop?.rect,
      sourceWidth: dimensions.width,
      sourceHeight: dimensions.height,
    }
    cancelPreview()
    applyingRef.current = true
    setApplying(true)
    try {
      let preview = selectedPreview
      if (changes.poster && !preview) {
        const video = posterVideo
        if (video) {
          const isCurrent = () => video.isConnected
          const ready = await seekPoster(video, position, isCurrent).catch(() => false)
          if (!isCurrent()) return
          if (ready) preview = captureFrame(video, PREVIEW_MAX_EDGE)
        }
      }
      const confirmed = changes.poster
        ? { timestamp: position, source: src, preview: preview ?? undefined }
        : undefined
      await onApply(confirmed, focalPoint ?? initialFocalPoint, edits, changes)
    } catch (cause) {
      if (!isMediaCancellation(cause)) {
        toast.error(mediaErrorText(mt, cause, K.videoProcessingFailed))
      }
    } finally {
      applyingRef.current = false
      setApplying(false)
    }
  }

  return (
    <>
      {initializing && (
        <MediaEditorStatus
          failed={failed}
          label={fileName}
          message={failed ? K.uploadVideoCannotPlay : K.uploadVideoLoading}
          onClose={onCancel}
        />
      )}
      <div
        className='pss-video-poster-selector'
        data-editor-initializing={initializing || undefined}
        inert={initializing}
      >
        {previewHost &&
          createPortal(
            <div className='pss-video-editor-playback'>
              <VideoAssetPreview
                Player={Player}
                fill
                dimensions={dimensions}
                onPlay={() => {
                  mainPlaying.current = true
                }}
                onPause={() => {
                  mainPlaying.current = false
                }}
                poster={poster}
                preload='none'
                src={src}
              />
            </div>,
            previewHost
          )}
        <div
          className='pss-video-edit'
          data-detached-controls={Boolean(Player)}
          ref={editorRef}
          style={
            dimensions
              ? ({ '--pss-video-ratio': dimensions.width / dimensions.height } as CSSProperties)
              : undefined
          }
          onErrorCapture={({ target }) => {
            if (target instanceof HTMLImageElement && target.getAttribute('src') === cropImageSrc) {
              setInitializationFailed(true)
            }
          }}
          onLoadCapture={(event) => {
            const image = event.target
            if (image instanceof HTMLImageElement && image.getAttribute('src') === cropImageSrc) {
              setLoadedCropImageSrc(cropImageSrc)
            }
          }}
        >
          <AssetEditUpload
            canApply={canApply}
            drawerSlug={slug}
            fileName={fileName}
            fileSrc={cropImageSrc ?? EMPTY_FRAME_SRC}
            initialCrop={initialCrop}
            initialFocalPoint={initialFocalPoint}
            minimumCropSize={2}
            onClose={onCancel}
            onCropChange={setEditorCrop}
            onSave={(edits, changes) => void apply(edits, changes)}
            posterChanged={posterChanged}
            showCrop={hasCropImage}
            showFocalPoint={hasCropImage}
          />
        </div>
        {sidebar &&
          createPortal(
            <PosterFrameSidebar
              canSelectFrame={canSelectFrame}
              currentTime={currentTime}
              entryText={entryText}
              lastTimestamp={lastTimestamp}
              layout={layout}
              length={length}
              onEntryCancel={() => setEntryText(undefined)}
              onEntryChange={setEntryText}
              onEntryCommit={commitEntry}
              onScrub={scrubTo}
              onScrubStart={startScrub}
              poster={poster}
              onPosterError={() => setInitializationFailed(true)}
              onPosterLoad={() => setPosterLoaded(poster)}
              previewRef={posterPreviewRef}
              progress={progress}
              showingVideoFrame={showingVideoFrame}
            />,
            sidebar
          )}
      </div>
    </>
  )
}

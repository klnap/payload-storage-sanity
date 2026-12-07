'use client'

import { Drawer, toast } from '@payloadcms/ui'
import type { UploadEdits } from 'payload'
import {
  type ComponentType,
  type CSSProperties,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { isMediaCancellation, MediaError, mediaErrorText } from '@/core/processing/error'
import { useMediaTranslation } from '../../useMediaTranslation'
import { isImageCrop } from '../physicalImageCrop'
import { VideoAssetPreview, type VideoPreviewPlayerProps } from '../preview/VideoAssetPreview'
import type { VideoCropRect } from '../videoCrop'
import {
  normalizeVideoCrop,
  posterPreviewLayout,
  resolveVideoEditorCrop,
} from '../videoCropGeometry'
import { decodedFrameMatches, drawVideoFrame } from '../videoFrame'
import { AssetEditUpload } from './AssetEditUpload'
import {
  createPosterPreviewQueue,
  type EditorChanges,
  posterTimestampChanged,
  videoEditorOperation,
} from './editorChanges'
import { nearestStripIndex, type StripLayout, stripLayout } from './posterStrip'
import { formatPosterTime, parsePosterTime } from './posterTime'

type FrameCallback = (now: number, metadata: { mediaTime: number }) => void

type VideoFrameAPI = HTMLVideoElement & {
  requestVideoFrameCallback?: (callback: FrameCallback) => number
  cancelVideoFrameCallback?: (id: number) => void
}

export type ConfirmedPosterFrame = {
  preview?: HTMLCanvasElement
  timestamp: number
  source: string
}

type FocalPoint = { x: number; y: number }

type FrameDimensions = { width: number; height: number }

// Payload renders an <img> before the video metadata is available.
const EMPTY_FRAME_SRC =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
const PREVIEW_MAX_EDGE = 960

const STRIP_EDGE = 320
/** Pause between sampled frames so background decoding never competes with the interface. */
const STRIP_PACE_MS = 160

/** Off-screen, muted video used only to decode frames; kept in the DOM so browsers decode reliably. */
function createHiddenVideo(src: string): HTMLVideoElement {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'metadata'
  video.crossOrigin = 'anonymous'
  video.setAttribute('aria-hidden', 'true')
  Object.assign(video.style, {
    position: 'fixed',
    width: '1px',
    height: '1px',
    opacity: '0',
    pointerEvents: 'none',
    inset: '0 auto auto 0',
  })
  video.src = src
  document.body.append(video)
  return video
}

function disposeHiddenVideo(video: HTMLVideoElement) {
  video.remove()
  video.removeAttribute('src')
  video.load()
}

function getVideoCrop(
  crop: UploadEdits['crop'],
  { width: sourceWidth, height: sourceHeight }: FrameDimensions
) {
  if (!isImageCrop(crop)) return undefined
  const rect = resolveVideoEditorCrop(crop, sourceWidth, sourceHeight)
  return rect ? { rect, sourceWidth, sourceHeight } : undefined
}

function resolveCropOutput(crop: UploadEdits['crop'], source: FrameDimensions) {
  const rect = getVideoCrop(crop, source)?.rect
  if (!rect) return
  try {
    return normalizeVideoCrop(rect, source.width, source.height)
  } catch {
    return rect
  }
}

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

export function VideoPosterSelector({ slug, ...props }: VideoPosterSelectorProps) {
  return (
    <Drawer className='pss-media-editor-drawer' Header={null} slug={slug}>
      <VideoPosterEditor key={props.src} {...props} slug={slug} />
    </Drawer>
  )
}

function VideoPosterEditor({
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
  const [posterVideo, setPosterVideo] = useState<HTMLVideoElement>()
  const [playhead, setPlayhead] = useState<number>()
  const editorRef = useRef<HTMLDivElement>(null)
  const [previewQueue] = useState(createPosterPreviewQueue)
  const scrubPointer = useRef<number | null>(null)
  const scrubTarget = useRef<number | undefined>(undefined)
  const mainPlaying = useRef(false)
  const requestedScrub = useRef<number | undefined>(undefined)
  const scrubTimer = useRef<number | undefined>(undefined)
  const cancelWait = useRef<(() => void) | undefined>(undefined)
  const [length, setLength] = useState(videoMetadata?.duration ?? 0)
  const [selection, setSelection] = useState<number>()
  const [previewHost, setPreviewHost] = useState<HTMLElement | null>(null)
  const [dimensions, setDimensions] = useState(videoMetadata?.dimensions)
  const [editorCrop, setEditorCrop] = useState<UploadEdits['crop']>()
  const [cropImageSrc, setCropImageSrc] = useState<string>()
  const [loadedCropImageSrc, setLoadedCropImageSrc] = useState<string>()
  const [previewReady, setPreviewReady] = useState(false)
  const [sidebar, setSidebar] = useState<HTMLElement | null>(null)
  const [frame, setFrame] = useState<{ timestamp: number; canvas: HTMLCanvasElement }>()
  const [scrubbing, setScrubbing] = useState(false)
  const [entryText, setEntryText] = useState<string>()
  const [applying, setApplying] = useState(false)
  const applyingRef = useRef(false)
  const hasCropImage = Boolean(cropImageSrc)
  const lastTimestamp = Math.max(0, length - 0.05)
  const initialPosition =
    lastTimestamp > 0 ? Math.min(initialTimestamp, lastTimestamp) : initialTimestamp
  const position = selection ?? initialPosition
  const posterChanged = posterTimestampChanged(
    selection,
    initialPosition,
    Boolean(poster || pendingFrame)
  )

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
    if (cropImageSrc && loadedCropImageSrc === cropImageSrc) {
      setPreviewReady(true)
    }
  }, [cropImageSrc, loadedCropImageSrc])

  const selectedPreview =
    frame?.timestamp === position
      ? frame.canvas
      : pendingFrame?.timestamp === position
        ? pendingFrame.preview
        : undefined
  const visiblePreview =
    selectedPreview ?? (posterChanged ? (frame?.canvas ?? pendingFrame?.preview) : undefined)
  const layout = dimensions
    ? posterPreviewLayout(resolveCropOutput(editorCrop, dimensions), dimensions)
    : undefined
  const showingVideoFrame = playhead !== undefined || Boolean(visiblePreview)
  // The canvas lives in the sidebar portal, which mounts after the dimensions are known.
  // biome-ignore lint/correctness/useExhaustiveDependencies: sidebar only signals that the canvas exists
  useLayoutEffect(() => {
    const target = posterPreviewRef.current
    if (!target || !visiblePreview || playhead !== undefined) return
    target.width = visiblePreview.width
    target.height = visiblePreview.height
    target.getContext('2d')?.drawImage(visiblePreview, 0, 0)
  }, [playhead, visiblePreview, sidebar])

  useEffect(() => {
    setPreviewHost(
      editorRef.current?.querySelector<HTMLElement>('.edit-upload__focal-wrapper') ?? null
    )
  }, [])

  useEffect(() => {
    if (!dimensions) return
    // EditUpload needs an image with the source dimensions for its pixel inputs.
    // The player and crop handles share the bounds of this transparent image.
    const { width, height } = dimensions
    const sizingImage = new Blob(
      [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"/>`],
      { type: 'image/svg+xml' }
    )
    const url = URL.createObjectURL(sizingImage)
    setCropImageSrc(url)
    return () => URL.revokeObjectURL(url)
  }, [dimensions])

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

  // Poster selection runs on its own off-screen video, so it never moves or pauses the main player.
  useEffect(() => {
    const video = createHiddenVideo(src)
    const ready = () => setPosterVideo(video)
    video.addEventListener('loadedmetadata', ready, { once: true })
    return () => {
      video.removeEventListener('loadedmetadata', ready)
      disposeHiddenVideo(video)
      setPosterVideo(undefined)
    }
  }, [src])

  // Sample small frames in the background on a second hidden video, so dragging can show the
  // nearest one immediately while the exact frame is still being decoded.
  const strip = useRef<{ layout: StripLayout; frames: (HTMLCanvasElement | undefined)[] }>(
    undefined
  )
  useEffect(() => {
    if (!(length > 0)) return
    const layout = stripLayout(length)
    const frames: (HTMLCanvasElement | undefined)[] = new Array(layout.count)
    strip.current = { layout, frames }
    const video = createHiddenVideo(src)
    let cancelled = false
    const wait = (event: 'loadedmetadata' | 'seeked') =>
      new Promise<void>((resolve, reject) => {
        const done = () => {
          video.removeEventListener('error', fail)
          resolve()
        }
        const fail = () => {
          video.removeEventListener(event, done)
          reject(new Error('Frame sampling failed.'))
        }
        video.addEventListener(event, done, { once: true })
        video.addEventListener('error', fail, { once: true })
      })
    void (async () => {
      try {
        if (video.readyState < HTMLMediaElement.HAVE_METADATA) await wait('loadedmetadata')
        for (let index = 0; index < layout.count && !cancelled; index++) {
          // Yield to dragging, to the main player and to hidden tabs.
          do {
            await new Promise((resolve) => window.setTimeout(resolve, STRIP_PACE_MS))
          } while (
            !cancelled &&
            (scrubTarget.current !== undefined ||
              document.visibilityState === 'hidden' ||
              mainPlaying.current)
          )
          if (cancelled) return
          const seeked = wait('seeked')
          // A seek to the current time never reports back, so stay just past zero.
          video.currentTime = Math.max(0.001, index * layout.step)
          await seeked
          if (cancelled) return
          const canvas = document.createElement('canvas')
          drawVideoFrame(video, canvas, STRIP_EDGE)
          frames[index] = canvas
        }
      } catch {
        // The slider still works through live seeks.
      }
    })()
    return () => {
      cancelled = true
      if (strip.current?.frames === frames) strip.current = undefined
      disposeHiddenVideo(video)
    }
  }, [src, length])

  const waitForSeek = (video: HTMLVideoElement, target: number, isCurrent: () => boolean) =>
    new Promise<void>((resolve, reject) => {
      let settled = false
      const timeout = window.setTimeout(
        () => finish(new MediaError(K.uploadVideoSeekTimeout)),
        8000
      )
      const cleanup = () => {
        window.clearTimeout(timeout)
        video.removeEventListener('seeked', onSeeked)
        if (cancelWait.current === cancel) cancelWait.current = undefined
      }
      const finish = (cause?: Error) => {
        if (settled) return
        settled = true
        cleanup()
        if (cause) reject(cause)
        else resolve()
      }
      const onSeeked = () => {
        if (!isCurrent()) return finish()
        if (!video.seeking && Math.abs(video.currentTime - target) <= 0.05) finish()
      }
      const cancel = () => finish()
      cancelWait.current = cancel
      video.addEventListener('seeked', onSeeked)
      try {
        video.currentTime = target
        onSeeked()
      } catch {
        finish(new MediaError(K.uploadVideoCannotSeek))
      }
    })

  const waitForFrame = (video: HTMLVideoElement, target: number, isCurrent: () => boolean) =>
    new Promise<number>((resolve, reject) => {
      const frameVideo = video as VideoFrameAPI
      let settled = false
      let frameId: number | undefined
      let animationFrame: number | undefined
      const timeout = window.setTimeout(
        () => finish(undefined, new MediaError(K.uploadVideoDecodeTimeout)),
        8000
      )
      const cleanup = () => {
        window.clearTimeout(timeout)
        if (frameId !== undefined) frameVideo.cancelVideoFrameCallback?.(frameId)
        if (animationFrame !== undefined) window.cancelAnimationFrame(animationFrame)
        if (cancelWait.current === cancel) cancelWait.current = undefined
      }
      const finish = (time?: number, cause?: Error) => {
        if (settled) return
        settled = true
        cleanup()
        if (cause) reject(cause)
        else if (time !== undefined) resolve(time)
        else resolve(Number.NaN)
      }
      const cancel = () => finish()
      cancelWait.current = cancel
      let readyOnPreviousTick = false
      const inspect = (mediaTime = video.currentTime) => {
        if (!isCurrent()) return finish()
        const ready =
          !video.seeking &&
          video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
          decodedFrameMatches(target, video.currentTime, mediaTime)
        if (ready && readyOnPreviousTick) {
          finish(mediaTime)
          return
        }
        readyOnPreviousTick = ready
        animationFrame = window.requestAnimationFrame(() => inspect())
      }
      // A paused video may not emit a presentation callback. Poll after a
      // render tick so the browser can finish presenting the new frame.
      animationFrame = window.requestAnimationFrame(() => inspect())
      if (frameVideo.requestVideoFrameCallback) {
        const observe = (_now: number, metadata: { mediaTime: number }) => {
          if (!isCurrent()) return finish()
          if (
            !video.seeking &&
            video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
            decodedFrameMatches(target, video.currentTime, metadata.mediaTime)
          ) {
            finish(metadata.mediaTime)
            return
          }
          frameId = frameVideo.requestVideoFrameCallback?.(observe)
        }
        frameId = frameVideo.requestVideoFrameCallback(observe)
      }
    })

  const seekFrame = async (video: HTMLVideoElement, target: number, isCurrent: () => boolean) => {
    video.pause()
    if (video.seeking || Math.abs(video.currentTime - target) > 0.001)
      await waitForSeek(video, target, isCurrent)
    if (!isCurrent()) return false
    const mediaTime = await waitForFrame(video, target, isCurrent)
    if (!isCurrent()) return false
    if (!decodedFrameMatches(target, video.currentTime, mediaTime))
      throw new MediaError(K.uploadVideoFrameMismatch)
    return true
  }

  const previewFrame = (target: number) => {
    cancelPreview()
    setSelection(target)
    previewQueue.enqueue((request) => {
      const video = posterVideo
      if (!video) return
      const isCurrent = () => previewQueue.isCurrent(request) && video.isConnected
      void seekFrame(video, target, isCurrent)
        .then((ready) => {
          if (!ready || !isCurrent()) return
          if (
            !posterTimestampChanged(target, initialPosition, Boolean(poster || pendingFrame)) &&
            (!pendingFrame || pendingFrame.preview)
          )
            return
          const canvas = document.createElement('canvas')
          drawVideoFrame(video, canvas, PREVIEW_MAX_EDGE)
          setFrame({ timestamp: target, canvas })
        })
        .catch(() => {
          // Save will still attempt to extract the chosen frame and can surface an error.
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
    const video = posterVideo
    if (!video) return previewFrame(target)
    cancelPreview()
    scrubTarget.current = target
    setSelection(target)
    setPlayhead(target)
    const sampled = strip.current
    const nearest = sampled?.frames[nearestStripIndex(target, sampled.layout)]
    const canvas = posterPreviewRef.current
    if (nearest && canvas) {
      if (canvas.width !== nearest.width) canvas.width = nearest.width
      if (canvas.height !== nearest.height) canvas.height = nearest.height
      canvas.getContext('2d')?.drawImage(nearest, 0, 0)
    }
    if (!video.seeking) seekForScrub(video, target)
    window.clearTimeout(scrubTimer.current)
    scrubTimer.current = window.setTimeout(commitScrub, 150)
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
  // biome-ignore lint/correctness/useExhaustiveDependencies: seekFrame only uses refs and its arguments
  useEffect(() => {
    if (!posterVideo || !needsInitialFrame || !(length > 0)) return
    let cancelled = false
    const isCurrent = () => !cancelled && posterVideo.isConnected
    void seekFrame(posterVideo, initialPosition, isCurrent)
      .then((ready) => {
        if (!ready || !isCurrent()) return
        const canvas = document.createElement('canvas')
        drawVideoFrame(posterVideo, canvas, PREVIEW_MAX_EDGE)
        setFrame((current) => current ?? { timestamp: initialPosition, canvas })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [posterVideo, needsInitialFrame, length, initialPosition])

  const canSelectFrame = lastTimestamp > 0 && !applying && !isProcessing
  // Until the duration is known lastTimestamp is 0; clamping then would show 0:00 and jump later.
  const currentTime =
    lastTimestamp > 0 ? Math.min(playhead ?? position, lastTimestamp) : (playhead ?? position)
  const progress = lastTimestamp > 0 ? (currentTime / lastTimestamp) * 100 : 0
  const commitEntry = () => {
    const typed = entryText === undefined ? undefined : parsePosterTime(entryText)
    setEntryText(undefined)
    if (typed === undefined || !canSelectFrame) return
    previewFrame(Math.min(Math.max(typed, 0), lastTimestamp))
  }
  const canApply = previewReady && !scrubbing && !applying && !isProcessing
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
          const ready = await seekFrame(video, position, isCurrent).catch(() => false)
          if (!isCurrent()) return
          if (ready) {
            preview = document.createElement('canvas')
            drawVideoFrame(video, preview, PREVIEW_MAX_EDGE)
          }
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
    <div className='pss-video-poster-selector'>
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
              onLoadedMetadata={({ currentTarget: video }) => {
                if (Number.isFinite(video.duration)) setLength(video.duration)
                const { videoWidth: width, videoHeight: height } = video
                if (width > 0 && height > 0) {
                  setDimensions((previous) =>
                    previous?.width === width && previous.height === height
                      ? previous
                      : { width, height }
                  )
                }
              }}
              poster={poster}
              preload='metadata'
              src={src}
            />
          </div>,
          previewHost
        )}
      <div
        className='pss-video-edit'
        data-detached-controls={Boolean(Player)}
        data-preview-ready={previewReady}
        ref={editorRef}
        style={
          dimensions
            ? ({ '--pss-video-ratio': dimensions.width / dimensions.height } as CSSProperties)
            : undefined
        }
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
          <section className='edit-upload__groupWrap pss-video-poster-group'>
            <div className='edit-upload__titleWrap'>
              <h3>{mt(K.uploadPosterFrame)}</h3>
            </div>
            <div className='pss-video-poster-frame'>
              <div className='pss-video-poster-viewport'>
                <div
                  className='pss-video-poster-crop'
                  style={
                    layout &&
                    ({
                      '--pss-poster-ratio': layout.ratio,
                      '--pss-poster-width': `${layout.width}%`,
                      '--pss-poster-height': `${layout.height}%`,
                      '--pss-poster-left': `${layout.left}%`,
                      '--pss-poster-top': `${layout.top}%`,
                    } as CSSProperties)
                  }
                >
                  <canvas
                    className='pss-video-poster-preview'
                    hidden={!showingVideoFrame}
                    ref={posterPreviewRef}
                    role='img'
                    aria-label={mt(K.uploadPosterSelectedFrame)}
                  />
                  {!showingVideoFrame && poster && (
                    <img
                      alt={mt(K.uploadPosterSelectedFrame)}
                      className='pss-video-poster-preview'
                      src={poster}
                    />
                  )}
                </div>
              </div>
            </div>
            <div className='pss-video-poster-timeline'>
              <input
                aria-label={mt(K.uploadPosterTimeline)}
                className='pss-video-poster-timeline__input'
                disabled={!canSelectFrame}
                max={lastTimestamp}
                min={0}
                onChange={(event) => scrubTo(Number(event.target.value))}
                onPointerDown={(event) => {
                  if (!event.isPrimary || event.button !== 0 || scrubPointer.current !== null)
                    return
                  scrubPointer.current = event.pointerId
                  setScrubbing(true)
                }}
                step={0.01}
                style={{ '--pss-progress': `${progress}%` } as CSSProperties}
                type='range'
                value={currentTime}
              />
              <div className='pss-video-poster-timeline__row'>
                <output className='pss-video-poster-timeline__time'>
                  {formatPosterTime(currentTime)} / {formatPosterTime(length)}
                </output>
                <div className='edit-upload__input pss-video-poster-timeline__field'>
                  <input
                    aria-label={mt(K.uploadPosterTimeEntry)}
                    autoComplete='off'
                    className='pss-video-poster-timeline__entry'
                    disabled={!canSelectFrame}
                    inputMode='decimal'
                    onBlur={commitEntry}
                    onChange={(event) => setEntryText(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        commitEntry()
                      } else if (event.key === 'Escape' && entryText !== undefined) {
                        event.stopPropagation()
                        setEntryText(undefined)
                      }
                    }}
                    type='text'
                    value={entryText ?? formatPosterTime(currentTime)}
                  />
                </div>
              </div>
            </div>
          </section>,
          sidebar
        )}
    </div>
  )
}

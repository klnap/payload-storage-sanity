'use client'

import { Button, Drawer, toast } from '@payloadcms/ui'
import type { UploadEdits } from 'payload'
import {
  type ComponentType,
  type CSSProperties,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { isImageCrop, remapFocalPointToCrop } from '../physicalImageCrop'
import { AssetPreviewSpinner } from '../preview/AssetPreviewSpinner'
import { VideoAssetPreview, type VideoPreviewPlayerProps } from '../preview/VideoAssetPreview'
import type { VideoCropRect } from '../videoCrop'
import { resolveVideoEditorCrop } from '../videoCropGeometry'
import {
  capturePoster,
  decodedFrameMatches,
  drawVideoFrame,
  frameCaptureMatches,
  isCurrentVideoEvent,
} from '../videoFrame'
import { AssetEditUpload } from './AssetEditUpload'

type FrameCallback = (now: number, metadata: { mediaTime: number }) => void

type VideoFrameAPI = HTMLVideoElement & {
  requestVideoFrameCallback?: (callback: FrameCallback) => number
  cancelVideoFrameCallback?: (id: number) => void
}

export type ConfirmedPosterFrame = {
  blob: Blob
  selected: boolean
  timestamp: number
  source: string
}

type FocalPoint = { x: number; y: number }

type FrameDimensions = { width: number; height: number }
type DecodedFrame = { timestamp: number; request: number }

// Payload renders an <img> before the video metadata is available.
const EMPTY_FRAME_SRC =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
const PREVIEW_MAX_EDGE = 960

function getVideoCrop(
  crop: UploadEdits['crop'],
  { width: sourceWidth, height: sourceHeight }: FrameDimensions
) {
  if (!isImageCrop(crop)) return undefined
  const rect = resolveVideoEditorCrop(crop, sourceWidth, sourceHeight)
  return rect ? { rect, sourceWidth, sourceHeight } : undefined
}

function formatTimestamp(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.00'
  const minutes = Math.floor(seconds / 60)
  const remainder = seconds % 60
  return `${String(minutes).padStart(2, '0')}:${remainder.toFixed(2).padStart(5, '0')}`
}

type VideoPosterSelectorProps = {
  Player?: ComponentType<VideoPreviewPlayerProps>
  fileName: string
  hasPoster: boolean
  isProcessing?: boolean
  initialCrop?: UploadEdits['crop']
  initialFocalPoint: FocalPoint
  initialTimestamp: number
  onApply: (
    frame: ConfirmedPosterFrame | undefined,
    focalPoint: FocalPoint,
    crop?: { rect: VideoCropRect; sourceWidth: number; sourceHeight: number }
  ) => void | Promise<void>
  onCancel: () => void
  slug: string
  src: string
}

export function VideoPosterSelector({ slug, ...props }: VideoPosterSelectorProps) {
  return (
    <Drawer Header={null} slug={slug}>
      <VideoPosterEditor key={props.src} {...props} />
    </Drawer>
  )
}

function VideoPosterEditor({
  Player,
  fileName,
  hasPoster,
  isProcessing,
  initialCrop,
  initialFocalPoint,
  initialTimestamp,
  onApply,
  onCancel,
  src,
}: Omit<VideoPosterSelectorProps, 'slug'>) {
  const posterTimeId = useId()
  const videoRef = useRef<HTMLVideoElement>(null)
  const posterFrameCanvas = useRef<HTMLCanvasElement>(null)
  const posterPreviewRef = useRef<HTMLCanvasElement>(null)
  const editorRef = useRef<HTMLDivElement>(null)
  const generation = useRef(0)
  const cancelWait = useRef<(() => void) | undefined>(undefined)
  const [length, setLength] = useState(0)
  const [position, setPosition] = useState(0)
  const [timestampInput, setTimestampInput] = useState('0.00')
  const [hasSelectedFrame, setHasSelectedFrame] = useState(false)
  const [previewHost, setPreviewHost] = useState<HTMLElement | null>(null)
  const [dimensions, setDimensions] = useState<FrameDimensions>()
  const [cropImageSrc, setCropImageSrc] = useState<string>()
  const [loadedCropImageSrc, setLoadedCropImageSrc] = useState<string>()
  const [playbackPoster, setPlaybackPoster] = useState<string>()
  const [previewReady, setPreviewReady] = useState(false)
  const [sidebar, setSidebar] = useState<HTMLElement | null>(null)
  const [frame, setFrame] = useState<DecodedFrame>()
  const [frameFailed, setFrameFailed] = useState(false)
  const [seeking, setSeeking] = useState(false)
  const [applying, setApplying] = useState(false)
  const hasCropImage = Boolean(cropImageSrc)
  const lastTimestamp = Math.max(0, length - 0.05)
  const currentFrameReady = frame?.request === generation.current && !seeking

  useEffect(() => {
    if (currentFrameReady && cropImageSrc && loadedCropImageSrc === cropImageSrc) {
      setPreviewReady(true)
    }
  }, [cropImageSrc, currentFrameReady, loadedCropImageSrc])

  const paintPosterPreview = useCallback(() => {
    const source = posterFrameCanvas.current
    const target = posterPreviewRef.current
    if (!source || !target) return

    const bounds = previewHost?.getBoundingClientRect()
    const selection = previewHost
      ?.querySelector('.ReactCrop__crop-selection')
      ?.getBoundingClientRect()
    let left = 0
    let top = 0
    let width = source.width
    let height = source.height
    if (selection && bounds?.width && bounds.height) {
      const scaleX = source.width / bounds.width
      const scaleY = source.height / bounds.height
      left = Math.max(0, (selection.left - bounds.left) * scaleX)
      top = Math.max(0, (selection.top - bounds.top) * scaleY)
      width = Math.min(selection.width * scaleX, source.width - left)
      height = Math.min(selection.height * scaleY, source.height - top)
      if (width <= 0 || height <= 0) return
    }

    const previewWidth = Math.max(1, Math.round(width))
    const previewHeight = Math.max(1, Math.round(height))
    if (target.width !== previewWidth) target.width = previewWidth
    if (target.height !== previewHeight) target.height = previewHeight
    const context = target.getContext('2d')
    if (!context) return
    context.drawImage(source, left, top, width, height, 0, 0, target.width, target.height)

    const focal = previewHost?.querySelector('.edit-upload__draggable')?.getBoundingClientRect()
    if (!focal || !bounds?.width || !bounds.height) return
    const point = remapFocalPointToCrop(
      {
        x: ((focal.left + focal.width / 2 - bounds.left) / bounds.width) * 100,
        y: ((focal.top + focal.height / 2 - bounds.top) / bounds.height) * 100,
      },
      { unit: 'px', x: left, y: top, width, height },
      source.width,
      source.height
    )
    const x = (point.x / 100) * previewWidth
    const y = (point.y / 100) * previewHeight
    const radius = Math.min(previewWidth, previewHeight) * 0.035

    // Draw the guide only on the preview canvas. The saved frame comes from the decoder.
    context.beginPath()
    context.arc(x, y, radius, 0, Math.PI * 2)
    context.fillStyle = 'rgba(0, 0, 0, 0.6)'
    context.fill()
    context.beginPath()
    context.moveTo(x - radius / 2, y)
    context.lineTo(x + radius / 2, y)
    context.moveTo(x, y - radius / 2)
    context.lineTo(x, y + radius / 2)
    context.lineWidth = Math.max(1, radius * 0.14)
    context.strokeStyle = '#fff'
    context.stroke()
  }, [previewHost])

  useEffect(() => {
    if (frame && sidebar) paintPosterPreview()
  }, [frame, paintPosterPreview, sidebar])

  useEffect(() => {
    if (!hasCropImage) return
    const cropTool = previewHost?.querySelector('.edit-upload__reactCrop')
    const focalTool = previewHost?.querySelector('.edit-upload__draggable-container')
    if (!cropTool || !focalTool) return

    // Payload updates the native crop and focal geometry without a public change callback.
    let repaint = 0
    const observer = new MutationObserver(() => {
      if (repaint) return
      repaint = window.requestAnimationFrame(() => {
        repaint = 0
        paintPosterPreview()
      })
    })
    const options = { attributeFilter: ['style'], childList: true, subtree: true }
    observer.observe(cropTool, options)
    observer.observe(focalTool, options)
    return () => {
      observer.disconnect()
      window.cancelAnimationFrame(repaint)
    }
  }, [hasCropImage, paintPosterPreview, previewHost])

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

  const invalidate = useCallback(() => {
    generation.current++
    cancelWait.current?.()
    cancelWait.current = undefined
  }, [])

  useEffect(() => invalidate, [invalidate])

  useEffect(() => {
    if (!previewHost || frame || frameFailed) return
    const timer = window.setTimeout(() => {
      invalidate()
      setSeeking(false)
      setFrameFailed(true)
      toast.error('The video did not load in time. Try again.')
    }, 15_000)
    return () => window.clearTimeout(timer)
  }, [frame, frameFailed, invalidate, previewHost])

  const waitForSeek = (video: HTMLVideoElement, target: number, request: number) =>
    new Promise<void>((resolve, reject) => {
      let settled = false
      const timeout = window.setTimeout(() => finish(new Error('Seeking timed out.')), 8000)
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
        if (request !== generation.current) return finish()
        if (!video.seeking && Math.abs(video.currentTime - target) <= 0.05) finish()
      }
      const cancel = () => finish()
      cancelWait.current = cancel
      video.addEventListener('seeked', onSeeked)
      try {
        video.currentTime = target
        onSeeked()
      } catch {
        finish(new Error('This video could not seek to that frame.'))
      }
    })

  const waitForFrame = (video: HTMLVideoElement, target: number, request: number) =>
    new Promise<number>((resolve, reject) => {
      const frameVideo = video as VideoFrameAPI
      let settled = false
      let frameId: number | undefined
      let animationFrame: number | undefined
      const timeout = window.setTimeout(
        () => finish(undefined, new Error('Frame decoding timed out.')),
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
        if (request !== generation.current) return finish()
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
      if (!settled && frameVideo.requestVideoFrameCallback) {
        const observe = (_now: number, metadata: { mediaTime: number }) => {
          if (request !== generation.current) return finish()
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

  const seek = async (next: number, knownLength = length) => {
    const video = videoRef.current
    if (!video || !Number.isFinite(next) || !Number.isFinite(knownLength) || knownLength <= 0)
      return
    invalidate()
    const request = generation.current
    const target = Math.min(Math.max(next, 0), Math.max(0, knownLength - 0.05))
    setPosition(target)
    setTimestampInput(target.toFixed(2))
    setSeeking(true)
    setFrameFailed(false)
    try {
      if (video.seeking || Math.abs(video.currentTime - target) > 0.001)
        await waitForSeek(video, target, request)
      if (request !== generation.current || videoRef.current !== video) return
      const mediaTime = await waitForFrame(video, target, request)
      if (request !== generation.current || videoRef.current !== video) return
      if (
        !Number.isFinite(mediaTime) ||
        !decodedFrameMatches(target, video.currentTime, mediaTime)
      ) {
        throw new Error('The decoded frame did not match the selected time.')
      }
      posterFrameCanvas.current ??= document.createElement('canvas')
      const preview = posterFrameCanvas.current
      drawVideoFrame(video, preview, PREVIEW_MAX_EDGE)
      // Keep the initial decoded frame visible while the playback element loads.
      if (!playbackPoster) setPlaybackPoster(preview.toDataURL('image/jpeg', 0.85))
      setFrame({ timestamp: target, request })
    } catch (cause) {
      if (request === generation.current && videoRef.current === video) {
        setFrameFailed(true)
        toast.error(cause instanceof Error ? cause.message : 'Could not decode this frame.')
      }
    } finally {
      if (request === generation.current && videoRef.current === video) {
        setSeeking(false)
      }
    }
  }

  const canSelectFrame = lastTimestamp > 0 && !applying && !isProcessing
  const canApply = previewReady && currentFrameReady && !applying && !isProcessing
  const apply = async ({ crop, focalPoint }: UploadEdits) => {
    const video = videoRef.current
    if (
      !frame ||
      !dimensions ||
      !video ||
      !canApply ||
      frame.request !== generation.current ||
      video.seeking ||
      !decodedFrameMatches(frame.timestamp, video.currentTime)
    )
      return
    const videoCrop = getVideoCrop(crop, dimensions)
    const selected =
      !hasPoster || (hasSelectedFrame && Math.abs(frame.timestamp - initialTimestamp) >= 0.005)

    setApplying(true)
    try {
      const blob = videoCrop || selected ? await capturePoster(video) : undefined
      if (
        videoRef.current !== video ||
        !frameCaptureMatches(
          frame.request,
          generation.current,
          src,
          video.getAttribute('src') ?? ''
        )
      )
        return
      const poster = blob ? { blob, selected, timestamp: frame.timestamp, source: src } : undefined
      await onApply(poster, focalPoint ?? initialFocalPoint, videoCrop)
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === 'AbortError')) {
        toast.error(
          cause instanceof Error ? cause.message : 'Could not apply the selected changes.'
        )
      }
    } finally {
      setApplying(false)
    }
  }

  const commitTimestamp = () => {
    const requested = Number(timestampInput)
    if (!timestampInput.trim() || !Number.isFinite(requested)) {
      setTimestampInput(position.toFixed(2))
      return
    }
    if (canSelectFrame && (timestampInput !== position.toFixed(2) || (!seeking && !canApply))) {
      void seek(requested)
    }
  }

  const typedTime = Number(timestampInput)
  const stepBase =
    timestampInput.trim() && timestampInput !== position.toFixed(2) && Number.isFinite(typedTime)
      ? typedTime
      : position
  const stepTimestamp = (seconds: number) => {
    setHasSelectedFrame(true)
    void seek(stepBase + seconds)
  }

  const retryPosterPreview = frameFailed && (
    <Button
      buttonStyle='secondary'
      margin={false}
      onClick={() => {
        setFrameFailed(false)
        videoRef.current?.load()
      }}
      size='small'
      type='button'
    >
      Retry poster preview
    </Button>
  )

  return (
    <div className='pss-video-poster-selector'>
      {previewHost &&
        previewReady &&
        createPortal(
          <div className='pss-video-editor-playback'>
            <VideoAssetPreview Player={Player} fill poster={playbackPoster} src={src} />
          </div>,
          previewHost
        )}
      {previewHost &&
        !previewReady &&
        !frameFailed &&
        createPortal(
          <div className='pss-video-editor-loading'>
            <AssetPreviewSpinner label='Loading video preview' />
          </div>,
          previewHost
        )}
      {previewHost?.parentElement &&
        !sidebar &&
        retryPosterPreview &&
        createPortal(
          <div className='pss-video-editor-retry'>{retryPosterPreview}</div>,
          previewHost.parentElement
        )}
      {previewHost &&
        createPortal(
          <video
            aria-hidden='true'
            className='pss-video-decoder'
            crossOrigin='anonymous'
            muted
            onError={(event) => {
              invalidate()
              setSeeking(false)
              setFrame(undefined)
              setPreviewReady(false)
              setFrameFailed(true)
              toast.error(
                event.currentTarget.error?.code === 3
                  ? 'The browser could not decode the video.'
                  : 'The video could not be loaded from its source.'
              )
            }}
            onLoadedMetadata={(event) => {
              if (
                !isCurrentVideoEvent(
                  event.currentTarget,
                  videoRef.current,
                  event.currentTarget.getAttribute('src') ?? '',
                  src
                )
              )
                return
              const seconds = Number.isFinite(event.currentTarget.duration)
                ? event.currentTarget.duration
                : length
              setLength(seconds)
              const { videoWidth: width, videoHeight: height } = event.currentTarget
              if (width > 0 && height > 0) {
                setDimensions((previous) =>
                  previous?.width === width && previous.height === height
                    ? previous
                    : { width, height }
                )
              }
              // Start just inside a new clip. Its first frame may be black.
              const start = hasPoster ? initialTimestamp : Math.min(0.5, seconds * 0.1)
              void seek(start, seconds)
            }}
            playsInline
            preload='auto'
            ref={videoRef}
            src={src}
          />,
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
        onClickCapture={(event) => {
          if (!(event.target instanceof Element)) return
          // EditUpload targets Payload's built-in image drawer when cancelling.
          if (event.target.closest('.edit-upload__cancel')) {
            event.stopPropagation()
            onCancel()
          }
          if (!canApply && event.target.closest('.edit-upload__save')) {
            event.preventDefault()
            event.stopPropagation()
          }
        }}
      >
        <AssetEditUpload
          fileName={fileName}
          fileSrc={cropImageSrc ?? EMPTY_FRAME_SRC}
          initialCrop={initialCrop}
          initialFocalPoint={initialFocalPoint}
          onSave={(edits) => void apply(edits)}
          showCrop={hasCropImage}
          showFocalPoint={hasCropImage}
        />
      </div>
      {sidebar &&
        createPortal(
          <section className='edit-upload__groupWrap pss-video-poster-group'>
            <div className='edit-upload__titleWrap'>
              <h3>Poster Frame</h3>
            </div>
            <div className='pss-video-poster-frame'>
              <canvas
                className='pss-video-poster-preview'
                hidden={!previewReady}
                ref={posterPreviewRef}
                role='img'
                aria-label='Selected poster frame with focal point'
              />
              {!previewReady &&
                (retryPosterPreview || <AssetPreviewSpinner label='Loading poster preview' />)}
            </div>
            <div className='pss-video-poster-timeline'>
              <input
                aria-label='Poster frame timeline'
                className='pss-video-poster-timeline__input'
                disabled={!canSelectFrame}
                max={lastTimestamp}
                min={0}
                onChange={(event) => {
                  setHasSelectedFrame(true)
                  void seek(Number(event.target.value))
                }}
                onPointerDown={() => setHasSelectedFrame(true)}
                step={0.01}
                type='range'
                value={position}
              />
              <output className='pss-video-poster-timeline__labels'>
                <span>{formatTimestamp(position)}</span>
                <span>{formatTimestamp(length)}</span>
              </output>
            </div>
            <label htmlFor={posterTimeId}>Time (s)</label>
            <div className='pss-video-poster-time'>
              <Button
                aria-label='Move back one second'
                buttonStyle='none'
                className='pss-poster-time-step'
                disabled={!canSelectFrame || stepBase <= 0}
                margin={false}
                onClick={() => stepTimestamp(-1)}
                size='small'
                type='button'
              >
                −
              </Button>
              <div className='edit-upload__input pss-video-poster-time__field'>
                <input
                  className='pss-video-poster-time__input'
                  id={posterTimeId}
                  disabled={!canSelectFrame}
                  max={lastTimestamp}
                  min={0}
                  onBlur={commitTimestamp}
                  onChange={(event) => {
                    setHasSelectedFrame(true)
                    setTimestampInput(event.target.value)
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      event.currentTarget.blur()
                    }
                  }}
                  step={0.01}
                  type='number'
                  value={timestampInput}
                />
              </div>
              <Button
                aria-label='Move forward one second'
                buttonStyle='none'
                className='pss-poster-time-step'
                disabled={!canSelectFrame || stepBase >= lastTimestamp}
                margin={false}
                onClick={() => stepTimestamp(1)}
                size='small'
                type='button'
              >
                +
              </Button>
            </div>
          </section>,
          sidebar
        )}
    </div>
  )
}

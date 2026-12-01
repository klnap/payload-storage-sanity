'use client'

import { Button, CheckboxInput, Drawer, SelectInput, toast, useTranslation } from '@payloadcms/ui'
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
import { formatBytesForMessage } from '@/core/config/uploadMaxSize'
import type { ResolvedVideoOptimization } from '@/core/config/videoOptimization'
import {
  SANITY_STORAGE_I18N_KEYS as K,
  type SanityStorageTranslateFn,
  sanityStorageTranslate,
} from '@/core/i18n'
import { isImageCrop } from '../physicalImageCrop'
import { AssetPreviewSpinner } from '../preview/AssetPreviewSpinner'
import { VideoAssetPreview, type VideoPreviewPlayerProps } from '../preview/VideoAssetPreview'
import type { VideoCropRect } from '../videoCrop'
import { normalizeVideoCrop, resolveVideoEditorCrop } from '../videoCropGeometry'
import {
  capturePoster,
  decodedFrameMatches,
  drawVideoFrame,
  frameCaptureMatches,
  isCurrentVideoEvent,
} from '../videoFrame'
import {
  estimateVideoPresetBytes,
  type VideoOptimization,
  VideoProcessingError,
  videoPresetDimensions,
} from '../videoOptimization'
import { AssetEditUpload } from './AssetEditUpload'

type FrameCallback = (now: number, metadata: { mediaTime: number }) => void

type VideoFrameAPI = HTMLVideoElement & {
  requestVideoFrameCallback?: (callback: FrameCallback) => number
  cancelVideoFrameCallback?: (id: number) => void
}

export type ConfirmedPosterFrame = {
  blob?: Blob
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

function resolveCropOutput(crop: UploadEdits['crop'], source: FrameDimensions) {
  const rect = getVideoCrop(crop, source)?.rect
  if (!rect) return
  try {
    return normalizeVideoCrop(rect, source.width, source.height)
  } catch {
    return rect
  }
}

function formatTimestamp(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.00'
  const centiseconds = Math.round(seconds * 100)
  const minutes = Math.floor(centiseconds / 6000)
  const remainder = (centiseconds % 6000) / 100
  return `${String(minutes).padStart(2, '0')}:${remainder.toFixed(2).padStart(5, '0')}`
}

export type VideoEditorEdits = {
  rect?: VideoCropRect
  sourceWidth: number
  sourceHeight: number
  presetId: string
  optimization?: VideoOptimization
}

type VideoPosterSelectorProps = {
  Player?: ComponentType<VideoPreviewPlayerProps>
  fileName: string
  hasPoster: boolean
  isProcessing?: boolean
  optimization: ResolvedVideoOptimization
  appliedPreset?: { id: string; removeAudio: boolean; size?: number }
  onCancelProcessing: () => void
  progress?: number
  sourceSize?: number
  initialCrop?: UploadEdits['crop']
  initialFocalPoint: FocalPoint
  initialTimestamp: number
  onApply: (
    frame: ConfirmedPosterFrame | undefined,
    focalPoint: FocalPoint,
    edits: VideoEditorEdits
  ) => void | Promise<void>
  onCancel: () => void
  slug: string
  src: string
}

export function VideoPosterSelector({ slug, ...props }: VideoPosterSelectorProps) {
  return (
    <Drawer Header={null} slug={slug}>
      <VideoPosterEditor key={props.src} {...props} slug={slug} />
    </Drawer>
  )
}

function VideoPosterEditor({
  Player,
  fileName,
  hasPoster,
  isProcessing,
  optimization,
  appliedPreset,
  onCancelProcessing,
  progress,
  sourceSize,
  initialCrop,
  initialFocalPoint,
  initialTimestamp,
  onApply,
  onCancel,
  slug,
  src,
}: VideoPosterSelectorProps) {
  const { t } = useTranslation()
  const [presetId, setPresetId] = useState(
    appliedPreset?.id ?? (optimization || undefined)?.defaultPreset ?? 'original'
  )
  const [removeAudio, setRemoveAudio] = useState(appliedPreset?.removeAudio ?? false)
  const [applyError, setApplyError] = useState<string>()
  const preset = optimization ? optimization.presets.find(({ id }) => id === presetId) : undefined
  const videoRef = useRef<HTMLVideoElement>(null)
  const posterFrameCanvas = useRef<HTMLCanvasElement>(null)
  const posterPreviewRef = useRef<HTMLCanvasElement>(null)
  const editorRef = useRef<HTMLDivElement>(null)
  const generation = useRef(0)
  const cancelWait = useRef<(() => void) | undefined>(undefined)
  const [length, setLength] = useState(0)
  const [position, setPosition] = useState(0)
  const [hasSelectedFrame, setHasSelectedFrame] = useState(false)
  const [previewHost, setPreviewHost] = useState<HTMLElement | null>(null)
  const [dimensions, setDimensions] = useState<FrameDimensions>()
  const [editorCrop, setEditorCrop] = useState<UploadEdits['crop']>()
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

  useLayoutEffect(() => {
    const source = posterFrameCanvas.current
    const target = posterPreviewRef.current
    if (!source || !target || !frame || !sidebar || !dimensions) return

    const crop = resolveCropOutput(editorCrop, dimensions)
    const scaleX = source.width / dimensions.width
    const scaleY = source.height / dimensions.height
    const left = crop ? crop.left * scaleX : 0
    const top = crop ? crop.top * scaleY : 0
    const width = crop ? crop.width * scaleX : source.width
    const height = crop ? crop.height * scaleY : source.height
    const previewWidth = Math.max(1, Math.round(width))
    const previewHeight = Math.max(1, Math.round(height))
    if (target.width !== previewWidth) target.width = previewWidth
    if (target.height !== previewHeight) target.height = previewHeight
    target
      .getContext('2d')
      ?.drawImage(source, left, top, width, height, 0, 0, target.width, target.height)
  }, [dimensions, editorCrop, frame, sidebar])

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
  const plannedCrop = dimensions && resolveCropOutput(editorCrop, dimensions)
  const cropDimensions = plannedCrop ?? dimensions
  const outputDimensions =
    cropDimensions &&
    (preset
      ? videoPresetDimensions(cropDimensions.width, cropDimensions.height, preset.maxResolution)
      : cropDimensions)
  const bitrate =
    preset?.videoBitrate ??
    (plannedCrop ? Math.max(1_000_000, plannedCrop.width * plannedCrop.height * 2) : undefined)
  const estimatedBytes =
    bitrate && length > 0
      ? estimateVideoPresetBytes(length, bitrate, Boolean(preset && removeAudio))
      : sourceSize
  const settingsChanged =
    presetId !== (appliedPreset?.id ?? 'original') ||
    Boolean(preset && removeAudio) !== (appliedPreset?.removeAudio ?? false)
  const tr = (key: Parameters<typeof sanityStorageTranslate>[1], vars?: Record<string, string>) =>
    sanityStorageTranslate(t as SanityStorageTranslateFn, key, vars)
  const posterChanged =
    hasSelectedFrame &&
    (!hasPoster || Math.abs(position - Math.min(initialTimestamp, lastTimestamp)) >= 0.005)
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
    const selectedCrop = getVideoCrop(crop, dimensions)
    const selected = posterChanged
    const edits: VideoEditorEdits = {
      rect: selectedCrop?.rect,
      sourceWidth: dimensions.width,
      sourceHeight: dimensions.height,
      presetId,
      optimization: preset ? { preset, removeAudio } : undefined,
    }

    setApplyError(undefined)
    setApplying(true)
    try {
      const blob = selected ? await capturePoster(video, 1280) : undefined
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
      const poster =
        blob || selectedCrop || preset
          ? { blob, selected, timestamp: frame.timestamp, source: src }
          : undefined
      await onApply(poster, focalPoint ?? initialFocalPoint, edits)
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === 'AbortError')) {
        setApplyError(
          cause instanceof VideoProcessingError
            ? tr(cause.key, cause.vars)
            : tr(K.videoProcessingFailed)
        )
      }
    } finally {
      setApplying(false)
    }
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
            <VideoAssetPreview
              Player={Player}
              fill
              poster={playbackPoster}
              preload='metadata'
              src={src}
            />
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
          onSave={(edits) => void apply(edits)}
          posterChanged={posterChanged || settingsChanged}
          showCrop={hasCropImage}
          showFocalPoint={hasCropImage}
        />
      </div>
      {sidebar &&
        (optimization || isProcessing || applyError) &&
        createPortal(
          <section className='edit-upload__groupWrap pss-video-optimization'>
            {optimization && (
              <>
                <div className='edit-upload__titleWrap'>
                  <h3>{tr(K.videoOptimization)}</h3>
                </div>
                <SelectInput
                  name={`${slug}-video-preset`}
                  path={`${slug}-video-preset`}
                  label={tr(K.videoPreset)}
                  isClearable={false}
                  options={[
                    { label: tr(K.videoPresetOriginal), value: 'original' },
                    ...optimization.presets.map(({ id, label }) => ({
                      label: id === 'web' ? tr(K.videoPresetRecommended, { preset: label }) : label,
                      value: id,
                    })),
                  ]}
                  value={presetId}
                  readOnly={applying || isProcessing}
                  onChange={(option) => {
                    if (Array.isArray(option) || typeof option?.value !== 'string') return
                    setPresetId(option.value)
                    setApplyError(undefined)
                  }}
                />
                {preset && (
                  <CheckboxInput
                    checked={removeAudio}
                    label={tr(K.videoRemoveAudio)}
                    onToggle={(event) => {
                      setRemoveAudio(event.currentTarget.checked)
                      setApplyError(undefined)
                    }}
                    readOnly={applying || isProcessing}
                  />
                )}
                <dl>
                  {outputDimensions && (
                    <div className='pss-video-optimization__stat'>
                      <dt>{tr(K.videoOutputResolution)}</dt>
                      <dd>
                        {outputDimensions.width} × {outputDimensions.height}
                      </dd>
                    </div>
                  )}
                  {estimatedBytes !== undefined && (
                    <div className='pss-video-optimization__stat'>
                      <dt>{tr(K.videoEstimatedSize)}</dt>
                      <dd>{formatBytesForMessage(estimatedBytes)}</dd>
                    </div>
                  )}
                  {!settingsChanged && appliedPreset?.size !== undefined && (
                    <div className='pss-video-optimization__stat'>
                      <dt>{tr(K.videoActualSize)}</dt>
                      <dd>{formatBytesForMessage(appliedPreset.size)}</dd>
                    </div>
                  )}
                </dl>
              </>
            )}
            {isProcessing && (
              <div className='pss-video-optimization__progress'>
                <span>
                  {progress === undefined
                    ? tr(K.videoProcessingPreparing)
                    : tr(K.videoProcessingProgress, { percent: String(progress) })}
                </span>
                <progress aria-label={tr(K.videoOptimization)} max={100} value={progress} />
                <Button
                  buttonStyle='secondary'
                  margin={false}
                  onClick={onCancelProcessing}
                  size='small'
                  type='button'
                >
                  {tr(K.videoCancelProcessing)}
                </Button>
              </div>
            )}
            {applyError && (
              <p className='pss-video-optimization__error' role='alert'>
                {applyError}
              </p>
            )}
          </section>,
          sidebar
        )}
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
                aria-label='Selected poster frame'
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
          </section>,
          sidebar
        )}
    </div>
  )
}

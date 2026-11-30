'use client'

import { Button, Drawer, PlusIcon, XIcon } from '@payloadcms/ui'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  decodedFrameMatches,
  frameCaptureMatches,
  frameReadyForSource,
  isCurrentVideoEvent,
} from './videoFrame'

type FrameCallback = (now: number, metadata: { mediaTime: number }) => void

type VideoFrameAPI = HTMLVideoElement & {
  requestVideoFrameCallback?: (callback: FrameCallback) => number
  cancelVideoFrameCallback?: (id: number) => void
}

export type ConfirmedPosterFrame = {
  blob: Blob
  timestamp: number
  source: string
}

type FocalPoint = { x: number; y: number }

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Number.isFinite(value) ? value : 50))
}

function formatTimestamp(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.00'
  const minutes = Math.floor(seconds / 60)
  const remainder = seconds % 60
  return `${String(minutes).padStart(2, '0')}:${remainder.toFixed(2).padStart(5, '0')}`
}

function boundedInputValue(value: string): number {
  if (!value.trim()) return 0
  return clampPercent(Number(value))
}

/** Frame selection and shared focal editing, following Payload's native EditUpload layout. */
export function VideoPosterSelector({
  duration,
  fileName,
  hasPoster,
  initialFocalPoint,
  initialTimestamp,
  onApply,
  onCancel,
  slug,
  src,
}: {
  duration?: number
  fileName: string
  hasPoster: boolean
  initialFocalPoint: FocalPoint
  initialTimestamp: number
  onApply: (frame: ConfirmedPosterFrame | undefined, focalPoint: FocalPoint) => void
  onCancel: () => void
  slug: string
  src: string
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const generation = useRef(0)
  const renderedSource = useRef(src)
  renderedSource.current = src
  const cancelWait = useRef<(() => void) | undefined>(undefined)
  const dragPointer = useRef<number | undefined>(undefined)
  const [length, setLength] = useState(duration ?? 0)
  const [position, setPosition] = useState(0)
  const [readySource, setReadySource] = useState<string>()
  const [focalPoint, setFocalPoint] = useState<FocalPoint>(initialFocalPoint)
  const [error, setError] = useState('')
  const [seeking, setSeeking] = useState(false)
  const [applying, setApplying] = useState(false)

  const invalidate = useCallback(() => {
    generation.current++
    cancelWait.current?.()
    cancelWait.current = undefined
  }, [])

  useEffect(() => {
    invalidate()
    setLength(duration ?? 0)
    setPosition(0)
    setReadySource(undefined)
    setFocalPoint({ x: clampPercent(initialFocalPoint.x), y: clampPercent(initialFocalPoint.y) })
    setSeeking(false)
    setError('')
    const canvas = canvasRef.current
    if (canvas) {
      canvas.width = 0
      canvas.height = 0
    }
    const video = videoRef.current
    if (video && video.getAttribute('src') !== src) video.setAttribute('src', src)
    video?.load()
    return invalidate
  }, [duration, initialFocalPoint.x, initialFocalPoint.y, invalidate, src])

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
        if (Math.abs(video.currentTime - target) <= 0.05) finish()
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
      const inspect = (mediaTime = video.currentTime) => {
        if (request !== generation.current) return finish()
        if (
          video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
          decodedFrameMatches(target, video.currentTime, mediaTime)
        ) {
          finish(mediaTime)
          return
        }
        animationFrame = window.requestAnimationFrame(() => inspect())
      }
      // Seeking may already have landed on a decoded frame (for example when
      // reopening the editor at the committed poster timestamp). Accept it
      // immediately instead of waiting for a presentation callback that may
      // not fire while the hidden video remains paused.
      inspect()
      if (!settled && frameVideo.requestVideoFrameCallback) {
        const observe = (_now: number, metadata: { mediaTime: number }) => {
          if (request !== generation.current) return finish()
          if (decodedFrameMatches(target, video.currentTime, metadata.mediaTime)) {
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
    if (!video || !Number.isFinite(knownLength) || knownLength <= 0) return
    invalidate()
    const request = generation.current
    const requestedSource = src
    const target = Math.min(Math.max(next, 0), Math.max(0, knownLength - 0.05))
    setPosition(target)
    setSeeking(true)
    setReadySource(undefined)
    setError('')
    const canvas = canvasRef.current
    if (canvas) {
      canvas.width = 0
      canvas.height = 0
    }
    try {
      if (Math.abs(video.currentTime - target) > 0.02) await waitForSeek(video, target, request)
      if (
        request !== generation.current ||
        renderedSource.current !== requestedSource ||
        videoRef.current !== video
      )
        return
      const mediaTime = await waitForFrame(video, target, request)
      if (
        request !== generation.current ||
        renderedSource.current !== requestedSource ||
        videoRef.current !== video
      )
        return
      if (
        !Number.isFinite(mediaTime) ||
        !decodedFrameMatches(target, video.currentTime, mediaTime)
      ) {
        throw new Error('The decoded frame did not match the selected time.')
      }
      if (!canvas || video.videoWidth === 0 || video.videoHeight === 0) {
        throw new Error('No decoded video frame is available.')
      }
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      const context = canvas.getContext('2d')
      if (!context) throw new Error('This browser cannot draw the selected frame.')
      context.drawImage(video, 0, 0)
      setReadySource(requestedSource)
    } catch (cause) {
      if (
        request === generation.current &&
        renderedSource.current === requestedSource &&
        videoRef.current === video
      ) {
        setError(cause instanceof Error ? cause.message : 'Could not decode this frame.')
      }
    } finally {
      if (
        request === generation.current &&
        renderedSource.current === requestedSource &&
        videoRef.current === video
      ) {
        setSeeking(false)
      }
    }
  }

  const setFocalFromPointer = (clientX: number, clientY: number) => {
    const frame = canvasRef.current
    if (!frame) return
    const rect = frame.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    setFocalPoint({
      x: clampPercent(((clientX - rect.left) / rect.width) * 100),
      y: clampPercent(((clientY - rect.top) / rect.height) * 100),
    })
  }

  const apply = async () => {
    if (seeking || applying || !frameReadyForSource(readySource, src)) return
    const shouldCapturePoster = !hasPoster || Math.abs(position - initialTimestamp) > 0.05
    const canvas = canvasRef.current
    const video = videoRef.current
    let frame: ConfirmedPosterFrame | undefined

    if (shouldCapturePoster) {
      if (
        !canvas ||
        !video ||
        renderedSource.current !== src ||
        video.getAttribute('src') !== src
      ) {
        setError('The video source changed. Reopen the editor and select the frame again.')
        return
      }
      setApplying(true)
      setError('')
      const request = generation.current
      const selectedSource = src
      try {
        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (result) => {
              if (
                !frameCaptureMatches(
                  request,
                  generation.current,
                  selectedSource,
                  video.getAttribute('src') ?? ''
                ) ||
                renderedSource.current !== selectedSource ||
                !frameReadyForSource(readySource, renderedSource.current)
              ) {
                reject(new Error('The video source changed. Reopen the editor and try again.'))
                return
              }
              if (!result) {
                reject(new Error('This browser could not export the selected frame.'))
                return
              }
              resolve(result)
            },
            'image/jpeg',
            0.92
          )
        })
        frame = { blob, timestamp: position, source: selectedSource }
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Could not capture this frame.')
        setApplying(false)
        return
      }
      setApplying(false)
    }

    onApply(frame, focalPoint)
  }

  const setCoordinate = (axis: keyof FocalPoint, value: string) => {
    const next = boundedInputValue(value)
    setFocalPoint((current) => ({ ...current, [axis]: next }))
  }

  const applyReady = frameReadyForSource(readySource, src) && !seeking && !applying

  return (
    <Drawer
      className='pss-video-poster-drawer'
      gutter={false}
      Header={
        <header className='pss-video-poster-editor__header'>
          <h2 title={`Editing ${fileName}`}>
            Editing <span>{fileName}</span>
          </h2>
          <div className='pss-video-poster-editor__header-actions'>
            <Button
              aria-label='Cancel video poster and focal point edits'
              buttonStyle='secondary'
              margin={false}
              onClick={onCancel}
              type='button'
            >
              Cancel
            </Button>
            <Button
              aria-label='Apply video poster and focal point changes'
              buttonStyle='primary'
              disabled={!applyReady}
              margin={false}
              onClick={() => void apply()}
              type='button'
            >
              Apply Changes
            </Button>
            <Button
              aria-label='Close video poster editor'
              buttonStyle='icon-label'
              icon={<XIcon />}
              iconStyle='none'
              margin={false}
              onClick={onCancel}
              size='medium'
              type='button'
            />
          </div>
        </header>
      }
      slug={slug}
    >
      <section aria-label='Video poster and focal point editor' className='pss-video-poster-editor'>
        <video
          key={src}
          aria-hidden='true'
          className='pointer-events-none absolute h-px w-px opacity-0'
          crossOrigin='anonymous'
          muted
          onError={() =>
            setError(
              'This video cannot be decoded. Check its codec and whether the source allows frame access.'
            )
          }
          onLoadedMetadata={(event) => {
            if (
              !isCurrentVideoEvent(
                event.currentTarget,
                videoRef.current,
                event.currentTarget.getAttribute('src') ?? '',
                renderedSource.current
              )
            )
              return
            const mediaDuration = Number.isFinite(event.currentTarget.duration)
              ? event.currentTarget.duration
              : length
            const seconds =
              typeof duration === 'number' && Number.isFinite(duration) && duration > 0
                ? Math.min(duration, mediaDuration)
                : mediaDuration
            setLength(seconds)
            void seek(initialTimestamp, seconds)
          }}
          preload='metadata'
          ref={videoRef}
          src={src}
        />
        <div className='pss-video-poster-editor__workspace'>
          <main className='pss-video-poster-editor__main'>
            <div className='pss-video-poster-editor__preview'>
              <div className='pss-video-poster-editor__frame'>
                <canvas
                  aria-label='Decoded video frame'
                  className='pss-video-poster-editor__canvas'
                  ref={canvasRef}
                />
                {frameReadyForSource(readySource, src) ? (
                  <button
                    aria-label={`Focal point ${focalPoint.x.toFixed(0)} percent across and ${focalPoint.y.toFixed(0)} percent down. Drag to reposition.`}
                    className='pss-video-poster-editor__focal-marker'
                    onKeyDown={(event) => {
                      const step = event.shiftKey ? 10 : 1
                      if (event.key === 'ArrowLeft')
                        setFocalPoint((point) => ({ ...point, x: clampPercent(point.x - step) }))
                      if (event.key === 'ArrowRight')
                        setFocalPoint((point) => ({ ...point, x: clampPercent(point.x + step) }))
                      if (event.key === 'ArrowUp')
                        setFocalPoint((point) => ({ ...point, y: clampPercent(point.y - step) }))
                      if (event.key === 'ArrowDown')
                        setFocalPoint((point) => ({ ...point, y: clampPercent(point.y + step) }))
                    }}
                    onPointerDown={(event) => {
                      event.preventDefault()
                      dragPointer.current = event.pointerId
                      event.currentTarget.setPointerCapture(event.pointerId)
                      setFocalFromPointer(event.clientX, event.clientY)
                    }}
                    onPointerMove={(event) => {
                      if (dragPointer.current === event.pointerId) {
                        setFocalFromPointer(event.clientX, event.clientY)
                      }
                    }}
                    onPointerUp={(event) => {
                      if (dragPointer.current === event.pointerId) dragPointer.current = undefined
                    }}
                    onPointerCancel={() => {
                      dragPointer.current = undefined
                    }}
                    style={{ left: `${focalPoint.x}%`, top: `${focalPoint.y}%` }}
                    type='button'
                  >
                    <PlusIcon />
                  </button>
                ) : null}
              </div>
              {seeking ? (
                <p className='pss-video-poster-editor__status' role='status'>
                  Decoding selected frame…
                </p>
              ) : null}
              {!seeking && !readySource && !error ? (
                <p className='pss-video-poster-editor__status' role='status'>
                  Loading video…
                </p>
              ) : null}
            </div>
            <div className='pss-video-poster-editor__timeline'>
              <div className='pss-video-poster-editor__timeline-labels'>
                <span>Selected frame</span>
                <output aria-live='polite'>
                  {formatTimestamp(position)} / {formatTimestamp(length)}
                </output>
              </div>
              <input
                aria-label='Video timeline'
                className='pss-video-poster-editor__range'
                disabled={!length || applying}
                max={Math.max(0, length)}
                min={0}
                onChange={(event) => void seek(Number(event.target.value))}
                step={0.01}
                type='range'
                value={position}
              />
              {error ? (
                <p className='pss-video-poster-editor__error' role='alert'>
                  {error}
                </p>
              ) : null}
            </div>
          </main>

          <aside aria-label='Video editing tools' className='pss-video-poster-editor__sidebar'>
            <section className='pss-video-poster-editor__group'>
              <div className='pss-video-poster-editor__group-heading'>
                <h3>Poster</h3>
                <Button
                  buttonStyle='none'
                  className='pss-video-poster-editor__reset'
                  disabled={!applyReady || Math.abs(position - initialTimestamp) <= 0.05}
                  onClick={() => void seek(initialTimestamp)}
                  type='button'
                >
                  Reset
                </Button>
              </div>
              <p>Select a frame from the video to use as its poster.</p>
              <div className='pss-video-poster-editor__timestamp'>{formatTimestamp(position)}</div>
            </section>

            <section className='pss-video-poster-editor__group'>
              <div className='pss-video-poster-editor__group-heading'>
                <h3>Focal Point</h3>
                <Button
                  buttonStyle='none'
                  className='pss-video-poster-editor__reset'
                  disabled={focalPoint.x === 50 && focalPoint.y === 50}
                  onClick={() => setFocalPoint({ x: 50, y: 50 })}
                  type='button'
                >
                  Reset
                </Button>
              </div>
              <p>Set the shared focal point for the video and its poster.</p>
              <div className='pss-video-poster-editor__inputs'>
                <label className='pss-video-poster-editor__input'>
                  <span>X %</span>
                  <input
                    max={100}
                    min={0}
                    onChange={(event) => setCoordinate('x', event.target.value)}
                    type='number'
                    value={focalPoint.x}
                  />
                </label>
                <label className='pss-video-poster-editor__input'>
                  <span>Y %</span>
                  <input
                    max={100}
                    min={0}
                    onChange={(event) => setCoordinate('y', event.target.value)}
                    type='number'
                    value={focalPoint.y}
                  />
                </label>
              </div>
            </section>
          </aside>
        </div>
      </section>
    </Drawer>
  )
}

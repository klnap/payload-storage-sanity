'use client'

import { Button } from '@payloadcms/ui'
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

export function VideoPosterSelector({
  src,
  duration,
  onConfirm,
  onCancel,
}: {
  src: string
  duration?: number
  onConfirm: (poster: Blob, timestamp: number, source: string) => void
  onCancel: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const generation = useRef(0)
  const renderedSource = useRef(src)
  renderedSource.current = src
  const cancelWait = useRef<(() => void) | undefined>(undefined)
  const [length, setLength] = useState(duration ?? 0)
  const [position, setPosition] = useState(0)
  const [readySource, setReadySource] = useState<string>()
  const [error, setError] = useState('')
  const [seeking, setSeeking] = useState(false)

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
  }, [src, duration, invalidate])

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
      if (frameVideo.requestVideoFrameCallback) {
        const observe = (_now: number, metadata: { mediaTime: number }) => {
          if (request !== generation.current) return finish()
          if (decodedFrameMatches(target, video.currentTime, metadata.mediaTime)) {
            finish(metadata.mediaTime)
            return
          }
          frameId = frameVideo.requestVideoFrameCallback?.(observe)
        }
        frameId = frameVideo.requestVideoFrameCallback(observe)
      } else inspect()
    })

  const seek = async (next: number, knownLength = length) => {
    const video = videoRef.current
    if (!video || !Number.isFinite(knownLength) || knownLength <= 0) return
    invalidate()
    const request = generation.current
    const requestedSource = src
    setSeeking(true)
    setReadySource(undefined)
    setError('')
    const canvas = canvasRef.current
    if (canvas) {
      canvas.width = 0
      canvas.height = 0
    }
    const target = Math.min(Math.max(next, 0), Math.max(0, knownLength - 0.05))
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
      setPosition(target)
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

  const confirm = () => {
    const canvas = canvasRef.current
    const video = videoRef.current
    if (
      !canvas ||
      !video ||
      !frameReadyForSource(readySource, src) ||
      renderedSource.current !== src ||
      video.getAttribute('src') !== src
    ) {
      return
    }
    const request = generation.current
    const selectedSource = src
    canvas.toBlob(
      (blob) => {
        if (
          !frameCaptureMatches(
            request,
            generation.current,
            selectedSource,
            video.getAttribute('src') ?? ''
          ) ||
          renderedSource.current !== selectedSource ||
          !frameReadyForSource(readySource, renderedSource.current)
        )
          return
        if (blob) onConfirm(blob, position, selectedSource)
        else setError('This browser could not export the selected frame.')
      },
      'image/jpeg',
      0.92
    )
  }

  return (
    <section aria-label='Choose video poster frame' className='grid gap-4 p-4'>
      <video
        key={src}
        aria-hidden='true'
        className='pointer-events-none absolute h-px w-px opacity-0'
        crossOrigin='anonymous'
        muted
        onError={() => setError('This video could not be played or its frame cannot be accessed.')}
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
          void seek(0, seconds)
        }}
        preload='metadata'
        ref={videoRef}
        src={src}
      />
      <canvas
        aria-label='Selected video frame'
        className='max-h-[45svh] max-w-full justify-self-center object-contain'
        ref={canvasRef}
      />
      <label className='grid gap-2'>
        <span>Frame time: {position.toFixed(2)} seconds</span>
        <input
          aria-label='Frame time'
          disabled={!length}
          max={Math.max(0, length)}
          min={0}
          onChange={(event) => void seek(Number(event.target.value))}
          step={0.05}
          type='range'
          value={position}
        />
      </label>
      {error ? <p role='alert'>{error}</p> : null}
      {seeking ? <p role='status'>Decoding frame…</p> : null}
      <div className='flex justify-end gap-2'>
        <Button onClick={onCancel} type='button'>
          Cancel
        </Button>
        <Button
          disabled={!frameReadyForSource(readySource, src) || seeking}
          onClick={confirm}
          type='button'
        >
          Use this frame
        </Button>
      </div>
    </section>
  )
}

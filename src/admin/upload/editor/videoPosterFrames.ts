import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import { decodedFrameMatches, drawVideoFrame } from '../videoFrame'

type FrameCallback = (now: number, metadata: { mediaTime: number }) => void

type VideoFrameAPI = HTMLVideoElement & {
  requestVideoFrameCallback?: (callback: FrameCallback) => number
  cancelVideoFrameCallback?: (id: number) => void
}

/** Holds the cancel function of the seek or frame wait in progress, so a newer request can stop it. */
export type CancelSlot = { current: (() => void) | undefined }

const SEEK_TIMEOUT_MS = 8000

/** Off-screen, muted video used only to decode frames; kept in the DOM so browsers decode reliably. */
export function createHiddenVideo(src: string): HTMLVideoElement {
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

export function disposeHiddenVideo(video: HTMLVideoElement) {
  video.remove()
  video.removeAttribute('src')
  video.load()
}

export function captureFrame(video: HTMLVideoElement, maxEdge: number) {
  const canvas = document.createElement('canvas')
  drawVideoFrame(video, canvas, maxEdge)
  return canvas
}

/** Copies a bitmap onto a canvas, resizing the canvas only when its size changes. */
export function paintCanvas(target: HTMLCanvasElement, source: HTMLCanvasElement) {
  if (target.width !== source.width) target.width = source.width
  if (target.height !== source.height) target.height = source.height
  target.getContext('2d')?.drawImage(source, 0, 0)
}

function waitForSeek(
  video: HTMLVideoElement,
  target: number,
  isCurrent: () => boolean,
  cancelSlot: CancelSlot
) {
  return new Promise<void>((resolve, reject) => {
    let settled = false
    const timeout = window.setTimeout(
      () => finish(new MediaError(K.uploadVideoSeekTimeout)),
      SEEK_TIMEOUT_MS
    )
    const cleanup = () => {
      window.clearTimeout(timeout)
      video.removeEventListener('seeked', onSeeked)
      if (cancelSlot.current === cancel) cancelSlot.current = undefined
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
    cancelSlot.current = cancel
    video.addEventListener('seeked', onSeeked)
    try {
      video.currentTime = target
      onSeeked()
    } catch {
      finish(new MediaError(K.uploadVideoCannotSeek))
    }
  })
}

function waitForFrame(
  video: HTMLVideoElement,
  target: number,
  isCurrent: () => boolean,
  cancelSlot: CancelSlot
) {
  return new Promise<number>((resolve, reject) => {
    const frameVideo = video as VideoFrameAPI
    let settled = false
    let frameId: number | undefined
    let animationFrame: number | undefined
    const timeout = window.setTimeout(
      () => finish(undefined, new MediaError(K.uploadVideoDecodeTimeout)),
      SEEK_TIMEOUT_MS
    )
    const cleanup = () => {
      window.clearTimeout(timeout)
      if (frameId !== undefined) frameVideo.cancelVideoFrameCallback?.(frameId)
      if (animationFrame !== undefined) window.cancelAnimationFrame(animationFrame)
      if (cancelSlot.current === cancel) cancelSlot.current = undefined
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
    cancelSlot.current = cancel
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
}

/** Seeks to the target and resolves true once the decoded frame matches it; false when superseded. */
export async function seekFrame(
  video: HTMLVideoElement,
  target: number,
  isCurrent: () => boolean,
  cancelSlot: CancelSlot
) {
  video.pause()
  if (video.seeking || Math.abs(video.currentTime - target) > 0.001)
    await waitForSeek(video, target, isCurrent, cancelSlot)
  if (!isCurrent()) return false
  const mediaTime = await waitForFrame(video, target, isCurrent, cancelSlot)
  if (!isCurrent()) return false
  if (!decodedFrameMatches(target, video.currentTime, mediaTime))
    throw new MediaError(K.uploadVideoFrameMismatch)
  return true
}

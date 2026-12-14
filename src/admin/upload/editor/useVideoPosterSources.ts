import { type MutableRefObject, useEffect, useRef, useState } from 'react'
import { type StripLayout, stripLayout } from './posterStrip'
import { captureFrame, createHiddenVideo, disposeHiddenVideo } from './videoPosterFrames'
import { type FrameDimensions, sizingImageSvg } from './videoPosterModel'

const STRIP_EDGE = 320
/** Pause between sampled frames so background decoding never competes with the interface. */
const STRIP_PACE_MS = 160

/** Hidden video that decodes poster frames, so selection never moves or pauses the main player. */
export function useHiddenPosterVideo(src: string) {
  const [result, setResult] = useState<{ video?: HTMLVideoElement; failed?: boolean }>({})
  useEffect(() => {
    const video = createHiddenVideo(src)
    const stop = () => {
      window.clearTimeout(timeout)
      video.removeEventListener('loadedmetadata', ready)
      video.removeEventListener('error', fail)
    }
    const ready = () => {
      stop()
      setResult({ video })
    }
    const fail = () => {
      stop()
      disposeHiddenVideo(video)
      setResult({ failed: true })
    }
    const timeout = window.setTimeout(fail, 15_000)
    video.addEventListener('loadedmetadata', ready, { once: true })
    video.addEventListener('error', fail, { once: true })
    return () => {
      stop()
      if (video.isConnected) disposeHiddenVideo(video)
    }
  }, [src])
  return result
}

/** Object URL of a transparent image sized like the source, used as the crop editor's image. */
export function useSizingImageSrc(dimensions: FrameDimensions | undefined) {
  const [src, setSrc] = useState<string>()
  useEffect(() => {
    if (!dimensions) return
    const url = URL.createObjectURL(
      new Blob([sizingImageSvg(dimensions)], { type: 'image/svg+xml' })
    )
    setSrc(url)
    return () => URL.revokeObjectURL(url)
  }, [dimensions])
  return src
}

/**
 * Samples small frames in the background on a second hidden video, so dragging can show the
 * nearest one immediately while the exact frame is still being decoded.
 */
export function usePosterStrip(
  src: string | undefined,
  length: number,
  mainPlaying: MutableRefObject<boolean>,
  scrubTarget: MutableRefObject<number | undefined>
) {
  const strip = useRef<{ layout: StripLayout; frames: (HTMLCanvasElement | undefined)[] }>(
    undefined
  )
  useEffect(() => {
    if (!src || !(length > 0)) return
    const layout = stripLayout(length)
    const frames: (HTMLCanvasElement | undefined)[] = new Array(layout.count)
    strip.current = { layout, frames }
    const video = createHiddenVideo(src)
    const controller = new AbortController()
    const { signal } = controller
    const wait = (event: 'loadedmetadata' | 'seeked' | 'pace') =>
      new Promise<void>((resolve, reject) => {
        const finish = (error?: Error) => {
          video.removeEventListener(event, done)
          video.removeEventListener('error', fail)
          signal.removeEventListener('abort', cancel)
          window.clearTimeout(timer)
          if (error) reject(error)
          else resolve()
        }
        const done = () => finish()
        const fail = () => finish(new Error('Frame sampling failed.'))
        const cancel = () => finish(signal.reason)
        const timer = window.setTimeout(
          event === 'pace' ? done : fail,
          event === 'pace' ? STRIP_PACE_MS : 8000
        )
        if (event !== 'pace') {
          video.addEventListener(event, done, { once: true })
          video.addEventListener('error', fail, { once: true })
        }
        signal.addEventListener('abort', cancel, { once: true })
      })
    void (async () => {
      try {
        if (video.readyState < HTMLMediaElement.HAVE_METADATA) await wait('loadedmetadata')
        for (let index = 0; index < layout.count && !signal.aborted; index++) {
          // Yield to dragging, to the main player and to hidden tabs.
          do {
            await wait('pace')
          } while (
            !signal.aborted &&
            (scrubTarget.current !== undefined ||
              document.visibilityState === 'hidden' ||
              mainPlaying.current)
          )
          if (signal.aborted) return
          const seeked = wait('seeked')
          // A seek to the current time never reports back, so stay just past zero.
          try {
            video.currentTime = Math.max(0.001, index * layout.step)
          } catch {
            controller.abort()
          }
          await seeked
          if (signal.aborted) return
          frames[index] = captureFrame(video, STRIP_EDGE)
        }
      } catch {
        // The slider still works through live seeks.
      } finally {
        if (video.isConnected) disposeHiddenVideo(video)
      }
    })()
    return () => {
      controller.abort()
      if (strip.current?.frames === frames) strip.current = undefined
      if (video.isConnected) disposeHiddenVideo(video)
    }
  }, [src, length, mainPlaying, scrubTarget])
  return strip
}

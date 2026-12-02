'use client'

import BackgroundPlayer from 'next-video/background-player'
import {
  type ComponentProps,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import './video.css'

type BackgroundPlayerProps = ComponentProps<typeof BackgroundPlayer>

export type SanityBackgroundVideoPlayerProps = BackgroundPlayerProps &
  Pick<ComponentProps<'video'>, 'preload'> & {
    posterContent?: ReactNode
  }

/** Adds the optimized poster as an overlay while retaining BackgroundPlayer playback. */
export function SanityBackgroundVideoPlayer({
  posterContent,
  children,
  onPlaying,
  onLoadStart,
  ref: forwardedRef,
  ...props
}: SanityBackgroundVideoPlayerProps) {
  const [playing, setPlaying] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const attachRef = useCallback(
    (element: HTMLVideoElement | null) => {
      videoRef.current = element
      if (typeof forwardedRef === 'function') forwardedRef(element)
      else if (forwardedRef) forwardedRef.current = element
    },
    [forwardedRef]
  )

  useEffect(() => {
    const video = videoRef.current
    if (!video) return

    const syncStartedPlayback = () => {
      if (!video.paused && video.currentTime > 0) setPlaying(true)
    }
    video.addEventListener('timeupdate', syncStartedPlayback)
    syncStartedPlayback()

    return () => video.removeEventListener('timeupdate', syncStartedPlayback)
  }, [])

  return (
    <BackgroundPlayer
      {...props}
      ref={attachRef}
      key={props.src}
      className={['pss-background-player', props.className].filter(Boolean).join(' ')}
      onPlaying={(event) => {
        setPlaying(true)
        onPlaying?.(event)
      }}
      onLoadStart={(event) => {
        setPlaying(false)
        onLoadStart?.(event)
      }}
    >
      {posterContent && (
        <div className='pss-background-poster' hidden={playing}>
          {posterContent}
        </div>
      )}
      {children != null && <div className='pss-background-content'>{children}</div>}
    </BackgroundPlayer>
  )
}

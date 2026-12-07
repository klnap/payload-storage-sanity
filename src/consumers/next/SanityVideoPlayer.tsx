'use client'

import type NextVideoPlayer from 'next-video/player'
import {
  type ComponentProps,
  lazy,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import './video.css'

const Player = lazy(() =>
  import('./SanityVideoTheme').then(({ ThemedVideoPlayer }) => ({ default: ThemedVideoPlayer }))
)

export function SanityVideoPlayer(
  props: Omit<ComponentProps<typeof NextVideoPlayer>, 'poster' | 'children'> & {
    poster?: ComponentProps<typeof NextVideoPlayer>['poster']
    children?: ReactNode
  } & Pick<ComponentProps<'video'>, 'preload'> & { posterSlot?: ReactNode }
) {
  const [playing, setPlaying] = useState(false)
  const { posterSlot, onPlaying, onLoadStart, controls, style, children, poster, ...playerProps } =
    props
  const className = ['pss-consumer-video', props.className].filter(Boolean).join(' ')
  const managedPosterOverlay = controls === false && posterSlot != null
  const videoRef = useRef<HTMLVideoElement>(null)
  const forwardedRef = props.ref
  const attachRef = useCallback(
    (element: HTMLVideoElement | null) => {
      videoRef.current = element
      if (typeof forwardedRef === 'function') forwardedRef(element)
      else if (forwardedRef) forwardedRef.current = element
    },
    [forwardedRef]
  )

  useEffect(() => {
    if (!managedPosterOverlay) return

    const video = videoRef.current
    if (!video) return

    const syncStartedPlayback = () => {
      if (!video.paused && video.currentTime > 0) setPlaying(true)
    }
    video.addEventListener('timeupdate', syncStartedPlayback)
    syncStartedPlayback()

    return () => video.removeEventListener('timeupdate', syncStartedPlayback)
  }, [managedPosterOverlay])

  const player = (
    <Player
      key={props.src}
      {...playerProps}
      ref={attachRef}
      controls={controls}
      poster={managedPosterOverlay ? undefined : poster}
      posterSlot={posterSlot}
      className={className}
      style={
        managedPosterOverlay
          ? { ...style, width: '100%', height: '100%', aspectRatio: undefined }
          : style
      }
      onPlaying={(event) => {
        setPlaying(true)
        onPlaying?.(event)
      }}
      onLoadStart={(event) => {
        setPlaying(false)
        onLoadStart?.(event)
      }}
    >
      {children}
    </Player>
  )

  if (!managedPosterOverlay) return player

  return (
    <div className='pss-video-poster-shell' style={style}>
      {player}
      <div className='pss-video-poster-overlay' hidden={playing}>
        {posterSlot}
      </div>
    </div>
  )
}

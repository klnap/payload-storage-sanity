'use client'

import type BackgroundPlayer from 'next-video/background-player'
import type Player from 'next-video/player'
import type { StaticImageData } from 'next/image'
import { Children, lazy, type ComponentProps, isValidElement, type ReactNode } from 'react'
import type { Asset } from '@/consumers/assets'
import { focalObjectPosition } from '@/consumers/image/focalObjectPosition'
import { mediaTypeFromMimeType } from '@/core/asset-kind'
import { buildSanityVideoPosterUrl, buildSanityVideoUrl } from '@/consumers/video'
import { SanityImage, type SanityImageProps } from './SanityImage/SanityImage'
import { SanityVideoPlayer } from './SanityVideoPlayer'

const SanityBackgroundVideoPlayer = lazy(() =>
  import('./SanityBackgroundVideoPlayer').then(({ SanityBackgroundVideoPlayer }) => ({
    default: SanityBackgroundVideoPlayer,
  }))
)

type PlayerNativeProps = ComponentProps<typeof Player>
type BackgroundNativeProps = ComponentProps<typeof BackgroundPlayer>
type NativePoster = string | StaticImageData
type PosterOptions = Omit<SanityImageProps, 'asset' | 'assetMapping' | 'slot'>
type VideoStyle = NonNullable<PlayerNativeProps['style']>
type VideoPreload = NonNullable<ComponentProps<'video'>['preload']>

type ManagedProps =
  | 'asset'
  | 'src'
  | 'poster'
  | 'playbackId'
  | 'width'
  | 'height'
  | 'preload'
  | 'style'
  | 'children'
  | 'className'
  | 'mode'
  | 'fill'
  | 'objectFit'
  | 'cdnBaseUrl'
  | 'controls'

type VideoIntegrationProps = {
  asset: Asset | null | undefined
  cdnBaseUrl?: string
  /** Fill a parent with explicit dimensions. The parent must establish its own size. */
  fill?: boolean
  /** `contain` preserves the full frame; `cover` uses the saved focal point. */
  objectFit?: 'contain' | 'cover'
  poster?: PosterOptions | NativePoster
  preload?: VideoPreload
  width?: number
  height?: number
  style?: VideoStyle
  className?: string
  children?: ReactNode
}

type PlayerSpecificProps = Omit<PlayerNativeProps, ManagedProps> & {
  mode?: 'player'
  controls?: boolean
}

type BackgroundSpecificProps = Omit<BackgroundNativeProps, ManagedProps | 'theme'> & {
  mode: 'background'
  /** BackgroundPlayer does not expose controls; its native implementation forces them off. */
  controls?: never
  theme?: never
}

export type SanityVideoProps =
  | (VideoIntegrationProps & PlayerSpecificProps)
  | (VideoIntegrationProps & BackgroundSpecificProps)

type PosterDefaults = Pick<PosterOptions, 'sizes' | 'quality'>

/** Plays a stored Sanity file through the selected native next-video implementation. */
export function SanityVideo(props: SanityVideoProps) {
  return renderSanityVideo(props)
}

export function renderSanityVideo(
  props: SanityVideoProps,
  fallback: ReactNode = null,
  posterDefaults?: PosterDefaults
) {
  const {
    asset,
    cdnBaseUrl,
    fill = false,
    objectFit,
    style,
    width,
    height,
    poster,
    posterFetchPriority,
    preload = 'none',
    children,
    className,
    mode = 'player',
    ...nativeProps
  } = props

  if (!asset?.url || mediaTypeFromMimeType(asset.mimeType) !== 'video') return fallback

  const focalX = asset.focalX ?? 50
  const focalY = asset.focalY ?? 50
  const src = buildSanityVideoUrl(
    { url: asset.url, mimeType: asset.mimeType, focalX, focalY },
    cdnBaseUrl
  )
  if (!src) return fallback

  const nativePoster =
    typeof poster === 'string'
      ? poster
      : poster && 'src' in poster && typeof poster.src === 'string'
        ? poster.src
        : undefined
  const posterOptions =
    poster && typeof poster === 'object' && !('src' in poster) ? poster : undefined
  const effectivePosterOptions = mergeDefined(
    posterDefaults ?? {},
    posterOptions ?? {}
  ) as PosterOptions
  const storedPoster = buildSanityVideoPosterUrl(asset.poster, cdnBaseUrl) ?? undefined
  const childrenArray = Children.toArray(children)
  const customSlot = childrenArray.find(
    (child) => isValidElement<{ slot?: string }>(child) && child.props.slot === 'poster'
  )
  const remainingChildren = childrenArray.filter((child) => child !== customSlot)
  const effectiveObjectFit =
    style?.objectFit ?? objectFit ?? (fill || mode === 'background' ? 'cover' : 'contain')
  const objectPosition =
    style?.objectPosition ??
    (effectiveObjectFit === 'cover' ? focalObjectPosition({ focalX, focalY }) : 'center')
  const framing = { objectFit: effectiveObjectFit, objectPosition }
  const aspectRatio =
    width && height
      ? `${width} / ${height}`
      : asset.width && asset.height
        ? `${asset.width} / ${asset.height}`
        : undefined
  const layoutDefaults: VideoStyle = {
    width: fill ? '100%' : mode === 'background' ? (width ?? '100%') : width,
    height: fill ? '100%' : mode === 'background' ? (height ?? 'auto') : height,
    aspectRatio: fill ? undefined : aspectRatio,
    '--media-object-fit': effectiveObjectFit,
    '--media-object-position': objectPosition,
    ...framing,
    ...(fill ? { '--pss-video-fill': '1' } : undefined),
  }
  const layoutStyle = mergeDefined(layoutDefaults, style ?? {})

  const hasStoredPoster = nativePoster === undefined && Boolean(storedPoster) && !customSlot
  const hasManagedPoster = nativePoster === undefined && hasStoredPoster
  const posterFill =
    effectivePosterOptions.fill ??
    !(effectivePosterOptions.width != null || effectivePosterOptions.height != null)
  const posterAsset: Asset | undefined = hasManagedPoster
    ? {
        ...asset,
        ...asset.poster,
        id: storedPoster!,
        url: storedPoster!,
        mimeType: null,
        focalX,
        focalY,
        width: asset.poster?.width,
        height: asset.poster?.height,
        lqip: asset.poster?.lqip,
        alt: '',
        poster: null,
      }
    : undefined
  const optimizedPoster = posterAsset ? (
    <div
      slot={
        mode === 'player' && (props.mode !== 'player' || props.controls !== false)
          ? 'poster'
          : undefined
      }
      className='pss-managed-video-poster'
      style={{ position: 'relative', width: '100%', height: '100%', pointerEvents: 'none' }}
    >
      <SanityImage
        {...effectivePosterOptions}
        asset={posterAsset}
        cdnBaseUrl={effectivePosterOptions.cdnBaseUrl ?? cdnBaseUrl}
        fill={posterFill}
        fetchPriority={effectivePosterOptions.fetchPriority ?? posterFetchPriority}
        style={mergeDefined(framing, effectivePosterOptions.style ?? {})}
      />
    </div>
  ) : undefined
  const posterContent = customSlot ?? optimizedPoster
  const nativePosterUrl = posterContent ? undefined : (nativePoster ?? storedPoster)

  if (mode === 'background') {
    return (
      <SanityBackgroundVideoPlayer
        {...nativeProps}
        key={src}
        src={src}
        poster={nativePosterUrl}
        posterFetchPriority={posterFetchPriority}
        preload={preload}
        className={className}
        posterContent={posterContent}
        style={layoutStyle}
      >
        {remainingChildren}
      </SanityBackgroundVideoPlayer>
    )
  }

  const controls = 'controls' in props ? (props.controls ?? true) : true
  return (
    <SanityVideoPlayer
      {...nativeProps}
      key={src}
      src={src}
      controls={controls}
      poster={nativePosterUrl}
      posterFetchPriority={posterFetchPriority}
      preload={preload}
      posterSlot={posterContent}
      className={className}
      style={layoutStyle}
      autoPlay={nativeProps.autoPlay ?? false}
      muted={nativeProps.muted ?? false}
      loop={nativeProps.loop ?? false}
      playsInline={nativeProps.playsInline ?? true}
    >
      {remainingChildren}
    </SanityVideoPlayer>
  )
}

export function SanityVideoForDispatcher({
  props,
  fallback,
  posterDefaults,
}: {
  props: SanityVideoProps
  fallback: ReactNode
  posterDefaults: PosterDefaults
}) {
  return renderSanityVideo(props, fallback, posterDefaults)
}

function mergeDefined<T extends object>(base: T, overrides: Partial<T>): T {
  const result = { ...base }
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) Object.assign(result, { [key]: value })
  }
  return result
}

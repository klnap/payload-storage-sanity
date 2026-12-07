'use client'

import { lazy, type ReactNode } from 'react'
import type { Asset } from '@/consumers/assets'
import { mediaTypeFromMimeType } from '@/core/asset-kind'
import { SanityImage, type SanityImageProps } from './SanityImage/SanityImage'
import type { SanityVideoProps } from './SanityVideo'

type VideoOptions<T> = T extends unknown ? Omit<T, 'asset'> : never

const SanityVideoForDispatcher = lazy(() =>
  import('./SanityVideo').then(({ SanityVideoForDispatcher }) => ({
    default: SanityVideoForDispatcher,
  }))
)

export type SanityImageOrVideoProps = Pick<SanityImageProps, 'fill' | 'sizes' | 'quality'> & {
  asset: Asset | null | undefined
  image?: Omit<SanityImageProps, 'asset'>
  video?: VideoOptions<SanityVideoProps>
  fallback?: ReactNode
}

export function SanityImageOrVideo({
  asset,
  fill,
  sizes,
  quality,
  image,
  video,
  fallback,
}: SanityImageOrVideoProps) {
  if (!asset || typeof asset.mimeType !== 'string') return fallback ?? null

  switch (mediaTypeFromMimeType(asset.mimeType)) {
    case 'image': {
      const imageProps = mergeDefined({ fill, sizes, quality }, image ?? {})
      return (
        <SanityImage
          {...imageProps}
          asset={asset}
          fallback={imageProps.fallback === undefined ? fallback : imageProps.fallback}
        />
      )
    }
    case 'video': {
      const videoProps = mergeDefined({ fill }, video ?? {}) as VideoOptions<SanityVideoProps>
      return (
        <SanityVideoForDispatcher
          props={{ ...videoProps, asset } as SanityVideoProps}
          fallback={fallback}
          posterDefaults={{ sizes, quality }}
        />
      )
    }
    default:
      return fallback ?? null
  }
}

function mergeDefined<T extends object, U extends object>(base: T, overrides: U): T & U {
  const result = { ...base } as T & U
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) Object.assign(result, { [key]: value })
  }
  return result
}

import type Image from 'next/image'
import type { ComponentProps, ReactNode } from 'react'
import type { Asset } from '@/consumers/assets'
import { resolveSanityImagePopulatedAsset, type SanityImageAssetMapping } from '@/consumers/image'
import { resolveRenderableAsset } from '@/consumers/image/resolveRenderableAsset'
import { type ToSanityImagePropsOptions, toSanityImageProps } from '../toSanityImageProps'
import { resolveSanityImageFallback } from './resolveSanityImageFallback'
import { SanityImageClient } from './SanityImageClient'

type NextImageProps = ComponentProps<typeof Image>

export type SanityImageProps<TAsset extends object = Asset> = {
  asset: TAsset | null | undefined
  /** Maps an application-owned asset shape to the normalized media fields. */
  assetMapping?: SanityImageAssetMapping<TAsset>
  /** Shown when asset/url is missing or when the image fails to load. `null` disables fallback. */
  fallback?: ReactNode | null
} & ToSanityImagePropsOptions &
  Omit<NextImageProps, 'src' | 'overrideSrc' | keyof ToSanityImagePropsOptions | 'fallback'>

export function SanityImage<TAsset extends object = Asset>({
  asset,
  assetMapping,
  fallback,
  alt,
  fallbackAlt,
  fill,
  disableFocal,
  disablePlaceholder,
  placeholderFallback,
  cdnBaseUrl,
  width,
  height,
  style,
  placeholder,
  blurDataURL,
  ...imageProps
}: SanityImageProps<TAsset>) {
  const populatedAsset = resolveSanityImagePopulatedAsset(asset, assetMapping)
  const imageAsset = resolveRenderableAsset(populatedAsset, cdnBaseUrl)

  const derived = toSanityImageProps(imageAsset, {
    alt,
    fallbackAlt,
    fill: fill ?? (width != null && height != null ? false : undefined),
    disableFocal,
    disablePlaceholder,
    placeholderFallback,
    cdnBaseUrl,
  })

  if (!derived) {
    return resolveSanityImageFallback('missing', { fallback, asset: imageAsset }) ?? null
  }

  return (
    <SanityImageClient
      derived={{
        ...derived,
        ...(derived.fill
          ? {}
          : { width: width ?? derived.width, height: height ?? derived.height }),
        style: style ? { ...derived.style, ...style } : derived.style,
        placeholder: placeholder ?? (blurDataURL ? 'blur' : derived.placeholder),
        blurDataURL: blurDataURL ?? derived.blurDataURL,
      }}
      asset={imageAsset}
      fallback={fallback}
      cdnBaseUrl={cdnBaseUrl}
      {...imageProps}
    />
  )
}

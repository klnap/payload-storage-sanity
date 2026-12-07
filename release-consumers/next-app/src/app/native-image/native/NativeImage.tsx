'use client'

import Image from 'next/image'
import { sanityImageLoader } from '@klnap/payload-storage-sanity/consumers/next'

export function NativeImage({
  src,
  alt,
  focalX,
  focalY,
}: {
  src: string
  alt: string
  focalX: number
  focalY: number
}) {
  return (
    <Image
      src={src}
      alt={alt}
      loader={sanityImageLoader}
      fill
      sizes='(max-width: 640px) 90vw, 640px'
      quality={85}
      style={{ objectFit: 'cover', objectPosition: `${focalX}% ${focalY}%` }}
    />
  )
}

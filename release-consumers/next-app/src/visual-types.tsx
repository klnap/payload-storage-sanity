import type {
  Asset,
  AudioAsset,
  FileAsset,
  ImageAsset,
  VideoAsset,
} from '@klnap/payload-storage-sanity'
import {
  SanityImage,
  SanityImageOrVideo,
  SanityVideo,
  type SanityImageOrVideoProps,
} from '@klnap/payload-storage-sanity/consumers/next'
import { createRef } from 'react'

declare const typeTestImage: ImageAsset
declare const typeTestVideo: VideoAsset

export function VisualMedia({
  image,
  video,
  audio,
  file,
}: {
  image: ImageAsset
  video: VideoAsset
  audio: AudioAsset
  file: FileAsset
}) {
  const assets: Asset[] = [image, video, audio, file]
  const imageRef = createRef<HTMLImageElement>()
  const videoRef = createRef<HTMLVideoElement>()

  return (
    <>
      <SanityImage
        asset={image}
        alt=''
        width={640}
        height={480}
        style={{ objectFit: 'cover' }}
        ref={imageRef}
        onLoad={(event) => void event.currentTarget.naturalWidth}
      />
      <SanityVideo
        asset={video}
        ref={videoRef}
        onTimeUpdate={(event) => void event.currentTarget.currentTime}
        poster={{ preload: true, quality: 85, sizes: '100vw' }}
      />
      <SanityVideo asset={video} mode='player' />
      <SanityVideo
        asset={video}
        mode='background'
        autoPlay={false}
        muted={false}
        loop={false}
        preload='metadata'
        fill
        poster={{ preload: true, sizes: '100vw', quality: 85 }}
      />
      <SanityVideo asset={video} poster={{ src: '/manual.jpg', width: 640, height: 480 }} />
      <SanityImageOrVideo
        asset={assets[0]}
        fill
        sizes='33vw'
        quality={85}
        image={{ preload: true, sizes: '100vw' }}
        video={{
          mode: 'background',
          loop: false,
          fill: false,
          poster: { loading: 'lazy', sizes: '50vw', quality: 75 },
        }}
      />
      <SanityImageOrVideo
        asset={video}
        fill
        sizes='33vw'
        quality={85}
        video={{ mode: 'background', fill: false, poster: { fill: false } }}
      />
      <SanityImageOrVideo asset={null} video={{ poster: '/manual.jpg' }} />
    </>
  )
}

// @ts-expect-error The source is owned by the asset.
export const badVideoSource = <SanityVideo asset={null} src='/manual.mp4' />
// @ts-expect-error A branch receives the asset from the dispatcher.
export const badBranchAsset = <SanityImageOrVideo asset={null} image={{ asset: null }} />
// @ts-expect-error A poster receives its source from the video asset.
export const badPosterAsset = <SanityVideo asset={null} poster={{ asset: null }} />
// @ts-expect-error Only the two supported native modes are accepted.
export const badVideoMode = <SanityVideo asset={typeTestVideo} mode='looping' />
// @ts-expect-error BackgroundPlayer does not expose controls.
export const backgroundControls = <SanityVideo asset={typeTestVideo} mode='background' controls />
// The installed next-video player accepts a string-valued preload prop;
// keep the native contract instead of narrowing it independently.
// @ts-expect-error Image preload is a boolean, unlike video preload.
export const badImagePreload = <SanityImage asset={typeTestImage} preload='metadata' />
export const invalidVideoOptions: NonNullable<SanityImageOrVideoProps['video']> = {
  mode: 'background',
  // @ts-expect-error Image-only quality is not a native video option.
  quality: 80,
}

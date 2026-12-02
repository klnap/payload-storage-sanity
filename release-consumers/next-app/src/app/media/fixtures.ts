import type { ImageAsset, VideoAsset } from '@klnap/payload-storage-sanity'

// Public asset URLs only. Set PSS_BENCH_* before `next build` to compare against
// a task-owned hosted Sanity fixture; never put a Sanity write token here.
const imageUrl =
  process.env.PSS_BENCH_IMAGE_URL ??
  'https://cdn.sanity.io/images/demo/production/media-grid-640x480.jpg'
const videoUrl =
  process.env.PSS_BENCH_VIDEO_URL ?? 'https://cdn.sanity.io/files/demo/production/media-grid.mp4'
const posterUrl =
  process.env.PSS_BENCH_POSTER_URL ??
  'https://cdn.sanity.io/images/demo/production/media-grid-poster-640x480.jpg'
const fixedPoster = new URL(posterUrl)
fixedPoster.searchParams.set('auto', 'format')
fixedPoster.searchParams.set('w', '640')
fixedPoster.searchParams.set('q', '80')
export const fixedPosterUrl = fixedPoster.toString()
const videoMimeType = (value: string | undefined): `video/${string}` =>
  value?.startsWith('video/') ? (value as `video/${string}`) : 'video/mp4'

export const imageAsset: ImageAsset = {
  id: 'media-image-fixture',
  url: imageUrl,
  mimeType: 'image/jpeg',
  filename: 'media-grid.jpg',
  filesize: 0,
  title: 'Synthetic media test image',
  alt: 'Synthetic image with four colored regions',
  caption: null,
  credit: null,
  width: 640,
  height: 480,
  focalX: 75,
  focalY: 25,
  poster: null,
}

export const videoAsset: VideoAsset = {
  ...imageAsset,
  id: 'media-video-fixture',
  url: videoUrl,
  mimeType: videoMimeType(process.env.PSS_BENCH_VIDEO_MIME),
  filename: 'media-grid.webm',
  title: 'Synthetic media test video',
  alt: null,
  poster: {
    url: posterUrl,
    width: 640,
    height: 480,
  },
}

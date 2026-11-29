import { describe, expect, test } from 'bun:test'
import { buildSanityVideoUrl } from './video'

const video = {
  mediaType: 'video' as const,
  url: 'https://cdn.sanity.io/files/project/dataset/clip.mp4',
  focalX: 50,
  focalY: 50,
}

describe('buildSanityVideoUrl', () => {
  test('returns the original Sanity file URL without image transformations', () => {
    expect(buildSanityVideoUrl(video)).toBe(video.url)
  })

  test('uses the configured Sanity CDN origin', () => {
    expect(buildSanityVideoUrl(video, 'https://media.example.com')).toBe(
      'https://media.example.com/files/project/dataset/clip.mp4'
    )
  })

  test('rejects non-video and non-Sanity file URLs', () => {
    expect(buildSanityVideoUrl({ ...video, mediaType: 'file' })).toBeNull()
    expect(
      buildSanityVideoUrl({
        ...video,
        url: 'https://cdn.sanity.io/images/project/dataset/clip.jpg',
      })
    ).toBeNull()
    expect(
      buildSanityVideoUrl({ ...video, url: 'https://example.com/files/project/dataset/clip.mp4' })
    ).toBeNull()
    expect(buildSanityVideoUrl({ ...video, focalX: 101 })).toBeNull()
  })
})

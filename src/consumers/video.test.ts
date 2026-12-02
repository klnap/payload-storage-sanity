import { describe, expect, test } from 'bun:test'
import { buildSanityVideoPosterUrl, buildSanityVideoUrl } from './video'

const video = {
  mimeType: 'video/mp4',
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
    expect(buildSanityVideoUrl({ ...video, mimeType: 'application/pdf' })).toBeNull()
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

  test('rejects loopback CDN destinations', () => {
    for (const cdnBaseUrl of [
      'https://127.3.4.5',
      'https://2130706433',
      'https://localhost.',
      'https://[::1]',
      'https://[::ffff:127.0.0.1]',
      'http://127.0.0.1',
    ]) {
      expect(buildSanityVideoUrl(video, cdnBaseUrl)).toBeNull()
    }
  })

  test('rejects loopback poster URLs, including a matching configured origin', () => {
    const poster = {
      ...video,
      url: 'https://127.0.0.1/images/project/dataset/poster.jpg',
    }
    expect(buildSanityVideoPosterUrl(poster, 'https://127.0.0.1')).toBeNull()
    expect(
      buildSanityVideoPosterUrl(
        {
          ...poster,
          url: 'https://cdn.sanity.io/images/project/dataset/poster.jpg',
        },
        'https://127.0.0.1'
      )
    ).toBeNull()
  })
})

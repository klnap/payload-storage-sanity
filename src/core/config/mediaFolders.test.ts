import { describe, expect, test } from 'bun:test'
import { resolveSanityMediaFolder } from './mediaFolders'

describe('resolveSanityMediaFolder', () => {
  test('uses per-type defaults and ordinary collection/global precedence', () => {
    expect(resolveSanityMediaFolder('image')).toBe('Payload/images')
    expect(resolveSanityMediaFolder('video')).toBe('Payload/videos')
    expect(resolveSanityMediaFolder('audio')).toBe('Payload/audio')
    expect(resolveSanityMediaFolder('file')).toBe('Payload/files')
    expect(
      resolveSanityMediaFolder('image', { image: 'Collection/images' }, { image: 'Global' })
    ).toBe('Collection/images')
    expect(resolveSanityMediaFolder('image', undefined, { image: 'Global' })).toBe('Global')
    expect(resolveSanityMediaFolder('image', 'Exact/path')).toBe('Exact/path')
  })

  test('resolves poster overrides before deriving the video poster folder', () => {
    expect(resolveSanityMediaFolder('poster')).toBe('Payload/videos/_posters')
    expect(resolveSanityMediaFolder('poster', { video: 'Collection/videos' })).toBe(
      'Collection/videos/_posters'
    )
    expect(resolveSanityMediaFolder('poster', undefined, { video: 'Global/videos' })).toBe(
      'Global/videos/_posters'
    )
    expect(resolveSanityMediaFolder('poster', { poster: 'Collection/posters' })).toBe(
      'Collection/posters'
    )
    expect(
      resolveSanityMediaFolder(
        'poster',
        { poster: 'Collection/posters' },
        { poster: 'Global/posters' }
      )
    ).toBe('Collection/posters')
    expect(resolveSanityMediaFolder('poster', undefined, { poster: 'Global/posters' })).toBe(
      'Global/posters'
    )
    expect(resolveSanityMediaFolder('poster', 'Exact/path')).toBe('Exact/path')
  })

  test('supports disabling folder assignment', () => {
    expect(resolveSanityMediaFolder('image', false)).toBe(false)
    expect(resolveSanityMediaFolder('image', { image: false })).toBe(false)
    expect(resolveSanityMediaFolder('image', undefined, false)).toBe(false)
    expect(resolveSanityMediaFolder('image', { image: 'Collection/images' }, false)).toBe(false)
    expect(resolveSanityMediaFolder('poster', { video: false })).toBe(false)
    expect(resolveSanityMediaFolder('poster', { poster: false })).toBe(false)
    expect(resolveSanityMediaFolder('poster', { video: false, poster: 'Override/posters' })).toBe(
      'Override/posters'
    )
    expect(resolveSanityMediaFolder('poster', { poster: 'Override/posters' }, false)).toBe(false)
  })
})

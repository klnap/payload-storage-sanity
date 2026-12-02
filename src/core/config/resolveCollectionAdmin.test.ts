import { describe, expect, test } from 'bun:test'

import { resolveCollectionAdmin } from '@/core/config'

describe('resolveCollectionAdmin', () => {
  test('defaults uploadBusyShield true', () => {
    expect(resolveCollectionAdmin(undefined, true)).toEqual({
      uploadBusyShield: true,
      gallery: true,
      videoPlayer: 'native',
    })
  })

  test('merges plugin and collection admin options', () => {
    expect(
      resolveCollectionAdmin(
        { uploadBusyShield: true, videoPlayer: 'next-video' },
        { admin: { uploadBusyShield: false } }
      )
    ).toEqual({
      uploadBusyShield: false,
      gallery: true,
      videoPlayer: 'next-video',
    })
  })

  test('allows a collection to override the configured video player', () => {
    expect(
      resolveCollectionAdmin({ videoPlayer: 'next-video' }, { admin: { videoPlayer: 'native' } })
        .videoPlayer
    ).toBe('native')
  })
})

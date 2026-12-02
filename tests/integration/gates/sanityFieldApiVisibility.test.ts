import { describe, expect, test } from 'bun:test'

import { sanityMediaDefaultPopulateSelect, sanityMediaForceSelect } from '@/payload/populate'

describe('sanityFieldApiVisibility', () => {
  test('forceSelect keeps the hidden snapshot and URL fields selected', () => {
    expect(sanityMediaForceSelect).toEqual({
      sanity: { asset: true },
      sync: true,
      url: true,
      thumbnailURL: true,
    })
  })

  test('the default populate selects the Sanity JSON snapshot atomically', () => {
    expect(sanityMediaDefaultPopulateSelect()).toMatchObject({
      sanity: { asset: true },
      poster: { sanity: { asset: true } },
    })
    expect(sanityMediaDefaultPopulateSelect()).not.toHaveProperty('metadata')
  })
})

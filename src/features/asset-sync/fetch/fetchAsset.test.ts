import { describe, expect, mock, test } from 'bun:test'
import type { SanityClient } from '@sanity/client'

import { fetchSanityAssetSafe, mediaPatchFromSanityAsset } from '@/features/asset-sync'

const validAsset = {
  _id: 'image-abc-jpg',
  _type: 'sanity.imageAsset',
  assetId: 'abc',
  url: 'https://cdn.sanity.io/images/demo/production/abc.jpg',
  mimeType: 'image/jpeg',
  originalFilename: 'abc.jpg',
  metadata: {
    dimensions: { width: 400, height: 300, aspectRatio: 1.33 },
  },
}
const validFileAsset = {
  _id: 'file-video123-mp4',
  _type: 'sanity.fileAsset',
  assetId: 'video123',
  extension: 'mp4',
  url: 'https://cdn.sanity.io/files/demo/production/video123.mp4',
  mimeType: 'video/mp4',
  originalFilename: 'clip.mp4',
  metadata: { duration: 9.5 },
}

describe('fetchSanityAssetSafe', () => {
  test('returns missing for empty asset id without calling upstream', async () => {
    const getDocument = mock(async () => validAsset)
    const client = { getDocument } as unknown as SanityClient

    const result = await fetchSanityAssetSafe(client, '')

    expect(result).toEqual({ status: 'missing', message: 'Empty Sanity asset id' })
    expect(getDocument).not.toHaveBeenCalled()
  })

  test('returns available when Sanity document parses', async () => {
    const client = {
      getDocument: mock(async () => validAsset),
    } as unknown as SanityClient

    const result = await fetchSanityAssetSafe(client, 'image-abc-jpg')

    expect(result.status).toBe('available')
    if (result.status === 'available') {
      expect(result.asset._id).toBe('image-abc-jpg')
    }
  })

  test('returns available for Sanity file assets and rejects mismatched identities', async () => {
    const fileClient = {
      getDocument: mock(async () => validFileAsset),
    } as unknown as SanityClient

    const fileResult = await fetchSanityAssetSafe(fileClient, validFileAsset._id)
    expect(fileResult).toMatchObject({ status: 'available', asset: { _type: 'sanity.fileAsset' } })

    const mismatchedClient = {
      getDocument: mock(async () => ({ ...validAsset, _id: 'image-other-jpg' })),
    } as unknown as SanityClient
    expect(await fetchSanityAssetSafe(mismatchedClient, 'image-abc-jpg')).toMatchObject({
      status: 'error',
      message: 'Sanity returned a different asset than requested',
    })
  })

  test('returns missing on Sanity 404 without throwing', async () => {
    const notFound = Object.assign(new Error('Not found'), { statusCode: 404 })
    const client = {
      getDocument: mock(async () => {
        throw notFound
      }),
    } as unknown as SanityClient

    const result = await fetchSanityAssetSafe(client, 'image-gone-jpg')

    expect(result).toEqual({ status: 'missing', message: 'Sanity asset not found' })
  })

  test('returns error for non-404 upstream failures', async () => {
    const client = {
      getDocument: mock(async () => {
        throw new Error('upstream timeout')
      }),
    } as unknown as SanityClient

    const result = await fetchSanityAssetSafe(client, 'image-broken-jpg')

    expect(result.status).toBe('error')
    if (result.status === 'error') {
      expect(result.message).toBe('upstream timeout')
    }
  })

  test('returns error when a present document fails schema validation', async () => {
    const client = {
      getDocument: mock(async () => ({ _id: 'file-doc', assetId: 'x' })),
    } as unknown as SanityClient

    const result = await fetchSanityAssetSafe(client, 'file-doc')

    expect(result).toEqual({
      status: 'error',
      message: 'Sanity returned an invalid asset document',
    })
  })
})

describe('mediaPatchFromSanityAsset', () => {
  test('maps asset fields into Payload media patch shape', () => {
    const patch = mediaPatchFromSanityAsset(validAsset as never)

    expect(patch.sanity?.asset?._id).toBe('image-abc-jpg')
    expect(patch.sanity?.asset?.url).toBe(validAsset.url)
    expect((patch.sanity?.asset?.metadata as { dimensions?: unknown })?.dimensions).toEqual({
      width: 400,
      height: 300,
      aspectRatio: 1.33,
    })
  })

  test('maps file assets to their classified media type and keeps video duration', () => {
    const patch = mediaPatchFromSanityAsset(validFileAsset as never)

    expect(patch.sanity?.asset?._id).toBe(validFileAsset._id)
    expect(patch.mediaMetadata).toMatchObject({ mediaType: 'video', duration: 9.5 })
  })

  test('uses the Sanity extension when optional filename and MIME metadata are absent', () => {
    const patch = mediaPatchFromSanityAsset({
      ...validFileAsset,
      mimeType: '',
      originalFilename: undefined,
      metadata: undefined,
    } as never)

    expect(patch.mediaMetadata).toMatchObject({ mediaType: 'video' })
  })
})

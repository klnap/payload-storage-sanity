import { describe, expect, test } from 'bun:test'
import type { SanityClient } from '@sanity/client'
import { fetchSanityAsset } from '@/sanity/client/fetchSanityAsset'

describe('fetchSanityAsset', () => {
  test('fetches and parses a file asset with available video metadata', async () => {
    const document = {
      _id: 'file-video-mp4',
      _type: 'sanity.fileAsset',
      assetId: 'video',
      extension: 'mp4',
      mimeType: 'video/mp4',
      path: 'files/video.mp4',
      sha1hash: 'hash',
      size: 1024,
      url: 'https://cdn.sanity.io/files/demo/production/video.mp4',
      metadata: {
        dimensions: { width: 1920, height: 1080, aspectRatio: 16 / 9 },
        duration: 12.5,
      },
    }
    let query = ''
    let params: Record<string, unknown> = {}
    const client = {
      fetch: async (nextQuery: string, nextParams: Record<string, unknown>) => {
        query = nextQuery
        params = nextParams
        return document
      },
    } as unknown as SanityClient

    const asset = await fetchSanityAsset(client, 'file-video-mp4')

    expect(query).toContain('"sanity.fileAsset"')
    expect(params).toEqual({ id: 'file-video-mp4' })
    expect(asset._type).toBe('sanity.fileAsset')
    if (asset._type === 'sanity.fileAsset') {
      expect(asset.metadata?.duration).toBe(12.5)
    }
  })

  test('rejects missing or invalid asset documents', async () => {
    const client = {
      fetch: async () => null,
    } as unknown as SanityClient

    await expect(fetchSanityAsset(client, 'missing')).rejects.toThrow(
      'Sanity asset not found: missing'
    )
  })
})

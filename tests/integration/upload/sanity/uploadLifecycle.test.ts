import { describe, expect, mock, test } from 'bun:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SanityClient } from '@sanity/client'
import type { CollectionConfig } from 'payload'

import { createSanityAdapter } from '@/payload/storage'
import { mockUploadReq } from '../../../helpers/mockPayloadReq'

const collection = { slug: 'media', fields: [] } as CollectionConfig

const hydratedAsset = {
  _id: 'image-abc123-800x600-jpg',
  _type: 'sanity.imageAsset',
  _rev: 'rev-1',
  _createdAt: '2020-01-01T00:00:00Z',
  _updatedAt: '2020-01-02T00:00:00Z',
  assetId: 'abc123',
  extension: 'jpg',
  mimeType: 'image/jpeg',
  path: 'images/demo/production/abc123-800x600.jpg',
  sha1hash: 'abc123',
  size: 1000,
  url: 'https://cdn.sanity.io/images/demo/production/abc123-800x600.jpg',
  metadata: {
    dimensions: { width: 800, height: 600, aspectRatio: 1.33 },
  },
}

describe('upload lifecycle integration', () => {
  test('streams from disk when buffer is empty and persists native dimensions on media patch', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sanity-upload-'))
    const filePath = join(dir, 'photo.png')
    writeFileSync(filePath, 'png-bytes')

    const upload = mock(async (_type: string, body: unknown, options: { contentType: string }) => {
      expect(options.contentType).toBe('image/png')
      expect(body).not.toBeInstanceOf(Buffer)
      return hydratedAsset
    })

    const fetchMock = mock(async () => hydratedAsset)
    const client = {
      projectId: 'demo',
      dataset: 'production',
      assets: { upload },
      mutate: mock(async () => ({})),
      fetch: fetchMock,
    } as unknown as SanityClient

    const adapter = createSanityAdapter({
      client,
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
    })({ collection })
    const result = await adapter.handleUpload({
      collection,
      data: { title: 'Disk upload' },
      file: {
        buffer: Buffer.alloc(0),
        tempFilePath: filePath,
        filename: 'photo.png',
        mimeType: 'application/octet-stream',
        filesize: 9,
      },
      req: mockUploadReq(),
    } as never)

    expect(upload).toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      title: 'Disk upload',
      sanity: {
        asset: {
          _id: hydratedAsset._id,
          url: hydratedAsset.url,
          metadata: { dimensions: { width: 800, height: 600, aspectRatio: 1.33 } },
          size: 1000,
        },
      },
      sync: { status: 'available' },
      width: 800,
      height: 600,
      mimeType: 'image/png',
    })
    expect(result).not.toHaveProperty('metadata')
  })

  test('skips hydration fetch when upload response already includes revision and metadata', async () => {
    const upload = mock(async () => hydratedAsset)
    const fetchMock = mock(async () => hydratedAsset)
    const client = {
      assets: { upload },
      mutate: mock(async () => ({})),
      fetch: fetchMock,
    } as unknown as SanityClient

    const adapter = createSanityAdapter({
      client,
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
    })({ collection })
    await adapter.handleUpload({
      collection,
      data: {},
      file: {
        buffer: Buffer.from('jpg'),
        filename: 'photo.jpg',
        mimeType: 'image/jpeg',
        filesize: 3,
      },
      req: mockUploadReq(),
    } as never)

    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('hydrates asset when upload response is incomplete', async () => {
    const sparseUpload = {
      _id: hydratedAsset._id,
      _type: hydratedAsset._type,
      _rev: '',
      assetId: hydratedAsset.assetId,
      url: hydratedAsset.url,
      mimeType: hydratedAsset.mimeType,
    }

    const upload = mock(async () => sparseUpload)
    const fetchMock = mock(async () => hydratedAsset)
    const client = {
      assets: { upload },
      mutate: mock(async () => ({})),
      fetch: fetchMock,
    } as unknown as SanityClient

    const adapter = createSanityAdapter({
      client,
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
    })({ collection })
    const result = await adapter.handleUpload({
      collection,
      data: {},
      file: {
        buffer: Buffer.from('jpg'),
        filename: 'photo.jpg',
        mimeType: 'image/jpeg',
        filesize: 3,
      },
      req: mockUploadReq(),
    } as never)

    expect(fetchMock).toHaveBeenCalled()
    expect(
      (
        result as {
          sanity?: { asset?: { metadata?: { dimensions?: { width?: number } } } }
        }
      ).sanity?.asset?.metadata?.dimensions?.width
    ).toBe(800)
  })

  test('hydrates available video metadata from the Sanity file asset document', async () => {
    const sparseUpload = {
      _id: 'file-video-mp4',
      _type: 'sanity.fileAsset',
      _rev: '',
      assetId: 'video',
      url: 'https://cdn.sanity.io/files/demo/production/video.mp4',
      mimeType: 'video/mp4',
    }
    const hydratedVideo = {
      ...sparseUpload,
      _rev: 'rev-1',
      extension: 'mp4',
      path: 'files/demo/production/video.mp4',
      sha1hash: 'hash',
      size: 1000,
      metadata: {
        dimensions: { width: 1920, height: 1080, aspectRatio: 16 / 9 },
        duration: 12.5,
      },
    }
    const upload = mock(async () => sparseUpload)
    const fetchMock = mock(async () => hydratedVideo)
    const client = {
      assets: { upload },
      mutate: mock(async () => ({})),
      fetch: fetchMock,
    } as unknown as SanityClient

    const adapter = createSanityAdapter({
      client,
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
    })({ collection })
    const result = await adapter.handleUpload({
      collection,
      data: {},
      file: {
        buffer: Buffer.from('video'),
        filename: 'video.mp4',
        mimeType: 'video/mp4',
        filesize: 5,
      },
      req: mockUploadReq(),
    } as never)

    expect(fetchMock).toHaveBeenCalled()
    expect(result).toMatchObject({
      width: 1920,
      height: 1080,
      mimeType: 'video/mp4',
      sanity: { asset: { _type: 'sanity.fileAsset', metadata: hydratedVideo.metadata } },
    })
    expect(result).not.toHaveProperty('metadata')
  })

  test('generateURL returns empty string for unavailable sync status', () => {
    const client = { projectId: 'demo', dataset: 'production' } as unknown as SanityClient
    const adapter = createSanityAdapter({
      client,
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
    })({ collection })

    const url = adapter.generateURL?.({
      collection,
      data: {
        sanity: { asset: { _id: 'image-a-jpg', path: 'images/demo/a.jpg' } },
        sync: { status: 'deleted' },
      },
      filename: 'a.jpg',
    } as never)

    expect(url).toBe('')
  })
})

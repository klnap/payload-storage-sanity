import { describe, expect, test } from 'bun:test'

import { createSanityMediaPersistUpstreamBeforeChangeHook } from '@/features/media/document'
import { SANITY_POSTER_SOURCE_ASSET_CONTEXT_KEY } from '@/features/media/fields'
import { markNativeMediaRestore } from '@/features/media/internalRequestMarkers'

describe('createSanityMediaPersistUpstreamBeforeChangeHook', () => {
  test('keeps the stored sanity.asset identity when an update without bytes carries another _id', async () => {
    const hook = createSanityMediaPersistUpstreamBeforeChangeHook()

    const result = (await hook({
      data: {
        filename: 'photo.jpg',
        sanity: {
          asset: {
            _id: 'image-attacker-jpg',
            path: 'attacker/path',
            url: 'https://cdn.sanity.io/attacker.jpg',
          },
        },
      },
      operation: 'update',
      originalDoc: {
        id: 3,
        filename: 'photo.jpg',
        sanity: {
          asset: {
            _id: 'image-stored-jpg',
            path: 'stored/path',
            url: 'https://cdn.sanity.io/stored.jpg',
          },
        },
      },
      req: { context: {}, query: {} },
    } as never)) as { sanity: { asset: Record<string, unknown> } }

    expect(result.sanity.asset._id).toBe('image-stored-jpg')
    expect(result.sanity.asset.path).toBe('stored/path')
    expect(result.sanity.asset.url).toBe('https://cdn.sanity.io/stored.jpg')
  })

  test('drops a client-supplied sanity.asset._id when the stored row has no asset', async () => {
    const hook = createSanityMediaPersistUpstreamBeforeChangeHook()

    const result = (await hook({
      data: { filename: 'photo.jpg', sanity: { asset: { _id: 'image-attacker-jpg' } } },
      operation: 'update',
      originalDoc: { id: 3, filename: 'photo.jpg' },
      req: { context: {}, query: {} },
    } as never)) as { sanity: { asset: Record<string, unknown> } }

    expect(result.sanity.asset._id).toBeNull()
  })

  test('preserves technical metadata on updates without new upload bytes', async () => {
    const hook = createSanityMediaPersistUpstreamBeforeChangeHook()

    const result = (await hook({
      data: { filename: 'video.mp4', mediaMetadata: { mediaType: 'video' } },
      operation: 'update',
      originalDoc: {
        id: 3,
        filename: 'video.mp4',
        mediaMetadata: { mediaType: 'video', width: 1920, height: 1080, duration: 12.5 },
      },
      req: { context: {}, query: {} },
    } as never)) as {
      mediaMetadata: { mediaType: string; width?: number; height?: number; duration?: number }
    }

    expect(result.mediaMetadata).toEqual({
      mediaType: 'video',
      width: 1920,
      height: 1080,
      duration: 12.5,
    })
  })

  test('preserves poster and focal metadata on partial editorial updates', async () => {
    const hook = createSanityMediaPersistUpstreamBeforeChangeHook()
    const originalVersion = {
      id: 3,
      filename: 'video.mp4',
      focalX: 42,
      focalY: 58,
      mediaMetadata: {
        mediaType: 'video',
        poster: {
          asset: { _id: 'image-poster', url: 'https://cdn.sanity.io/poster.jpg' },
          timestamp: 3.25,
        },
      },
    }
    const result = (await hook({
      data: { focalY: 64, mediaMetadata: { poster: { timestamp: 5 } } },
      operation: 'update',
      originalDoc: originalVersion,
      req: { context: {}, query: {} },
    } as never)) as {
      focalX: number
      focalY: number
      mediaMetadata: { mediaType: string; poster: { asset: { _id: string }; timestamp: number } }
    }

    expect(result).toMatchObject({
      focalX: 42,
      focalY: 64,
      mediaMetadata: {
        mediaType: 'video',
        poster: { asset: { _id: 'image-poster' }, timestamp: 5 },
      },
    })
    expect(originalVersion.mediaMetadata.poster).toEqual({
      asset: { _id: 'image-poster', url: 'https://cdn.sanity.io/poster.jpg' },
      timestamp: 3.25,
    })
  })

  test('keeps historical media fields unchanged during Payload version restoration', async () => {
    const hook = createSanityMediaPersistUpstreamBeforeChangeHook('media')
    const data = {
      filename: 'historical.mp4',
      focalX: null,
      focalY: 22,
      mediaMetadata: {
        mediaType: 'video',
        poster: { asset: { _id: 'image-historical-poster' }, timestamp: 2 },
      },
      sanity: { asset: { _id: 'file-historical-video' } },
    }
    const req = { context: { isRestoringVersion: true }, query: {} }
    markNativeMediaRestore(req as never)
    const statements: string[] = []
    req.payload = {
      db: {
        packageName: '@payloadcms/db-postgres',
        sessions: {
          'restore-tx': {
            db: {
              execute: async (query: string) => {
                statements.push(query)
                return query === 'show transaction_isolation'
                  ? { rows: [{ transaction_isolation: 'read committed' }] }
                  : { rows: [] }
              },
            },
          },
        },
      },
    } as never
    req.transactionID = 'restore-tx'

    const result = await hook({
      data,
      operation: 'update',
      originalDoc: {
        id: 3,
        filename: 'current.mp4',
        focalX: 64,
        focalY: 58,
        mediaMetadata: {
          mediaType: 'video',
          poster: { asset: { _id: 'image-current-poster' }, timestamp: 5 },
        },
        sanity: { asset: { _id: 'file-current-video' } },
      },
      req,
    } as never)

    expect(result).toBe(data)
    expect(statements).toContain(
      "select pg_advisory_xact_lock(hashtext('payload-storage-sanity:media-row:3'))"
    )
    expect(req.context.skipCloudStorage).toBeUndefined()
    expect(result).toMatchObject({
      filename: 'historical.mp4',
      focalX: null,
      focalY: 22,
      mediaMetadata: {
        poster: { asset: { _id: 'image-historical-poster' }, timestamp: 2 },
      },
      sanity: { asset: { _id: 'file-historical-video' } },
    })
  })

  test('fails closed when restoring a video on an adapter without transaction-scoped locks', async () => {
    const hook = createSanityMediaPersistUpstreamBeforeChangeHook('media')
    const req = { context: {}, query: {}, payload: { db: { packageName: 'sqlite' } } }
    markNativeMediaRestore(req as never)

    await expect(
      hook({
        data: { mediaMetadata: { mediaType: 'video' } },
        operation: 'update',
        originalDoc: { id: 'video-1', mediaMetadata: { mediaType: 'video' } },
        req,
      } as never)
    ).rejects.toThrow('Video version restoration requires a transaction-scoped media row lock.')
  })

  test('caller-supplied isRestoringVersion context does not bypass media field sanitization', async () => {
    const hook = createSanityMediaPersistUpstreamBeforeChangeHook('media')
    const data = {
      filename: 'edited.jpg',
      sanity: { asset: { _id: 'forged-asset' } },
      mediaMetadata: { mediaType: 'video' },
    }
    const result = await hook({
      data,
      operation: 'update',
      originalDoc: {
        id: 12,
        filename: 'stored.jpg',
        sanity: { asset: { _id: 'stored-asset' } },
        mediaMetadata: { mediaType: 'image' },
      },
      req: { context: { isRestoringVersion: true } },
    } as never)

    expect(result).not.toBe(data)
    expect(result).toMatchObject({ sanity: { asset: { _id: 'stored-asset' } } })
  })

  test('clears the old poster when uploaded bytes replace its source video', async () => {
    const hook = createSanityMediaPersistUpstreamBeforeChangeHook()
    const result = (await hook({
      data: { filename: 'replacement.mp4', mediaMetadata: { mediaType: 'video' } },
      operation: 'update',
      originalDoc: {
        id: 3,
        filename: 'video.mp4',
        focalX: 42,
        focalY: 58,
        mediaMetadata: {
          mediaType: 'video',
          poster: { asset: { _id: 'image-old-poster' }, timestamp: 3.25 },
        },
      },
      req: { context: {}, file: { data: Buffer.from('replacement') }, query: {} },
    } as never)) as {
      mediaMetadata: { poster: unknown }
    }

    expect(result.mediaMetadata.poster).toEqual({ asset: null, timestamp: null })
  })

  test('fails closed for poster writes when the adapter cannot lock the video row', async () => {
    const hook = createSanityMediaPersistUpstreamBeforeChangeHook('media')
    await expect(
      hook({
        data: { mediaMetadata: { poster: { asset: { _id: 'image-poster' }, timestamp: 2 } } },
        operation: 'update',
        originalDoc: {
          id: 'video-1',
          mediaMetadata: { mediaType: 'video' },
          sanity: { asset: { _id: 'file-video' } },
        },
        req: {
          context: { [SANITY_POSTER_SOURCE_ASSET_CONTEXT_KEY]: 'file-video' },
          payload: { db: { packageName: 'sqlite' } },
          query: {},
        },
      } as never)
    ).rejects.toThrow('Poster updates require a transaction-scoped media row lock.')
  })

  test('rejects poster writes when a locked video document has changed media type', async () => {
    const hook = createSanityMediaPersistUpstreamBeforeChangeHook('media')
    await expect(
      hook({
        data: { mediaMetadata: { poster: { asset: { _id: 'image-poster' }, timestamp: 2 } } },
        operation: 'update',
        originalDoc: {
          id: 'video-1',
          mediaMetadata: { mediaType: 'video' },
          sanity: { asset: { _id: 'file-video' } },
        },
        req: {
          context: { [SANITY_POSTER_SOURCE_ASSET_CONTEXT_KEY]: 'file-video' },
          payload: {
            db: {
              packageName: 'postgres',
              sessions: {
                '1': {
                  db: {
                    execute: async (query: string) => ({
                      rows:
                        query === 'show transaction_isolation'
                          ? [{ transaction_isolation: 'read committed' }]
                          : [],
                    }),
                  },
                },
              },
            },
            findByID: async () => ({
              id: 'video-1',
              mediaMetadata: { mediaType: 'image' },
              sanity: { asset: { _id: 'file-video' } },
            }),
          },
          query: {},
          transactionID: '1',
        },
      } as never)
    ).rejects.toThrow()
  })
})

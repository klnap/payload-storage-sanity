import { expect, test } from 'bun:test'
import { POSTER_DRAFT_FIELD } from '@/core/contracts'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { createExternalAssetUploadHandler } from './externalAssetUpload'
import { withPreparedMedia } from './MediaSavePreparation'

const endpoint = 'https://worker.example.com/sanity-storage/upload'
const ticketURL = 'https://cms.example.com/api/sanity-storage/upload/tickets'
const original = new File(['original'], 'video.mp4', { type: 'video/mp4' })
const prepared = new File(['prepared'], 'video.mp4', { type: 'video/mp4' })

test('hands prepared bytes to either Payload transport and honors a bound poster draft', async () => {
  for (const transport of ['internal', 'external']) {
    let handedOff: File | undefined
    const fetcher = (async (_url, init) => {
      expect(JSON.parse(String(init?.body)).size).toBe(prepared.size)
      return Response.json({ endpoint, protocolVersion: 2, ticket: 'ticket' })
    }) as typeof fetch
    const external = createExternalAssetUploadHandler(
      {
        collection: 'media',
        endpoint,
        ticketURL,
        protocolVersion: 2,
        sendFile: async (_url, { body }) => {
          handedOff = body
          return Response.json({ receipt: 'receipt' })
        },
      },
      fetcher
    )
    const serialize = withPreparedMedia(
      async (overrides, options) => {
        expect(overrides?.title).toBe('Example')
        const file = options?.data?.file as File
        if (transport === 'external') await external({ file })
        else handedOff = file
        return new FormData()
      },
      () => ({ file: original, [POSTER_DRAFT_FIELD]: 'bound-poster' }),
      async (file, hasPosterDraft) => {
        expect(file).toBe(original)
        expect(hasPosterDraft).toBe(true)
        return { file: prepared }
      },
      (key) => key
    )
    await serialize({ title: 'Example' })
    expect(handedOff).toBe(prepared)
    expect(await handedOff?.text()).toBe('prepared')
  }
})

test('leaves the selected bytes on an optional skip and never submits after cancellation', async () => {
  let submissions = 0
  const native: Parameters<typeof withPreparedMedia>[0] = (_overrides, options) => {
    submissions++
    expect(options?.data?.file).toBe(original)
    return new FormData()
  }
  const getData = () => ({ file: original })
  const optionalSkip = withPreparedMedia(
    native,
    getData,
    async () => undefined,
    (key) => key
  )
  await optionalSkip(undefined, { data: getData() })
  const cancelled = withPreparedMedia(
    native,
    getData,
    async () => {
      throw new DOMException('Aborted', 'AbortError')
    },
    (key) => key
  )
  await expect(cancelled()).rejects.toMatchObject({
    name: 'AbortError',
    message: K.uploadProcessingCancelled,
  })
  expect(submissions).toBe(1)
})

test('submits a native proof through Payload without handing the browser the output bytes', async () => {
  const evidence = {
    sanityProcessing: {
      sanityUpload: { protocolVersion: 2 as const, ticket: 'ticket', receipt: 'receipt' },
    },
  }
  const serialize = withPreparedMedia(
    (_overrides, options) => {
      expect(options?.data?.file).toBeUndefined()
      return new FormData()
    },
    () => ({ file: original }),
    async () => ({
      staged: {
        mimeType: 'video/mp4',
        filename: 'crop.mp4',
        size: 12,
        clientUploadContext: evidence,
      },
    }),
    (key) => key
  )
  const data = await serialize()
  expect(JSON.parse(String(data.get('file')))).toEqual({
    filename: 'crop.mp4',
    mimeType: 'video/mp4',
    size: 12,
    clientUploadContext: evidence,
  })
})

test('adds a prepared native poster at Save without replacing the video', async () => {
  const operationId = crypto.randomUUID()
  const serialize = withPreparedMedia(
    (overrides, options) => {
      expect(overrides?.[POSTER_DRAFT_FIELD]).toEqual({ operationId })
      expect(options?.data?.file).toBe(original)
      return new FormData()
    },
    () => ({ file: original }),
    async () => ({ poster: { operationId } }),
    (key) => key
  )
  const data = await serialize()
  expect(data.has('file')).toBe(false)
})

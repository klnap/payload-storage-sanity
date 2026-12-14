import { expect, test } from 'bun:test'
import sharp from 'sharp'
import { POSTER_DRAFT_FIELD } from '@/core/contracts'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { createExternalAssetUploadHandler } from './externalAssetUpload'
import { bindMediaPreparation, withPreparedMedia } from './MediaSavePreparation'

const endpoint = 'https://worker.example.com/sanity-storage/upload'
const ticketURL = 'https://cms.example.com/api/sanity-storage/upload/tickets'
const original = new File(['original'], 'video.mp4', { type: 'video/mp4' })
const prepared = new File(['prepared'], 'video.mp4', { type: 'video/mp4' })

test('prepares once when Payload refreshes its serializer before and during preparation', async () => {
  const calls: File[] = []
  const initial: Parameters<typeof withPreparedMedia>[0] = () => {
    throw new Error('The previous form serializer must not run.')
  }
  const form = { createFormData: initial, getData: () => ({ file: original }) }
  const engine = Promise.withResolvers<{ file: File }>()
  let preparations = 0
  const unbind = bindMediaPreparation(
    form,
    (file) => {
      expect(file).toBe(original)
      preparations++
      return engine.promise
    },
    (key) => key
  )

  form.createFormData = () => {
    throw new Error('A refreshed but superseded serializer must not run.')
  }
  const saving = form.createFormData(undefined, { data: form.getData() })
  expect(preparations).toBe(1)
  expect(calls).toEqual([])

  const latest: Parameters<typeof withPreparedMedia>[0] = (_overrides, options) => {
    calls.push(options?.data?.file as File)
    return new FormData()
  }
  form.createFormData = latest
  engine.resolve({ file: prepared })
  await saving

  expect(preparations).toBe(1)
  expect(calls).toEqual([prepared])
  unbind()
  expect(form.createFormData).toBe(latest)
})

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

test.each(['internal', 'external'])(
  'uses the resized JPEG as the only %s upload',
  async (transport) => {
    const input = new File(
      [
        new Uint8Array(
          await sharp({ create: { width: 96, height: 64, channels: 3, background: '#247aac' } })
            .withIccProfile('p3')
            .jpeg()
            .toBuffer()
        ),
      ],
      'source.jpg',
      { type: 'image/jpeg' }
    )
    // Supply an independently encoded result to the coordinator. Canvas is exercised manually.
    const rendered = new File(
      [
        new Uint8Array(
          await sharp({ create: { width: 48, height: 32, channels: 3, background: '#247aac' } })
            .jpeg()
            .toBuffer()
        ),
      ],
      input.name,
      { type: input.type }
    )
    const uploads: File[] = []
    const external = createExternalAssetUploadHandler(
      {
        collection: 'media',
        endpoint,
        ticketURL,
        protocolVersion: 2,
        sendFile: async (_url, { body }) => {
          uploads.push(body)
          return Response.json({ receipt: 'receipt' })
        },
      },
      (async (_url, init) => {
        expect(JSON.parse(String(init?.body)).size).toBe(rendered.size)
        return Response.json({ endpoint, protocolVersion: 2, ticket: 'ticket' })
      }) as typeof fetch
    )
    const submit = withPreparedMedia(
      async (_overrides, options) => {
        const file = options?.data?.file as File
        if (transport === 'external') await external({ file })
        else uploads.push(file)
        return new FormData()
      },
      () => ({ file: input }),
      async (source) => {
        expect(source).toBe(input)
        return { file: rendered }
      },
      (key) => key
    )
    await submit()
    expect(uploads).toEqual([rendered])
    expect(await sharp(Buffer.from(await uploads[0].arrayBuffer())).metadata()).toMatchObject({
      format: 'jpeg',
      width: 48,
      height: 32,
    })
  }
)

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

test('does not serialize a pending result after its form binding is removed', async () => {
  const nativeSerializer = () => {
    throw new Error('The previous form must not submit after teardown.')
  }
  const form = { createFormData: nativeSerializer, getData: () => ({ file: original }) }
  const engine = Promise.withResolvers<{ file: File }>()
  const unbind = bindMediaPreparation(
    form,
    () => engine.promise,
    (key) => key
  )
  const saving = Promise.resolve(form.createFormData())
  unbind()
  engine.resolve({ file: prepared })
  await expect(saving).rejects.toHaveProperty('name', 'AbortError')
  expect(form.createFormData).toBe(nativeSerializer)
})

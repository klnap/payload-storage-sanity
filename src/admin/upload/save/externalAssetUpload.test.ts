import { expect, mock, test } from 'bun:test'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import { createExternalAssetUploadHandler } from './externalAssetUpload'

const endpoint = 'https://worker.example.com/sanity-storage/upload'
const ticketURL = 'https://cms.example.com/api/sanity-storage/upload/tickets'

function fixture(expiresInMs: number) {
  let transfers = 0
  const fetcher = (async (input: string) => {
    if (input === ticketURL) {
      return Response.json({ endpoint, expiresInMs, protocolVersion: 2, ticket: 'ticket' })
    }
    transfers += 1
    return Response.json({ receipt: `receipt-${transfers}` })
  }) as typeof fetch
  const handler = createExternalAssetUploadHandler(
    { collection: 'library', endpoint, protocolVersion: 2, ticketURL },
    fetcher
  )
  return { handler, transfers: () => transfers }
}

test('reuses the signed video transfer for concurrent and subsequent saves of the same File', async () => {
  const { handler, transfers } = fixture(60_000)
  const file = new File(['video'], 'clip.mp4', { type: 'video/mp4' })
  const [first, concurrent] = await Promise.all([handler({ file }), handler({ file })])
  expect(concurrent).toEqual(first)
  expect(await handler({ file })).toEqual(first)
  expect(transfers()).toBe(1)

  const replacement = new File(['other'], 'clip.mp4', { type: 'video/mp4' })
  expect(await handler({ file: replacement })).not.toEqual(first)
  expect(transfers()).toBe(2)
})

test('starts a new transfer when the cached ticket is too close to expiry', async () => {
  const { handler, transfers } = fixture(1_000)
  const file = new File(['video'], 'clip.mp4', { type: 'video/mp4' })
  await handler({ file })
  await handler({ file })
  expect(transfers()).toBe(2)
})

test('identifies an unreachable Payload app before any file transfer', async () => {
  const fetcher = (async () => {
    throw new TypeError('Failed to fetch')
  }) as typeof fetch
  const sendFile = mock(async () => Response.json({ receipt: 'receipt' }))
  const handler = createExternalAssetUploadHandler(
    { collection: 'library', endpoint, protocolVersion: 2, ticketURL, sendFile },
    fetcher
  )

  await expect(handler({ file: new File(['image'], 'photo.jpg') })).rejects.toMatchObject({
    key: K.externalUploadTicketUnavailable,
  })
  expect(sendFile).not.toHaveBeenCalled()
})

test('distinguishes local and remote transfer failures without exposing request details', async () => {
  for (const [url, key] of [
    ['http://127.0.0.1:8787/sanity-storage/upload', K.externalUploadLocalUnavailable],
    [endpoint, K.externalUploadServiceUnavailable],
  ] as const) {
    const fetcher = (async () =>
      Response.json({
        endpoint: url,
        protocolVersion: 2,
        ticket: 'private-test-ticket',
      })) as typeof fetch
    const sendFile = mock(async () => {
      throw new MediaError(K.uploadNetworkUnavailable, undefined, 'private-test-ticket')
    })
    const handler = createExternalAssetUploadHandler(
      { collection: 'library', endpoint: url, protocolVersion: 2, ticketURL, sendFile },
      fetcher
    )

    await expect(handler({ file: new File(['image'], 'photo.jpg') })).rejects.toMatchObject({
      key,
      message: expect.not.stringContaining('private-test-ticket'),
    })
    expect(sendFile).toHaveBeenCalledTimes(1)
  }
})

test('keeps actionable response errors and handles invalid ticket or receipt bodies', async () => {
  for (const [ticketResponse, transferResponse, expected] of [
    [new Response('<html>'), undefined, K.externalUploadTicketMismatch],
    [new Response(null, { status: 413 }), undefined, K.externalUploadTooLarge],
    [null, new Response('null'), K.externalUploadReceiptMissing],
    [null, new Response(null, { status: 413 }), K.externalUploadTooLarge],
    [null, new Response(null, { status: 502 }), K.externalUploadResponseFailed],
  ] as const) {
    const fetcher = (async () =>
      ticketResponse ??
      Response.json({ endpoint, protocolVersion: 2, ticket: 'ticket' })) as typeof fetch
    const sendFile = mock(async () => {
      if (!transferResponse) throw new Error('Unexpected transfer')
      return transferResponse
    })
    const handler = createExternalAssetUploadHandler(
      { collection: 'library', endpoint, protocolVersion: 2, ticketURL, sendFile },
      fetcher
    )

    await expect(handler({ file: new File(['image'], 'photo.jpg') })).rejects.toMatchObject({
      key: expected,
    })
    expect(sendFile).toHaveBeenCalledTimes(transferResponse ? 1 : 0)
  }
})

test('keeps transfer cancellation and timeouts distinct from connection failures', async () => {
  for (const [error, key] of [
    [new DOMException('Aborted', 'AbortError'), K.uploadRequestAborted],
    [new MediaError(K.uploadRequestTimeout), K.uploadRequestTimeout],
  ] as const) {
    const fetcher = (async () =>
      Response.json({ endpoint, protocolVersion: 2, ticket: 'ticket' })) as typeof fetch
    const handler = createExternalAssetUploadHandler(
      {
        collection: 'library',
        endpoint,
        protocolVersion: 2,
        ticketURL,
        sendFile: async () => {
          throw error
        },
      },
      fetcher
    )
    await expect(handler({ file: new File(['image'], 'photo.jpg') })).rejects.toMatchObject({ key })
  }
})

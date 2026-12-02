import { expect, test } from 'bun:test'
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

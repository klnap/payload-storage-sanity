import { expect, test } from 'bun:test'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { remoteVideoHeaders } from './videoRangeSource'

const endpoint = 'https://media.example.com/clip.mp4'

test('reads and caches a bounded media range', async () => {
  let requests = 0
  const fetcher = (async (_input, options) => {
    requests++
    expect(new Headers(options?.headers).get('Range')).toBe('bytes=1-7')
    return new Response(Uint8Array.of(1, 2, 3, 4, 5, 6, 7), {
      status: 206,
      headers: { 'Content-Range': 'bytes 1-7/8' },
    })
  }) as typeof fetch
  const source = remoteVideoHeaders(endpoint, 8, fetcher)
  expect([...new Uint8Array(await source.read(1, 4))]).toEqual([1, 2, 3])
  expect([...new Uint8Array(await source.read(3, 5))]).toEqual([3, 4])
  expect(requests).toBe(1)
})

test('distinguishes remote retrieval from missing and invalid ranges', async () => {
  for (const [response, key] of [
    [new Response(null, { status: 404 }), K.videoDownloadFailed],
    [new Response('no range'), K.videoSourceRangeFailed],
    [
      new Response('partial', { status: 206, headers: { 'Content-Range': 'bytes 2-7/8' } }),
      K.videoSourceRangeFailed,
    ],
    [new Response('x', { status: 206 }), K.videoSourceRangeFailed],
  ] as const) {
    const source = remoteVideoHeaders(endpoint, 8, (async () => response) as typeof fetch)
    await expect(source.read(1, 5)).rejects.toHaveProperty('key', key)
  }
})

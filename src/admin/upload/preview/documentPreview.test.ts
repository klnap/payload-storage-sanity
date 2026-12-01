import { afterEach, expect, spyOn, test } from 'bun:test'
import {
  documentFormat,
  readDocumentText,
  resolveDocumentLinks,
  verifyInlinePdf,
} from './documentPreview'

const source = 'https://cdn.sanity.io/files/project/production/hash'
const signal = new AbortController().signal

afterEach(() => {
  // Restore global fetch after each response fixture.
  fetchSpy?.mockRestore()
  fetchSpy = undefined
})

let fetchSpy: ReturnType<typeof mockResponse> | undefined
function mockResponse(response: Response) {
  return spyOn(globalThis, 'fetch').mockResolvedValue(response)
}

test('recognizes supported formats without overriding an unrelated MIME type', () => {
  expect(documentFormat('application/pdf', 'paper.bin')).toBe('pdf')
  expect(documentFormat('application/problem+json; charset=UTF-8', '')).toBe('json')
  expect(documentFormat('application/octet-stream', 'table.CSV')).toBe('csv')
  expect(documentFormat('application/vnd.ms-excel', 'table.csv')).toBe('csv')
  expect(documentFormat('text/plain', 'readme.md')).toBe('text')
  expect(documentFormat('application/xml', 'document.xml')).toBe('text')
  expect(documentFormat('text/html', 'document.pdf')).toBeUndefined()
  expect(documentFormat('application/zip', 'document.json')).toBeUndefined()
  expect(documentFormat('', 'document.constructor')).toBeUndefined()
})

test('reuses the configured CDN, preserves query parameters and separates preview and download', () => {
  const links = resolveDocumentLinks(
    { url: `${source}.pdf?foo=bar&dl=forced.pdf` },
    'https://assets.example.com/cache'
  )
  expect(links).toEqual({
    preview: 'https://assets.example.com/cache/files/project/production/hash.pdf?foo=bar',
    download: 'https://assets.example.com/cache/files/project/production/hash.pdf?foo=bar&dl=',
  })
  for (const url of [
    'https://cdn.sanity.io.evil.test/files/project/production/hash.pdf',
    'https://name:password@cdn.sanity.io/files/project/production/hash.pdf',
    'https://cdn.sanity.io:444/files/project/production/hash.pdf',
    'https://cdn.sanity.io/files/redirect',
    'https://cdn.sanity.io/images/project/production/hash.pdf',
    'http://cdn.sanity.io/files/project/production/hash.pdf',
    'https://unrelated.example/files/project/production/hash.pdf',
  ])
    expect(resolveDocumentLinks({ url })).toBeUndefined()
})

test('preflights the PDF media type and magic using a credential-free range request', async () => {
  fetchSpy = mockResponse(
    new Response('%PDF-1.7', { headers: { 'Content-Type': 'application/pdf' } })
  )
  expect(await verifyInlinePdf(`${source}.pdf`, signal)).toBe(true)
  expect(fetchSpy.mock.calls[0]?.[1]).toMatchObject({
    credentials: 'omit',
    redirect: 'error',
    headers: { Range: 'bytes=0-4' },
    signal,
  })
})

test.each([
  { type: 'text/html', body: '%PDF-1.7', disposition: 'inline' },
  { type: 'application/pdf', body: '<html>', disposition: 'inline' },
  { type: 'application/pdf', body: '%PDF-1.7', disposition: 'attachment; filename=file.pdf' },
])('skips framing a non-inline-PDF response', async ({ type, body, disposition }) => {
  fetchSpy = mockResponse(
    new Response(body, {
      headers: { 'Content-Type': type, 'Content-Disposition': disposition },
    })
  )
  expect(await verifyInlinePdf(`${source}.pdf`, signal)).toBe(false)
})

test('formats valid JSON and preserves markup as plain source text', async () => {
  fetchSpy = mockResponse(new Response('{"label":"<svg onclick=x>"}'))
  expect(await readDocumentText('json', `${source}.json`, signal)).toEqual({
    kind: 'text',
    content: '{\n  "label": "<svg onclick=x>"\n}',
    truncated: false,
  })
  fetchSpy.mockResolvedValue(new Response('<!DOCTYPE doc><doc />'))
  expect(await readDocumentText('text', `${source}.xml`, signal)).toEqual({
    kind: 'text',
    content: '<!DOCTYPE doc><doc />',
    truncated: false,
  })
})

test('handles quoted CSV, CRLF and embedded newlines', async () => {
  fetchSpy = mockResponse(new Response('name,note\r\n"Smith, Ada","one\n""two"""\r\n'))
  expect(await readDocumentText('csv', `${source}.csv`, signal)).toEqual({
    kind: 'csv',
    rows: [
      ['name', 'note'],
      ['Smith, Ada', 'one\n"two"'],
    ],
    truncated: false,
  })
})

test('caps rendered CSV rows, columns and individual cells', async () => {
  const row = Array(30).fill('a'.repeat(540)).join(',')
  fetchSpy = mockResponse(new Response(`${row}\n`.repeat(5) + 'x\n'.repeat(60)))
  const result = await readDocumentText('csv', `${source}.csv`, signal)
  expect(result.kind).toBe('csv')
  if (result.kind !== 'csv') throw new Error('Expected table')
  expect(result.truncated).toBe(true)
  expect(result.rows).toHaveLength(60)
  expect(result.rows[0]).toHaveLength(12)
  expect(result.rows[0]?.[0]).toHaveLength(512)
})

test('cancels the body and caps text if the CDN ignores the byte range', async () => {
  let cancelled = false
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(140_000).fill(97))
    },
    cancel() {
      cancelled = true
    },
  })
  fetchSpy = mockResponse(new Response(stream))
  const result = await readDocumentText('text', `${source}.txt`, signal)
  expect(result.kind).toBe('text')
  if (result.kind !== 'text') throw new Error('Expected source text')
  expect(result.content).toHaveLength(128 * 1024)
  expect(result.truncated).toBe(true)
  expect(cancelled).toBe(true)
})

test('reports unavailable documents instead of rendering the error response', async () => {
  fetchSpy = mockResponse(new Response('<html>Not found</html>', { status: 404 }))
  await expect(readDocumentText('text', `${source}.txt`, signal)).rejects.toThrow(
    'Document response unavailable'
  )
})

import { resolvePublicUrl } from '@/assets/delivery'
import type { SanityMediaDocument } from '@/assets/document'
import { isSanityCompatibleHost, rewriteToCdnOrigin } from '@/sanity/cdn'

export type DocumentFormat = 'pdf' | 'text' | 'json' | 'csv'
export type DocumentLinks = { preview: string; download: string }

const textLimit = 128 * 1024
const csvRowLimit = 60
const csvColumnLimit = 12
const csvCellLimit = 512

const extensions: Partial<Record<string, DocumentFormat>> = {
  pdf: 'pdf',
  txt: 'text',
  md: 'text',
  markdown: 'text',
  xml: 'text',
  json: 'json',
  csv: 'csv',
}

export function documentFormat(mime: string, filename: string): DocumentFormat | undefined {
  const type = mime.split(';', 1)[0].trim().toLowerCase()
  if (type === 'application/pdf') return 'pdf'
  if (type === 'application/json' || type === 'text/json' || type.endsWith('+json')) return 'json'
  if (type === 'text/csv' || type === 'application/csv') return 'csv'
  const suffix = filename.includes('.') ? (filename.split('.').pop()?.toLowerCase() ?? '') : ''
  const extension = Object.hasOwn(extensions, suffix) ? extensions[suffix] : undefined
  if (type === 'application/vnd.ms-excel' && extension === 'csv') return 'csv'
  if (type === 'text/plain') return extension === 'pdf' ? 'text' : (extension ?? 'text')
  if (
    type === 'text/markdown' ||
    type === 'text/x-markdown' ||
    type === 'text/xml' ||
    type === 'application/xml' ||
    type.endsWith('+xml')
  )
    return 'text'
  if (!type || type === 'application/octet-stream') return extension
}

export function resolveDocumentLinks(
  doc: SanityMediaDocument,
  cdnBaseUrl?: string
): DocumentLinks | undefined {
  const context = { cdnBaseUrl }
  const source =
    resolvePublicUrl(doc, context) ??
    (typeof doc.url === 'string' ? rewriteToCdnOrigin(doc.url, context) : undefined)
  if (!source || !isSanityCompatibleHost(source, context)) return
  try {
    const url = new URL(source)
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      (url.origin !== 'https://cdn.sanity.io' &&
        (!cdnBaseUrl || url.origin !== new URL(cdnBaseUrl).origin)) ||
      !/\/files\/[^/]+\/[^/]+\/[^/]+$/.test(url.pathname)
    )
      return
    url.searchParams.delete('dl')
    const preview = url.href
    url.searchParams.set('dl', '')
    return { preview, download: url.href }
  } catch {
    return
  }
}

/** Read one extra byte to detect truncation even if the CDN ignores Range. */
async function readPrefix(response: Response, maxBytes: number) {
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    throw new Error('Document response unavailable')
  }
  const reader = response.body.getReader()
  const buffer = new Uint8Array(maxBytes + 1)
  let length = 0
  try {
    while (length < buffer.length) {
      const { done, value } = await reader.read()
      if (done) break
      const part = value.subarray(0, buffer.length - length)
      buffer.set(part, length)
      length += part.length
    }
    return { bytes: buffer.subarray(0, Math.min(length, maxBytes)), truncated: length > maxBytes }
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

function requestPrefix(url: string, lastByte: number, signal: AbortSignal) {
  return fetch(url, {
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    headers: { Range: `bytes=0-${lastByte}` },
    signal,
  })
}

export async function verifyInlinePdf(url: string, signal: AbortSignal) {
  const response = await requestPrefix(url, 4, signal)
  const type = response.headers.get('Content-Type')?.split(';', 1)[0]?.trim().toLowerCase()
  const attachment = /^attachment(?:;|$)/i.test(
    response.headers.get('Content-Disposition')?.trim() ?? ''
  )
  if (type !== 'application/pdf' || attachment) {
    await response.body?.cancel()
    return false
  }
  const { bytes } = await readPrefix(response, 5)
  return new TextDecoder().decode(bytes) === '%PDF-'
}

type TextPreview =
  | { kind: 'text'; content: string; truncated: boolean }
  | { kind: 'csv'; rows: string[][]; truncated: boolean }

export async function readDocumentText(
  format: Exclude<DocumentFormat, 'pdf'>,
  url: string,
  signal: AbortSignal
): Promise<TextPreview> {
  const response = await requestPrefix(url, textLimit, signal)
  const { bytes, truncated } = await readPrefix(response, textLimit)
  const encoding =
    bytes[0] === 255 && bytes[1] === 254
      ? 'utf-16le'
      : bytes[0] === 254 && bytes[1] === 255
        ? 'utf-16be'
        : 'utf-8'
  // Suppress a partial trailing character when the byte window cuts it in half.
  const text = new TextDecoder(encoding).decode(bytes, { stream: truncated })
  if (format === 'csv') {
    const csv = parseCsv(text, truncated)
    if (csv) return { kind: 'csv', ...csv }
  }
  let content = text
  if (format === 'json' && !truncated && text.length <= 32 * 1024) {
    try {
      const depths = new WeakMap<object, number>()
      content = JSON.stringify(
        JSON.parse(text),
        function (this: object, _key, value: unknown) {
          if (value && typeof value === 'object') {
            const depth = (depths.get(this) ?? 0) + 1
            if (depth > 24) throw new Error('Document is too deeply nested to format')
            depths.set(value, depth)
          }
          return value
        },
        2
      )
    } catch {
      // Invalid, partial and deeply nested JSON can still be displayed as source text.
    }
  }
  return {
    kind: 'text',
    content: content.slice(0, textLimit),
    truncated: truncated || content.length > textLimit,
  }
}

/** Parse comma-separated rows with quoted fields, doubled quotes and embedded newlines. */
function parseCsv(text: string, partial: boolean) {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  let closedQuote = false
  let clipped = partial

  const addChar = (char: string) => {
    if (field.length < csvCellLimit && row.length < csvColumnLimit) field += char
    else clipped = true
  }
  const finishField = () => {
    if (row.length < csvColumnLimit) row.push(field)
    else clipped = true
    field = ''
    closedQuote = false
  }

  for (let i = 0; i < text.length; i++) {
    if (rows.length >= csvRowLimit) return { rows, truncated: true }
    const char = text[i]
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        addChar(char)
        i++
      } else if (char === '"') {
        quoted = false
        closedQuote = true
      } else {
        addChar(char)
      }
    } else if (char === ',' || char === '\n' || char === '\r') {
      finishField()
      if (char !== ',') {
        rows.push(row)
        row = []
        if (char === '\r' && text[i + 1] === '\n') i++
      }
    } else if (closedQuote) {
      return undefined
    } else if (char === '"' && !field) {
      quoted = true
    } else {
      addChar(char)
    }
  }
  if (quoted && !partial) return undefined
  if (row.length || field || closedQuote || quoted) {
    finishField()
    rows.push(row)
  }
  return { rows, truncated: clipped }
}

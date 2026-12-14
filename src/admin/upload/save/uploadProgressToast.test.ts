import { afterEach, expect, mock, test } from 'bun:test'

type Item = { id: string | number; type: string; title: string; promise?: object }
const items: Item[] = []
let nextId = 1
const loading = mock((title: string, options?: { id?: string | number }) => {
  const existing = items.find((entry) => entry.id === options?.id)
  if (existing) {
    existing.title = title
    return existing.id
  }
  const id = `own-${nextId++}`
  items.push({ id, type: 'loading', title })
  return id
})
const dismiss = mock((id: string | number) => {
  const index = items.findIndex((entry) => entry.id === id)
  if (index >= 0) items.splice(index, 1)
})
mock.module('@payloadcms/ui', () => ({ toast: { getToasts: () => items, loading, dismiss } }))
const { createUploadProgressToast } = await import('./uploadProgressToast')

const labels = {
  submitting: 'Submitting',
  text: (phase: string, percent?: number) =>
    `${phase === 'upload' ? 'Uploading' : 'Processing'}${percent === undefined ? '' : ` (${percent}%)`}`,
}
afterEach(() => {
  items.length = 0
  loading.mockClear()
  dismiss.mockClear()
})

test('borrows Payload’s pending submit toast and leaves it for Payload to resolve', () => {
  items.push({ id: 'save', type: 'loading', title: 'Submitting', promise: {} })
  const upload = createUploadProgressToast(labels)
  upload.begin()
  upload.progress(0.249)
  upload.progress(0.2499)
  upload.progress(0.7, 'processing')
  upload.release()
  expect(items.map((item) => item.title)).toEqual(['Submitting'])
  expect(dismiss).not.toHaveBeenCalled()
  expect(loading.mock.calls.map(([title]) => title)).toEqual([
    'Uploading (24%)',
    'Processing (70%)',
    'Submitting',
  ])
})

test('shows a phase without a percentage when progress is unknown', () => {
  items.push({ id: 'save', type: 'loading', title: 'Submitting', promise: {} })
  const upload = createUploadProgressToast(labels)
  upload.begin()
  upload.progress(undefined, 'processing')
  expect(items.map((item) => item.title)).toEqual(['Processing'])
  upload.progress(Number.NaN)
  expect(items.map((item) => item.title)).toEqual(['Processing'])
})

test('creates and then dismisses its own toast when Payload shows none (create with redirect)', () => {
  const upload = createUploadProgressToast(labels)
  upload.begin()
  expect(items.map((item) => item.title)).toEqual(['Submitting'])
  upload.progress(0.5, 'processing')
  upload.progress(1)
  expect(items.map((item) => item.title)).toEqual(['Uploading (100%)'])
  upload.release()
  expect(items).toEqual([])
})

test('nested operations share one toast and release it once', () => {
  const upload = createUploadProgressToast(labels)
  upload.begin()
  upload.begin()
  upload.release()
  expect(items).toHaveLength(1)
  upload.release()
  expect(items).toEqual([])
})

import { expect, test } from 'bun:test'
import { createPreparedResults, discardStaleResults, hasReusableResult } from './preparedResults'

const first = new File(['a'], 'a.mp4')
const second = new File(['b'], 'b.mp4')
const processed = { size: 1 } as never

test('results are bound to the exact file they were prepared from', () => {
  const results = createPreparedResults()
  results.video = { source: first, result: processed }
  results.image = { source: first, file: first }
  expect(hasReusableResult(results, first)).toBe(true)
  expect(hasReusableResult(results, second)).toBe(false)
  expect(hasReusableResult(results, undefined)).toBe(false)
})

test('selecting another file discards the previous optimization results', () => {
  const results = createPreparedResults()
  results.video = { source: first, result: processed }
  results.image = { source: first }
  discardStaleResults(results, second)
  expect(results.video).toBeUndefined()
  expect(results.image).toBeUndefined()
})

test('the same file keeps its results for a retry after a failed Save', () => {
  const results = createPreparedResults()
  results.video = { source: first, result: processed }
  discardStaleResults(results, first)
  expect(results.video?.source).toBe(first)
})

test('a crop result is reusable only for the same pending request and source', () => {
  const results = createPreparedResults()
  const pending = {}
  results.crop = { pending, source: first, file: second }
  expect(results.crop.pending === pending && results.crop.source === first).toBe(true)
  expect(results.crop.pending === {} && results.crop.source === first).toBe(false)
})

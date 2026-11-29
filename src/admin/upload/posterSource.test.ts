import { expect, test } from 'bun:test'
import { canBindPosterSource, isPosterSourceCurrent, type PendingPoster } from './posterSource'

const videoFile = new File(['video bytes'], 'clip.mp4', { type: 'video/mp4', lastModified: 10 })
const poster: PendingPoster = {
  blob: new Blob(['poster']),
  timestamp: 2,
  sourceFile: videoFile,
  sourceFileName: videoFile.name,
  sourceFileSize: videoFile.size,
  sourceFileLastModified: videoFile.lastModified,
}

test('binds a local frame to the persisted asset only after its source file is saved', () => {
  const replacing = { ...poster, priorAssetId: 'file-old' }
  expect(
    canBindPosterSource(replacing, {
      assetId: 'file-old',
      updatedAt: 'after-unrelated-save',
      filename: videoFile.name,
      filesize: videoFile.size,
      selectedFile: videoFile,
    })
  ).toBe(false)
  expect(
    canBindPosterSource(replacing, {
      assetId: 'file-new',
      filename: videoFile.name,
      filesize: videoFile.size,
      selectedFile: videoFile,
    })
  ).toBe(true)
  expect(
    canBindPosterSource(poster, {
      assetId: 'file-new',
      updatedAt: 'after',
      filename: 'other.mp4',
      filesize: videoFile.size,
    })
  ).toBe(false)
})

test('does not bind to the previous asset after an unrelated save with matching name and size', () => {
  const pending = { ...poster, priorAssetId: 'file-old' }
  expect(
    canBindPosterSource(pending, {
      assetId: 'file-old',
      updatedAt: 'after-unrelated-save',
      filename: videoFile.name,
      filesize: videoFile.size,
      selectedFile: videoFile,
    })
  ).toBe(false)
})

test('binds without timestamps when a create gains its first persisted asset ID', () => {
  expect(
    canBindPosterSource(poster, {
      assetId: 'file-created',
      filename: videoFile.name,
      filesize: videoFile.size,
      selectedFile: videoFile,
    })
  ).toBe(true)
})

test('rejects stale persisted asset IDs even when replacement names and sizes match', () => {
  const bound = { ...poster, boundAssetId: 'file-original' }
  expect(
    isPosterSourceCurrent(bound, {
      assetId: 'file-original',
      filename: videoFile.name,
      filesize: videoFile.size,
    })
  ).toBe(true)
  expect(
    isPosterSourceCurrent(bound, {
      assetId: 'file-replaced',
      filename: videoFile.name,
      filesize: videoFile.size,
    })
  ).toBe(false)
})

test('binds persisted-source frames to both the asset ID and source URL', () => {
  const saved: PendingPoster = {
    blob: new Blob(['poster']),
    timestamp: 4,
    sourceAssetId: 'file-a',
    sourceUrl: 'https://cdn.sanity.io/files/p/a.mp4',
  }
  expect(isPosterSourceCurrent(saved, { assetId: 'file-a', url: saved.sourceUrl })).toBe(true)
  expect(isPosterSourceCurrent(saved, { assetId: 'file-b', url: saved.sourceUrl })).toBe(false)
  expect(
    isPosterSourceCurrent(saved, { assetId: 'file-a', url: 'https://cdn.sanity.io/files/p/b.mp4' })
  ).toBe(false)
})

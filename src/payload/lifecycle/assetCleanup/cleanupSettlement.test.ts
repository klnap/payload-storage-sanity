import { describe, expect, test } from 'bun:test'
import type { CleanupRecord } from './cleanupRecords'
import { candidateIdentityMismatch, liveAssetMismatch } from './cleanupSettlement'
import { createSanityAssetKey } from './identity'

const projectId = 'project-a'
const dataset = 'production'
const assetId = `image-${'a'.repeat(40)}-100x100-jpg`
const assetKey = createSanityAssetKey(projectId, dataset, assetId)!
const hash = 'a'.repeat(40)

const record: CleanupRecord = {
  id: 1,
  assetKey,
  projectId,
  dataset,
  assetId,
  transactionId: 'tx-1',
  status: 'pending',
  attempts: 0,
}

describe('candidateIdentityMismatch', () => {
  test('accepts a candidate that matches the record and the configured project and dataset', () => {
    expect(candidateIdentityMismatch(record, record, { projectId, dataset })).toBe(false)
  })

  test('rejects a configured project or dataset that differs from the candidate', () => {
    expect(candidateIdentityMismatch(record, record, { projectId: 'other', dataset })).toBe(true)
    expect(candidateIdentityMismatch(record, record, { projectId, dataset: 'staging' })).toBe(true)
  })

  test('rejects a durable row whose asset key no longer matches its identity', () => {
    const drifted = { ...record, assetKey: 'stale-key' }
    expect(candidateIdentityMismatch(drifted, record, { projectId, dataset })).toBe(true)
  })
})

describe('liveAssetMismatch', () => {
  const live = { _type: 'sanity.imageAsset', sha1hash: hash }
  const base = { assetKey, assetId, hash }

  test('accepts a live image asset with the same identity and content hash', () => {
    expect(liveAssetMismatch({ ...base, liveAsset: live, liveAssetKey: assetKey })).toBe(false)
  })

  test('rejects a live document with no resolved identity', () => {
    expect(liveAssetMismatch({ ...base, liveAsset: live, liveAssetKey: undefined })).toBe(true)
  })

  test('rejects a live document of the wrong type for the asset ID prefix', () => {
    expect(
      liveAssetMismatch({
        ...base,
        liveAsset: { _type: 'sanity.fileAsset', sha1hash: hash },
        liveAssetKey: assetKey,
      })
    ).toBe(true)
  })

  test('rejects a live document whose content hash differs', () => {
    expect(
      liveAssetMismatch({
        ...base,
        liveAsset: { _type: 'sanity.imageAsset', sha1hash: 'b'.repeat(40) },
        liveAssetKey: assetKey,
      })
    ).toBe(true)
  })
})

import { describe, expect, test } from 'bun:test'

import {
  collectWebhookAssetIds,
  isSanityAssetId,
  parseSanityWebhookPayload,
  webhookMatchesProject,
} from '@/features/asset-sync'

describe('parseSanityWebhookPayload', () => {
  test('parses valid JSON', () => {
    const payload = parseSanityWebhookPayload(
      JSON.stringify({ ids: { deleted: ['image-a-jpg'], updated: ['file-b'] } })
    )

    expect(payload?.ids?.deleted).toEqual(['image-a-jpg'])
  })

  test('returns null for invalid JSON and empty bodies', () => {
    expect(parseSanityWebhookPayload('not-json')).toBeNull()
    expect(parseSanityWebhookPayload('')).toBeNull()
  })
})

describe('collectWebhookAssetIds', () => {
  test('normalizes missing arrays', () => {
    expect(collectWebhookAssetIds({})).toEqual({
      created: [],
      deleted: [],
      updated: [],
    })
  })
})

describe('isSanityAssetId', () => {
  test('detects image and file asset ids', () => {
    expect(isSanityAssetId('image-abc-800x600-jpg')).toBe(true)
    expect(isSanityAssetId('file-abc-mp4')).toBe(true)
    expect(isSanityAssetId('drafts.image-abc')).toBe(false)
  })
})

describe('webhookMatchesProject', () => {
  test('requires exact project and dataset scope', () => {
    expect(
      webhookMatchesProject({
        body: { projectId: 'p', dataset: 'd' },
        projectId: 'p',
        dataset: 'd',
      })
    ).toBe(true)
    expect(webhookMatchesProject({ body: { projectId: 'p' }, projectId: 'p', dataset: 'd' })).toBe(
      false
    )
    expect(
      webhookMatchesProject({
        body: { projectId: 'other', dataset: 'd' },
        projectId: 'p',
        dataset: 'd',
      })
    ).toBe(false)
  })
})

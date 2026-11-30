import { describe, expect, test } from 'bun:test'

import {
  sanityAssetJsonGroup,
  sanityMediaPosterGroup,
  sanityMediaSyncFields,
} from '@/payload/fields/assetFields'
import { markNativeMediaRestore, withTrustedUpstreamWrite } from '@/payload/internalRequestMarkers'

type AccessFn = (args: { req: { context?: Record<string, unknown> } }) => boolean

function sanityGroupAccess(): { create: AccessFn; update: AccessFn } {
  const field = sanityAssetJsonGroup() as unknown as {
    access: { create: AccessFn; update: AccessFn }
  }
  return field.access
}

describe('sanityAssetJsonGroup access', () => {
  test('denies client create and update of sanity.asset', () => {
    const access = sanityGroupAccess()

    expect(access.create({ req: { context: {} } })).toBe(false)
    expect(access.update({ req: { context: {} } })).toBe(false)
    expect(access.update({ req: { context: { skipCloudStorage: true } } })).toBe(false)
    expect(access.update({ req: { context: { sanityUpstreamWrite: true } } })).toBe(false)
  })

  test('allows updates only during plugin writes and native Payload version restoration', async () => {
    const access = sanityGroupAccess()
    const req = { context: { sanityUpstreamWrite: true } }

    await withTrustedUpstreamWrite(req as never, async () => {
      expect(access.update({ req })).toBe(true)
    })
    expect(access.create({ req })).toBe(false)
    const restoreReq = { context: { isRestoringVersion: true } }
    expect(access.update({ req: restoreReq })).toBe(false)
    markNativeMediaRestore(restoreReq as never)
    expect(access.update({ req: restoreReq })).toBe(true)
    expect(access.create({ req: restoreReq })).toBe(false)
    expect(access.update({ req: { context: { isRestoringVersion: false } } })).toBe(false)
  })
})

describe('sanityMediaSyncFields access', () => {
  test('client update with sync.status is stripped; only a trusted plugin write may set it', async () => {
    const field = sanityMediaSyncFields() as unknown as {
      access: { create: AccessFn; update: AccessFn }
    }

    expect(field.access.create({ req: { context: {} } })).toBe(false)
    expect(field.access.update({ req: { context: {} } })).toBe(false)
    const req = { context: { sanityUpstreamWrite: true } }
    await withTrustedUpstreamWrite(req as never, async () => {
      expect(field.access.update({ req })).toBe(true)
    })
  })
})

test('stores the poster snapshot and timestamp in the root poster group', () => {
  expect(sanityMediaPosterGroup()).toMatchObject({
    name: 'poster',
    fields: [
      { name: 'sanity', fields: [{ name: 'asset', type: 'json' }] },
      { name: 'timestamp', type: 'number' },
    ],
  })
})

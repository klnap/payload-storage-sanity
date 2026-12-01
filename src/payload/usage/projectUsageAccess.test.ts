import { expect, test } from 'bun:test'
import type { Access, PayloadRequest } from 'payload'
import { checkSanityUsageAccess } from '@/core/config/usageAccess'
import { resolveSanityUsageAccess } from './projectUsageAccess'

function request(read: Access, admin: boolean, authenticated = true) {
  return {
    user: authenticated ? { collection: 'accounts', id: 1 } : null,
    payload: {
      config: { admin: { user: 'accounts' } },
      collections: {
        accounts: { config: { access: { admin: () => admin } } },
        library: { config: { access: { read } } },
        unrelated: { config: { access: { read: () => true } } },
      },
    },
  } as unknown as PayloadRequest
}

test('uses native admin and full read access on a configured collection by default', async () => {
  const access = resolveSanityUsageAccess(undefined, new Set(['library']))
  expect(
    await checkSanityUsageAccess(
      request(() => true, true),
      access
    )
  ).toBe('allowed')
  expect(
    await checkSanityUsageAccess(
      request(() => true, false),
      access
    )
  ).toBe('forbidden')
  expect(
    await checkSanityUsageAccess(
      request(() => false, true),
      access
    )
  ).toBe('forbidden')
  expect(
    await checkSanityUsageAccess(
      request(() => true, true, false),
      access
    )
  ).toBe('unauthorized')
  expect(
    await checkSanityUsageAccess(
      request(() => ({ tenant: { equals: 'private' } }), true),
      access
    )
  ).toBe('forbidden')
})

test('quota configuration preserves default authorization', async () => {
  const access = resolveSanityUsageAccess({ plan: 'free' }, new Set(['library']))
  expect(
    await checkSanityUsageAccess(
      request(() => true, true),
      access
    )
  ).toBe('allowed')
  expect(
    await checkSanityUsageAccess(
      request(() => false, true),
      access
    )
  ).toBe('forbidden')
})

test('retains the explicit policy override and opt-out', () => {
  const collections = new Set(['library'])
  const access = () => true
  expect(resolveSanityUsageAccess({ access }, collections)).toBe(access)
  expect(resolveSanityUsageAccess(false, collections)).toBeUndefined()
  expect(resolveSanityUsageAccess(true, new Set())).toBeUndefined()
})

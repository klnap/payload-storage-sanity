import { expect, test } from 'bun:test'
import { normalizeSanityUsage } from './normalize'

const requested = new Date('2026-12-01T00:00:00Z')
const fetched = new Date('2026-12-01T00:00:02Z')
const project = { resourceType: 'project', resourceId: 'demo' }

test('normalizes only storage and bandwidth in bytes and applies configured quota data', () => {
  const snapshot = normalizeSanityUsage(
    {
      ...project,
      usage: { assets: 1.25, bandwidth: 0, apirequests: 5, documents: 10 },
      timestamps: { assets: '2026-12-01T00:00:01Z' },
      limits: { bandwidth: 99 },
    },
    'demo',
    requested,
    fetched,
    { assets: { bytes: 100, behavior: 'hard-limit' } }
  )
  expect(snapshot).toEqual({
    projectId: 'demo',
    periodStart: '2026-12-01T00:00:00.000Z',
    periodEnd: '2027-01-01T00:00:00.000Z',
    fetchedAt: '2026-12-01T00:00:02.000Z',
    metrics: [
      {
        id: 'assets',
        unit: 'bytes',
        state: 'available',
        used: 1.25,
        limit: 100,
        quotaBehavior: 'hard-limit',
        recordedAt: '2026-12-01T00:00:01.000Z',
      },
      {
        id: 'bandwidth',
        unit: 'bytes',
        state: 'available',
        used: 0,
        limit: null,
        recordedAt: null,
      },
    ],
  })
})

test('keeps missing and invalid numbers distinct and rejects snapshots for another resource', () => {
  const data = { ...project, usage: { assets: '17' }, timestamps: { bandwidth: null } }
  const normalized = normalizeSanityUsage(data, 'demo', requested, fetched)
  expect(normalized.metrics.map(({ state, used, limit }) => ({ state, used, limit }))).toEqual([
    { state: 'unavailable', used: null, limit: null },
    { state: 'missing', used: null, limit: null },
  ])
  expect(() =>
    normalizeSanityUsage({ ...data, resourceId: 'other' }, 'demo', requested, fetched)
  ).toThrow()
  expect(() => normalizeSanityUsage({ ...data, usage: [] }, 'demo', requested, fetched)).toThrow()
})

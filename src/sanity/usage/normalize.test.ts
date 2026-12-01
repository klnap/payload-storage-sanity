import { expect, test } from 'bun:test'
import { normalizeSanityUsage } from './normalize'

const requested = new Date('2026-12-01T00:00:00Z')
const fetched = new Date('2026-12-01T00:00:02Z')

test('keeps zero, fractional raw values, absent metrics and provider timestamps distinct', () => {
  const snapshot = normalizeSanityUsage(
    {
      resourceType: 'project',
      resourceId: 'demo',
      usage: { assets: 1.25, bandwidth: null, apirequests: 0, apicdnrequests: '7', users: 12 },
      timestamps: { assets: '2026-12-01T00:00:01Z', apirequests: '0' },
      limits: { assets: 100 },
    },
    {
      id: 'demo',
      displayName: 'Demo',
      isBlocked: false,
      isDisabled: false,
      isDisabledByUser: false,
      plan: 'fake-plan',
      members: ['private'],
    },
    'demo',
    requested,
    fetched
  )
  expect(snapshot).toMatchObject({
    projectId: 'demo',
    projectName: 'Demo',
    projectStatus: 'active',
    projectDetailsUnavailable: false,
    periodStart: '2026-12-01T00:00:00.000Z',
    periodEnd: '2027-01-01T00:00:00.000Z',
    fetchedAt: '2026-12-01T00:00:02.000Z',
  })
  expect(snapshot.metrics).toEqual([
    {
      id: 'assets',
      unit: 'unreported',
      state: 'available',
      used: 1.25,
      limit: null,
      recordedAt: '2026-12-01T00:00:01.000Z',
    },
    {
      id: 'bandwidth',
      unit: 'unreported',
      state: 'missing',
      used: null,
      limit: null,
      recordedAt: null,
    },
    {
      id: 'apirequests',
      unit: 'count',
      state: 'available',
      used: 0,
      limit: null,
      recordedAt: null,
    },
    {
      id: 'apicdnrequests',
      unit: 'count',
      state: 'unavailable',
      used: null,
      limit: null,
      recordedAt: null,
    },
    {
      id: 'documents',
      unit: 'count',
      state: 'unavailable',
      used: null,
      limit: null,
      recordedAt: null,
    },
  ])
  expect(snapshot).not.toHaveProperty('plan')
  expect(snapshot).not.toHaveProperty('members')
})

test('normalizes an empty snapshot with optional project metadata and rejects another resource', () => {
  const data = {
    resourceType: 'project',
    resourceId: 'demo',
    usage: {},
    timestamps: { documents: null },
  }
  const normalized = normalizeSanityUsage(
    data,
    { id: 'other', displayName: 'Wrong' },
    'demo',
    requested,
    fetched
  )
  expect(normalized.projectDetailsUnavailable).toBe(true)
  expect(normalized.projectName).toBeNull()
  expect(normalized.metrics.every(({ used }) => used === null)).toBe(true)
  expect(normalized.metrics.find(({ id }) => id === 'documents')?.state).toBe('missing')
  expect(() =>
    normalizeSanityUsage({ ...data, resourceId: 'other' }, null, 'demo', requested, fetched)
  ).toThrow()
  expect(() =>
    normalizeSanityUsage({ ...data, usage: [] }, null, 'demo', requested, fetched)
  ).toThrow()
})

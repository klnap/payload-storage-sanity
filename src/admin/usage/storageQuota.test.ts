import { expect, test } from 'bun:test'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { storageQuota } from './storageQuota'

test('only reports utilization for a known positive quota', () => {
  expect(storageQuota(1, null)).toBeUndefined()
  expect(storageQuota(null, 100)).toBeUndefined()
  expect(storageQuota(1, 0)).toBeUndefined()
  expect(storageQuota(0, 100)).toEqual({ ratio: 0, level: 'normal', warning: undefined })
  expect(storageQuota(79.9, 100, 'hard-limit')?.level).toBe('normal')
})

test('distinguishes quota warnings at 80% and at the included amount', () => {
  expect(storageQuota(80, 100, 'hard-limit')?.warning).toBe(K.sanityUsageNearHardLimit)
  expect(storageQuota(100, 100, 'hard-limit')?.warning).toBe(K.sanityUsageHardLimitReached)
  expect(storageQuota(80, 100, 'billable-overage')?.warning).toBe(K.sanityUsageNearIncludedQuota)
  expect(storageQuota(120, 100, 'billable-overage')).toEqual({
    ratio: 1.2,
    level: 'limit',
    warning: K.sanityUsageBillableOverage,
  })
  expect(storageQuota(100, 100)?.warning).toBe(K.sanityUsageLimit)
})

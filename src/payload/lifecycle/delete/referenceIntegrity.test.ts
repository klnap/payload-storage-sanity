import { describe, expect, test } from 'bun:test'
import { createMediaReferenceIntegrityBeforeDeleteHook } from './referenceIntegrity'

describe('media reference integrity deletion guard', () => {
  test('caller-supplied skipCloudStorage cannot bypass the guard', async () => {
    const hook = createMediaReferenceIntegrityBeforeDeleteHook('media')
    const req = {
      context: { skipCloudStorage: true },
      payload: { logger: { error: () => undefined } },
      t: (key: string) => key,
    }

    await expect(hook({ id: 12, req } as never)).rejects.toMatchObject({ status: 503 })
  })
})

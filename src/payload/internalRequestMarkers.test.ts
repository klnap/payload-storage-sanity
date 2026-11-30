import { describe, expect, test } from 'bun:test'
import {
  clearNativeMediaRestoreAfterOperation,
  isNativeMediaRestore,
  markNativeMediaRestoreBeforeOperation,
} from './internalRequestMarkers'

describe('native media restore request marker', () => {
  test('is set only for Payload restoreVersion and cleared after the operation', async () => {
    const req = { context: { isRestoringVersion: true } }

    await markNativeMediaRestoreBeforeOperation({
      args: {},
      operation: 'update',
      req,
    } as never)
    expect(isNativeMediaRestore(req as never)).toBe(false)

    await markNativeMediaRestoreBeforeOperation({
      args: {},
      operation: 'restoreVersion',
      req,
    } as never)
    expect(isNativeMediaRestore(req as never)).toBe(true)

    await clearNativeMediaRestoreAfterOperation({
      operation: 'restoreVersion',
      req,
      result: {},
    } as never)
    expect(isNativeMediaRestore(req as never)).toBe(false)

    await markNativeMediaRestoreBeforeOperation({
      args: {},
      operation: 'restoreVersion',
      req,
    } as never)
    await markNativeMediaRestoreBeforeOperation({
      args: {},
      operation: 'update',
      req,
    } as never)
    expect(isNativeMediaRestore(req as never)).toBe(false)
  })
})

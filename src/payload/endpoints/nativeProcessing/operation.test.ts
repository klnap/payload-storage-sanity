import { describe, expect, test } from 'bun:test'
import { parseOperation } from './operation'

const rect = { left: 0, top: 0, width: 640, height: 360 }

describe('parseOperation', () => {
  test('accepts a crop with a valid rect and poster timestamp', () => {
    expect(
      parseOperation({ kind: 'crop', rect, posterTimestamp: 1.5, posterRequired: true })
    ).toEqual({ kind: 'crop', rect, posterTimestamp: 1.5, posterRequired: true })
  })

  test('requires a poster timestamp for posterRequired optimize', () => {
    expect(parseOperation({ kind: 'optimize', posterRequired: true })).toEqual({
      kind: 'optimize',
      posterTimestamp: undefined,
      posterRequired: false,
    })
    expect(parseOperation({ kind: 'optimize', posterTimestamp: 0, posterRequired: true })).toEqual({
      kind: 'optimize',
      posterTimestamp: 0,
      posterRequired: true,
    })
  })

  test.each([
    { kind: 'optimize', posterTimestamp: -1 },
    { kind: 'optimize', posterTimestamp: 121 },
    { kind: 'optimize', posterTimestamp: Number.NaN },
    { kind: 'crop', rect, posterTimestamp: '1' },
    { kind: 'poster', timestamp: Number.POSITIVE_INFINITY },
  ])('rejects invalid input %p', (input) => {
    expect(parseOperation(input)).toBeUndefined()
  })

  test('rejects a crop whose rect is unsafe or empty', () => {
    expect(parseOperation({ kind: 'crop', rect: { ...rect, width: 0 } })).toBeUndefined()
    expect(parseOperation({ kind: 'crop', rect: { ...rect, left: 1.5 } })).toBeUndefined()
    expect(parseOperation({ kind: 'crop', rect: { ...rect, height: 32769 } })).toBeUndefined()
    expect(parseOperation({ kind: 'crop' })).toBeUndefined()
  })

  test('accepts a poster timestamp inside the 0 to 120 second range', () => {
    expect(parseOperation({ kind: 'poster', timestamp: 120 })).toEqual({
      kind: 'poster',
      timestamp: 120,
    })
    expect(parseOperation({ kind: 'poster', timestamp: 120.5 })).toBeUndefined()
  })

  test('rejects non-object and unknown operations', () => {
    expect(parseOperation(undefined)).toBeUndefined()
    expect(parseOperation('crop')).toBeUndefined()
    expect(parseOperation({ kind: 'rotate' })).toBeUndefined()
  })
})

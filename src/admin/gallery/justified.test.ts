import { expect, test } from 'bun:test'
import { justify, justifyRows, layoutRatio } from './justified'

test('fills complete rows with 4px gaps and leaves the final row at its natural size', () => {
  expect(justify([1, 1, 1, 0.5], 549.9)).toEqual([
    { width: 273, height: 272.5 },
    { width: 272, height: 272.5 },
    { width: 240, height: 240 },
    { width: 120, height: 240 },
  ])
})

test('keeps different proportions and document order in the same row', () => {
  expect(justify([2, 1], 544)).toEqual([
    { width: 462, height: 231, marginInlineEnd: 82 },
    { width: 240, height: 240 },
  ])
  expect(justify([2, 1], 400)).toEqual([
    { width: 340, height: 170, marginInlineEnd: 60 },
    { width: 240, height: 240 },
  ])
})

test('returns explicit justified row groups without changing tile order', () => {
  const rows = justifyRows([1, 1, 1, 0.5], 549.9)
  expect(rows.map((row) => row.length)).toEqual([2, 2])
  expect(rows.flat()).toEqual(justify([1, 1, 1, 0.5], 549.9))
})

test('bounds layout ratios to 1:2..2:1 for every media kind', () => {
  expect(layoutRatio(0.1)).toBe(0.5)
  expect(layoutRatio(8)).toBe(2)
  expect(layoutRatio(1.5)).toBe(1.5)
  expect(justify([8], 800)).toEqual(justify([2], 800))
  expect(justify([0.125], 800)).toEqual(justify([0.5], 800))
})

test('handles invalid metadata, extreme images, and containers narrower than the gap', () => {
  const ratios = [0, -1, Number.NaN, Infinity, 1e30, 1e-30, 0.5, 2, 7]

  for (const width of [1, 3, 110, 321, 801, 1201]) {
    const result = justify(ratios, width)
    expect(result).toHaveLength(ratios.length)
    let used = 0
    let height = 0
    for (const tile of result) {
      expect(tile.width).toBeGreaterThanOrEqual(1)
      expect(tile.height).toBeGreaterThan(0)
      const occupiedWidth = tile.width + (tile.marginInlineEnd ?? 0)
      if (!used || used + 4 + occupiedWidth > width) {
        used = 0
        height = tile.height
      }
      expect(tile.height).toBe(height)
      used += (used ? 4 : 0) + occupiedWidth
      expect(used).toBeLessThanOrEqual(width)
    }
  }

  expect(justify(ratios, 0)).toEqual([])
})

test('keeps mixed ratios in order across rows and leaves the final row at natural size', () => {
  const ratios = [8, 0.125, 1.5, 1, 2, 0.5, 1, 1.3, 0.8]
  for (const width of [320, 700, 1200]) {
    const rows = justifyRows(ratios, width)
    expect(rows.flat()).toHaveLength(ratios.length)
    for (const row of rows) {
      expect(new Set(row.map((tile) => tile.height)).size).toBe(1)
      const used = row.reduce((sum, tile) => sum + tile.width, 0) + 4 * (row.length - 1)
      expect(used).toBeLessThanOrEqual(width)
    }
    const last = rows.at(-1)?.at(-1)
    expect(last?.height).toBeLessThanOrEqual(240)
    expect(last?.marginInlineEnd).toBeUndefined()
  }
})

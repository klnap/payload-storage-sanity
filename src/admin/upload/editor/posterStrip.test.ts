import { expect, test } from 'bun:test'
import { nearestStripIndex, stripLayout } from './posterStrip'

test('samples about every half second within sane bounds', () => {
  expect(stripLayout(9).count).toBe(18)
  expect(stripLayout(1).count).toBe(8)
  expect(stripLayout(600).count).toBe(40)
  const layout = stripLayout(9)
  expect(layout.last).toBeCloseTo(8.95, 5)
  expect(layout.step * (layout.count - 1)).toBeCloseTo(layout.last, 5)
})

test('maps a slider time to the nearest sampled frame', () => {
  const layout = stripLayout(9)
  expect(nearestStripIndex(0, layout)).toBe(0)
  expect(nearestStripIndex(layout.last, layout)).toBe(layout.count - 1)
  expect(nearestStripIndex(100, layout)).toBe(layout.count - 1)
  expect(nearestStripIndex(-3, layout)).toBe(0)
  expect(nearestStripIndex(Number.NaN, layout)).toBe(0)
  expect(nearestStripIndex(layout.step * 4.4, layout)).toBe(4)
})

test('degrades to a single frame for unknown length', () => {
  const layout = stripLayout(0)
  expect(layout.step).toBe(0)
  expect(nearestStripIndex(5, layout)).toBe(0)
})

import { expect, test } from 'bun:test'
import { formatPosterTime, parsePosterTime } from './posterTime'

test('formats poster time like the player', () => {
  expect(formatPosterTime(0)).toBe('0:00')
  expect(formatPosterTime(8.9)).toBe('0:08')
  expect(formatPosterTime(9)).toBe('0:09')
  expect(formatPosterTime(75)).toBe('1:15')
  expect(formatPosterTime(3723)).toBe('1:02:03')
  expect(formatPosterTime(Number.NaN)).toBe('0:00')
  expect(formatPosterTime(-3)).toBe('0:00')
})

test.each([
  ['8', 8],
  ['8.5', 8.5],
  ['8,5', 8.5],
  ['0:08', 8],
  ['0:08.50', 8.5],
  ['1:02', 62],
  ['1:02:03', 3723],
  [' 0:09 ', 9],
])('parses %s', (text, seconds) => {
  expect(parsePosterTime(text)).toBeCloseTo(seconds, 5)
})

test.each(['', 'abc', '-1', '1:75', '1:60:00', '1.5:30', '1:2:3:4', ':', '0:-5', '1e3'])(
  'rejects %j',
  (text) => {
    expect(parsePosterTime(text)).toBeUndefined()
  }
)

test('round-trips whole seconds', () => {
  for (const seconds of [0, 8, 59, 61, 3599, 3723]) {
    expect(parsePosterTime(formatPosterTime(seconds))).toBe(seconds)
  }
})

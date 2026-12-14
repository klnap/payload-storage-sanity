import { expect, test } from 'bun:test'
import {
  audioOutputArgs,
  colorOutputArgs,
  dispositionFlags,
  safeColor,
  type Stream,
  videoFilterArgs,
} from './videoArgs'

const stream = (overrides: Partial<Stream> = {}): Stream => ({ index: 0, ...overrides })

test('video filters crop before scaling and add the frame cap only when set', () => {
  const size = { width: 640, height: 360 }
  expect(videoFilterArgs(undefined, size, undefined)).toEqual(['scale=640:360', 'setsar=1'])
  expect(videoFilterArgs({ left: 1, top: 2, width: 100, height: 50 }, size, undefined)).toEqual([
    'crop=100:50:1:2:exact=1',
    'scale=640:360',
    'setsar=1',
  ])
  expect(videoFilterArgs(undefined, size, 30)).toEqual([
    'scale=640:360',
    'setsar=1',
    'select=isnan(prev_selected_t)+gte(t-prev_selected_t\\,0.03333333333333333)',
  ])
})

test('audio copies AAC tracks and re-encodes the rest with indexed outputs', () => {
  expect(
    audioOutputArgs([
      stream({ index: 1, codec_name: 'aac' }),
      stream({ index: 2, codec_name: 'opus', disposition: { default: 1 } }),
    ])
  ).toEqual([
    '-map',
    '0:1',
    '-disposition:a:0',
    '0',
    '-c:a:0',
    'copy',
    '-map',
    '0:2',
    '-disposition:a:1',
    'default',
    '-c:a:1',
    'aac',
    '-b:a:1',
    '192k',
  ])
  expect(audioOutputArgs([])).toEqual([])
})

test('disposition flags keep only enabled plain names', () => {
  expect(dispositionFlags(stream({ disposition: { default: 1, 'bad-name': 1, forced: 0 } }))).toBe(
    'default'
  )
  expect(dispositionFlags(stream())).toBe('0')
})

test('color flags pass only alphanumeric source tags', () => {
  expect(
    colorOutputArgs(
      stream({ color_primaries: 'bt709', color_transfer: 'bad;tag', color_space: 'bt709' })
    )
  ).toEqual(['-color_primaries', 'bt709', '-colorspace', 'bt709'])
})

test('safe color rejects high bit depth, HDR transfer and wide gamut sources', () => {
  expect(safeColor(stream({ pix_fmt: 'yuv420p' }))).toBe(true)
  expect(safeColor(stream({ pix_fmt: 'yuv420p10le' }))).toBe(false)
  expect(safeColor(stream({ color_transfer: 'smpte2084' }))).toBe(false)
  expect(safeColor(stream({ color_primaries: 'bt2020' }))).toBe(false)
  expect(
    safeColor(stream({ side_data_list: [{ side_data_type: 'Mastering display metadata' }] }))
  ).toBe(false)
  expect(safeColor(stream({ side_data_list: [{ side_data_type: 'Display Matrix' }] }))).toBe(true)
})

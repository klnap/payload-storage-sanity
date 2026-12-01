import { expect, test } from 'bun:test'
import { resolveVideoOptimization } from './videoOptimization'

test('Original is selected by default and the built-in presets follow the published limits', () => {
  expect(resolveVideoOptimization()).toMatchObject({
    defaultPreset: 'original',
    presets: [
      { id: 'high', maxFps: 30, maxResolution: 1440, videoBitrate: 8_000_000 },
      { id: 'web', maxFps: 30, maxResolution: 1080, videoBitrate: 4_000_000 },
      { id: 'compact', maxFps: 30, maxResolution: 720, videoBitrate: 2_000_000 },
    ],
  })
})

test('custom presets replace defaults and can be selected as the default', () => {
  const preset = { label: '4K', maxResolution: 2160, videoBitrate: 16_000_000, maxFps: 30 }
  expect(resolveVideoOptimization({ presets: { uhd: preset }, defaultPreset: 'uhd' })).toEqual({
    defaultPreset: 'uhd',
    presets: [{ id: 'uhd', ...preset }],
  })
  expect(resolveVideoOptimization(false)).toBe(false)
  expect(() => resolveVideoOptimization({ presets: {}, defaultPreset: 'web' })).toThrow()
  expect(() => resolveVideoOptimization({ presets: { x: { ...preset, maxFps: 0 } } })).toThrow()
})

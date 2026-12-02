import { expect, test } from 'bun:test'
import { resolveVideoEditorCrop } from './videoCropGeometry'

test('full-frame editor changes do not request video encoding', () => {
  expect(
    resolveVideoEditorCrop({ unit: '%', x: 0, y: 0, width: 100, height: 100 }, 1920, 1080)
  ).toBeUndefined()
  expect(
    resolveVideoEditorCrop({ unit: 'px', x: 0, y: 0, width: 1920, height: 1080 }, 1920, 1080)
  ).toBeUndefined()
  expect(
    resolveVideoEditorCrop({ unit: '%', x: 0, y: 0, width: 99.99, height: 100 }, 1920, 1080)
  ).toBeUndefined()
})

test('a non-full crop keeps pixel dimensions for the worker', () => {
  expect(
    resolveVideoEditorCrop({ unit: '%', x: 25, y: 10, width: 50, height: 80 }, 1920, 1080)
  ).toEqual({ left: 480, top: 108, width: 960, height: 864 })
})

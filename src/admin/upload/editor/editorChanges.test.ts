import { expect, test } from 'bun:test'
import { posterPreviewLayout, videoCropInsets } from '../videoCropGeometry'
import {
  createPosterPreviewQueue,
  editorChanges,
  posterTimestampChanged,
  videoEditorOperation,
} from './editorChanges'

const crop = { x: 8, y: 4, width: 40, height: 24 }
const focal = { x: 50, y: 46 }
const baseline = { initialCrop: crop, initialFocal: focal }

test('opening an editor with saved crop, focus and poster requests no processing', () => {
  const changes = editorChanges({
    ...baseline,
    crop: { ...crop },
    focal: { ...focal },
    poster: posterTimestampChanged(undefined, 2.45, true),
  })
  expect(changes).toEqual({ crop: false, focal: false, poster: false })
  expect(videoEditorOperation(changes, { ...crop, left: crop.x, top: crop.y })).toBe('none')
  expect(posterTimestampChanged(undefined, 0, false)).toBe(false)
  expect(posterTimestampChanged(2.45, 2.45, true)).toBe(false)
})

test('plans only the edits that changed, independently of the processing mode', () => {
  const rect = { left: 10, top: 4, width: 38, height: 24 }
  const edits = (nextCrop: typeof crop, nextFocal: typeof focal, timestamp?: number) =>
    editorChanges({
      ...baseline,
      crop: nextCrop,
      focal: nextFocal,
      poster: posterTimestampChanged(timestamp, 2.45, true),
    })
  expect(videoEditorOperation(edits(crop, { ...focal, x: 54 }), rect)).toBe('metadata')
  expect(videoEditorOperation(edits(crop, focal, 3.12), rect)).toBe('poster')
  const cropChanges = edits({ ...crop, x: 10, width: 38 }, focal)
  expect(videoEditorOperation(cropChanges, rect)).toBe('crop')
  expect(videoEditorOperation({ ...cropChanges, poster: true }, rect)).toBe('crop')
  expect(videoEditorOperation(cropChanges)).toBe('metadata')
  expect(posterTimestampChanged(0, 0, false)).toBe(true)
})

test('coalesces slider requests and rejects stale results after a new selection or drawer close', () => {
  const scheduled: (() => void)[] = []
  const started: number[] = []
  const cancelled: number[] = []
  const queue = createPosterPreviewQueue((start) => {
    const index = scheduled.push(start) - 1
    // Also leave the callback callable to model a timer already ready to run.
    return () => cancelled.push(index)
  })
  expect(scheduled).toHaveLength(0)
  queue.enqueue((request) => started.push(request))
  queue.enqueue((request) => started.push(request))
  scheduled[0]!()
  scheduled[1]!()
  expect(cancelled).toEqual([0])
  expect(started).toHaveLength(1)
  expect(queue.isCurrent(started[0]!)).toBe(true)
  queue.enqueue((request) => started.push(request))
  expect(queue.isCurrent(started[0]!)).toBe(false)
  scheduled[2]!()
  queue.invalidate()
  expect(queue.isCurrent(started[1]!)).toBe(false)
  queue.enqueue((request) => started.push(request))
  queue.invalidate()
  scheduled[3]!()
  expect(cancelled).toEqual([0, 3])
  expect(started).toHaveLength(2)
})

test('clips saved and live frames to the same crop and proportions', () => {
  const video = { width: 2880, height: 2160 }
  const crop = { left: 240, top: 300, width: 1920, height: 1560 }
  expect(posterPreviewLayout(crop, video)).toMatchObject({
    ratio: 1920 / 1560,
    width: 150,
    left: -12.5,
  })
  const narrowCrop = posterPreviewLayout({ left: 0, top: 0, width: 1283, height: 2160 }, video)
  expect(narrowCrop.ratio).toBeLessThan(1)
  expect(narrowCrop.width).toBeCloseTo(224.47)
  expect(narrowCrop.height).toBe(100)
  expect(posterPreviewLayout(undefined, video)).toMatchObject({
    ratio: 4 / 3,
    width: 100,
    height: 100,
  })
})

test('uses the same source rectangle for an off-center crop in detail playback', () => {
  const rect = { left: 320, top: 300, width: 960, height: 900 }
  expect(videoCropInsets(rect, 3200, 1500)).toEqual([20, 60, 20, 10])
})

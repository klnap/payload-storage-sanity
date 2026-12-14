import { expect, test } from 'bun:test'
import { posterTimeline, selectPreviews, timelineReadout } from './videoPosterModel'

test('timeline keeps the poster inside the video and ignores clamping until the duration is known', () => {
  expect(posterTimeline({ length: 0, initialTimestamp: 5, selection: undefined })).toEqual({
    lastTimestamp: 0,
    initialPosition: 5,
    position: 5,
  })
  expect(posterTimeline({ length: 10, initialTimestamp: 20, selection: undefined })).toEqual({
    lastTimestamp: 9.95,
    initialPosition: 9.95,
    position: 9.95,
  })
  expect(posterTimeline({ length: 10, initialTimestamp: 2, selection: 7 }).position).toBe(7)
})

test('readout clamps to the last timestamp only once the duration is known', () => {
  expect(timelineReadout({ playhead: 12, position: 3, lastTimestamp: 0 })).toEqual({
    currentTime: 12,
    progress: 0,
  })
  expect(timelineReadout({ playhead: undefined, position: 3, lastTimestamp: 4 })).toEqual({
    currentTime: 3,
    progress: 75,
  })
  expect(timelineReadout({ playhead: 9, position: 3, lastTimestamp: 4 }).currentTime).toBe(4)
})

test('selected preview follows the position and the visible preview falls back only for changed posters', () => {
  const frameCanvas = { width: 1, height: 1 } as HTMLCanvasElement
  const pendingCanvas = { width: 2, height: 2 } as HTMLCanvasElement
  const frame = { timestamp: 4, canvas: frameCanvas }
  const pendingFrame = { timestamp: 6, preview: pendingCanvas }

  expect(selectPreviews({ frame, pendingFrame, position: 4, posterChanged: false })).toEqual({
    selectedPreview: frameCanvas,
    visiblePreview: frameCanvas,
  })
  expect(
    selectPreviews({ frame, pendingFrame, position: 6, posterChanged: false }).visiblePreview
  ).toBe(pendingCanvas)
  expect(
    selectPreviews({ frame, pendingFrame, position: 9, posterChanged: false }).visiblePreview
  ).toBeUndefined()
  expect(
    selectPreviews({ frame, pendingFrame, position: 9, posterChanged: true }).visiblePreview
  ).toBe(frameCanvas)
})

import { describe, expect, test } from 'bun:test'
import { cropVideoFile, normalizeVideoCrop } from './videoCrop'

describe('video crop geometry', () => {
  test('aligns the origin and output dimensions for H.264 chroma constraints', () => {
    expect(normalizeVideoCrop({ left: 11.2, top: 7.5, width: 321, height: 181 }, 640, 360)).toEqual(
      {
        left: 10,
        top: 6,
        width: 322,
        height: 182,
      }
    )
  })

  test('rejects empty and out-of-bounds crop regions', () => {
    expect(() => normalizeVideoCrop({ left: 2, top: 2, width: 0, height: 10 }, 640, 360)).toThrow(
      'non-empty rectangle'
    )
    expect(() =>
      normalizeVideoCrop({ left: 620, top: 2, width: 30, height: 10 }, 640, 360)
    ).toThrow('non-empty rectangle')
  })

  test('rejects non-finite dimensions', () => {
    expect(() =>
      normalizeVideoCrop({ left: 0, top: 0, width: Number.NaN, height: 10 }, 640, 360)
    ).toThrow('finite positive pixel values')
  })

  test('rejects high-resolution sources before allocating a processing pipeline', () => {
    expect(() =>
      normalizeVideoCrop({ left: 0, top: 0, width: 100, height: 100 }, 7680, 4320)
    ).toThrow('up to approximately 4K resolution')
  })
})

test('terminates cancelled work and creates a fresh worker on retry', async () => {
  const started: ProcessingWorker[] = []
  class ProcessingWorker {
    onmessage?: (event: MessageEvent) => void
    terminated = false
    constructor() {
      started.push(this)
    }
    postMessage() {}
    terminate() {
      this.terminated = true
    }
  }

  const Worker = globalThis.Worker
  globalThis.Worker = ProcessingWorker as unknown as typeof Worker
  try {
    const source = new File(['source'], 'source.mov', { type: 'video/quicktime' })
    const controller = new AbortController()
    const first = cropVideoFile({ source, signal: controller.signal })
    controller.abort()
    await expect(first).rejects.toHaveProperty('name', 'AbortError')
    expect(started[0]?.terminated).toBe(true)

    const retry = cropVideoFile({ source })
    const output = new Blob(['output'], { type: 'video/mp4' })
    started[1]?.onmessage?.(
      new MessageEvent('message', {
        data: { id: 1, type: 'complete', blob: output, width: 720, height: 1280, duration: 1.25 },
      })
    )
    const result = await retry
    expect(result).toMatchObject({ width: 720, height: 1280, duration: 1.25 })
    expect(result.file).toBeInstanceOf(File)
    expect(result.file?.name).toBe('source.mp4')
    expect(result.file?.type).toBe('video/mp4')
    expect(result.file?.size).toBe(output.size)
    expect(started[1]?.terminated).toBe(true)
  } finally {
    globalThis.Worker = Worker
  }
})

import { expect, test } from 'bun:test'
import { MediaError } from '@/core/processing/error'
import { runPreparation } from './preparationRun'

function harness() {
  const events: string[] = []
  const slot: { current: AbortController | undefined } = { current: undefined }
  const options = {
    slot,
    track: () => {
      events.push('track')
      return () => events.push('release')
    },
    progress: (fraction?: number, phase?: string) => events.push(`progress:${fraction}:${phase}`),
  }
  return { events, slot, options }
}

test('tracks once, reports through the context and always releases', async () => {
  const { events, slot, options } = harness()
  const result = await runPreparation({
    ...options,
    run: async (context) => {
      expect(slot.current?.signal).toBe(context.signal)
      context.progress(undefined, 'processing')
      context.progress(0.5, 'processing')
      return 'done'
    },
  })
  expect(result).toBe('done')
  expect(events).toEqual([
    'track',
    'progress:undefined:processing',
    'progress:0.5:processing',
    'release',
  ])
  expect(slot.current).toBeUndefined()
})

test('releases and clears the slot when the engine fails', async () => {
  const { events, slot, options } = harness()
  await expect(
    runPreparation({
      ...options,
      run: async () => {
        throw new Error('engine failed')
      },
    })
  ).rejects.toThrow('engine failed')
  expect(events).toEqual(['track', 'release'])
  expect(slot.current).toBeUndefined()
})

test('an exclusive run is rejected while another is active and leaves it untouched', async () => {
  const { events, slot, options } = harness()
  const active = new AbortController()
  slot.current = active
  await expect(
    runPreparation({ ...options, exclusive: true, run: async () => 'never' })
  ).rejects.toBeInstanceOf(MediaError)
  expect(slot.current).toBe(active)
  expect(events).toEqual([])
})

test('a lazy run that finds nothing to do never shows an operation', async () => {
  const { events, options } = harness()
  await runPreparation({ ...options, eager: false, run: async () => undefined })
  expect(events).toEqual([])
})

test('a lazy run starts tracking only when work begins', async () => {
  const { events, options } = harness()
  await runPreparation({
    ...options,
    eager: false,
    run: async (context) => {
      context.begin()
      context.begin()
      context.progress(0.1, 'processing')
    },
  })
  expect(events).toEqual(['track', 'progress:0.1:processing', 'release'])
})

test('a newer run replaces the slot and the older one does not clear it', async () => {
  const { slot, options } = harness()
  let finishFirst: (() => void) | undefined
  const first = runPreparation({
    ...options,
    run: () => new Promise<void>((resolve) => (finishFirst = resolve)),
  })
  const firstController = slot.current
  const second = runPreparation({ ...options, run: async () => undefined })
  await second
  expect(slot.current).toBeUndefined()
  slot.current = new AbortController()
  const newer = slot.current
  finishFirst?.()
  await first
  expect(firstController).toBeDefined()
  expect(slot.current).toBe(newer)
})

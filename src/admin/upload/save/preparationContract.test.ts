import { expect, test } from 'bun:test'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import type { ProcessingMode } from '@/core/processing/options'
import type { PreparedUpload } from '@/core/processing/preparedUpload'
import {
  executePreparation,
  type PendingImageCrop,
  type PendingVideoEdit,
  type PreparationAdapter,
  type PreparationInput,
  type PreparationRequest,
  type PreparationRuntime,
} from './preparationContract'
import type { SavePlan } from './savePlan'

const upload = { filename: 'a', mimeType: 'image/jpeg', size: 1 } as PreparedUpload
const image = new File(['x'], 'a.jpg', { type: 'image/jpeg' })
const video = new File(['x'], 'a.mp4', { type: 'video/mp4' })
const crop = { source: image, updatedAt: 1, rect: {}, crop: {}, point: {} } as PendingImageCrop
const edit = { source: video, updatedAt: 1, rect: undefined, revision: 1 } as PendingVideoEdit

type Calls = { engine: ProcessingMode; request: PreparationRequest }[]

/** Both engines receive the same contract; this harness records what each is asked to do. */
function harness(
  behavior: (
    engine: ProcessingMode,
    request: PreparationRequest,
    signal: AbortSignal
  ) => unknown = () => ({
    staged: upload,
  })
) {
  const calls: Calls = []
  const events: string[] = []
  const slots = { image: { current: undefined }, video: { current: undefined } } as {
    image: { current: AbortController | undefined }
    video: { current: AbortController | undefined }
  }
  const adapter = (engine: ProcessingMode): PreparationAdapter => ({
    async prepare(request, context) {
      calls.push({ engine, request })
      context.begin()
      context.progress(0.5, 'processing')
      return (await behavior(engine, request, context.signal)) as never
    },
  })
  const runtime: PreparationRuntime = {
    engines: { browser: adapter('browser'), server: adapter('server') },
    slots,
    track: () => {
      events.push('track')
      return () => events.push('release')
    },
    progress: (fraction, phase) => events.push(`progress:${fraction}:${phase}`),
  }
  return { calls, events, slots, runtime }
}

const input = (plan: SavePlan, extra: Partial<PreparationInput> = {}): PreparationInput => ({
  plan,
  submitted: image,
  stagedUpload: undefined,
  pendingImageCrop: crop,
  videoEdit: edit,
  videoEngine: 'browser',
  hasPosterDraft: false,
  ...extra,
})

for (const engine of ['browser', 'server'] as const) {
  test(`${engine}: a no-op save runs no engine and shows no operation`, async () => {
    const { calls, events, runtime } = harness()
    expect(await executePreparation(input({ kind: 'none' }), runtime)).toBeUndefined()
    expect(calls).toEqual([])
    expect(events).toEqual([])
  })

  test(`${engine}: an image crop reaches the engine through the image slot`, async () => {
    const { calls, events, slots, runtime } = harness((_e, _r) => ({ staged: upload }))
    const plan: SavePlan = { kind: 'image-crop', engine }
    expect(await executePreparation(input(plan), runtime)).toEqual({ staged: upload })
    expect(calls).toEqual([{ engine, request: { kind: 'image-crop', pending: crop } }])
    expect(events).toEqual(['track', 'progress:0.5:processing', 'release'])
    expect(slots.image.current).toBeUndefined()
    expect(slots.video.current).toBeUndefined()
  })

  test(`${engine}: a video edit uses the configured video engine and the video slot`, async () => {
    const { calls, runtime } = harness()
    await executePreparation(input({ kind: 'video-edit' }, { videoEngine: engine }), runtime)
    expect(calls).toEqual([{ engine, request: { kind: 'video-edit', edit } }])
  })

  test(`${engine}: optimization is routed by the plan and carries the poster state`, async () => {
    const { calls, runtime } = harness()
    await executePreparation(
      input(
        { kind: 'optimize', engine, media: 'video' },
        { submitted: video, hasPosterDraft: true }
      ),
      runtime
    )
    expect(calls).toEqual([
      {
        engine,
        request: { kind: 'optimize', media: 'video', file: video, hasPosterDraft: true },
      },
    ])
  })

  test(`${engine}: a failed preparation releases the operation and can be retried`, async () => {
    let attempt = 0
    const { events, slots, runtime } = harness(() => {
      if (++attempt === 1) throw new MediaError(K.videoProcessingFailed)
      return { staged: upload }
    })
    const plan: SavePlan = { kind: 'image-crop', engine }
    await expect(executePreparation(input(plan), runtime)).rejects.toBeInstanceOf(MediaError)
    expect(slots.image.current).toBeUndefined()
    expect(events.filter((e) => e === 'release')).toHaveLength(1)
    expect(await executePreparation(input(plan), runtime)).toEqual({ staged: upload })
    expect(events.filter((e) => e === 'track')).toHaveLength(2)
  })

  test(`${engine}: a duplicate submission is rejected while one is running`, async () => {
    let finish: (() => void) | undefined
    const { runtime } = harness(
      () => new Promise((resolve) => (finish = () => resolve({ staged: upload })))
    )
    const plan: SavePlan = { kind: 'image-crop', engine }
    const first = executePreparation(input(plan), runtime)
    await expect(executePreparation(input(plan), runtime)).rejects.toMatchObject({
      key: K.uploadVideoCropBusy,
    })
    finish?.()
    expect(await first).toEqual({ staged: upload })
  })

  test(`${engine}: cancelling the slot aborts the engine and releases the operation`, async () => {
    const { events, slots, runtime } = harness(
      (_e, _r, signal) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        )
    )
    const running = executePreparation(input({ kind: 'image-crop', engine }), runtime)
    await Promise.resolve()
    slots.image.current?.abort(new DOMException('Processing cancelled.', 'AbortError'))
    await expect(running).rejects.toMatchObject({ name: 'AbortError' })
    expect(events.at(-1)).toBe('release')
    expect(slots.image.current).toBeUndefined()
  })
}

test('a staged upload is reused without running any engine', async () => {
  const { calls, events, runtime } = harness()
  const result = await executePreparation(
    input({ kind: 'reuse-staged' }, { stagedUpload: upload }),
    runtime
  )
  expect(result).toEqual({ staged: upload })
  expect(calls).toEqual([])
  expect(events).toEqual([])
})

test('plan failures and cancellation surface without touching an engine', async () => {
  const { calls, runtime } = harness()
  await expect(
    executePreparation(input({ kind: 'fail', key: K.uploadVideoCropSourceChanged }), runtime)
  ).rejects.toMatchObject({ key: K.uploadVideoCropSourceChanged })
  await expect(executePreparation(input({ kind: 'cancel' }), runtime)).rejects.toMatchObject({
    name: 'AbortError',
  })
  expect(calls).toEqual([])
})

test('a non-file submission is never optimized', async () => {
  const { calls, runtime } = harness()
  const plan: SavePlan = { kind: 'optimize', engine: 'server', media: 'image' }
  expect(await executePreparation(input(plan, { submitted: undefined }), runtime)).toBeUndefined()
  expect(calls).toEqual([])
})

test('mixed configuration: image and video are routed to different engines in one runtime', async () => {
  const { calls, runtime } = harness()
  await executePreparation(input({ kind: 'optimize', engine: 'server', media: 'image' }), runtime)
  await executePreparation(
    input({ kind: 'optimize', engine: 'browser', media: 'video' }, { submitted: video }),
    runtime
  )
  expect(calls.map(({ engine, request }) => [engine, request.kind])).toEqual([
    ['server', 'optimize'],
    ['browser', 'optimize'],
  ])
})

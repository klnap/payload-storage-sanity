import { expect, test } from 'bun:test'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { type BrowserPreparationEnv, createBrowserPreparation } from './browserPreparation'
import type { PendingImageCrop, PendingVideoEdit } from './preparationContract'
import { createPreparedResults } from './preparedResults'

// These tests cover the browser adapter's decisions, caches and guards. They do not run Canvas,
// Mediabunny or WebCodecs, so they say nothing about browser codec support.

const video = new File(['v'], 'a.mp4', { type: 'video/mp4' })
const image = new File(['i'], 'a.jpg', { type: 'image/jpeg' })

function setup(overrides: Partial<BrowserPreparationEnv> = {}, selected: File | null = video) {
  const notes: string[] = []
  const env: BrowserPreparationEnv = {
    translate: (key) => key,
    results: createPreparedResults(),
    selectedFile: selected ?? undefined,
    isSelected: (file) => file === selected,
    image: { optimization: { maxLongEdge: 4096 } as never, maxOutputBytes: 1e9 },
    video: {
      optimization: { removeAudio: false } as never,
      maxOutputBytes: 1e9,
      acceptsMP4: true,
      savePosterWithDocument: false,
      hasStoredPoster: false,
      currentPosterTimestamp: 0,
      focalPoint: { x: 50, y: 50 },
      measuredDimensions: undefined,
      filename: undefined,
      activeSource: 'blob:video',
      isActiveSource: (source) => source === 'blob:video',
    },
    warnPosterSkipped: () => notes.push('poster-skipped'),
    warnTimecodeOmitted: () => notes.push('timecode'),
    ...overrides,
  }
  let began = 0
  const context = {
    signal: new AbortController().signal,
    begin: () => began++,
    progress: () => {},
  }
  return { env, adapter: createBrowserPreparation(env), context, notes, began: () => began }
}

const optimizeImage = {
  kind: 'optimize',
  media: 'image',
  file: image,
  hasPosterDraft: false,
} as const
const optimizeVideo = (hasPosterDraft = false) =>
  ({ kind: 'optimize', media: 'video', file: video, hasPosterDraft }) as const

test('image optimization that is disabled does nothing and shows nothing', async () => {
  const { adapter, context, began } = setup({
    image: { optimization: false, maxOutputBytes: 1 },
  })
  expect(await adapter.prepare(optimizeImage, context)).toBeUndefined()
  expect(began()).toBe(0)
})

test('a prepared image is reused for a retry without processing again', async () => {
  const prepared = new File(['p'], 'p.jpg')
  const { env, adapter, context, began } = setup({}, image)
  env.results.image = { source: image, file: prepared }
  expect(await adapter.prepare(optimizeImage, context)).toEqual({ file: prepared })
  env.results.image = { source: image }
  expect(await adapter.prepare(optimizeImage, context)).toBeUndefined()
  expect(began()).toBe(0)
})

test('an image that is no longer selected is cancelled, not processed', async () => {
  const { adapter, context, began } = setup({}, video)
  await expect(adapter.prepare(optimizeImage, context)).rejects.toMatchObject({
    name: 'AbortError',
  })
  expect(began()).toBe(0)
})

test('a crop needs the local file it was drawn on', async () => {
  const { adapter, context } = setup({}, null)
  await expect(
    adapter.prepare({ kind: 'image-crop', pending: {} as PendingImageCrop }, context)
  ).rejects.toMatchObject({ key: K.uploadVideoCropSourceChanged })
})

test('a crop is reused only for the same pending request and source', async () => {
  const pending = {} as PendingImageCrop
  const cropped = new File(['c'], 'c.jpg')
  const { env, adapter, context, began } = setup({}, image)
  env.results.crop = { pending, source: image, file: cropped }
  expect(await adapter.prepare({ kind: 'image-crop', pending }, context)).toEqual({ file: cropped })
  expect(began()).toBe(0)
  // A different pending request is a different crop and must not reuse that result.
  env.results.crop = { pending: {}, source: image, file: cropped }
  env.image.maxOutputBytes = 0
  await expect(adapter.prepare({ kind: 'image-crop', pending }, context)).rejects.toBeDefined()
  expect(began()).toBe(1)
})

test('optional video optimization yields to a chosen poster, a disabled option or a rejected type', async () => {
  const disabled = setup({ video: { ...setup().env.video, optimization: false } })
  expect(await disabled.adapter.prepare(optimizeVideo(), disabled.context)).toBeUndefined()
  const chosen = setup()
  expect(await chosen.adapter.prepare(optimizeVideo(true), chosen.context)).toBeUndefined()
  const noMp4 = setup({ video: { ...setup().env.video, acceptsMP4: false } })
  expect(await noMp4.adapter.prepare(optimizeVideo(), noMp4.context)).toBeUndefined()
  expect(disabled.began() + chosen.began() + noMp4.began()).toBe(0)
})

test('a failed first-frame poster is reported once and the video is still submitted', async () => {
  const { adapter, context, notes, began } = setup({
    video: { ...setup().env.video, optimization: false, savePosterWithDocument: true },
  })
  const result = await adapter.prepare(optimizeVideo(), context)
  expect(result).toEqual({ poster: undefined, measurement: undefined })
  expect(notes).toEqual(['poster-skipped'])
  expect(began()).toBe(1)
})

test('a video edit for a changed source fails before any operation starts', async () => {
  const { adapter, context, began } = setup({
    video: { ...setup().env.video, activeSource: undefined },
  })
  await expect(
    adapter.prepare({ kind: 'video-edit', edit: { rect: undefined } as PendingVideoEdit }, context)
  ).rejects.toMatchObject({ key: K.uploadPosterSourceChanged })
  expect(began()).toBe(0)
})

test('a crop that needs MP4 output is rejected when the collection does not accept it', async () => {
  const { adapter, context } = setup({ video: { ...setup().env.video, acceptsMP4: false } })
  const edit = {
    source: video,
    sourceWidth: 100,
    sourceHeight: 100,
    rect: { left: 0, top: 0, width: 50, height: 50 },
  } as PendingVideoEdit
  await expect(adapter.prepare({ kind: 'video-edit', edit }, context)).rejects.toMatchObject({
    key: K.videoOutputMimeRejected,
  })
})

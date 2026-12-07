import { expect, test } from 'bun:test'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import type { NativeOperation } from '@/core/processing/nativeContract'
import type { PreparedPoster, PreparedUpload } from '@/core/processing/preparedUpload'
import type { nativePreparation } from './nativePreparation'
import type { PendingImageCrop, PendingVideoEdit } from './preparationContract'
import { createServerPreparation, type ServerPreparationEnv } from './serverPreparation'

const staged = {
  filename: 'a',
  mimeType: 'video/mp4',
  size: 1,
  clientUploadContext: {},
} as unknown as PreparedUpload
const poster = { operationId: 'op-1', preview: 'p', transfer: staged } as PreparedPoster
const video = new File(['x'], 'a.mp4', { type: 'video/mp4' })
const image = new File(['x'], 'a.jpg', { type: 'image/jpeg' })
const rect = { left: 0, top: 2, width: 4, height: 4 }

type NativeCall = Parameters<typeof nativePreparation>[0]

function setup(
  results: (Awaited<ReturnType<typeof nativePreparation>> | Error)[],
  overrides: Partial<ServerPreparationEnv> = {}
) {
  const calls: NativeCall[] = []
  const notes: string[] = []
  const queue = [...results]
  const env: ServerPreparationEnv = {
    prepareNative: async (options) => {
      calls.push(options)
      const next = queue.shift()
      if (next instanceof Error) throw next
      return next
    },
    apiRoute: '/api',
    collection: 'media',
    documentId: 7,
    transport: undefined,
    sendFile: undefined as never,
    selectedFile: video,
    isSelected: (file) => file === video,
    storedSource: undefined,
    removeAudio: false,
    video: {
      activeSource: 'blob:video',
      isActiveSource: (source) => source === 'blob:video',
      savePosterWithDocument: true,
      hasStoredPoster: false,
      currentPosterTimestamp: 3,
    },
    rememberStagedCrop: () => notes.push('remember'),
    warnTimecodeOmitted: () => notes.push('timecode'),
    ...overrides,
  }
  const progress: [number | undefined, string | undefined][] = []
  let began = 0
  const context = {
    signal: new AbortController().signal,
    begin: () => began++,
    progress: (fraction?: number, phase?: string) => progress.push([fraction, phase]),
  }
  return {
    adapter: createServerPreparation(env),
    calls,
    notes,
    context,
    progress,
    began: () => began,
  }
}

const edit = (extra: Partial<PendingVideoEdit> = {}) =>
  ({
    source: video,
    updatedAt: 1,
    sourceWidth: 100,
    sourceHeight: 100,
    revision: 1,
    point: { x: 50, y: 50 },
    ...extra,
  }) as PendingVideoEdit
const frame = { source: 'blob:video', timestamp: 2.5 } as PendingVideoEdit['frame']

test('an image crop stages the result and remembers it for the unsaved preview', async () => {
  const { adapter, calls, notes, context, began } = setup([staged])
  const pending = { rect } as PendingImageCrop
  expect(await adapter.prepare({ kind: 'image-crop', pending }, context)).toEqual({ staged })
  expect(calls[0]?.operation).toEqual({ kind: 'crop', rect })
  expect(notes).toEqual(['remember'])
  expect(began()).toBe(1)
})

test('an image crop that stages nothing is a failure, never a silent success', async () => {
  const { adapter, notes, context } = setup([undefined])
  await expect(
    adapter.prepare({ kind: 'image-crop', pending: { rect } as PendingImageCrop }, context)
  ).rejects.toMatchObject({ key: K.uploadImageProcessingFailed })
  expect(notes).toEqual([])
})

test('optimization asks for the first-frame poster only when it is saved and not chosen', async () => {
  const request = (hasPosterDraft: boolean) =>
    ({ kind: 'optimize', media: 'video', file: video, hasPosterDraft }) as const
  const first = setup([staged])
  await first.adapter.prepare(request(false), first.context)
  expect(first.calls[0]?.operation).toEqual({ kind: 'optimize', posterTimestamp: 0 })
  const chosen = setup([staged])
  await chosen.adapter.prepare(request(true), chosen.context)
  expect(chosen.calls[0]?.operation).toEqual({ kind: 'optimize' })
})

test('optimization keeps the original only when audio is not being removed', async () => {
  const keep = setup([undefined])
  expect(
    await keep.adapter.prepare(
      { kind: 'optimize', media: 'video', file: video, hasPosterDraft: false },
      keep.context
    )
  ).toBeUndefined()
  expect(keep.calls[0]?.allowOriginal).toBe(true)
  const mandatory = setup([staged], { removeAudio: true })
  await mandatory.adapter.prepare(
    { kind: 'optimize', media: 'video', file: video, hasPosterDraft: false },
    mandatory.context
  )
  expect(mandatory.calls[0]?.allowOriginal).toBe(false)
  const img = setup([undefined], { removeAudio: true, selectedFile: image, isSelected: () => true })
  await img.adapter.prepare(
    { kind: 'optimize', media: 'image', file: image, hasPosterDraft: false },
    img.context
  )
  expect(img.calls[0]?.allowOriginal).toBe(true)
})

test('a video crop is a single native operation that carries the saved poster', async () => {
  const { adapter, calls } = setup([staged])
  const { context } = setup([])
  const result = await adapter.prepare({ kind: 'video-edit', edit: edit({ rect, frame }) }, context)
  expect(result).toEqual({ staged })
  expect(calls).toHaveLength(1)
  expect(calls[0]?.operation).toEqual({
    kind: 'crop',
    rect,
    posterTimestamp: 3,
    posterRequired: true,
  } satisfies NativeOperation)
})

test('a poster-only edit extracts the frame without re-encoding the video', async () => {
  const { adapter, calls, context } = setup([poster])
  const result = await adapter.prepare({ kind: 'video-edit', edit: edit({ frame }) }, context)
  expect(calls.map((call) => call.operation.kind)).toEqual(['poster'])
  expect(result).toEqual({ staged, poster: { operationId: 'op-1' } })
})

test('audio removal then poster uses the transferred result as the poster source', async () => {
  const transferred = { ...staged, preview: undefined }
  const { adapter, calls, context } = setup([transferred, poster], { removeAudio: true })
  await adapter.prepare({ kind: 'video-edit', edit: edit({ frame }) }, context)
  expect(calls.map((call) => call.operation.kind)).toEqual(['optimize', 'poster'])
  expect(calls[1]?.source).toBe(transferred)
})

test('an edit with no crop, no audio removal and no poster frame fails explicitly', async () => {
  const { adapter, context, calls } = setup([])
  await expect(
    adapter.prepare({ kind: 'video-edit', edit: edit() }, context)
  ).rejects.toMatchObject({
    key: K.posterPreparationFailed,
  })
  expect(calls).toEqual([])
})

test('a changed video source is rejected after processing, not applied', async () => {
  let current = 'blob:video'
  const { adapter, context } = setup([staged], {
    video: {
      activeSource: 'blob:video',
      isActiveSource: (source) => source === current,
      savePosterWithDocument: false,
      hasStoredPoster: false,
      currentPosterTimestamp: 0,
    },
    prepareNative: async () => {
      current = 'blob:other'
      return staged
    },
  })
  await expect(
    adapter.prepare({ kind: 'video-edit', edit: edit({ rect }) }, context)
  ).rejects.toMatchObject({ key: K.uploadPosterSourceChanged })
})

test('a replaced local file cancels the result instead of submitting it', async () => {
  const { adapter, context } = setup([staged], { isSelected: () => false })
  await expect(
    adapter.prepare(
      { kind: 'optimize', media: 'video', file: video, hasPosterDraft: false },
      context
    )
  ).rejects.toMatchObject({ name: 'AbortError' })
})

test('an existing stored asset is processed without a local file', async () => {
  const stored = { assetId: 'file-abc-mp4', filename: 's.mp4', mimeType: 'video/mp4', size: 9 }
  const { adapter, calls, context } = setup([staged], {
    selectedFile: undefined,
    storedSource: stored,
  })
  await adapter.prepare({ kind: 'video-edit', edit: edit({ source: 'asset', rect }) }, context)
  expect(calls[0]?.source).toBe(stored)
})

test('a missing source fails before any visible operation starts', async () => {
  const { adapter, context, began } = setup([], { selectedFile: undefined })
  await expect(
    adapter.prepare({ kind: 'image-crop', pending: { rect } as PendingImageCrop }, context)
  ).rejects.toMatchObject({ key: K.uploadPosterSourceUnavailable })
  expect(began()).toBe(0)
})

test('internal and external transports reach the native client unchanged', async () => {
  const internal = setup([staged])
  await internal.adapter.prepare(
    { kind: 'optimize', media: 'video', file: video, hasPosterDraft: false },
    internal.context
  )
  expect(internal.calls[0]?.transport).toBeUndefined()
  const transport = {
    endpoint: 'https://worker.example',
    protocolVersion: 1,
    ticketPath: '/t',
  } as const
  const send = (() => {}) as never
  const external = setup([staged], { transport, sendFile: send })
  await external.adapter.prepare(
    { kind: 'optimize', media: 'video', file: video, hasPosterDraft: false },
    external.context
  )
  expect(external.calls[0]?.transport).toBe(transport)
  expect(external.calls[0]?.sendFile).toBe(send)
})

test('an omitted timecode is reported once to the editor', async () => {
  const { adapter, notes, context } = setup([{ ...staged, omittedTimecode: true }])
  await adapter.prepare({ kind: 'video-edit', edit: edit({ rect }) }, context)
  expect(notes).toEqual(['timecode'])
})

test('progress from the native client is reported through the shared context', async () => {
  const { adapter, context, progress } = setup([staged], {
    prepareNative: async (options) => {
      options.onProgress?.(0.4, 'processing')
      options.onProgress?.(0.9, 'upload')
      return staged
    },
  })
  await adapter.prepare(
    { kind: 'optimize', media: 'video', file: video, hasPosterDraft: false },
    context
  )
  expect(progress).toEqual([
    [0.4, 'processing'],
    [0.9, 'upload'],
  ])
})

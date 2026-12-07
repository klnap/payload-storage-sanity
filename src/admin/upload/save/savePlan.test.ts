import { expect, test } from 'bun:test'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { planSavePreparation, type SavePlanInput } from './savePlan'

const video = new File([new Uint8Array(4)], 'clip.mp4', { type: 'video/mp4' })
const image = new File([new Uint8Array(4)], 'photo.jpg', { type: 'image/jpeg' })
const document = new File([new Uint8Array(4)], 'notes.pdf', { type: 'application/pdf' })

function plan(overrides: Partial<SavePlanInput> & Pick<SavePlanInput, 'submitted'>) {
  const base: SavePlanInput = {
    busy: false,
    selectedFile: overrides.submitted instanceof File ? overrides.submitted : undefined,
    stagedUploadReady: false,
    pendingImageCrop: false,
    pendingVideoEdit: false,
    staleStagedCrop: false,
    processing: undefined,
    imageOptimization: true,
    videoOptimization: { removeAudio: false },
    savePosterWithDocument: false,
    hasPosterDraft: false,
    unsupportedByNative: () => false,
    ...overrides,
  }
  return planSavePreparation(base)
}

// Both engines receive the same editorial request and must reach the same decision.
for (const engine of ['browser', 'server'] as const) {
  const processing = { image: engine, video: engine }

  test(`${engine}: a busy preparation rejects before anything else`, () => {
    expect(plan({ submitted: video, busy: true, stagedUploadReady: true, processing })).toEqual({
      kind: 'fail',
      key: K.uploadVideoCropBusy,
    })
  })

  test(`${engine}: a staged crop is reused instead of prepared again`, () => {
    expect(plan({ submitted: image, stagedUploadReady: true, processing })).toEqual({
      kind: 'reuse-staged',
    })
  })

  test(`${engine}: a pending video edit runs once for the matching source`, () => {
    expect(plan({ submitted: video, pendingVideoEdit: true, processing })).toEqual({
      kind: 'video-edit',
    })
  })

  test(`${engine}: a pending edit for a replaced source fails instead of processing it`, () => {
    expect(
      plan({ submitted: image, selectedFile: video, pendingVideoEdit: true, processing })
    ).toEqual({ kind: 'fail', key: K.uploadVideoCropSourceChanged })
    expect(
      plan({ submitted: video, selectedFile: undefined, pendingVideoEdit: true, processing })
    ).toEqual({ kind: 'fail', key: K.uploadVideoCropSourceChanged })
  })

  test(`${engine}: a stale staged crop never falls through to a new transformation`, () => {
    expect(plan({ submitted: image, staleStagedCrop: true, processing })).toEqual({
      kind: 'fail',
      key: K.uploadVideoCropSourceChanged,
    })
  })

  test(`${engine}: an existing asset with no edit needs no preparation`, () => {
    expect(plan({ submitted: undefined, selectedFile: undefined, processing })).toEqual({
      kind: 'none',
    })
  })

  test(`${engine}: files that are neither image nor video are never processed`, () => {
    expect(plan({ submitted: document, processing })).toEqual({ kind: 'none' })
  })

  test(`${engine}: image optimization is skipped when its option is disabled`, () => {
    expect(plan({ submitted: image, imageOptimization: false, processing })).toEqual({
      kind: 'none',
    })
  })
}

test('an image crop uses the configured engine', () => {
  expect(
    plan({
      submitted: image,
      pendingImageCrop: true,
      processing: { image: 'server', video: 'browser' },
    })
  ).toEqual({ kind: 'image-crop', engine: 'server' })
  expect(
    plan({
      submitted: image,
      pendingImageCrop: true,
      processing: { image: 'browser', video: 'server' },
    })
  ).toEqual({ kind: 'image-crop', engine: 'browser' })
})

test('a browser image crop needs a local file', () => {
  expect(
    plan({
      submitted: undefined,
      selectedFile: undefined,
      pendingImageCrop: true,
      processing: { image: 'browser', video: 'browser' },
    })
  ).toEqual({ kind: 'fail', key: K.uploadVideoCropSourceChanged })
})

test('image and video modes are chosen independently', () => {
  const processing = { image: 'server', video: 'browser' } as const
  expect(plan({ submitted: image, processing })).toEqual({
    kind: 'server-optimize',
    media: 'image',
    posterFromStart: false,
  })
  expect(plan({ submitted: video, processing })).toEqual({ kind: 'browser-video' })
})

test('server video optimization requests the first-frame poster only when saving it', () => {
  const processing = { image: 'server', video: 'server' } as const
  expect(plan({ submitted: video, processing, savePosterWithDocument: true })).toEqual({
    kind: 'server-optimize',
    media: 'video',
    posterFromStart: true,
  })
  expect(
    plan({ submitted: video, processing, savePosterWithDocument: true, hasPosterDraft: true })
  ).toEqual({ kind: 'none' })
})

test('an unsupported file keeps best-effort optimization optional but audio removal explicit', () => {
  const processing = { image: 'server', video: 'server' } as const
  const unsupportedByNative = () => true
  expect(plan({ submitted: video, processing, unsupportedByNative })).toEqual({ kind: 'none' })
  expect(
    plan({
      submitted: video,
      processing,
      unsupportedByNative,
      videoOptimization: { removeAudio: true },
    })
  ).toEqual({ kind: 'fail', key: K.videoCropUnsupportedConversion })
})

test('a poster bound to the original bytes blocks audio removal instead of dropping it silently', () => {
  const processing = { image: 'server', video: 'server' } as const
  expect(
    plan({
      submitted: video,
      processing,
      hasPosterDraft: true,
      videoOptimization: { removeAudio: true },
    })
  ).toEqual({ kind: 'fail', key: K.uploadPosterSourceChanged })
})

test('a browser video that is no longer selected cancels only when optimization is expected', () => {
  const processing = { image: 'browser', video: 'browser' } as const
  expect(plan({ submitted: video, selectedFile: image, processing })).toEqual({ kind: 'cancel' })
  expect(
    plan({ submitted: video, selectedFile: image, processing, videoOptimization: undefined })
  ).toEqual({ kind: 'none' })
})

import { describe, expect, test } from 'bun:test'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import type { PendingImageCrop } from '../save/preparationContract'
import { type ImageEditContext, planImageEdit } from './imageEditPlan'

const base: ImageEditContext = {
  edits: {},
  changes: { crop: false, focal: false, poster: false },
  updatedAt: 'v1',
  hasPreviewCrop: false,
  savedWidth: 1000,
  savedHeight: 500,
  editedSource: 'image-a',
}
const crop = { unit: '%' as const, x: 10, y: 10, width: 50, height: 50 }

describe('planImageEdit', () => {
  test('ignores an edit that changed nothing', () => {
    expect(planImageEdit(base)).toEqual({ type: 'ignore' })
  })

  test('rejects a malformed crop without touching the form', () => {
    const plan = planImageEdit({ ...base, edits: { crop: { x: 'a' } as never } })
    expect(plan).toEqual({ type: 'error', key: K.uploadInvalidCropUnchanged })
  })

  test('records a focal-only edit without a crop', () => {
    const plan = planImageEdit({
      ...base,
      changes: { crop: false, focal: true, poster: false },
      edits: { focalPoint: { x: 20, y: 30 } },
    })
    expect(plan).toEqual({
      type: 'focal',
      focal: { x: 20, y: 30 },
      mapped: { x: 20, y: 30 },
      stagedCrop: undefined,
      draftEdits: false,
    })
  })

  test('remaps the focal point into a visible draft crop', () => {
    const plan = planImageEdit({
      ...base,
      hasPreviewCrop: true,
      changes: { crop: false, focal: true, poster: false },
      edits: { crop, focalPoint: { x: 30, y: 30 } },
    })
    expect(plan).toMatchObject({ type: 'focal', draftEdits: true, mapped: { x: 40, y: 40 } })
  })

  test('a full-frame crop clears pending geometry', () => {
    const full = { unit: '%' as const, x: 0, y: 0, width: 100, height: 100 }
    const changes = { crop: true, focal: false, poster: false }
    expect(planImageEdit({ ...base, changes, edits: { crop: full } })).toEqual({
      type: 'clear-crop',
      focal: { x: 50, y: 50 },
    })
  })

  test('a stored source stages the crop for the selected Save engine', () => {
    const plan = planImageEdit({
      ...base,
      changes: { crop: true, focal: false, poster: false },
      edits: { crop, focalPoint: { x: 50, y: 50 } },
    })
    expect(plan.type).toBe('stage-crop')
    if (plan.type === 'stage-crop') {
      const staged: PendingImageCrop = plan.stagedCrop
      expect(staged.source).toBe('image-a')
      expect(staged.rect).toEqual({ left: 100, top: 50, width: 500, height: 250 })
    }
  })

  test('uses the displayed dimensions of an oriented stored image', () => {
    const plan = planImageEdit({
      ...base,
      editorSource: 'https://cdn.example.com/image.jpg',
      editorDimensions: { src: 'https://cdn.example.com/image.jpg', width: 500, height: 1000 },
      changes: { crop: true, focal: false, poster: false },
      edits: { crop },
    })
    expect(plan).toMatchObject({
      type: 'stage-crop',
      stagedCrop: { rect: { left: 50, top: 100, width: 250, height: 500 } },
    })
  })

  test('refuses to crop without the original dimensions', () => {
    const plan = planImageEdit({
      ...base,
      savedWidth: undefined,
      changes: { crop: true, focal: false, poster: false },
      edits: { crop },
    })
    expect(plan).toEqual({ type: 'error', key: K.uploadOriginalImageMissing })
  })

  test('a local crop requires measurements of the selected preview', () => {
    const selectedFile = new File(['x'], 'a.jpg', { type: 'image/jpeg' })
    const context: ImageEditContext = {
      ...base,
      selectedFile,
      editedSource: selectedFile,
      editorSource: 'blob:a',
      changes: { crop: true, focal: false, poster: false },
      edits: { crop },
    }
    const stale = planImageEdit({
      ...context,
      editorDimensions: { src: 'blob:other', width: 800, height: 400 },
    })
    expect(stale).toEqual({ type: 'error', key: K.uploadOriginalImageMissing })
    const fresh = planImageEdit({
      ...context,
      editorDimensions: { src: 'blob:a', width: 800, height: 400 },
    })
    expect(fresh).toMatchObject({ type: 'stage-crop', localCropSource: { file: selectedFile } })
  })

  test('an oversized or invalid crop becomes a crop error', () => {
    const plan = planImageEdit({
      ...base,
      savedWidth: 100_000,
      savedHeight: 100_000,
      changes: { crop: true, focal: false, poster: false },
      edits: { crop },
    })
    expect(plan.type).toBe('crop-error')
  })
})

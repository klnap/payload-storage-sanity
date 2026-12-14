import { describe, expect, test } from 'bun:test'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import { planVideoEdit, type VideoEditContext } from './videoEditPlan'

const edits = { sourceWidth: 1920, sourceHeight: 1080 } as VideoEditContext['edits']
const base: VideoEditContext = {
  frame: undefined,
  point: { x: 50, y: 50 },
  edits,
  changes: { crop: false, focal: false, poster: false },
  sourceChanged: false,
  savePosterWithDocument: true,
  storedPosterTimestamp: 0,
  hasStoredPoster: false,
  current: undefined,
  source: 'file-a',
  updatedAt: 'v1',
}
const frame = { timestamp: 2, source: 'blob:v', preview: undefined }

describe('planVideoEdit', () => {
  test('records nothing when nothing changed', () => {
    expect(planVideoEdit(base)).toEqual({ pending: undefined, focal: { x: 50, y: 50 } })
  })

  test('records a focal-only edit', () => {
    const { pending } = planVideoEdit({
      ...base,
      changes: { crop: false, focal: true, poster: false },
    })
    expect(pending).toMatchObject({ source: 'file-a', focalEdited: true, revision: 0 })
  })

  test('records a new poster frame and bumps the revision', () => {
    const { pending } = planVideoEdit({ ...base, frame })
    expect(pending).toMatchObject({ frame, revision: 1 })
  })

  test('drops a frame that matches the stored poster', () => {
    const { pending } = planVideoEdit({
      ...base,
      frame: { ...frame, timestamp: 1.001 },
      storedPosterTimestamp: 1,
      hasStoredPoster: true,
    })
    expect(pending).toBeUndefined()
  })

  test('keeps the pending frame and crop when the editor changed neither', () => {
    const current = {
      ...edits,
      source: 'file-a',
      updatedAt: 'v1',
      revision: 3,
      point: base.point,
      frame,
    }
    const { pending } = planVideoEdit({ ...base, current })
    expect(pending).toMatchObject({ frame, revision: 3 })
  })

  test('throws a typed error when the source changed, the poster is unavailable, or no source exists', () => {
    const key = (context: VideoEditContext) => {
      try {
        planVideoEdit(context)
      } catch (error) {
        return error instanceof MediaError ? error.key : 'other'
      }
    }
    expect(key({ ...base, sourceChanged: true })).toBe(K.uploadPosterSourceChanged)
    expect(key({ ...base, frame, savePosterWithDocument: false })).toBe(K.uploadPosterUnavailable)
    expect(key({ ...base, frame, source: undefined })).toBe(K.uploadPosterSourceUnavailable)
  })
})

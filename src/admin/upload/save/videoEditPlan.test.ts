import { expect, test } from 'bun:test'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { planVideoEdit } from './videoEditPlan'

const base = {
  edit: { sourceWidth: 1920, sourceHeight: 1080 } as Parameters<typeof planVideoEdit>[0]['edit'],
  activeSource: 'blob:video',
  savePosterWithDocument: true,
  hasStoredPoster: false,
  currentPosterTimestamp: 4,
  removeAudio: false,
}

test('a poster-only edit needs a frame but no transformation', () => {
  const plan = planVideoEdit({
    ...base,
    edit: { ...base.edit, frame: { source: 'blob:video', timestamp: 2 } as never },
  })
  expect(plan).toMatchObject({ transform: false, rect: undefined, posterTimestamp: 4 })
})

test('a crop or audio removal changes the bytes', () => {
  const rect = { left: 0, top: 0, width: 1920, height: 1080 }
  expect(planVideoEdit({ ...base, edit: { ...base.edit, rect } }).transform).toBe(true)
  expect(planVideoEdit({ ...base, removeAudio: true }).transform).toBe(true)
})

test('the poster timestamp is only planned when the poster is saved with the document', () => {
  const frame = { source: 'blob:video', timestamp: 2 } as never
  const edit = { ...base.edit, frame }
  expect(planVideoEdit({ ...base, edit, savePosterWithDocument: false }).posterTimestamp).toBe(
    undefined
  )
  expect(planVideoEdit({ ...base, hasStoredPoster: true }).posterTimestamp).toBe(4)
  expect(planVideoEdit(base).posterTimestamp).toBeUndefined()
})

test('a missing or changed playback source is rejected', () => {
  expect(() => planVideoEdit({ ...base, activeSource: undefined })).toThrow(
    expect.objectContaining({ key: K.uploadPosterSourceChanged })
  )
  expect(() =>
    planVideoEdit({
      ...base,
      edit: { ...base.edit, frame: { source: 'blob:old', timestamp: 1 } as never },
    })
  ).toThrow(expect.objectContaining({ key: K.uploadPosterSourceChanged }))
})

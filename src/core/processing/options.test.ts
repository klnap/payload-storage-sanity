import { expect, test } from 'bun:test'
import { sanityStorage } from '../../index'
import { resolveProcessing } from './options'

test('resolves processing per media category with browser defaults', () => {
  expect(resolveProcessing(undefined)).toEqual({ image: 'browser', video: 'browser' })
  expect(resolveProcessing({})).toEqual({ image: 'browser', video: 'browser' })
  expect(resolveProcessing('server')).toEqual({ image: 'server', video: 'server' })
  expect(resolveProcessing({ default: 'server', video: 'browser' })).toEqual({
    image: 'server',
    video: 'browser',
  })
  expect(resolveProcessing({ image: 'server' })).toEqual({ image: 'server', video: 'browser' })
})

test('rejects unknown keys and modes and refuses server mode through the portable entrypoint', () => {
  for (const invalid of ['auto', false, null, [], { default: 'remote' }, { poster: 'server' }])
    expect(() => resolveProcessing(invalid)).toThrow('processing')
  expect(() =>
    sanityStorage({
      projectId: 'demo',
      dataset: 'media',
      token: 'test-token',
      processing: 'server',
    })
  ).toThrow('@klnap/payload-storage-sanity/server')
})

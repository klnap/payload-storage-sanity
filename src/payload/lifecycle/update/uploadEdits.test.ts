import { isDefaultFullCrop, uploadEditsRequireBytesReupload } from '@/assets/uploadEdits'
import { describe, expect, test } from 'bun:test'

import {
  assertNativeUploadEditsSupported,
  hasUploadEditsOnRequest,
  isCloudStorageUpstreamMetadataUpdate,
  isFocalOnlyUploadEdits,
} from '@/payload/lifecycle/update'

const defaultCrop = { unit: '%' as const, x: 0, y: 0, width: 100, height: 100 }

describe('uploadEdits helpers', () => {
  test('hasUploadEditsOnRequest detects uploadEdits query', () => {
    expect(
      hasUploadEditsOnRequest({
        query: { uploadEdits: { crop: { width: 1 } } },
      } as never)
    ).toBe(true)
    expect(
      hasUploadEditsOnRequest({
        query: { uploadEdits: { focalPoint: { x: 10, y: 20 } } },
      } as never)
    ).toBe(true)
  })

  test('isDefaultFullCrop accepts admin default and missing crop', () => {
    expect(isDefaultFullCrop(undefined)).toBe(true)
    expect(isDefaultFullCrop(defaultCrop)).toBe(true)
    expect(isDefaultFullCrop({ unit: '%', x: 0, y: 0, width: 50, height: 100 })).toBe(false)
  })

  test('uploadEditsRequireBytesReupload false for focal-only modal payload', () => {
    expect(
      uploadEditsRequireBytesReupload(
        {
          crop: defaultCrop,
          focalPoint: { x: 12, y: 34 },
          widthInPixels: 600,
          heightInPixels: 400,
        },
        { docWidth: 600, docHeight: 400 }
      )
    ).toBe(false)
  })

  test('uploadEditsRequireBytesReupload true for real crop or resize', () => {
    expect(
      uploadEditsRequireBytesReupload(
        { crop: { unit: '%', x: 0, y: 0, width: 50, height: 100 } },
        { docWidth: 600, docHeight: 400 }
      )
    ).toBe(true)
    expect(
      uploadEditsRequireBytesReupload(
        {
          crop: defaultCrop,
          widthInPixels: 300,
          heightInPixels: 400,
        },
        { docWidth: 600, docHeight: 400 }
      )
    ).toBe(true)
  })

  test('rejects byte-transforming API edits without Sharp while allowing focal-only edits', () => {
    const request = (uploadEdits: unknown) => ({ query: { uploadEdits } }) as never
    expect(() =>
      assertNativeUploadEditsSupported(
        request({ crop: { unit: '%', x: 0, y: 0, width: 50, height: 100 } }),
        false
      )
    ).toThrow('require the host application to configure Sharp')
    expect(() =>
      assertNativeUploadEditsSupported(request({ focalPoint: { x: 10, y: 20 } }), false)
    ).not.toThrow()
    expect(() =>
      assertNativeUploadEditsSupported(
        request({ crop: { unit: '%', x: 0, y: 0, width: 50, height: 100 } }),
        true
      )
    ).not.toThrow()
  })

  test('rejects resize-only API edits without Sharp when they change document dimensions', () => {
    const request = (uploadEdits: unknown) => ({ query: { uploadEdits } }) as never
    expect(() =>
      assertNativeUploadEditsSupported(
        request({ widthInPixels: 320, heightInPixels: 200 }),
        false,
        { originalDoc: { width: 1280, height: 720 } }
      )
    ).toThrow('require the host application to configure Sharp')
    expect(() =>
      assertNativeUploadEditsSupported(
        request({ widthInPixels: 1280, heightInPixels: 720 }),
        false,
        { originalDoc: { width: 1280, height: 720 } }
      )
    ).not.toThrow()
  })

  test('isFocalOnlyUploadEdits when query has default crop only', () => {
    expect(
      isFocalOnlyUploadEdits(
        {
          query: {
            uploadEdits: {
              crop: defaultCrop,
              focalPoint: { x: 1, y: 2 },
              widthInPixels: 800,
              heightInPixels: 600,
            },
          },
        } as never,
        { originalDoc: { width: 800, height: 600 } }
      )
    ).toBe(true)
  })

  test('isCloudStorageUpstreamMetadataUpdate requires skipCloudStorage and sanity patch', () => {
    expect(
      isCloudStorageUpstreamMetadataUpdate({ context: { skipCloudStorage: true } } as never, {
        sanity: { asset: { _id: 'image-a' } },
      })
    ).toBe(true)
    expect(
      isCloudStorageUpstreamMetadataUpdate({ context: {} } as never, {
        sanity: { asset: { _id: 'image-a' } },
      })
    ).toBe(false)
  })
})

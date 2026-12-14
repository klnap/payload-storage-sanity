import { describe, expect, test } from 'bun:test'
import {
  canEditAssetPreview,
  canReplaceAssetFile,
  extractDuplicateMediaId,
  previewEditAction,
  resolveUploadPreviewState,
  uploadRootClassName,
  type UploadPreviewFacts,
  shouldHideNativeUpload,
  shouldRenderAssetPreview,
} from './assetUploadRules'
import { shouldShowBlurPlaceholder } from './preview/ImageAssetPreview'

describe('asset upload rules', () => {
  test('shows image editing only when Payload has an enabled image editor', () => {
    expect(canEditAssetPreview(false, { crop: false, focalPoint: false })).toBe(false)
    expect(canEditAssetPreview(false, { crop: true, focalPoint: false })).toBe(true)
    expect(canEditAssetPreview(false, { crop: false, focalPoint: true })).toBe(true)
    expect(canEditAssetPreview(true, { crop: true, focalPoint: true })).toBe(false)
  })

  test('renders previews only for saved assets with a supported image source', () => {
    expect(shouldRenderAssetPreview(1, 'https://cdn.sanity.io/image.jpg')).toBe(true)
    expect(shouldRenderAssetPreview(1, undefined)).toBe(false)
    expect(shouldRenderAssetPreview(null, 'https://cdn.sanity.io/image.jpg')).toBe(false)
    expect(shouldRenderAssetPreview(1, 'https://cdn.sanity.io/image.jpg', true)).toBe(false)
  })

  test('shows blur only while the full image is loading', () => {
    expect(shouldShowBlurPlaceholder(true, false)).toBe(true)
    expect(shouldShowBlurPlaceholder(false, false)).toBe(false)
    expect(shouldShowBlurPlaceholder(false, true)).toBe(false)
  })

  test('hides Payload file details only for image selections with a custom preview', () => {
    expect(shouldHideNativeUpload('image/jpeg')).toBe(true)
    expect(shouldHideNativeUpload('application/pdf')).toBe(false)
    expect(shouldHideNativeUpload(undefined)).toBe(false)
  })

  test('shows file replacement only when update permission allows Payload removal', () => {
    expect(canReplaceAssetFile(true, false)).toBe(true)
    expect(canReplaceAssetFile(false, false)).toBe(false)
    expect(canReplaceAssetFile(undefined, false)).toBe(false)
    expect(canReplaceAssetFile(true, true)).toBe(false)
  })

  test('extracts a duplicate asset ID only from the readable duplicate error', () => {
    expect(
      extractDuplicateMediaId(
        'This file is already in your media library (ID 562e03d0-6b5e-4bd6-b896-9879804fdefc). Open the existing asset instead of uploading again.'
      )
    ).toBe('562e03d0-6b5e-4bd6-b896-9879804fdefc')
    expect(
      extractDuplicateMediaId(
        'This file is already in your media library, but you cannot view it. Ask an administrator for access.'
      )
    ).toBeUndefined()
  })
})

describe('upload preview state', () => {
  const none: UploadPreviewFacts = {
    kind: 'file',
    hasDetailRecord: false,
    selected: false,
    localImage: false,
    localVideo: false,
    localFile: false,
    savedImage: false,
    videoSource: false,
    document: false,
    selectedMimeType: undefined,
  }

  test('each kind shows the preview for its own source or a saved record', () => {
    expect(resolveUploadPreviewState(none).show).toBe(false)
    expect(resolveUploadPreviewState({ ...none, hasDetailRecord: true }).show).toBe(true)
    expect(resolveUploadPreviewState({ ...none, kind: 'image', localImage: true }).show).toBe(true)
    expect(resolveUploadPreviewState({ ...none, kind: 'image', savedImage: true }).show).toBe(true)
    expect(resolveUploadPreviewState({ ...none, kind: 'image', selected: true }).show).toBe(false)
    expect(resolveUploadPreviewState({ ...none, kind: 'video', videoSource: true }).show).toBe(true)
    expect(resolveUploadPreviewState({ ...none, kind: 'audio', localFile: true }).show).toBe(true)
    expect(resolveUploadPreviewState({ ...none, kind: 'file', selected: true }).show).toBe(true)
    expect(resolveUploadPreviewState({ ...none, kind: 'file', document: true }).show).toBe(true)
  })

  test('Payload upload control hides once the plugin previews the selected file itself', () => {
    expect(
      resolveUploadPreviewState({ ...none, selectedMimeType: 'image/png' }).hideNativeUpload
    ).toBe(true)
    expect(
      resolveUploadPreviewState({ ...none, kind: 'video', localVideo: true }).hideNativeUpload
    ).toBe(true)
    expect(resolveUploadPreviewState({ ...none, document: true }).hideNativeUpload).toBe(true)
    expect(
      resolveUploadPreviewState({ ...none, kind: 'audio', localFile: true }).hideNativeUpload
    ).toBe(false)
  })

  test('builds the root class from the state', () => {
    expect(uploadRootClassName({ duplicate: false, hideNativeUpload: false, show: true })).toBe(
      'pss-asset-upload'
    )
    expect(uploadRootClassName({ duplicate: true, hideNativeUpload: true, show: false })).toBe(
      'pss-asset-upload pss-asset-upload--duplicate-warning pss-asset-upload--hide-native-upload pss-asset-upload--empty'
    )
  })

  test('offers the image editor or the poster editor, never both', () => {
    const base = { canEdit: true, imageEditable: true, videoSource: true }
    expect(previewEditAction({ ...base, kind: 'image' })).toBe('image')
    expect(previewEditAction({ ...base, kind: 'video' })).toBe('video')
    expect(previewEditAction({ ...base, kind: 'image', imageEditable: false })).toBeUndefined()
    expect(previewEditAction({ ...base, kind: 'video', videoSource: false })).toBeUndefined()
    expect(previewEditAction({ ...base, kind: 'image', canEdit: false })).toBeUndefined()
    expect(previewEditAction({ ...base, kind: 'audio' })).toBeUndefined()
  })
})

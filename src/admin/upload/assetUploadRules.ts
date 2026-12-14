import type { SanitizedCollectionConfig } from 'payload'

type UploadConfig = Exclude<SanitizedCollectionConfig['upload'], undefined | boolean>

export function canEditAssetPreview(
  isSVG: boolean,
  uploadConfig: Pick<UploadConfig, 'crop' | 'focalPoint'>
): boolean {
  return !isSVG && Boolean(uploadConfig.crop || uploadConfig.focalPoint)
}

export function shouldRenderAssetPreview(
  id: unknown,
  src: string | undefined,
  replacing = false
): boolean {
  return id != null && Boolean(src) && !replacing
}

export function shouldHideNativeUpload(mimeType: string | undefined): boolean {
  return mimeType?.startsWith('image/') ?? false
}

export function canReplaceAssetFile(
  canUpdate: boolean | undefined,
  hideRemoveFile: boolean | undefined
): boolean {
  return Boolean(canUpdate) && !hideRemoveFile
}

export const duplicateMediaIdPlaceholder = '__pss_duplicate_media_id__'

export function extractDuplicateMediaId(
  message: string | undefined,
  translatedTemplate?: string
): string | undefined {
  const marker = translatedTemplate?.split(duplicateMediaIdPlaceholder)
  if (message && marker?.length === 2) {
    const [before, after] = marker
    if (message.startsWith(before) && message.endsWith(after)) {
      const id = message.slice(before.length, message.length - after.length)
      if (id) return id
    }
  }
  return message?.match(/^This file is already in your media library \(ID ([^)]+)\)\./)?.[1]
}

export type UploadPreviewFacts = {
  kind: 'image' | 'video' | 'audio' | 'file'
  /** The document is saved and not being replaced. */
  hasDetailRecord: boolean
  selected: boolean
  localImage: boolean
  localVideo: boolean
  localFile: boolean
  /** The saved image can be previewed. */
  savedImage: boolean
  videoSource: boolean
  document: boolean
  selectedMimeType: string | undefined
}

/** Whether the large preview shows, and whether Payload's own upload control stays visible. */
export function resolveUploadPreviewState(facts: UploadPreviewFacts) {
  const { hasDetailRecord } = facts
  const show =
    facts.kind === 'video'
      ? facts.videoSource || hasDetailRecord
      : facts.kind === 'image'
        ? facts.localImage || facts.savedImage || hasDetailRecord
        : facts.kind === 'audio'
          ? facts.localFile || hasDetailRecord
          : facts.document || facts.selected || hasDetailRecord
  const hideNativeUpload =
    shouldHideNativeUpload(facts.selectedMimeType) ||
    (facts.kind === 'video' && facts.localVideo) ||
    facts.document
  return { show, hideNativeUpload }
}

export function uploadRootClassName(state: {
  duplicate: boolean
  hideNativeUpload: boolean
  show: boolean
}) {
  return [
    'pss-asset-upload',
    state.duplicate && 'pss-asset-upload--duplicate-warning',
    state.hideNativeUpload && 'pss-asset-upload--hide-native-upload',
    !state.show && 'pss-asset-upload--empty',
  ]
    .filter(Boolean)
    .join(' ')
}

/** Which edit action the preview offers: the image editor or the video poster editor. */
export function previewEditAction({
  canEdit,
  imageEditable,
  kind,
  videoSource,
}: {
  canEdit: boolean
  /** An image source exists and is not an SVG or a collection without crop and focal point. */
  imageEditable: boolean
  kind: UploadPreviewFacts['kind']
  videoSource: boolean
}) {
  if (canEdit && kind === 'image' && imageEditable) return 'image'
  if (canEdit && kind === 'video' && videoSource) return 'video'
  return undefined
}

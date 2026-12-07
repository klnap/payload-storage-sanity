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

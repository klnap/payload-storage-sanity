import { mediaTypeFromMimeType } from '@/core/asset-kind'
import { classifyMedia, type MediaType } from '@/core/config/uploadClassification'

/** A staged file represents the current editor choice even before its document metadata saves. */
export function resolveUploadMediaType(
  selectedFile: { name: string; type: string } | undefined,
  persistedMime?: string | null
): MediaType {
  if (selectedFile) {
    return classifyMedia({ filename: selectedFile.name, mimeType: selectedFile.type }).mediaType
  }
  return mediaTypeFromMimeType(persistedMime)
}

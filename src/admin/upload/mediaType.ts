import { classifyMedia, type MediaType } from '@/core/config/mediaClassification'

/** A staged file represents the current editor choice even before its document metadata saves. */
export function resolveUploadMediaType(
  selectedFile: { name: string; type: string } | undefined,
  persistedType?: MediaType | null
): MediaType {
  if (selectedFile) {
    return classifyMedia({ filename: selectedFile.name, mimeType: selectedFile.type }).mediaType
  }
  return persistedType ?? 'file'
}

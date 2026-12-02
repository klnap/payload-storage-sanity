import type { SanityMediaDocument } from '@/assets/document'
import { defaultPopulateMediaDoc } from '../../../assets/projection/defaultPopulateAssetDoc'
import type { ApplyPopulatePresetContext } from '../../../assets/projection/presets'

export function applyPopulatePreset(
  doc: SanityMediaDocument,
  preset: string,
  ctx: ApplyPopulatePresetContext = {}
): SanityMediaDocument | Record<string, unknown> | null {
  if (preset === 'default') {
    const flat = defaultPopulateMediaDoc(doc, ctx)
    return flat
  }

  return doc
}

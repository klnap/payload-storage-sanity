import type { ResolvePublicUrlContext } from '@/assets/delivery'
import type { ResolveLocalizedAltContext } from './resolveLocalizedAlt'

export type ApplyPopulatePresetContext = ResolvePublicUrlContext &
  ResolveLocalizedAltContext & { includeImageDetails?: boolean }

export function presetUsesDefaultPopulate(preset: string): boolean {
  return preset === 'default'
}

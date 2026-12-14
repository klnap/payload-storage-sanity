import type { PayloadRequest } from 'payload'
import { SANITY_STORAGE_I18N_KEYS as K, type SanityStorageI18nKey } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'

export const fail = (status: number, key: SanityStorageI18nKey) =>
  Response.json({ key }, { status })

/** Maps a failed preparation to a response. A cancelled request gets 499 and no log entry. */
export function failureResponse(req: PayloadRequest, error: unknown, cancelled: boolean) {
  if (cancelled || (error instanceof DOMException && error.name === 'AbortError'))
    return new Response(null, { status: 499 })
  if (error instanceof MediaError)
    return fail(error.key === K.uploadVideoCropSourceChanged ? 409 : 422, error.key)
  req.payload.logger.warn(
    { name: error instanceof Error ? error.name : 'Unknown' },
    'Native media preparation failed'
  )
  return fail(422, K.nativeProcessingFailed)
}

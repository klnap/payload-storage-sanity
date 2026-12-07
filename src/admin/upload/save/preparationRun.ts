import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import type { ProgressPhase } from './uploadProgressToast'

/**
 * What an engine adapter sees while preparing media. Adapters report through it and never touch
 * notification state, so browser and server engines show the same Processing stage.
 */
export type PreparationContext = {
  signal: AbortSignal
  /** Starts the visible operation. Idempotent; a no-op preparation never calls it. */
  begin(): void
  /** Without a fraction the phase is shown without a percentage. */
  progress(fraction?: number, phase?: ProgressPhase): void
}

/**
 * The one place a preparation owns its cancellation slot and its visible lifecycle. Every engine
 * path runs through it: one controller, one tracked operation, cleanup on every exit.
 */
export async function runPreparation<T>(options: {
  slot: { current: AbortController | undefined }
  /** Reject instead of replacing an operation that is still running. */
  exclusive?: boolean
  /** Begin tracking immediately. Pass false when the engine may find nothing to do. */
  eager?: boolean
  track(controller: AbortController): () => void
  progress(fraction?: number, phase?: ProgressPhase): void
  run(context: PreparationContext): Promise<T>
}): Promise<T> {
  const { slot, track, eager = true } = options
  if (options.exclusive && slot.current) throw new MediaError(K.uploadVideoCropBusy)
  const controller = new AbortController()
  slot.current = controller
  let stop: (() => void) | undefined
  const begin = () => {
    if (!stop) stop = track(controller)
  }
  if (eager) begin()
  try {
    return await options.run({
      signal: controller.signal,
      begin,
      progress: (fraction, phase) => {
        begin()
        options.progress(fraction, phase)
      },
    })
  } finally {
    stop?.()
    if (slot.current === controller) slot.current = undefined
  }
}

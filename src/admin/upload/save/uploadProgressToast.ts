import { toast } from '@payloadcms/ui'

export type ProgressPhase = 'processing' | 'upload'
export type UploadProgress = {
  /** Shows the submitting state; borrows Payload's toast or creates one when Payload has none. */
  begin(): void
  /** Without a fraction the phase is shown without a percentage. */
  progress(fraction?: number, phase?: ProgressPhase): void
  /** Ends this operation's feedback. A borrowed Payload toast moves to the upload phase and is left for Payload to resolve. */
  release(): void
}

type Target = { id: string | number; owned: boolean; options: { dismissible?: boolean } }

/**
 * One native toast per save. Payload shows its own "Submitting" toast only for saves without a
 * redirect, so a create needs one of ours; it is dismissed when the operation ends and Payload
 * reports the result.
 */
export function createUploadProgressToast(labels: {
  submitting: string
  text(phase: ProgressPhase, percent?: number): string
}): UploadProgress {
  let target: Target | undefined
  let last = ''
  let holds = 0
  const pending = (id: string | number) =>
    toast.getToasts?.().some((item) => item.id === id && 'type' in item && item.type === 'loading')
  const acquire = () => {
    if (target && pending(target.id)) return target
    const submit = toast
      .getToasts?.()
      .findLast(
        (item) =>
          'type' in item &&
          item.type === 'loading' &&
          item.title === labels.submitting &&
          Boolean(item.promise)
      )
    target = submit
      ? {
          id: submit.id,
          owned: false,
          options: { dismissible: 'dismissible' in submit ? submit.dismissible : undefined },
        }
      : {
          id: toast.loading(labels.submitting, { dismissible: false }),
          owned: true,
          options: { dismissible: false },
        }
    last = labels.submitting
    return target
  }
  return {
    begin() {
      holds++
      acquire()
    },
    progress(fraction, phase = 'upload') {
      if (fraction !== undefined && !Number.isFinite(fraction)) return
      const active = acquire()
      const percent =
        fraction === undefined ? undefined : Math.min(100, Math.max(0, Math.floor(fraction * 100)))
      const text = labels.text(phase, percent)
      if (text === last) return
      last = text
      toast.loading(text, { ...active.options, id: active.id })
    },
    release() {
      holds = Math.max(0, holds - 1)
      if (holds > 0 || !target) return
      if (target.owned) toast.dismiss(target.id)
      // Preparation is over; what Payload does next is the upload to Sanity.
      else if (pending(target.id)) {
        const text = labels.text('upload')
        if (text !== last) toast.loading(text, { ...target.options, id: target.id })
      }
      target = undefined
      last = ''
    },
  }
}

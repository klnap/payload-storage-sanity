// Both components share Payload's stable formRef across form renders.
const pending = new WeakMap<object, AbortController>()
const listeners = new Set<() => void>()

export function trackMediaPreparation(form: object, controller: AbortController) {
  pending.set(form, controller)
  for (const listener of listeners) listener()
  return () => {
    if (pending.get(form) !== controller) return
    pending.delete(form)
    for (const listener of listeners) listener()
  }
}

export function subscribeToMediaPreparation(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function isPreparingMedia(form: object) {
  return pending.has(form)
}

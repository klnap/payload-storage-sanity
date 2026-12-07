/** Frames sampled in the background so dragging the poster slider can show a nearby frame at once. */
export type StripLayout = { count: number; last: number; step: number }

export function stripLayout(length: number): StripLayout {
  const last = Math.max(0, length - 0.05)
  const count = Math.min(40, Math.max(8, Math.ceil(length / 0.5)))
  return { count, last, step: last > 0 ? last / (count - 1) : 0 }
}

export function nearestStripIndex(target: number, { count, step }: StripLayout): number {
  if (step <= 0 || !Number.isFinite(target)) return 0
  return Math.min(count - 1, Math.max(0, Math.round(target / step)))
}

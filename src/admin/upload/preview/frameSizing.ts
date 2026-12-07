const STEP = 8
const MIN_HEIGHT = 180
/** Ignore layout wobble smaller than this so the preview never creeps or flickers. */
const HYSTERESIS = 24

/** Quantized preview height; keeps the previous value for small changes. */
export function previewFrameHeight(available: number, previous?: number): number {
  const next = Math.max(
    MIN_HEIGHT,
    Math.floor((Number.isFinite(available) ? available : 0) / STEP) * STEP
  )
  return previous !== undefined && Math.abs(next - previous) < HYSTERESIS ? previous : next
}

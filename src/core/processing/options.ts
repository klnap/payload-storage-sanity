export type ProcessingMode = 'browser' | 'server'

export type ProcessingOptions =
  | ProcessingMode
  | { default?: ProcessingMode; image?: ProcessingMode; video?: ProcessingMode }

export function resolveProcessing(input: unknown): Record<'image' | 'video', ProcessingMode> {
  const mode = (value: unknown, key: string, fallback: ProcessingMode): ProcessingMode => {
    if (value === undefined) return fallback
    if (value === 'browser' || value === 'server') return value
    throw new Error(`payload-storage-sanity: processing${key} must be "browser" or "server".`)
  }
  if (typeof input === 'string' || input === undefined) {
    const value = mode(input, '', 'browser')
    return { image: value, video: value }
  }
  if (
    !input ||
    typeof input !== 'object' ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(input)) ||
    Object.keys(input).some((key) => !['default', 'image', 'video'].includes(key))
  ) {
    throw new Error(
      'payload-storage-sanity: processing accepts a mode or default, image and video modes.'
    )
  }
  const options = input as Record<string, unknown>
  const fallback = mode(options.default, '.default', 'browser')
  return {
    image: mode(options.image, '.image', fallback),
    video: mode(options.video, '.video', fallback),
  }
}

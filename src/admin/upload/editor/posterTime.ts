/** The one poster time notation, shared by the counter and the entry field (player style, e.g. 0:08). */
export function formatPosterTime(seconds: number): string {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = String(total % 60).padStart(2, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`
}

/**
 * Parses typed poster time: `8`, `0:08`, `1:02:03`; a fractional last field such as `8.5` is also accepted.
 * Returns seconds, or undefined when the text is not a valid non-negative time.
 */
export function parsePosterTime(text: string): number | undefined {
  const parts = text.trim().replace(',', '.').split(':')
  if (parts.length < 1 || parts.length > 3 || parts.some((part) => !/^\d+(\.\d+)?$/.test(part)))
    return undefined
  // Only the last field may be fractional; minutes and hours are whole numbers.
  if (parts.slice(0, -1).some((part) => part.includes('.'))) return undefined
  const [seconds = 0, minutes = 0, hours = 0] = parts.map(Number).reverse()
  if (parts.length > 1 && seconds >= 60) return undefined
  if (parts.length > 2 && minutes >= 60) return undefined
  return hours * 3600 + minutes * 60 + seconds
}

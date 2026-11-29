const VIDEO_FRAME_TOLERANCE_SECONDS = 0.15

export function decodedFrameMatches(
  target: number,
  currentTime: number,
  mediaTime = currentTime
): boolean {
  return (
    Number.isFinite(target) &&
    Number.isFinite(currentTime) &&
    Number.isFinite(mediaTime) &&
    Math.abs(currentTime - target) <= VIDEO_FRAME_TOLERANCE_SECONDS &&
    Math.abs(mediaTime - target) <= VIDEO_FRAME_TOLERANCE_SECONDS
  )
}

export function frameCaptureMatches(
  capturedGeneration: number,
  currentGeneration: number,
  capturedSource: string,
  currentSource: string
): boolean {
  return capturedGeneration === currentGeneration && capturedSource === currentSource
}

export function frameReadyForSource(
  readySource: string | undefined,
  currentSource: string
): boolean {
  return readySource !== undefined && readySource === currentSource
}

export function isCurrentVideoEvent(
  eventVideo: unknown,
  activeVideo: unknown,
  eventSource: string,
  currentSource: string
): boolean {
  return eventVideo === activeVideo && eventSource === currentSource
}

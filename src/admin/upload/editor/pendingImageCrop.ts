/** Apply only records edits. This decides where a physical image crop is recorded until Save. */
export type ImageApplyMode =
  /** Payload's own upload edits carry the crop; Save lets its native pipeline execute it. */
  | 'native-edits'
  /** The plugin keeps the requested rectangle and executes it during Save. */
  | 'pending-crop'

export function imageApplyMode({
  serverProcessing,
  localFile,
  nativePipelineCrop,
}: {
  serverProcessing: boolean
  localFile: boolean
  /** Sharp is configured in Payload and no transport or optimization needs plugin-prepared bytes. */
  nativePipelineCrop: boolean
}): ImageApplyMode {
  if (serverProcessing) return 'pending-crop'
  if (!localFile) return 'native-edits'
  return nativePipelineCrop ? 'native-edits' : 'pending-crop'
}

/** A pending crop or its prepared result is valid only for the exact source and revision it was drawn on. */
export function isPendingCropCurrent(
  pending: { source: unknown; updatedAt: unknown },
  source: unknown,
  updatedAt: unknown
): boolean {
  return pending.source === source && pending.updatedAt === updatedAt
}

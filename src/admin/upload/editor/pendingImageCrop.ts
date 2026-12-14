/** A pending crop or its prepared result is valid only for the exact source and revision it was drawn on. */
export function isPendingCropCurrent(
  pending: { source: unknown; updatedAt: unknown },
  source: unknown,
  updatedAt: unknown
): boolean {
  return pending.source === source && pending.updatedAt === updatedAt
}

/** Payload shifts every neighbour between the dragged tile and its destination. */
export function dropTarget(active: number, shifted: readonly number[]) {
  return shifted.reduce(
    (target, index) => (Math.abs(index - active) > Math.abs(target - active) ? index : target),
    active
  )
}

import { expect, test } from 'bun:test'
import { dropTarget } from './dropTarget'

test('projects the dragged tile at the far end of every shifted range', () => {
  for (let source = 0; source < 5; source++) {
    for (let destination = 0; destination < 5; destination++) {
      const shifted = [0, 1, 2, 3, 4].filter(
        (index) =>
          index !== source &&
          index >= Math.min(source, destination) &&
          index <= Math.max(source, destination)
      )
      expect(dropTarget(source, shifted)).toBe(destination)
    }
  }
})

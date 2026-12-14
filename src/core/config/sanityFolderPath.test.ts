import { describe, expect, test } from 'bun:test'

import { parseSanityAssetFolderPath } from './sanityFolderPath'

describe('parseSanityAssetFolderPath', () => {
  test('splits nested paths and ignores surrounding slashes and spaces', () => {
    expect(parseSanityAssetFolderPath('website/images')).toEqual(['website', 'images'])
    expect(parseSanityAssetFolderPath('  //website/images///  ')).toEqual(['website', 'images'])
  })

  test('rejects empty, dot, traversal, backslash, and control-character segments', () => {
    for (const path of ['', '/', '///', 'a//b', 'a/./b', 'a/../b', 'a\\b', 'a/\u0001b', 42]) {
      expect(() => parseSanityAssetFolderPath(path)).toThrow()
    }
  })

  test('handles long runs of slashes in linear time', () => {
    // A 16x larger input costs about 16x for a linear parser and about 256x for a quadratic one.
    // Each size is timed over several calls and the fastest sample is kept, so scheduler and
    // garbage collection noise cannot decide the result. The limit sits 3x above linear and far
    // below quadratic.
    const perCall = (size: number, calls: number) => {
      const value = `${'/'.repeat(size)}a${'/'.repeat(size)}`
      parseSanityAssetFolderPath(value)
      return Math.min(
        ...Array.from({ length: 7 }, () => {
          const started = performance.now()
          for (let call = 0; call < calls; call += 1) parseSanityAssetFolderPath(value)
          return (performance.now() - started) / calls
        })
      )
    }

    const small = perCall(50_000, 20)
    const large = perCall(800_000, 2)
    expect(large / Math.max(small, 0.001)).toBeLessThan(48)
  })
})

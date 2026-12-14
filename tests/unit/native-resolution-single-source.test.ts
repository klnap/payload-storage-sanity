import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { Glob } from 'bun'

// Executable discovery has one implementation. These are the only files that may read the
// override variable or assume a system directory; everything else calls the resolver.
const allowed = new Set([
  'src/native/executables.ts',
  'src/native/ffmpegVerify.test.ts',
  'src/native/executables.test.ts',
  'scripts/devEnvironment.ts',
  'tests/unit/dev-environment.test.ts',
  'tests/unit/native-resolution-single-source.test.ts',
])

test('no other module reads PAYLOAD_SANITY_FFMPEG_DIR or hardcodes /usr/bin', () => {
  const offenders: string[] = []
  for (const pattern of ['src/**/*.{ts,tsx}', 'scripts/**/*.{ts,mjs}', 'tests/**/*.ts']) {
    for (const file of new Glob(pattern).scanSync('.')) {
      if (allowed.has(file)) continue
      const text = readFileSync(file, 'utf8')
      if (/process\.env\.PAYLOAD_SANITY_FFMPEG_DIR|['"`]\/usr\/bin/.test(text)) offenders.push(file)
    }
  }
  expect(offenders).toEqual([])
})

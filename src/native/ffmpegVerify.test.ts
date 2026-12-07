import { afterEach, expect, test } from 'bun:test'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { verifyFFmpeg } from './ffmpeg'

// Stand-in executables answer only the probes verifyFFmpeg sends. They prove the verification
// decisions. They are not FFmpeg and say nothing about real encoding.

const directories: string[] = []
const previous = process.env.PAYLOAD_SANITY_FFMPEG_DIR
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
  if (previous === undefined) delete process.env.PAYLOAD_SANITY_FFMPEG_DIR
  else process.env.PAYLOAD_SANITY_FFMPEG_DIR = previous
})

function install(options: { scale: string }) {
  const directory = mkdtempSync(join(tmpdir(), 'pss-ffmpeg-'))
  directories.push(directory)
  const script = (name: 'ffmpeg' | 'ffprobe', body: string) => {
    const path = join(directory, name)
    writeFileSync(path, `#!/bin/sh\n${body}\n`)
    chmodSync(path, 0o755)
  }
  script(
    'ffmpeg',
    [
      'case "$*" in',
      '  *-version*) echo "ffmpeg version 8.1";;',
      '  *-encoders*) printf " V....D libx264 H.264\\n A....D aac AAC\\n VFS... mjpeg MJPEG\\n";;',
      `  *filter=scale*) printf '${options.scale}\\n';;`,
      'esac',
    ].join('\n')
  )
  script(
    'ffprobe',
    [
      'case "$*" in',
      '  *-version*) echo "ffprobe version 8.1";;',
      '  *-protocols*) printf "Input:\\n  fd\\n";;',
      'esac',
    ].join('\n')
  )
  process.env.PAYLOAD_SANITY_FFMPEG_DIR = directory
}

test('accepts a build with the fd protocol, the encoders and the scale reset_sar option', async () => {
  install({ scale: '  reset_sar <boolean> E..V.... reset SAR to 1' })
  await expect(verifyFFmpeg()).resolves.toBeUndefined()
})

test('rejects a build whose scale filter lacks reset_sar at startup, not on the first video operation', async () => {
  install({ scale: '  force_original_aspect_ratio <int> E..V.... decrease or increase' })
  await expect(verifyFFmpeg()).rejects.toThrow(/reset_sar/)
})

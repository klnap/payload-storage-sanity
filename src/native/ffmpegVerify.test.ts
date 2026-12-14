import { afterEach, expect, test } from 'bun:test'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { verifyFFmpeg } from './ffmpeg'
import { FFMPEG_DIR_ENV } from './executables'

// Stand-in executables answer only the probes verifyFFmpeg sends. They prove the verification
// decisions. They are not FFmpeg and say nothing about real encoding.

const directories: string[] = []
const previous = process.env.PAYLOAD_SANITY_FFMPEG_DIR
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
  if (previous === undefined) delete process.env.PAYLOAD_SANITY_FFMPEG_DIR
  else process.env.PAYLOAD_SANITY_FFMPEG_DIR = previous
})

function install(options: {
  scale: string
  protocols?: string
  encoders?: string
  version?: string
  probeVersion?: string
}) {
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
      `  *-version*) echo "ffmpeg version ${options.version ?? '8.1'}";;`,
      `  *-encoders*) printf '${options.encoders ?? ' V....D libx264 H.264\\n A....D aac AAC\\n VFS... mjpeg MJPEG\\n'}';;`,
      `  *filter=scale*) printf '${options.scale}\\n';;`,
      'esac',
    ].join('\n')
  )
  script(
    'ffprobe',
    [
      'case "$*" in',
      `  *-version*) echo "ffprobe version ${options.probeVersion ?? options.version ?? '8.1'}";;`,
      `  *-protocols*) printf '${options.protocols ?? 'Input:\\n  fd\\n'}';;`,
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

const goodScale = '  reset_sar <boolean> E..V.... reset SAR to 1'

test('names every unmet requirement, the processing mode and how to fix it', async () => {
  install({
    scale: goodScale,
    protocols: 'Input:\\n  file\\n',
    encoders: ' V....D libx264 H.264\\n',
  })
  const error = await verifyFFmpeg().catch((cause: Error) => cause)
  expect(error).toBeInstanceOf(Error)
  const message = (error as Error).message
  expect(message).toContain('processing.video: "server"')
  expect(message).toContain('the fd protocol')
  expect(message).toContain('the aac encoder')
  expect(message).toContain('the mjpeg encoder')
  expect(message).not.toContain('libx264 encoder')
  expect(message).toContain(FFMPEG_DIR_ENV)
})

test('does not reject a compatible build because of its version number', async () => {
  for (const version of ['7.1.1', '8.0', '9.2-dev-1234']) {
    install({ scale: goodScale, version })
    await expect(verifyFFmpeg()).resolves.toBeUndefined()
  }
})

test('rejects an ffmpeg and ffprobe that are different builds', async () => {
  install({ scale: goodScale, version: '8.1', probeVersion: '7.1' })
  await expect(verifyFFmpeg()).rejects.toThrow('different builds')
})

test('reports an invalid explicit directory as an override to correct, not as a missing install', async () => {
  process.env.PAYLOAD_SANITY_FFMPEG_DIR = join(tmpdir(), 'pss-missing-ffmpeg-dir')
  const message = await verifyFFmpeg().catch((cause: Error) => cause.message)
  expect(message).toContain('is not an existing directory')
  expect(message).toContain(`Correct ${FFMPEG_DIR_ENV}`)
})

test('reports a missing ffprobe by name', async () => {
  install({ scale: goodScale })
  rmSync(join(process.env.PAYLOAD_SANITY_FFMPEG_DIR as string, 'ffprobe'))
  const message = await verifyFFmpeg().catch((cause: Error) => cause.message)
  expect(message).toContain('does not contain an executable ffprobe')
})

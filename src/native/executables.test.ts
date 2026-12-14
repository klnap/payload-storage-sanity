import { afterEach, describe, expect, test } from 'bun:test'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { FFMPEG_DIR_ENV, resolveNativeExecutables } from './executables'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/** A directory with stand-in executables. `mode` 0o755 is a trusted directory. */
function directory(tools: ('ffmpeg' | 'ffprobe')[] = ['ffmpeg', 'ffprobe'], mode = 0o755) {
  const path = mkdtempSync(join(tmpdir(), 'pss-exe-'))
  roots.push(path)
  for (const tool of tools) {
    writeFileSync(join(path, tool), '#!/bin/sh\n')
    chmodSync(join(path, tool), 0o755)
  }
  chmodSync(path, mode)
  return path
}
const none = join(tmpdir(), 'pss-no-such-directory')

describe('explicit PAYLOAD_SANITY_FFMPEG_DIR', () => {
  test('resolves both executables to absolute paths in that directory', async () => {
    const dir = directory()
    expect(await resolveNativeExecutables({ [FFMPEG_DIR_ENV]: dir })).toEqual({
      ffmpeg: join(dir, 'ffmpeg'),
      ffprobe: join(dir, 'ffprobe'),
      directory: dir,
      source: 'configured',
    })
  })

  test('is honored even when the directory is writable by others (administrator choice)', async () => {
    const dir = directory(['ffmpeg', 'ffprobe'], 0o777)
    expect((await resolveNativeExecutables({ [FFMPEG_DIR_ENV]: dir })).source).toBe('configured')
  })

  test('an invalid value is an error and never falls back to discovery', async () => {
    const system = directory()
    const options = { systemDirectory: system }
    await expect(
      resolveNativeExecutables({ [FFMPEG_DIR_ENV]: 'relative/bin' }, options)
    ).rejects.toThrow('must be an absolute directory path')
    await expect(resolveNativeExecutables({ [FFMPEG_DIR_ENV]: none }, options)).rejects.toThrow(
      'is not an existing directory'
    )
    await expect(
      resolveNativeExecutables({ [FFMPEG_DIR_ENV]: directory(['ffprobe']) }, options)
    ).rejects.toThrow('does not contain an executable ffmpeg')
    await expect(
      resolveNativeExecutables({ [FFMPEG_DIR_ENV]: directory(['ffmpeg']) }, options)
    ).rejects.toThrow('does not contain an executable ffprobe')
  })

  test('a file that is not executable does not count', async () => {
    const dir = directory(['ffmpeg', 'ffprobe'])
    chmodSync(join(dir, 'ffprobe'), 0o644)
    await expect(resolveNativeExecutables({ [FFMPEG_DIR_ENV]: dir })).rejects.toThrow(
      'does not contain an executable ffprobe'
    )
  })

  test('an empty value means "not configured"', async () => {
    const system = directory()
    const found = await resolveNativeExecutables(
      { [FFMPEG_DIR_ENV]: '  ' },
      { systemDirectory: system }
    )
    expect(found.source).toBe('system')
  })
})

describe('discovery without an override', () => {
  test('prefers the system directory', async () => {
    const system = directory()
    const path = directory()
    const found = await resolveNativeExecutables({ PATH: path }, { systemDirectory: system })
    expect(found).toMatchObject({ directory: system, source: 'system' })
  })

  test('falls back to PATH directories in order and keeps the pair together', async () => {
    const first = directory(['ffmpeg'])
    const second = directory()
    const found = await resolveNativeExecutables(
      { PATH: [first, second].join(delimiter) },
      { systemDirectory: none }
    )
    expect(found).toMatchObject({ directory: second, source: 'path' })
    expect(found.ffprobe).toBe(join(second, 'ffprobe'))
  })

  test('skips relative, missing and group- or world-writable PATH entries', async () => {
    const writable = directory(['ffmpeg', 'ffprobe'], 0o775)
    await expect(
      resolveNativeExecutables(
        { PATH: ['bin', '.', none, writable].join(delimiter) },
        { systemDirectory: none }
      )
    ).rejects.toThrow('were not found')
  })

  test('names the missing tool', async () => {
    const onlyFFmpeg = directory(['ffmpeg'])
    await expect(
      resolveNativeExecutables({ PATH: onlyFFmpeg }, { systemDirectory: none })
    ).rejects.toThrow(`ffprobe was not found next to ffmpeg in ${onlyFFmpeg}`)
    const onlyFFprobe = directory(['ffprobe'])
    await expect(
      resolveNativeExecutables({ PATH: onlyFFprobe }, { systemDirectory: none })
    ).rejects.toThrow(`ffmpeg was not found next to ffprobe in ${onlyFFprobe}`)
    await expect(resolveNativeExecutables({ PATH: '' }, { systemDirectory: none })).rejects.toThrow(
      'FFmpeg and ffprobe were not found'
    )
  })

  test('does not guess on Windows', async () => {
    await expect(
      resolveNativeExecutables({ PATH: directory() }, { platform: 'win32' })
    ).rejects.toThrow(FFMPEG_DIR_ENV)
  })

  test('a failure is not remembered: installing the tools is noticed without a restart', async () => {
    const root = mkdtempSync(join(tmpdir(), 'pss-exe-'))
    roots.push(root)
    const late = join(root, 'bin')
    mkdirSync(late)
    chmodSync(late, 0o755)
    const env = { [FFMPEG_DIR_ENV]: late }
    await expect(resolveNativeExecutables(env)).rejects.toThrow('does not contain')
    for (const tool of ['ffmpeg', 'ffprobe']) {
      writeFileSync(join(late, tool), '#!/bin/sh\n')
      chmodSync(join(late, tool), 0o755)
    }
    expect((await resolveNativeExecutables(env)).directory).toBe(late)
  })
})

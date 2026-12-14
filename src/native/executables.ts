import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { delimiter, isAbsolute, join } from 'node:path'

/**
 * The one place that decides which FFmpeg and ffprobe the plugin runs. The runtime, the startup
 * check and the development scripts all call it, so they cannot disagree. It has no dependency
 * on the rest of the plugin so scripts can import it directly.
 */
export const FFMPEG_DIR_ENV = 'PAYLOAD_SANITY_FFMPEG_DIR'
const SYSTEM_DIRECTORY = '/usr/bin'

export type NativeTool = 'ffmpeg' | 'ffprobe'

export type NativeExecutables = {
  ffmpeg: string
  ffprobe: string
  /** The directory both executables were found in. */
  directory: string
  /** `configured`: PAYLOAD_SANITY_FFMPEG_DIR. `system`: /usr/bin. `path`: a trusted PATH directory. */
  source: 'configured' | 'system' | 'path'
}

type Environment = Record<string, string | undefined>

const fileName = (tool: NativeTool, platform: NodeJS.Platform) =>
  platform === 'win32' ? `${tool}.exe` : tool

async function isExecutableFile(path: string) {
  try {
    if (!(await stat(path)).isFile()) return false
    await access(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/**
 * Discovery only trusts directories that nobody but the administrator can change: absolute,
 * not writable by group or others, and owned by root or by the user running the process.
 * PATH is read here once; it is never used to launch anything.
 */
async function isTrustedDirectory(directory: string) {
  if (!isAbsolute(directory)) return false
  try {
    const info = await stat(directory)
    if (!info.isDirectory() || info.mode & 0o022) return false
    const uid = process.getuid?.()
    return uid === undefined || info.uid === 0 || info.uid === uid
  } catch {
    return false
  }
}

async function resolveConfigured(directory: string, platform: NodeJS.Platform) {
  const named = `${FFMPEG_DIR_ENV} "${directory}"`
  if (!isAbsolute(directory)) {
    throw new Error(`${FFMPEG_DIR_ENV} must be an absolute directory path.`)
  }
  const info = await stat(directory).catch(() => undefined)
  if (!info?.isDirectory()) throw new Error(`${named} is not an existing directory.`)
  const found = {} as Record<NativeTool, string>
  for (const tool of ['ffmpeg', 'ffprobe'] as const) {
    found[tool] = join(directory, fileName(tool, platform))
    if (!(await isExecutableFile(found[tool]))) {
      throw new Error(`${named} does not contain an executable ${tool}.`)
    }
  }
  return { ...found, directory, source: 'configured' } satisfies NativeExecutables
}

async function resolveDiscovered(
  env: Environment,
  platform: NodeJS.Platform,
  systemDirectory: string
) {
  if (platform === 'win32') {
    throw new Error(`Set ${FFMPEG_DIR_ENV} to the directory containing ffmpeg.exe and ffprobe.exe.`)
  }
  const candidates = [
    { directory: systemDirectory, source: 'system' as const },
    ...(env.PATH ?? '')
      .split(delimiter)
      .filter((entry) => entry && entry !== systemDirectory)
      .map((directory) => ({ directory, source: 'path' as const })),
  ]
  const missing = { ffmpeg: [] as string[], ffprobe: [] as string[] }
  for (const { directory, source } of new Map(candidates.map((c) => [c.directory, c])).values()) {
    if (!(await isTrustedDirectory(directory))) continue
    const ffmpeg = join(directory, fileName('ffmpeg', platform))
    const ffprobe = join(directory, fileName('ffprobe', platform))
    const [hasFFmpeg, hasFFprobe] = await Promise.all([
      isExecutableFile(ffmpeg),
      isExecutableFile(ffprobe),
    ])
    if (hasFFmpeg && hasFFprobe) return { ffmpeg, ffprobe, directory, source }
    if (hasFFmpeg) missing.ffprobe.push(directory)
    if (hasFFprobe) missing.ffmpeg.push(directory)
  }
  if (missing.ffprobe.length) {
    throw new Error(`ffprobe was not found next to ffmpeg in ${missing.ffprobe[0]}.`)
  }
  if (missing.ffmpeg.length) {
    throw new Error(`ffmpeg was not found next to ffprobe in ${missing.ffmpeg[0]}.`)
  }
  throw new Error(
    `FFmpeg and ffprobe were not found in ${systemDirectory} or in a trusted PATH directory.`
  )
}

const resolved = new Map<string, Promise<NativeExecutables>>()

/**
 * Resolves FFmpeg and ffprobe to absolute paths in one directory.
 * - PAYLOAD_SANITY_FFMPEG_DIR, when set and not empty, is the only place that is looked at. An
 *   invalid value is an error; it never falls back to discovery.
 * - Otherwise /usr/bin, then the trusted directories of PATH, in order.
 * Capabilities are checked separately, by `verifyFFmpeg`.
 */
export function resolveNativeExecutables(
  env: Environment = process.env,
  options: { platform?: NodeJS.Platform; systemDirectory?: string } = {}
): Promise<NativeExecutables> {
  const platform = options.platform ?? process.platform
  const systemDirectory = options.systemDirectory ?? SYSTEM_DIRECTORY
  const configured = env[FFMPEG_DIR_ENV]?.trim() || undefined
  const key = JSON.stringify([configured, configured ? '' : env.PATH, platform, systemDirectory])
  const cached = resolved.get(key)
  if (cached) return cached
  const result = configured
    ? resolveConfigured(configured, platform)
    : resolveDiscovered(env, platform, systemDirectory)
  // A failure is not kept: installing the executables must not need a restart to be noticed.
  resolved.set(key, result)
  result.catch(() => resolved.delete(key))
  return result
}

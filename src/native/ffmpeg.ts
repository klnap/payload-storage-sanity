import { spawn } from 'node:child_process'
import { open } from 'node:fs/promises'
import { dirname } from 'node:path'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import { FFMPEG_DIR_ENV, type NativeTool, resolveNativeExecutables } from './executables'

export type InputFormat = 'mov' | 'matroska' | 'mjpeg'

export async function execute(
  tool: NativeTool,
  args: string[],
  signal: AbortSignal,
  input?: string,
  onProgress?: (microseconds: number) => void
) {
  signal.throwIfAborted()
  const executable = (await resolveNativeExecutables())[tool]
  const handle = input ? await open(input, 'r') : undefined
  try {
    signal.throwIfAborted()
    return await new Promise<string>((resolve, reject) => {
      const child = spawn(executable, args, {
        shell: false,
        cwd: input && dirname(input),
        env: {
          NODE_ENV: 'production',
          LANG: 'C',
          ...(process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {}),
        },
        stdio: ['ignore', 'pipe', 'pipe', handle?.fd ?? 'ignore'],
        windowsHide: true,
      })
      const stdout: Buffer[] = []
      let bytes = 0
      let progressLine = ''
      let failure: unknown
      const stop = (error: unknown) => {
        failure ??= error
        child.kill('SIGKILL')
      }
      const abort = () => stop(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
      if (signal.aborted) abort()
      child.stdout?.on('data', (chunk: Buffer) => {
        bytes += chunk.length
        if (bytes > 256 * 1024) stop(new MediaError(K.videoProcessingAnalysisLimit))
        else if (onProgress) {
          progressLine += chunk.toString('utf8')
          const lines = progressLine.split('\n')
          progressLine = lines.pop() ?? ''
          for (const line of lines) {
            const match = /^out_time_us=(\d+)\r?$/.exec(line)
            if (match) onProgress(Number(match[1]))
          }
        } else stdout.push(chunk)
      })
      // Drain diagnostics with a cap. No raw diagnostics cross the request boundary.
      child.stderr?.on('data', (chunk: Buffer) => {
        bytes += chunk.length
        if (bytes > 256 * 1024) stop(new MediaError(K.videoProcessingAnalysisLimit))
      })
      child.once('error', (error) => {
        failure ??= error
      })
      child.once('close', (code) => {
        signal.removeEventListener('abort', abort)
        if (failure) reject(failure)
        else if (code !== 0) reject(new MediaError(K.videoProcessingFailed))
        else resolve(Buffer.concat(stdout).toString('utf8'))
      })
    })
  } finally {
    await handle?.close()
  }
}

const REQUIREMENTS =
  'the fd protocol, libx264, AAC, MJPEG and the scale filter option reset_sar (FFmpeg 8.0 or newer is recommended)'

/**
 * Startup check for server video processing. It finds the executables with the canonical resolver
 * and then checks what this plugin uses, not a version number, so an incompatible build fails here
 * and not on the first video operation.
 */
export async function verifyFFmpeg() {
  const fail = (reason: string, cause?: unknown): never => {
    throw new Error(
      `payload-storage-sanity: server video processing (processing.video: "server") requires matching FFmpeg and ffprobe: ${reason}`,
      { cause }
    )
  }
  const executables = await resolveNativeExecutables().catch((cause: Error) =>
    fail(
      process.env[FFMPEG_DIR_ENV]?.trim()
        ? `${cause.message} Correct ${FFMPEG_DIR_ENV}, or remove it to use the system installation.`
        : `${cause.message} Install FFmpeg and ffprobe in /usr/bin or another trusted PATH directory, or set ${FFMPEG_DIR_ENV} to a directory that contains both. They must provide ${REQUIREMENTS}.`,
      cause
    )
  )
  const signal = AbortSignal.timeout(5_000)
  const [ffmpeg, ffprobe, encoders, protocols, scale] = await Promise.all([
    execute('ffmpeg', ['-version'], signal),
    execute('ffprobe', ['-version'], signal),
    execute('ffmpeg', ['-hide_banner', '-encoders'], signal),
    execute('ffprobe', ['-hide_banner', '-protocols'], signal),
    execute('ffmpeg', ['-hide_banner', '-h', 'filter=scale'], signal),
  ]).catch((cause) =>
    fail(`${executables.directory} could not be run to check its capabilities.`, cause)
  )
  const unmet = [
    ffmpeg.match(/^ffmpeg version (\S+)/)?.[1] !== ffprobe.match(/^ffprobe version (\S+)/)?.[1] &&
      'ffmpeg and ffprobe are different builds',
    !/^\s+fd\s*$/m.test(protocols) && 'the fd protocol',
    // The video plan scales with reset_sar. An older build would fail on the first operation.
    !/\breset_sar\b/.test(scale) && 'the scale filter option reset_sar',
    ...['libx264', 'aac', 'mjpeg'].map(
      (name) => !new RegExp(`\\s${name}\\s`).test(encoders) && `the ${name} encoder`
    ),
  ].filter(Boolean)
  if (unmet.length) {
    fail(
      `the build in ${executables.directory} lacks ${unmet.join(', ')}. Use a build with ${REQUIREMENTS}, or set ${FFMPEG_DIR_ENV} to one.`
    )
  }
}

/** Only an inherited file descriptor can be read. An input cannot open any local path or URL. */
export function isolatedInput(format: InputFormat) {
  return [
    '-protocol_whitelist',
    'fd',
    '-format_whitelist',
    format,
    '-probesize',
    '4000000',
    '-analyzeduration',
    '4000000',
    '-f',
    format,
    ...(format === 'mov' ? ['-enable_drefs', '0', '-use_absolute_path', '0'] : []),
    '-fd',
    '3',
    '-i',
    'fd:',
  ]
}

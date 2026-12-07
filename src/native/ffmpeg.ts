import { spawn } from 'node:child_process'
import { constants } from 'node:fs'
import { access, open } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'

type Tool = 'ffmpeg' | 'ffprobe'
export type InputFormat = 'mov' | 'matroska' | 'mjpeg'

function binary(tool: Tool) {
  const name = process.platform === 'win32' ? `${tool}.exe` : tool
  const directory = process.env.PAYLOAD_SANITY_FFMPEG_DIR
  if (directory && isAbsolute(directory)) return join(directory, name)
  if (directory === undefined && process.platform !== 'win32') return join('/usr/bin', name)
  throw new Error(
    'Set PAYLOAD_SANITY_FFMPEG_DIR to an absolute directory containing FFmpeg and ffprobe.'
  )
}

export async function execute(
  tool: Tool,
  args: string[],
  signal: AbortSignal,
  input?: string,
  onProgress?: (microseconds: number) => void
) {
  signal.throwIfAborted()
  const executable = binary(tool)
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

export async function verifyFFmpeg() {
  try {
    await Promise.all(
      (['ffmpeg', 'ffprobe'] as const).map((tool) => access(binary(tool), constants.X_OK))
    )
    const signal = AbortSignal.timeout(5_000)
    const [ffmpeg, ffprobe, encoders, protocols, scale] = await Promise.all([
      execute('ffmpeg', ['-version'], signal),
      execute('ffprobe', ['-version'], signal),
      execute('ffmpeg', ['-hide_banner', '-encoders'], signal),
      execute('ffprobe', ['-hide_banner', '-protocols'], signal),
      execute('ffmpeg', ['-hide_banner', '-h', 'filter=scale'], signal),
    ])
    if (
      ffmpeg.match(/^ffmpeg version (\S+)/)?.[1] !== ffprobe.match(/^ffprobe version (\S+)/)?.[1] ||
      !/^\s+fd\s*$/m.test(protocols) ||
      // The video plan scales with reset_sar. An older build would fail on the first operation.
      !/\breset_sar\b/.test(scale) ||
      !['libx264', 'aac', 'mjpeg'].every((name) => new RegExp(`\\s${name}\\s`).test(encoders))
    )
      throw new Error('Incompatible FFmpeg and ffprobe builds.')
  } catch (cause) {
    throw new Error(
      'payload-storage-sanity: server video requires matching FFmpeg and ffprobe with the fd protocol, libx264, AAC, MJPEG and the scale filter option reset_sar. Install them in /usr/bin or set PAYLOAD_SANITY_FFMPEG_DIR.',
      { cause }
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

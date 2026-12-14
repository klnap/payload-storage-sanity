import { isolatedInput, type InputFormat } from './ffmpeg'

export type Stream = {
  index: number
  id?: string
  codec_type?: string
  codec_name?: string
  codec_tag_string?: string
  width?: number
  height?: number
  avg_frame_rate?: string
  r_frame_rate?: string
  bit_rate?: string
  pix_fmt?: string
  sample_aspect_ratio?: string
  color_range?: string
  color_space?: string
  color_transfer?: string
  color_primaries?: string
  channels?: number
  sample_rate?: string
  disposition?: Record<string, number>
  tags?: Record<string, string>
  side_data_list?: { side_data_type?: string; rotation?: number }[]
}

export const MAX_PIXELS = 9_000_000

const colorFlags = {
  color_primaries: '-color_primaries',
  color_transfer: '-color_trc',
  color_space: '-colorspace',
  color_range: '-color_range',
} as const
export const colors = Object.keys(colorFlags) as (keyof typeof colorFlags)[]

export const generatedContainerTags = new Set([
  'major_brand',
  'minor_version',
  'compatible_brands',
  'encoder',
])
export const generatedStreamTags = new Set([
  'vendor_id',
  'encoder',
  'duration',
  'number_of_frames',
  'number_of_bytes',
  'bps',
])

/** Common ffmpeg arguments: bounded threads, memory and pixels, and an isolated input. */
export function ffmpegBaseArgs(format: InputFormat) {
  return [
    '-v',
    'error',
    '-nostdin',
    '-xerror',
    '-max_alloc',
    '134217728',
    '-threads',
    '2',
    '-filter_threads',
    '2',
    '-max_pixels',
    String(MAX_PIXELS),
    ...isolatedInput(format),
  ]
}

export function safeColor(stream: Stream) {
  return (
    !/(?:10|12|14|16|f32|yuva|rgba|argb|gbrap|bgra)/.test(stream.pix_fmt ?? '') &&
    !['smpte2084', 'arib-std-b67'].includes(stream.color_transfer ?? '') &&
    !stream.color_primaries?.startsWith('bt2020') &&
    !(stream.side_data_list ?? []).some(({ side_data_type }) => side_data_type !== 'Display Matrix')
  )
}

export function dispositionFlags(stream: Stream) {
  const flags = Object.entries(stream.disposition ?? {})
    .filter(([name, enabled]) => enabled === 1 && /^[a-z_]+$/.test(name))
    .map(([name]) => name)
  return flags.join('+') || '0'
}

export function colorOutputArgs(video: Stream) {
  return colors.flatMap((key) =>
    /^[a-z0-9]+$/i.test(video[key] ?? '') ? [colorFlags[key], video[key]!] : []
  )
}

export function videoFilterArgs(
  crop: { left: number; top: number; width: number; height: number } | undefined,
  expected: { width: number; height: number },
  cap: number | undefined
) {
  return [
    ...(crop ? [`crop=${crop.width}:${crop.height}:${crop.left}:${crop.top}:exact=1`] : []),
    `scale=${expected.width}:${expected.height}`,
    'setsar=1',
    ...(cap ? [`select=isnan(prev_selected_t)+gte(t-prev_selected_t\\,${1 / cap})`] : []),
  ]
}

/** Audio tracks are copied when already AAC and re-encoded to AAC otherwise. */
export function audioOutputArgs(keptAudio: Stream[]) {
  return keptAudio.flatMap((track, index) => [
    '-map',
    `0:${track.index}`,
    `-disposition:a:${index}`,
    dispositionFlags(track),
    `-c:a:${index}`,
    track.codec_name === 'aac' ? 'copy' : 'aac',
    ...(track.codec_name === 'aac' ? [] : [`-b:a:${index}`, '192k']),
  ])
}

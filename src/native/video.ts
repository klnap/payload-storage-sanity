import { open, stat } from 'node:fs/promises'
import type { ResolvedVideoOptimization } from '@/core/config/assetOptimization'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import { inspectMp4 } from '@/core/processing/isoMedia'
import { inspectMatroskaTracks } from '@/core/processing/matroska'
import type { NativeAdapter, NativeResult } from '@/core/processing/nativeContract'
import { NATIVE_VIDEO_BYTES } from '@/core/processing/nativeLimits'
import { planVideoProcessing } from '@/core/processing/videoPlan'
import {
  isLinkedTimecodeTrack,
  validateOmittedTracks,
  videoOperation,
} from '@/core/processing/videoPolicy'
import type { InputFormat } from './ffmpeg'
import { execute, isolatedInput, verifyFFmpeg } from './ffmpeg'
import { assertCrop, nativeRun, readNativeFile } from './resources'
import {
  audioOutputArgs,
  colorOutputArgs,
  colors,
  dispositionFlags,
  ffmpegBaseArgs,
  generatedContainerTags,
  generatedStreamTags,
  MAX_PIXELS,
  type Stream,
  safeColor,
  videoFilterArgs,
} from './videoArgs'

type Inspection = {
  streams: Stream[]
  format: {
    duration?: string
    format_name?: string
    start_time?: string
    tags?: Record<string, string>
  }
  chapters?: unknown[]
}
const MAX_DURATION = 120
const MAX_STREAMS = 12

function rate(input?: string) {
  const [numerator, denominator] = input?.split('/').map(Number) ?? []
  return numerator && denominator && Number.isFinite(numerator / denominator)
    ? numerator / denominator
    : 0
}

async function probe(path: string, format: InputFormat, signal: AbortSignal, poster = false) {
  let text: string
  try {
    text = await execute(
      'ffprobe',
      [
        '-v',
        'error',
        '-max_alloc',
        '134217728',
        ...isolatedInput(format),
        '-show_streams',
        '-show_format',
        '-show_chapters',
        '-of',
        'json',
      ],
      signal,
      path
    )
  } catch (error) {
    signal.throwIfAborted()
    if (poster) throw new MediaError(K.videoCropInvalidOutputMetadata)
    throw error
  }
  const metadata = JSON.parse(text) as Inspection
  if (!Array.isArray(metadata.streams) || !metadata.format || metadata.streams.length > MAX_STREAMS)
    throw new MediaError(K.videoProcessingAnalysisLimit)
  return metadata
}

/** Probes the source and picks its primary video stream, which is required. */
async function probeSource(source: string, format: InputFormat, signal: AbortSignal) {
  let info: Inspection
  try {
    info = await probe(source, format, signal)
  } catch (error) {
    signal.throwIfAborted()
    if (error instanceof MediaError && error.key === K.videoProcessingFailed)
      throw new MediaError(K.videoSourceMalformed)
    throw error
  }
  const videos = info.streams.filter(
    (stream) => stream.codec_type === 'video' && !stream.disposition?.attached_pic
  )
  const video = videos.find((stream) => stream.disposition?.default) ?? videos[0]
  if (!video) throw new MediaError(K.videoSourceMalformed)
  const audio = info.streams.filter(({ codec_type }) => codec_type === 'audio')
  return { info, videos, video, audio }
}

function dimensions(stream: Stream) {
  const matrix = stream.side_data_list?.filter(
    ({ side_data_type }) => side_data_type === 'Display Matrix'
  )
  const rotation = matrix?.[0]?.rotation ?? 0
  if ((matrix?.length ?? 0) > 1 || ![0, -90, 90, -180, 180, -270, 270].includes(rotation))
    throw new MediaError(K.videoProcessingColor)
  const width = Math.abs(rotation) % 180 ? stream.height : stream.width
  const height = Math.abs(rotation) % 180 ? stream.width : stream.height
  if (!width || !height || width * height > MAX_PIXELS)
    throw new MediaError(K.videoCropSourcePixelLimit)
  return { width, height, rotation }
}

async function sourceContainer(path: string) {
  const file = await open(path, 'r')
  try {
    const { size } = await file.stat()
    const { buffer } = await file.read(Buffer.alloc(12), 0, 12, 0)
    const header = {
      size,
      read: async (start: number, end: number) => {
        const { bytesRead, buffer } = await file.read(
          new Uint8Array(end - start),
          0,
          end - start,
          start
        )
        return buffer.buffer.slice(0, bytesRead)
      },
    }
    if (buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])))
      return { format: 'matroska' as const, inventory: await inspectMatroskaTracks(header) }
    if (['ftyp', 'wide', 'moov', 'mdat', 'free'].includes(buffer.toString('ascii', 4, 8))) {
      const iso = await inspectMp4(header)
      if (!iso) throw new MediaError(K.videoSourceMalformed)
      return { format: 'mov' as const, iso, inventory: await iso.readTracks() }
    }
    throw new MediaError(K.videoSourceUnsupported)
  } finally {
    await file.close()
  }
}

function preservesTags(
  original: Record<string, string> | undefined,
  output: Record<string, string> | undefined,
  generated: Set<string>,
  omittedTimecode = false
) {
  const actual = new Map(
    Object.entries(output ?? {}).map(([key, value]) => [key.toLowerCase(), value])
  )
  return Object.entries(original ?? {}).every(([name, value]) => {
    const key = name.toLowerCase()
    return (
      generated.has(key) ||
      (key === 'timecode' && omittedTimecode) ||
      value === actual.get(key) ||
      (key === 'language' && value === 'und' && !actual.has(key)) ||
      (key === 'handler_name' && /^(VideoHandler|SoundHandler)$/.test(value))
    )
  })
}
function preservesDispositions(original: Stream, output: Stream, single: boolean) {
  return Object.keys(original.disposition ?? {}).every(
    (key) =>
      (single && key === 'default') ||
      (original.disposition?.[key] ?? 0) === (output.disposition?.[key] ?? 0)
  )
}

async function extractPoster(
  source: string,
  format: Exclude<InputFormat, 'mjpeg'>,
  output: string,
  video: Stream,
  duration: number,
  timestamp: number,
  max: number,
  signal: AbortSignal
) {
  if (!Number.isFinite(timestamp) || timestamp < 0 || timestamp >= duration)
    throw new MediaError(K.uploadInvalidCrop)
  if (!safeColor(video)) throw new MediaError(K.videoProcessingColor)
  await execute(
    'ffmpeg',
    [
      ...ffmpegBaseArgs(format),
      '-ss',
      String(timestamp),
      '-map',
      `0:${video.index}`,
      '-an',
      '-sn',
      '-dn',
      '-frames:v',
      '1',
      '-vf',
      "scale=w='min(1280,iw*sar)':h='min(1280,ih)':force_original_aspect_ratio=decrease:reset_sar=1",
      '-threads',
      '2',
      '-c:v',
      'mjpeg',
      '-q:v',
      '4',
      '-fs',
      String(max),
      '-f',
      'mjpeg',
      output,
    ],
    signal,
    source
  )
  const poster = (await probe(output, 'mjpeg', signal, true)).streams[0]
  const { size } = await stat(output)
  if (
    poster?.codec_name !== 'mjpeg' ||
    !poster.width ||
    !poster.height ||
    Math.max(poster.width, poster.height) > 1280 ||
    size === 0 ||
    size > max
  )
    throw new MediaError(K.videoCropInvalidOutputMetadata)
  return { mimeType: 'image/jpeg', width: poster.width, height: poster.height, size }
}

/** Checks the transcoded file against the plan and the source before it is accepted. */
function verifyOutput(checks: {
  info: Inspection
  video: Stream
  keptAudio: Stream[]
  outputInfo: Inspection
  expected: { width: number; height: number }
  rotation: number
  encode: boolean
  duration: number
  tolerance: number
  omittedTimecode: boolean
}) {
  const {
    info,
    video,
    keptAudio,
    outputInfo,
    expected,
    rotation,
    encode,
    duration,
    tolerance,
    omittedTimecode,
  } = checks
  const processed = outputInfo.streams[0]
  if (processed?.codec_name !== 'h264' || outputInfo.streams.length !== 1 + keptAudio.length)
    throw new MediaError(K.videoCropInvalidTracks)
  const actual = dimensions(processed)
  if (
    actual.width !== expected.width ||
    actual.height !== expected.height ||
    actual.rotation !== (encode ? 0 : rotation)
  )
    throw new MediaError(K.videoCropOutputDimensions)
  const outputDuration = Number(outputInfo.format.duration)
  if (!Number.isFinite(outputDuration) || Math.abs(outputDuration - duration) > tolerance)
    throw new MediaError(K.videoCropOutputDuration)
  if (
    !preservesTags(
      info.format.tags,
      outputInfo.format.tags,
      generatedContainerTags,
      omittedTimecode
    ) ||
    !preservesTags(video.tags, processed.tags, generatedStreamTags, omittedTimecode) ||
    !preservesDispositions(video, processed, true)
  )
    throw new MediaError(K.videoProcessingTracks)
  if (colors.some((key) => video[key] && video[key] !== processed[key]))
    throw new MediaError(K.videoProcessingColor)
  if (
    keptAudio.some((track, index) => {
      const result = outputInfo.streams[index + 1]
      return (
        result?.codec_type !== 'audio' ||
        result.codec_name !== 'aac' ||
        result.channels !== track.channels ||
        result.sample_rate !== track.sample_rate ||
        !preservesTags(track.tags, result.tags, generatedStreamTags) ||
        !preservesDispositions(track, result, keptAudio.length === 1)
      )
    })
  )
    throw new MediaError(K.videoCropInvalidTracks)
  return processed
}

export const nativeVideo: NativeAdapter<ResolvedVideoOptimization> = {
  verify: verifyFFmpeg,
  run(input, policy, accept) {
    const options = policy || undefined
    const optional = input.operation.kind === 'optimize' && !options?.removeAudio
    return nativeRun(
      input,
      NATIVE_VIDEO_BYTES,
      optional,
      accept,
      async (source, output, signal) => {
        const { format, iso, inventory } = await sourceContainer(source)
        const { info, videos, video, audio } = await probeSource(source, format, signal)
        const duration = Number(info.format.duration)
        if (!duration || duration > MAX_DURATION || !Number.isFinite(duration))
          throw new MediaError(K.videoCropDurationLimit)
        const { width, height, rotation } = dimensions(video)
        const max = input.maxOutputBytes
        if (input.operation.kind === 'poster') {
          return extractPoster(
            source,
            format,
            output,
            video,
            duration,
            input.operation.timestamp,
            max,
            signal
          )
        }
        const crop = input.operation.kind === 'crop' ? input.operation.rect : undefined
        if (crop) assertCrop(crop, width, height)
        const removeAudio = Boolean(options?.removeAudio)
        const average = rate(video.avg_frame_rate)
        const peak = rate(video.r_frame_rate) || average
        if (peak > 240 || (average || peak || 240) * duration > 14_400)
          throw new MediaError(K.videoProcessingAnalysisLimit)
        const plan = planVideoProcessing({
          policy: options,
          dimensions: crop ?? { width, height },
          videoCompatible: video.codec_name === 'h264' && video.pix_fmt === 'yuv420p',
          audioCompatible: audio.every(({ codec_name }) => codec_name === 'aac'),
          hasAudio: Boolean(audio.length),
          fastStart: format === 'mov' && iso?.fastStart === true && input.mimeType === 'video/mp4',
          crop: Boolean(crop),
          averageFps: average,
          peakFps: peak,
          sourceBitrate: Number(video.bit_rate) || 0,
        })
        if (plan.mode === 'original') return null
        const encode = plan.mode === 'transcode'
        const available = info.streams.filter(
          (stream) => stream !== video && stream.codec_type !== 'audio'
        )
        if (!inventory) throw new MediaError(K.videoTrackInventoryUnavailable)
        const mediaTracks = inventory.filter(({ kind }) => kind === 'vide' || kind === 'soun')
        // ISO-BMFF exposes real track IDs in ffprobe. Matroska omits IDs in ffprobe,
        // so match its ordered AV inventory and reject any unrecognized kinds.
        if (
          mediaTracks.length !== videos.length + audio.length ||
          (format === 'mov'
            ? [...videos, ...audio].some(
                (stream) =>
                  !mediaTracks.some(
                    (track) =>
                      track.id === Number(stream.id) &&
                      track.kind === (stream.codec_type === 'video' ? 'vide' : 'soun')
                  )
              )
            : inventory.some(({ kind }) => kind === 'other') ||
              mediaTracks.some(
                ({ kind }, index) =>
                  kind !== (info.streams[index]?.codec_type === 'video' ? 'vide' : 'soun')
              ))
        )
          throw new MediaError(K.videoProcessingTracks)
        const { omittedTimecode } = validateOmittedTracks(
          videoOperation(crop, removeAudio),
          available,
          (stream) => {
            const track = inventory.find(({ id }) => id === Number(stream.id))
            return Boolean(
              track &&
                stream.codec_type === 'data' &&
                stream.codec_tag_string === 'tmcd' &&
                isLinkedTimecodeTrack(
                  track,
                  inventory.filter(({ id }) => id === Number(video.id))
                )
            )
          }
        )
        if (info.chapters?.length || inventory.length !== info.streams.length)
          throw new MediaError(K.videoProcessingTracks)
        const sar = video.sample_aspect_ratio
        if (encode && (!safeColor(video) || (sar && !['1:1', 'N/A'].includes(sar))))
          throw new MediaError(K.videoProcessingColor)
        const expected = encode ? plan.dimensions : { width, height }
        if (
          expected.width < 2 ||
          expected.height < 2 ||
          expected.width * expected.height > MAX_PIXELS
        )
          throw new MediaError(K.videoCropOutputPixelLimit)
        const keptAudio = removeAudio ? [] : audio
        await execute(
          'ffmpeg',
          [
            ...(input.onProgress ? ['-progress', 'pipe:1', '-stats_period', '0.5'] : []),
            ...ffmpegBaseArgs(format),
            '-map',
            `0:${video.index}`,
            '-disposition:v:0',
            dispositionFlags(video),
            ...audioOutputArgs(keptAudio),
            '-map_metadata',
            '0',
            '-write_tmcd',
            '0',
            ...(encode
              ? [
                  '-vf',
                  videoFilterArgs(crop, expected, plan.cap).join(','),
                  '-fps_mode',
                  'vfr',
                  '-frames:v',
                  '14401',
                  '-c:v',
                  'libx264',
                  '-pix_fmt',
                  'yuv420p',
                  '-preset',
                  'fast',
                  '-b:v',
                  String(plan.bitrate),
                  ...colorOutputArgs(video),
                ]
              : ['-c:v', 'copy']),
            '-threads',
            '2',
            '-movflags',
            '+faststart+use_metadata_tags+write_colr',
            '-fs',
            String(max),
            '-f',
            'mp4',
            output,
          ],
          signal,
          source,
          input.onProgress &&
            ((time) => input.onProgress!(Math.min(0.99, time / (duration * 1_000_000))))
        )
        const outputInfo = await probe(output, 'mov', signal)
        const tolerance = 2 / (plan.cap || average || 24) + 0.05
        const processed = verifyOutput({
          info,
          video,
          keptAudio,
          outputInfo,
          expected,
          rotation,
          encode,
          duration,
          tolerance,
          omittedTimecode,
        })
        if (optional && plan.rejectGrowth && (await stat(output)).size >= input.size) return null
        const timestamp = input.operation.posterTimestamp
        const posterPath = `${output}.jpg`
        let poster: NonNullable<NativeResult>['poster']
        if (timestamp !== undefined) {
          try {
            poster = {
              ...(await extractPoster(
                output,
                'mov',
                posterPath,
                processed,
                Number(outputInfo.format.duration),
                timestamp,
                384 * 1024,
                signal
              )),
              timestamp,
              body: () => readNativeFile(posterPath),
            }
          } catch (error) {
            signal.throwIfAborted()
            if (input.operation.posterRequired) throw error
          }
        }
        return {
          mimeType: 'video/mp4',
          width: expected.width,
          height: expected.height,
          omittedTimecode,
          poster,
        }
      }
    )
  },
}

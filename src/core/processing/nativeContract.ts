import type {
  ResolvedImageOptimization,
  ResolvedVideoOptimization,
} from '@/core/config/assetOptimization'

export type Crop = { left: number; top: number; width: number; height: number }
export type NativeOperation =
  | { kind: 'optimize'; posterTimestamp?: number; posterRequired?: boolean }
  | { kind: 'crop'; rect: Crop; posterTimestamp?: number; posterRequired?: boolean }
  | { kind: 'poster'; timestamp: number }
export type NativeInput = {
  source: ReadableStream<Uint8Array>
  size: number
  mimeType: string
  operation: NativeOperation
  maxOutputBytes: number
  sourceHash?: string
  /** Provider-delivered rendition: its bytes may differ from the stored original, so only the size cap applies. */
  deliveredSource?: boolean
  onProgress?: (progress: number) => void
  signal: AbortSignal
}
export type NativeResult = null | {
  mimeType: string
  size: number
  width: number
  height: number
  omittedTimecode?: boolean
  originalHash?: string
  poster?: {
    timestamp: number
    width: number
    height: number
    size: number
    body: () => ReadableStream<Uint8Array>
  }
  body: () => ReadableStream<Uint8Array>
}
export type NativeAdapter<P> = {
  verify: () => Promise<void>
  run: <T>(
    input: NativeInput,
    policy: P,
    accept: (result: NativeResult) => Promise<T>
  ) => Promise<T>
}
export type NativeProcessing = {
  image: NativeAdapter<ResolvedImageOptimization>
  video: NativeAdapter<ResolvedVideoOptimization>
}

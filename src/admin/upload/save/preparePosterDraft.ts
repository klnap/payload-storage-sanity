import { sha1 } from '@noble/hashes/legacy'
import { bytesToHex } from '@noble/hashes/utils'
import { MAX_POSTER_DRAFT_BYTES, type PosterDraft } from '@/core/contracts'

const videoHashes = new WeakMap<File, Promise<string>>()
const HASH_CHUNK_BYTES = 1024 * 1024

async function preparePosterForSave(blob: Blob): Promise<Blob> {
  // Payload also serializes form state to a server action before submission.
  const targetBytes = 384 * 1024
  if (blob.size <= targetBytes) return blob
  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  try {
    if (!context) throw new Error('Could not prepare the poster.')
    for (const maxEdge of [1280, 960, 640]) {
      const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height))
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const jpeg = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.86)
      )
      if (jpeg && jpeg.size <= targetBytes) return jpeg
    }
    throw new Error('The selected poster is too large.')
  } finally {
    bitmap.close()
  }
}

async function digestVideoFile(file: File, signal?: AbortSignal) {
  // Match Sanity's asset checksum without reading the whole video into memory.
  const hash = sha1.create()
  for (let offset = 0; offset < file.size; offset += HASH_CHUNK_BYTES) {
    signal?.throwIfAborted()
    const chunk = await file.slice(offset, offset + HASH_CHUNK_BYTES).arrayBuffer()
    hash.update(new Uint8Array(chunk))
  }
  signal?.throwIfAborted()
  return bytesToHex(hash.digest())
}

export function hashVideoFile(file: File, signal?: AbortSignal): Promise<string> {
  const cached = videoHashes.get(file)
  if (cached) return cached
  if (signal) {
    // Do not share a pending digest owned by an abortable operation.
    return digestVideoFile(file, signal).then((digest) => {
      videoHashes.set(file, Promise.resolve(digest))
      return digest
    })
  }
  const digest = digestVideoFile(file).catch((error: unknown) => {
    if (videoHashes.get(file) === digest) videoHashes.delete(file)
    throw error
  })
  videoHashes.set(file, digest)
  return digest
}

export async function createPosterDraft(
  blob: Blob,
  timestamp: number,
  source: File | string,
  signal?: AbortSignal
) {
  if (blob.size > MAX_POSTER_DRAFT_BYTES) throw new Error('The selected poster is too large.')
  signal?.throwIfAborted()
  const poster = await preparePosterForSave(blob)
  signal?.throwIfAborted()
  const jpeg = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string')
        return reject(new Error('Could not prepare the poster.'))
      resolve(reader.result.slice(reader.result.indexOf(',') + 1))
    }
    reader.onerror = () => reject(new Error('Could not prepare the poster.'))
    reader.readAsDataURL(poster)
  })
  signal?.throwIfAborted()
  const draft: PosterDraft =
    typeof source === 'string'
      ? { jpeg, timestamp, sourceAssetId: source }
      : { jpeg, timestamp, fileSize: source.size, sourceHash: await hashVideoFile(source, signal) }
  return { draft, poster }
}

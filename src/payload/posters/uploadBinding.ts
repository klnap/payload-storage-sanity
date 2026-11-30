import type { PayloadRequest } from 'payload'

type VideoUploadBinding = { fileSize: number; sourceHash: string }

const bindings = new WeakMap<PayloadRequest, { collection: string; video: VideoUploadBinding }>()

export function bindPosterToVideoUpload(
  req: PayloadRequest,
  collection: string,
  video: VideoUploadBinding
): void {
  bindings.set(req, { collection, video })
}

export function takePosterVideoUploadBinding(
  req: PayloadRequest,
  collection: string
): VideoUploadBinding | undefined {
  const binding = bindings.get(req)
  if (binding?.collection !== collection) return
  bindings.delete(req)
  return binding.video
}

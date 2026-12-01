import { cloudflareTransport } from '@klnap/payload-storage-sanity/cloudflare-transport'

export function requiredEnv(name: string): string {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Set ${name} in examples/payload-sandbox/.env.local`)
  return value
}

export function readCloudflareTransport() {
  if (!process.env.SANITY_UPLOAD_WORKER_URL?.trim() && !process.env.SANITY_UPLOAD_SECRET?.trim()) {
    return undefined
  }

  const workerUrl = requiredEnv('SANITY_UPLOAD_WORKER_URL')
  const secret = requiredEnv('SANITY_UPLOAD_SECRET')
  if (new TextEncoder().encode(secret).length < 32) {
    throw new Error('SANITY_UPLOAD_SECRET must be at least 32 bytes.')
  }

  const invalidWorkerUrl =
    'Set SANITY_UPLOAD_WORKER_URL to the local Worker origin, for example http://127.0.0.1:8787.'
  let transport: ReturnType<typeof cloudflareTransport>
  try {
    transport = cloudflareTransport({ workerUrl, secret })
  } catch {
    throw new Error(invalidWorkerUrl)
  }
  const endpoint = new URL(transport.endpoint)
  if (
    endpoint.protocol !== 'http:' ||
    endpoint.hostname !== '127.0.0.1' ||
    !endpoint.port ||
    endpoint.port === '0' ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash
  ) {
    throw new Error(invalidWorkerUrl)
  }
  return transport
}

export function requireSanityUploadSettings() {
  const projectId = requiredEnv('SANITY_PROJECT_ID')
  const dataset = requiredEnv('SANITY_DATASET')
  if (projectId === 'abc123' || !/^[a-z0-9]+$/i.test(projectId)) {
    throw new Error(
      'Set SANITY_PROJECT_ID to the project containing your disposable Sanity dataset.'
    )
  }
  if (!/^[a-z0-9_-]+$/i.test(dataset)) {
    throw new Error('SANITY_DATASET must contain only letters, numbers, underscores, or hyphens.')
  }
  const token = requiredEnv('SANITY_API_TOKEN')
  if (token === 'your_sanity_write_token') {
    throw new Error('Set SANITY_API_TOKEN to a write token for your disposable Sanity dataset.')
  }
  return { projectId, dataset, token }
}

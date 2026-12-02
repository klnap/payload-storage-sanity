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

  const transport = cloudflareTransport({ workerUrl, secret, maxSizeBytes: 100_000_000 })
  const endpoint = new URL(transport.endpoint)
  if (
    endpoint.protocol === 'http:' &&
    (endpoint.hostname !== '127.0.0.1' || !endpoint.port || endpoint.port === '0')
  ) {
    throw new Error('Use an explicit local Worker origin, for example http://127.0.0.1:8787.')
  }
  return transport
}

export function readSandboxServerURL(transport: ReturnType<typeof readCloudflareTransport>) {
  const serverURL = process.env.PAYLOAD_SERVER_URL ?? 'http://127.0.0.1:4700'
  if (!transport) return serverURL

  const url = URL.parse(serverURL)
  const remoteWorker = new URL(transport.endpoint).protocol === 'https:'
  if (remoteWorker) {
    if (!url || url.origin !== serverURL || url.protocol !== 'https:') {
      throw new Error(
        'Set PAYLOAD_SERVER_URL to the HTTPS origin reachable by the deployed Worker.'
      )
    }
    const dataset = requiredEnv('SANITY_DATASET')
    if (/^(production|prod)$/i.test(dataset)) {
      throw new Error('Use a disposable Sanity dataset for the sandbox with a deployed Worker.')
    }
  } else if (
    !url ||
    url.origin !== serverURL ||
    url.protocol !== 'http:' ||
    url.hostname !== '127.0.0.1' ||
    !url.port ||
    url.port === '0'
  ) {
    throw new Error(
      'Set PAYLOAD_SERVER_URL to the local Payload origin, for example http://127.0.0.1:4700.'
    )
  }
  return serverURL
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

import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { unstable_getVarsForDev, unstable_startWorker } from 'wrangler'
import {
  SANITY_UPLOAD_POSTER_PROTOCOL_VERSION,
  SANITY_UPLOAD_PROTOCOL_VERSION,
  signSanityUploadTicket,
  verifySanityUploadReceipt,
} from '../dist/upload-protocol.js'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const entrypoint = join(packageRoot, 'tests/fixtures/cloudflare-upload-worker.ts')
const secret = 'synthetic-cloudflare-runtime-secret-32-bytes'
const payload = new TextEncoder().encode('hello')
let worker
let workerUrl
let configDirectory

before(async () => {
  configDirectory = await mkdtemp(join(tmpdir(), 'pss-cloudflare-runtime-'))
  const config = join(configDirectory, 'wrangler.jsonc')
  await writeFile(
    config,
    JSON.stringify({
      name: 'payload-sanity-runtime-test',
      main: entrypoint,
      compatibility_date: '2026-01-01',
      vars: {
        ALLOW_LOCAL_HTTP: 'true',
        SANITY_API_TOKEN: 'synthetic-sanity-token',
        SANITY_UPLOAD_SECRET: secret,
      },
    })
  )
  worker = await unstable_startWorker({
    config,
    projectRoot: packageRoot,
    entrypoint,
    name: 'payload-sanity-runtime-test',
    dev: { persist: false, server: { port: 0 }, inspector: false, logLevel: 'error' },
  })
  await worker.ready
  workerUrl = await worker.url
})

after(async () => {
  await worker?.dispose()
  if (configDirectory) await rm(configDirectory, { recursive: true, force: true })
})

for (const version of [SANITY_UPLOAD_PROTOCOL_VERSION, SANITY_UPLOAD_POSTER_PROTOCOL_VERSION]) {
  test(`runs the signed v${version} streaming upload flow in Wrangler workerd`, async () => {
    const endpoint = new URL('/sanity-storage/upload', workerUrl).href
    const claims = {
      audience: endpoint,
      claimEndpoint: 'https://payload.example.test/api/sanity-storage/upload/claim',
      collection: 'media',
      dataset: 'production',
      expiresAt: Date.now() + 60_000,
      filename: 'hello.txt',
      issuedAt: Date.now() - 1_000,
      maxSize: 100,
      mimeType: 'text/plain',
      nonce: `wrangler-runtime-test-nonce-${version}`,
      operation: 'create',
      projectId: 'project',
      size: payload.byteLength,
      subject: 'users:runtime-test',
      version,
      ...(version === SANITY_UPLOAD_POSTER_PROTOCOL_VERSION ? { role: 'asset' } : {}),
    }
    const ticket = await signSanityUploadTicket(claims, secret)
    const preflight = await worker.fetch(endpoint, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://payload.example.test',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization,content-type',
      },
    })
    assert.equal(preflight.status, 204)
    assert.equal(preflight.headers.get('access-control-allow-origin'), '*')

    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(payload.subarray(0, 2))
        controller.enqueue(payload.subarray(2))
        controller.close()
      },
    })
    const response = await worker.fetch(endpoint, {
      method: 'POST',
      headers: { authorization: `Bearer ${ticket.token}` },
      body,
      duplex: 'half',
    })
    assert.equal(response.status, 200)
    const result = await response.json()
    const receipt = await verifySanityUploadReceipt(result.receipt, secret, { audience: endpoint })
    assert.equal(receipt.assetId, 'file-abc123-txt')
    assert.equal(receipt.size, payload.byteLength)
    assert.equal(receipt.nonce, claims.nonce)
    assert.equal(receipt.version, version)

    const calls = await (await worker.fetch(new URL('/__calls', workerUrl))).json()
    assert.deepEqual(calls.slice(-2), [
      { kind: 'claim' },
      { kind: 'sanity', streamed: true, size: payload.byteLength },
    ])
  })
}

test('Wrangler isolates .dev.vars and loads declared injected secrets on its dotenv path', async (t) => {
  const local = await mkdtemp(join(tmpdir(), 'pss-cloudflare-local-env-'))
  const config = join(local, 'wrangler.jsonc')
  const original = {
    SANITY_API_TOKEN: process.env.SANITY_API_TOKEN,
    SANITY_UPLOAD_SECRET: process.env.SANITY_UPLOAD_SECRET,
    CLOUDFLARE_INCLUDE_PROCESS_ENV: process.env.CLOUDFLARE_INCLUDE_PROCESS_ENV,
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: process.env.CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV,
  }
  t.after(async () => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    await rm(local, { recursive: true, force: true })
  })
  const secrets = { required: ['SANITY_API_TOKEN', 'SANITY_UPLOAD_SECRET'] }
  const loadBindings = (files, environment) =>
    unstable_getVarsForDev(config, files, {}, environment, true, secrets)
  process.env.CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV = 'true'
  process.env.CLOUDFLARE_INCLUDE_PROCESS_ENV = 'false'
  process.env.SANITY_API_TOKEN = 'synthetic-shell-token'
  process.env.SANITY_UPLOAD_SECRET = 'synthetic-shell-secret'
  await writeFile(join(local, '.dev.vars'), 'SANITY_API_TOKEN=synthetic-local-token\n')
  await writeFile(join(local, '.dev.vars.staging'), 'SANITY_UPLOAD_SECRET=synthetic-stage-secret\n')
  await writeFile(join(local, '.env.local'), 'SANITY_API_TOKEN=synthetic-dotenv-token\n')
  const localBindings = loadBindings()
  assert.equal(localBindings.SANITY_API_TOKEN.value, 'synthetic-local-token')
  assert.equal(localBindings.SANITY_UPLOAD_SECRET, undefined)
  const staging = loadBindings(undefined, 'staging')
  assert.equal(staging.SANITY_API_TOKEN, undefined)
  assert.equal(staging.SANITY_UPLOAD_SECRET.value, 'synthetic-stage-secret')
  const injected = loadBindings(['.env.local'])
  assert.equal(injected.SANITY_API_TOKEN.value, 'synthetic-shell-token')
  assert.equal(injected.SANITY_UPLOAD_SECRET.value, 'synthetic-shell-secret')
  delete process.env.SANITY_API_TOKEN
  assert.equal(loadBindings(['.env.local']).SANITY_API_TOKEN.value, 'synthetic-dotenv-token')
  await rm(join(local, '.dev.vars'))
  assert.equal(loadBindings().SANITY_UPLOAD_SECRET.value, 'synthetic-shell-secret')
})

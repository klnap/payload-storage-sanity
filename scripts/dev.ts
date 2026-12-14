import { type ChildProcess, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmod, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { parseEnv } from 'node:util'
import { resolveNativeExecutables } from '../src/native/executables'
import { assertDisposableDataset, effectiveEnvironment } from './devEnvironment'

const root = resolve(import.meta.dir, '..')
const app = resolve(root, 'examples/payload-sandbox')
const cloudflareTest = process.argv[2] === '--cloudflare-test'
const compose = [
  'docker',
  'compose',
  '-f',
  'examples/payload-sandbox/docker-compose.yml',
  ...(cloudflareTest ? ['--project-name', 'payload-storage-sanity-cloudflare'] : []),
]
const appPort = Number(process.env.PAYLOAD_SANITY_PORT ?? 4700)
const pgPort = Number(cloudflareTest ? 55441 : (process.env.PAYLOAD_SANITY_POSTGRES_PORT ?? 55440))
if (!Number.isInteger(appPort) || !Number.isInteger(pgPort) || appPort === pgPort) {
  throw new Error(
    'PAYLOAD_SANITY_PORT and PAYLOAD_SANITY_POSTGRES_PORT must be different integer ports.'
  )
}

const localOrigin = `http://127.0.0.1:${appPort}`
const databaseURL = `postgres://payload_storage_sanity:payload_storage_sanity@127.0.0.1:${pgPort}/payload_storage_sanity`
const sandboxEnv = cloudflareTest ? await readCloudflareTestEnv() : await readLocalEnv()
// Server processing needs FFmpeg and ffprobe: say so before anything starts, not after.
if (!cloudflareTest && sandboxEnv.PAYLOAD_SANITY_PROCESSING === 'server') {
  await resolveNativeExecutables(sandboxEnv).catch((cause: Error) => {
    throw new Error(
      `${cause.message} PAYLOAD_SANITY_PROCESSING=server needs FFmpeg and ffprobe: install them, or set PAYLOAD_SANITY_FFMPEG_DIR in examples/payload-sandbox/.env.local.`,
      { cause }
    )
  })
}

async function readCloudflareTestEnv() {
  const env = await readFile(resolve(app, '.env.cloudflare.local'), 'utf8').catch(() => {
    throw new Error(
      'Create examples/payload-sandbox/.env.cloudflare.local from .env.cloudflare.example.'
    )
  })
  const settings = effectiveEnvironment(parseEnv(env))
  for (const name of [
    'PAYLOAD_SECRET',
    'PAYLOAD_SERVER_URL',
    'SANITY_PROJECT_ID',
    'SANITY_DATASET',
    'SANITY_API_TOKEN',
    'SANITY_UPLOAD_WORKER_URL',
    'SANITY_UPLOAD_SECRET',
  ]) {
    if (!settings[name]?.trim()) {
      throw new Error(`Set ${name} in examples/payload-sandbox/.env.cloudflare.local.`)
    }
  }
  const payloadOrigin = URL.parse(settings.PAYLOAD_SERVER_URL ?? '')
  if (
    payloadOrigin?.protocol !== 'https:' ||
    payloadOrigin.origin !== settings.PAYLOAD_SERVER_URL
  ) {
    throw new Error('Set PAYLOAD_SERVER_URL to the test HTTPS origin in .env.cloudflare.local.')
  }
  if (URL.parse(settings.SANITY_UPLOAD_WORKER_URL ?? '')?.protocol !== 'https:') {
    throw new Error(
      'Set SANITY_UPLOAD_WORKER_URL to the test Worker HTTPS origin in .env.cloudflare.local.'
    )
  }
  assertDisposableDataset(settings.SANITY_DATASET, 'SANITY_DATASET')
  return { ...settings, DATABASE_URL: databaseURL }
}

async function readLocalEnv() {
  const envPath = resolve(app, '.env.local')
  let env = await readFile(envPath, 'utf8').catch(() =>
    readFile(resolve(app, '.env.example'), 'utf8')
  )
  const set = (name: string, value: string) => {
    const line = new RegExp(`^${name}=.*$`, 'm')
    env = line.test(env)
      ? env.replace(line, () => `${name}=${value}`)
      : `${env.trimEnd()}\n${name}=${value}\n`
  }
  // Asset cleanup deletes Sanity assets that this database no longer references. Refuse before
  // anything is written, so a rejected start leaves the environment file untouched.
  assertDisposableDataset(
    process.env.SANITY_DATASET ?? parseEnv(env).SANITY_DATASET,
    'SANITY_DATASET'
  )
  if (!/^PAYLOAD_SECRET=(?!replace-this-with)/m.test(env))
    set('PAYLOAD_SECRET', randomBytes(32).toString('hex'))
  set('DATABASE_URL', databaseURL)
  set('PAYLOAD_SERVER_URL', localOrigin)
  await writeFile(envPath, env, { mode: 0o600 })
  await chmod(envPath, 0o600)
  const settings = effectiveEnvironment(parseEnv(env))
  return { ...settings, DATABASE_URL: databaseURL, PAYLOAD_SERVER_URL: localOrigin }
}

const children: ChildProcess[] = []
let stopping = false
function shutdown(code = 0) {
  if (stopping) return
  stopping = true
  process.exitCode = code
  for (const child of children) child.kill('SIGTERM')
  setTimeout(() => process.exit(code), 500).unref()
}
function start(args: string[], cwd: string) {
  const child = spawn('bun', args, {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, ...sandboxEnv, PAYLOAD_SANITY_PORT: String(appPort) },
  })
  children.push(child)
  child.once('error', (error) => {
    console.error(error)
    shutdown(1)
  })
  child.once('close', (code) => {
    if (!stopping) shutdown(code ?? 1)
  })
}

const run = (args: string[], cwd = root) =>
  new Promise<void>((ok, fail) => {
    const child = spawn(args[0], args.slice(1), {
      cwd,
      stdio: 'inherit',
      env: { ...process.env, PAYLOAD_SANITY_POSTGRES_PORT: String(pgPort) },
    })
    child.once('error', fail)
    child.once('close', (code) =>
      code === 0 ? ok() : fail(new Error(`${args.join(' ')} exited ${code}`))
    )
  })

try {
  await run([...compose, 'up', '-d', '--wait'])
  process.on('SIGINT', () => shutdown())
  process.on('SIGTERM', () => shutdown())
  start(
    [
      'run',
      'turbo',
      'watch',
      'dev:local',
      '--filter=./examples/payload-sandbox',
      ...(cloudflareTest ? [] : ['dev:consumer', '--filter=payload-storage-sanity-next-consumer']),
      '--ui=tui',
    ],
    root
  )
  console.log(
    [
      `\nPayload Admin: ${cloudflareTest ? sandboxEnv.PAYLOAD_SERVER_URL : localOrigin}/admin`,
      ...(cloudflareTest
        ? []
        : [`Next.js consumer: http://127.0.0.1:${process.env.NEXT_CONSUMER_PORT ?? '4800'}`]),
      `PostgreSQL: 127.0.0.1:${pgPort}`,
    ].join('\n')
  )
} catch (error) {
  console.error(error)
  shutdown(1)
}

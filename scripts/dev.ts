import { spawn, type ChildProcess } from 'node:child_process'
import { chmod, readFile, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'

const root = resolve(import.meta.dir, '..')
const app = resolve(root, 'examples/payload-sandbox')
const appPort = Number(process.env.PAYLOAD_SANITY_PORT ?? 4700)
const pgPort = Number(process.env.PAYLOAD_SANITY_POSTGRES_PORT ?? 55440)
if (!Number.isInteger(appPort) || !Number.isInteger(pgPort) || appPort === pgPort) {
  throw new Error(
    'PAYLOAD_SANITY_PORT and PAYLOAD_SANITY_POSTGRES_PORT must be different integer ports.'
  )
}

const envPath = resolve(app, '.env.local')
let env: string
try {
  env = await readFile(envPath, 'utf8')
} catch {
  env = await readFile(resolve(app, '.env.example'), 'utf8')
}
const set = (name: string, value: string) => {
  const line = new RegExp(`^${name}=.*$`, 'm')
  env = line.test(env)
    ? env.replace(line, () => `${name}=${value}`)
    : `${env.trimEnd()}\n${name}=${value}\n`
}
if (!/^PAYLOAD_SECRET=(?!replace-this-with)/m.test(env))
  set('PAYLOAD_SECRET', randomBytes(32).toString('hex'))
set(
  'DATABASE_URL',
  `postgres://payload_storage_sanity:payload_storage_sanity@127.0.0.1:${pgPort}/payload_storage_sanity`
)
set('PAYLOAD_SERVER_URL', `http://127.0.0.1:${appPort}`)
await writeFile(envPath, env, { mode: 0o600 })
await chmod(envPath, 0o600)
const sandboxEnv = Object.fromEntries(
  env
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith('#') && line.includes('='))
    .map((line) => {
      const separator = line.indexOf('=')
      return [line.slice(0, separator), line.slice(separator + 1)]
    })
)
for (const name of ['SANITY_PROJECT_ID', 'SANITY_DATASET', 'SANITY_API_TOKEN']) {
  const value = process.env[name]
  if (value !== undefined) sandboxEnv[name] = value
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
  await run([
    'docker',
    'compose',
    '-f',
    'examples/payload-sandbox/docker-compose.yml',
    'up',
    '-d',
    '--wait',
  ])
  const mediaSchemaMigration = await readFile(
    resolve(root, 'docs/migrations/native-asset-fields.postgres.sql'),
    'utf8'
  )
  await run([
    'docker',
    'compose',
    '-f',
    'examples/payload-sandbox/docker-compose.yml',
    'exec',
    '-T',
    'postgres',
    'psql',
    '--username=payload_storage_sanity',
    '--dbname=payload_storage_sanity',
    '--set=ON_ERROR_STOP=1',
    '--command',
    `SET pss_migration.allow_missing = 'true';\n${mediaSchemaMigration}`,
  ])
  process.on('SIGINT', () => shutdown())
  process.on('SIGTERM', () => shutdown())
  start(
    [
      'run',
      'turbo',
      'watch',
      'dev:local',
      'dev:consumer',
      '--filter=./examples/payload-sandbox',
      '--filter=payload-storage-sanity-next-consumer',
      '--ui=tui',
    ],
    root
  )
  console.log(
    `\nPayload Admin: http://127.0.0.1:${appPort}/admin\nNext.js consumer: http://127.0.0.1:${process.env.NEXT_CONSUMER_PORT ?? '4800'}\nPostgreSQL: 127.0.0.1:${pgPort}\nSanity uploads require SANITY_PROJECT_ID, SANITY_DATASET, and SANITY_API_TOKEN.`
  )
} catch (error) {
  console.error(error)
  shutdown(1)
}

import { type ChildProcess, spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { resolveNativeExecutables } from '../src/native/executables'
import {
  dualInstanceEnvironment,
  dualInstances,
  effectiveEnvironment,
  readEnvFile,
  validateDualEnvironment,
} from './devEnvironment'

// Two sandbox instances, one per processing mode. Asset cleanup deletes Sanity assets that a
// database no longer references, so every instance needs its own database AND its own
// disposable Sanity dataset. Sharing either lets one instance delete assets the other uses.
const root = resolve(import.meta.dir, '..')
const app = resolve(root, 'examples/payload-sandbox')
const consumerApp = resolve(root, 'examples/next-consumer')
const envFile = resolve(app, '.env.local')
const fileEnv = await readEnvFile(envFile)
const env = effectiveEnvironment(fileEnv ?? {})

// Everything is checked before the first database or process is created.
const datasets = validateDualEnvironment(env)
const native = await resolveNativeExecutables(env).catch((cause: Error) => {
  throw new Error(
    `${cause.message} The server instance needs FFmpeg and ffprobe: install them, or set PAYLOAD_SANITY_FFMPEG_DIR in examples/payload-sandbox/.env.local.`,
    { cause }
  )
})
const pgPort = env.PAYLOAD_SANITY_POSTGRES_PORT ?? '55440'
const instances = dualInstances

await new Promise<void>((ok, fail) => {
  const psql = spawn(
    'docker',
    [
      'compose',
      '-f',
      resolve(app, 'docker-compose.yml'),
      'exec',
      '-T',
      'postgres',
      'psql',
      '-U',
      'payload_storage_sanity',
      '-d',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] }
  )
  // Empty databases only. Never a copy of data that references another dataset's assets.
  psql.stdin.end(
    instances
      .map(
        ({ database: db }) => `select 'create database ${db}' where not exists
  (select from pg_database where datname = '${db}')\\gexec`
      )
      .join('\n')
  )
  psql.once('error', fail)
  psql.once('close', (code) => (code === 0 ? ok() : fail(new Error(`psql exited ${code}`))))
})

const children: ChildProcess[] = []
for (const instance of instances) {
  const { mode, port } = instance
  const child = spawn('bun', [...(fileEnv ? ['--env-file=.env.local'] : []), 'run', 'dev:local'], {
    cwd: app,
    stdio: 'inherit',
    env: dualInstanceEnvironment(instance, {
      base: env,
      datasets,
      postgresPort: pgPort,
      nativeDirectory: native.directory,
    }) as NodeJS.ProcessEnv,
  })
  children.push(child)
  child.once('close', () => shutdown())
  console.log(`${mode}: http://127.0.0.1:${port}/admin (dataset ${datasets[mode]})`)

  const consumerPort = mode === 'browser' ? 4800 : 4801
  const consumer = spawn('bun', ['run', 'dev:consumer'], {
    cwd: consumerApp,
    stdio: 'inherit',
    env: {
      ...process.env,
      NEXT_CONSUMER_PORT: String(consumerPort),
      NEXT_DIST_DIR: `.next-${mode}`,
      PAYLOAD_SANITY_PROCESSING: mode,
      PAYLOAD_SERVER_URL: `http://127.0.0.1:${port}`,
    },
  })
  children.push(consumer)
  consumer.once('close', () => shutdown())
  console.log(`${mode} frontend: http://127.0.0.1:${consumerPort}`)
}

function shutdown() {
  for (const child of children) child.kill('SIGTERM')
  setTimeout(() => process.exit(), 500).unref()
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

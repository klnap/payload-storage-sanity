import { type ChildProcess, spawn } from 'node:child_process'
import { resolve } from 'node:path'

// Two sandbox instances, one per processing mode. Asset cleanup deletes Sanity assets that a
// database no longer references, so every instance needs its own database AND its own
// disposable Sanity dataset. Sharing either lets one instance delete assets the other uses.
const root = resolve(import.meta.dir, '..')
const app = resolve(root, 'examples/payload-sandbox')
const ffmpegDir = process.env.PAYLOAD_SANITY_FFMPEG_DIR
if (!ffmpegDir)
  throw new Error('Set PAYLOAD_SANITY_FFMPEG_DIR for the server instance (FFmpeg 7.1+).')

const datasets = {
  browser: process.env.SANITY_DATASET_BROWSER?.trim(),
  server: process.env.SANITY_DATASET_SERVER?.trim(),
}
for (const [mode, dataset] of Object.entries(datasets)) {
  if (!dataset || /^(production|prod)$/i.test(dataset))
    throw new Error(
      `Set SANITY_DATASET_${mode.toUpperCase()} to a disposable dataset. production is not allowed.`
    )
}
if (datasets.browser === datasets.server)
  throw new Error('SANITY_DATASET_BROWSER and SANITY_DATASET_SERVER must be different datasets.')

const pgPort = process.env.PAYLOAD_SANITY_POSTGRES_PORT ?? '55440'
const database = (name: string) =>
  `postgres://payload_storage_sanity:payload_storage_sanity@127.0.0.1:${pgPort}/${name}`

const instances = [
  { mode: 'browser', port: 4700, db: 'payload_storage_sanity_dev_browser' },
  { mode: 'server', port: 4701, db: 'payload_storage_sanity_dev_server' },
] as const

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
        ({ db }) => `select 'create database ${db}' where not exists
  (select from pg_database where datname = '${db}')\\gexec`
      )
      .join('\n')
  )
  psql.once('error', fail)
  psql.once('close', (code) => (code === 0 ? ok() : fail(new Error(`psql exited ${code}`))))
})

const children: ChildProcess[] = []
for (const { mode, port, db } of instances) {
  const child = spawn('bun', ['--env-file=.env.local', 'run', 'dev:local'], {
    cwd: app,
    stdio: 'inherit',
    env: {
      ...process.env,
      PAYLOAD_SANITY_PORT: String(port),
      PAYLOAD_SERVER_URL: `http://127.0.0.1:${port}`,
      PAYLOAD_SANITY_PROCESSING: mode,
      NEXT_DIST_DIR: `.next-${mode}`,
      DATABASE_URL: database(db),
      SANITY_DATASET: datasets[mode],
      ...(mode === 'server' && { PAYLOAD_SANITY_FFMPEG_DIR: ffmpegDir }),
    },
  })
  children.push(child)
  child.once('close', () => shutdown())
  console.log(`${mode}: http://127.0.0.1:${port}/admin (dataset ${datasets[mode]})`)
}

function shutdown() {
  for (const child of children) child.kill('SIGTERM')
  setTimeout(() => process.exit(), 500).unref()
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

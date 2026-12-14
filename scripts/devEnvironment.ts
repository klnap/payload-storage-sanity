import { readFile } from 'node:fs/promises'
import { parseEnv } from 'node:util'

/**
 * Environment rules shared by the development commands. Precedence, highest first: the process
 * environment, then the sandbox's ignored `.env.local`, then (single instance only) the committed
 * `.env.example` defaults. A command sets only the values it owns (ports, database URLs,
 * processing mode); everything else the maintainer configured is left as it is.
 */
export type Env = Record<string, string | undefined>

export async function readEnvFile(path: string): Promise<Env | undefined> {
  const text = await readFile(path, 'utf8').catch(() => undefined)
  return text === undefined ? undefined : parseEnv(text)
}

/** File values with every defined process value on top. An explicit value is never overwritten. */
export function effectiveEnvironment(file: Env, processEnv: Env = process.env): Env {
  const defined = Object.entries(processEnv).filter(([, value]) => value !== undefined)
  return { ...file, ...Object.fromEntries(defined) }
}

export function assertDisposableDataset(dataset: string | undefined, variable: string): string {
  const value = dataset?.trim()
  if (!value) throw new Error(`Set ${variable} to a disposable Sanity dataset.`)
  if (/^(production|prod)$/i.test(value)) {
    throw new Error(
      `${variable} must be a disposable dataset. "${value}" is not allowed: the sandbox runs asset cleanup, which deletes Sanity assets.`
    )
  }
  return value
}

export const dualInstances = [
  { mode: 'browser', port: 4700, database: 'payload_storage_sanity_dev_browser' },
  { mode: 'server', port: 4701, database: 'payload_storage_sanity_dev_server' },
] as const

type Mode = (typeof dualInstances)[number]['mode']

/**
 * Checks everything `dev:dual` needs before it creates a database or starts a process. The two
 * instances must have different, disposable datasets; the project and token must be configured.
 */
export function validateDualEnvironment(env: Env): Record<Mode, string> {
  const missing = [
    'SANITY_PROJECT_ID',
    'SANITY_API_TOKEN',
    'SANITY_DATASET_BROWSER',
    'SANITY_DATASET_SERVER',
  ].filter((name) => !env[name]?.trim())
  if (missing.length) {
    throw new Error(
      `dev:dual needs ${missing.join(', ')}. Set ${missing.length > 1 ? 'them' : 'it'} in examples/payload-sandbox/.env.local or the environment; each instance needs its own disposable Sanity dataset.`
    )
  }
  const datasets = {
    browser: assertDisposableDataset(env.SANITY_DATASET_BROWSER, 'SANITY_DATASET_BROWSER'),
    server: assertDisposableDataset(env.SANITY_DATASET_SERVER, 'SANITY_DATASET_SERVER'),
  }
  if (datasets.browser === datasets.server) {
    throw new Error('SANITY_DATASET_BROWSER and SANITY_DATASET_SERVER must be different datasets.')
  }
  return datasets
}

/**
 * The environment of one `dev:dual` instance. Only the server instance receives the resolved
 * FFmpeg directory; the browser instance gets none, so it never looks for native executables.
 */
export function dualInstanceEnvironment(
  instance: (typeof dualInstances)[number],
  input: {
    base: Env
    datasets: Record<Mode, string>
    postgresPort: string
    nativeDirectory: string
  }
): Env {
  return {
    ...input.base,
    PAYLOAD_SANITY_PORT: String(instance.port),
    PAYLOAD_SERVER_URL: `http://127.0.0.1:${instance.port}`,
    PAYLOAD_SANITY_PROCESSING: instance.mode,
    NEXT_DIST_DIR: `.next-${instance.mode}`,
    DATABASE_URL: `postgres://payload_storage_sanity:payload_storage_sanity@127.0.0.1:${input.postgresPort}/${instance.database}`,
    SANITY_DATASET: input.datasets[instance.mode],
    PAYLOAD_SANITY_FFMPEG_DIR: instance.mode === 'server' ? input.nativeDirectory : '',
    ...(instance.mode === 'server' &&
      input.base.PAYLOAD_SANITY_SERVER_INTERNAL_UPLOAD === '1' && {
        SANITY_UPLOAD_WORKER_URL: '',
        SANITY_UPLOAD_SECRET: '',
      }),
  }
}

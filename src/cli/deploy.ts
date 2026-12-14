import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseEnv } from 'node:util'
import { ScaffoldError } from './errors.js'
import { quoteShellArgument } from './instructions.js'
import { assertEffectiveWorkerName, effectiveEnvironmentName } from './naming.js'
import { stripJsonc } from './wranglerConfig.js'

const DEPLOY_TIMEOUT_MS = 15_000
const ACCOUNT_ID = /^[a-f0-9]{32}$/i
const SECRET_NAMES = ['SANITY_API_TOKEN', 'SANITY_UPLOAD_SECRET']
const CLOUDFLARE_API = 'https://api.cloudflare.com/client/v4'

type WranglerEnvironment = { name?: string; account_id?: string; vars?: Record<string, unknown> }
type Config = WranglerEnvironment & {
  env?: Record<string, WranglerEnvironment>
  legacy_env?: boolean
  compliance_region?: string
}

type DeployOptions = { environment?: string; secretsFile?: string; secretsFromEnv?: boolean }
type SecretValues = Partial<Record<(typeof SECRET_NAMES)[number], string>>

function wranglerEnvironment() {
  const env = { ...process.env }
  for (const name of SECRET_NAMES) delete env[name]
  return {
    ...env,
    // Keep Wrangler and the collision check on the same public Cloudflare API.
    CLOUDFLARE_API_BASE_URL: CLOUDFLARE_API,
    CLOUDFLARE_COMPLIANCE_REGION: 'public',
    WRANGLER_LOG: 'log',
    WRANGLER_LOG_SANITIZE: 'true',
  }
}

function resolveWrangler(): string {
  const require = createRequire(resolve('package.json'))
  try {
    const manifest = require.resolve('wrangler/package.json')
    const { bin } = require(manifest) as { bin: { wrangler: string } }
    return require.resolve(resolve(dirname(manifest), bin.wrangler))
  } catch {
    throw new ScaffoldError(
      'MISSING_WRANGLER',
      'Install the Worker dependencies in the generated directory before deploying.'
    )
  }
}

function wranglerJSON<T>(wrangler: string, args: string[], help: string): T {
  const result = spawnSync(process.execPath, [wrangler, ...args], {
    encoding: 'utf8',
    env: wranglerEnvironment(),
    timeout: DEPLOY_TIMEOUT_MS,
  })
  if (result.status === 0) {
    try {
      return JSON.parse(result.stdout) as T
    } catch {
      // Wrangler output may include credentials, so do not forward it on failure.
    }
  }
  throw new ScaffoldError('WRANGLER_AUTH', help, 1)
}

async function validateSecrets(file: string): Promise<void> {
  let values: ReturnType<typeof parseEnv>
  try {
    values = parseEnv(await readFile(file, 'utf8'))
  } catch {
    throw new ScaffoldError(
      'MISSING_WORKER_SECRETS',
      `Could not read the secrets file ${file}. Create it using .dev.vars.example.`
    )
  }
  if (Object.keys(values).some((key) => !SECRET_NAMES.includes(key))) {
    throw new ScaffoldError(
      'INVALID_WORKER_SECRETS',
      'The Worker secrets file must contain only SANITY_API_TOKEN and SANITY_UPLOAD_SECRET.'
    )
  }
  assertRequiredSecrets(values)
  if (Object.values(values).some((value) => value?.includes('$'))) {
    throw new ScaffoldError(
      'INVALID_WORKER_SECRETS',
      'Use literal values with no dollar signs in the Worker dotenv file, or inject values with --secrets-from-env.'
    )
  }
}

function assertRequiredSecrets(values: SecretValues): void {
  if (
    !values.SANITY_API_TOKEN?.trim() ||
    !values.SANITY_UPLOAD_SECRET ||
    new TextEncoder().encode(values.SANITY_UPLOAD_SECRET.trim()).length < 32
  ) {
    throw new ScaffoldError(
      'INVALID_WORKER_SECRETS',
      'Set SANITY_API_TOKEN and a SANITY_UPLOAD_SECRET of at least 32 bytes.'
    )
  }
}

function getAccountId(wrangler: string, config: Config, env: WranglerEnvironment): string {
  const configured = env.account_id ?? config.account_id
  const requested = process.env.CLOUDFLARE_ACCOUNT_ID
  if (configured && requested && configured !== requested) {
    throw new ScaffoldError(
      'CLOUDFLARE_ACCOUNT_CONFLICT',
      'CLOUDFLARE_ACCOUNT_ID and Wrangler account_id differ. Select the same account in both places.'
    )
  }
  const explicit = configured || requested
  if (explicit && ACCOUNT_ID.test(explicit)) return explicit
  if (!explicit) {
    const identity = wranglerJSON<{ accounts?: Array<{ id?: string }> }>(
      wrangler,
      ['whoami', '--json'],
      'Could not determine the Wrangler account. Run wrangler login with your local package runner, then retry.'
    )
    const account = identity?.accounts?.length === 1 ? identity.accounts[0]?.id : undefined
    if (account && ACCOUNT_ID.test(account)) return account
  }
  throw new ScaffoldError(
    'CLOUDFLARE_ACCOUNT_REQUIRED',
    'Set CLOUDFLARE_ACCOUNT_ID to the intended 32-character account ID shown by wrangler whoami.'
  )
}

async function reserveWorkerName(accountId: string, name: string, token: string): Promise<void> {
  const url = `${CLOUDFLARE_API}/accounts/${accountId}/workers/workers`
  try {
    // Cloudflare's create-only API fails on an existing name. Wrangler deploy is an upsert.
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
      redirect: 'error',
      signal: AbortSignal.timeout(DEPLOY_TIMEOUT_MS),
    })
    const body = (await response.json()) as {
      success?: boolean
      result?: { id?: string; name?: string }
      errors?: Array<{ message?: string }>
    }
    if (
      response.status === 409 ||
      (Array.isArray(body?.errors) &&
        body.errors.some(
          (error) =>
            typeof error?.message === 'string' &&
            /already (?:exists|in use|taken)/i.test(error.message)
        ))
    ) {
      throw new ScaffoldError(
        'WORKER_NAME_CONFLICT',
        `Worker "${name}" already exists in account ${accountId}. Choose a different name, or use Wrangler directly after confirming you own the existing Worker.`
      )
    }
    if (!response.ok || body?.success !== true || !body.result?.id || body.result.name !== name) {
      throw new Error('Worker creation not confirmed')
    }
  } catch (error) {
    if (error instanceof ScaffoldError) throw error
    throw new ScaffoldError(
      'CLOUDFLARE_CREATE_FAILED',
      `Could not confirm creation of Worker "${name}" in account ${accountId}. No code was deployed. Check Wrangler permissions and the Cloudflare dashboard before retrying.`,
      1
    )
  }
}

export async function deployCloudflare({
  environment,
  secretsFile,
  secretsFromEnv,
}: DeployOptions): Promise<number> {
  if (secretsFile && secretsFromEnv) {
    throw new ScaffoldError('USAGE', 'Choose either --secrets-file or --secrets-from-env.')
  }
  const configPath = resolve('wrangler.jsonc')
  let config: Config
  try {
    config = JSON.parse(stripJsonc(await readFile(configPath, 'utf8'))) as Config
  } catch {
    throw new ScaffoldError(
      'MISSING_WRANGLER_CONFIG',
      'Run this command from the generated Worker directory with a valid wrangler.jsonc.'
    )
  }
  const env =
    environment && config?.env && Object.hasOwn(config.env, environment)
      ? config.env[environment]
      : environment
        ? undefined
        : config
  if (typeof config?.name !== 'string' || !env || typeof env !== 'object') {
    throw new ScaffoldError(
      'INVALID_WRANGLER_CONFIG',
      'Set a Worker name and select an environment defined in wrangler.jsonc.'
    )
  }
  if (
    config.legacy_env === false ||
    (config.compliance_region && config.compliance_region !== 'public') ||
    (process.env.CLOUDFLARE_API_BASE_URL &&
      process.env.CLOUDFLARE_API_BASE_URL !== CLOUDFLARE_API) ||
    (process.env.CF_API_BASE_URL && process.env.CF_API_BASE_URL !== CLOUDFLARE_API) ||
    (process.env.CLOUDFLARE_COMPLIANCE_REGION &&
      process.env.CLOUDFLARE_COMPLIANCE_REGION !== 'public') ||
    config.vars?.ALLOW_LOCAL_HTTP === 'true' ||
    env.vars?.ALLOW_LOCAL_HTTP === 'true'
  ) {
    throw new ScaffoldError(
      'UNSUPPORTED_WRANGLER_CONFIG',
      'First deployment requires standard Cloudflare Workers with no API override or ALLOW_LOCAL_HTTP deployment binding.'
    )
  }
  const name = environment
    ? effectiveEnvironmentName(config.name, environment, env.name)
    : config.name
  assertEffectiveWorkerName(name)
  const file = resolve(secretsFile ?? (environment ? `.env.deploy.${environment}` : '.env.deploy'))
  const injectedSecrets = secretsFromEnv
    ? {
        SANITY_API_TOKEN: process.env.SANITY_API_TOKEN,
        SANITY_UPLOAD_SECRET: process.env.SANITY_UPLOAD_SECRET,
      }
    : undefined
  if (injectedSecrets) assertRequiredSecrets(injectedSecrets)
  else await validateSecrets(file)
  const wrangler = resolveWrangler()
  const accountId = getAccountId(wrangler, config, env)
  const auth = wranglerJSON<{ token?: string }>(
    wrangler,
    ['auth', 'token', '--json'],
    'Could not authenticate with Wrangler. Run wrangler login with your local package runner, then retry.'
  )
  if (typeof auth?.token !== 'string' || !auth.token) {
    throw new ScaffoldError(
      'WRANGLER_AUTH',
      'Sign in with the local wrangler login command, or use CLOUDFLARE_API_TOKEN with Workers Scripts Write access.',
      1
    )
  }
  // Wrangler deploy takes a file even when the caller uses CI-injected secrets.
  const secretsDirectory = injectedSecrets
    ? await mkdtemp(join(tmpdir(), 'payload-sanity-worker-'))
    : undefined
  try {
    const deploySecretsFile = secretsDirectory ? join(secretsDirectory, 'secrets.json') : file
    if (injectedSecrets) {
      await writeFile(deploySecretsFile, JSON.stringify(injectedSecrets), {
        flag: 'wx',
        mode: 0o600,
      })
    }
    await reserveWorkerName(accountId, name, auth.token)
    const result = spawnSync(
      process.execPath,
      [
        wrangler,
        'deploy',
        '--strict',
        '--config',
        configPath,
        '--name',
        name,
        '--secrets-file',
        deploySecretsFile,
        ...(environment ? ['--env', environment] : []),
      ],
      {
        env: {
          ...wranglerEnvironment(),
          CLOUDFLARE_ACCOUNT_ID: accountId,
          WRANGLER_CI_OVERRIDE_NAME: name,
        },
        stdio: 'inherit',
      }
    )
    if (result.status !== 0) {
      const optionalEnv = environment ? ` --env ${quoteShellArgument(environment)}` : ''
      const recoveryFile = injectedSecrets ? `${file}.json` : file
      process.stderr.write(
        `Worker "${name}" was created in account ${accountId}, but Wrangler did not confirm deployment.\n` +
          'Verify the Worker in the Cloudflare dashboard before retrying.\n' +
          (injectedSecrets
            ? 'Put the same two bindings in a private JSON file at the path below.\n'
            : '') +
          `Set CLOUDFLARE_ACCOUNT_ID=${accountId} and retry with your local package runner:\n` +
          `  wrangler deploy --strict --name ${name} --secrets-file ${quoteShellArgument(recoveryFile)}${optionalEnv}\n`
      )
    }
    return result.status ?? 1
  } finally {
    if (secretsDirectory) await rm(secretsDirectory, { recursive: true, force: true })
  }
}

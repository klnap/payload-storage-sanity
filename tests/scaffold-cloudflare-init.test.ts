import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { ScaffoldError } from '../src/cli/errors.js'
import {
  DEFAULT_DIRECTORY,
  DEFAULT_WORKER_NAME,
  generateCloudflareProject,
  MANIFEST_FILE,
} from '../src/cli/generator.js'
import { parseInitArgs } from '../src/cli/index.js'
import { assertWorkerName, effectiveWorkerNames } from '../src/cli/naming.js'

let root: string
let outside: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'pss-cloudflare-init-'))
  outside = await mkdtemp(join(tmpdir(), 'pss-cloudflare-outside-'))
  await writeFile(join(root, 'payload.config.ts'), 'export default {};\n')
})

afterEach(async () => {
  await chmod(root, 0o755).catch(() => undefined)
  await rm(root, { recursive: true, force: true })
  await rm(outside, { recursive: true, force: true })
})

const run = (options: { name?: string; directory?: string; localSecrets?: boolean } = {}) =>
  generateCloudflareProject({ applicationRoot: root, ...options })

const failure = async (promise: Promise<unknown>): Promise<ScaffoldError> => {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason
  )
  expect(error).toBeInstanceOf(ScaffoldError)
  return error as ScaffoldError
}

const accountId = 'a'.repeat(32)
const guardFixture = async () => {
  const { directory } = await run()
  const sandbox = await mkdtemp(join(root, 'guard-fixture-'))
  await writeFile(
    join(directory, '.env.deploy'),
    `SANITY_API_TOKEN=synthetic-token\nSANITY_UPLOAD_SECRET=${'b'.repeat(64)}\n`
  )
  const local = join(directory, 'node_modules/wrangler')
  await mkdir(local, { recursive: true })
  const log = join(sandbox, 'commands.log')
  await writeFile(join(local, 'package.json'), JSON.stringify({ bin: { wrangler: './cli.mjs' } }))
  await writeFile(
    join(local, 'cli.mjs'),
    [
      'import assert from "node:assert/strict";',
      'import { appendFile, readFile, stat } from "node:fs/promises";',
      'const args = process.argv.slice(2);',
      'assert.equal(process.env.SANITY_API_TOKEN, undefined);',
      'assert.equal(process.env.SANITY_UPLOAD_SECRET, undefined);',
      'await appendFile(process.env.CALL_LOG, args.join(" ") + " account=" + process.env.CLOUDFLARE_ACCOUNT_ID + "\\n");',
      'if (args.join(" ") === "whoami --json") console.log(process.env.WRANGLER_IDENTITY);',
      'else if (args.join(" ") === "auth token --json") console.log(process.env.WRANGLER_AUTH);',
      'else if (args[0] === "deploy" && args[1] === "--strict") {',
      '  if (process.env.VERIFY_INJECTED_SECRETS === "1") {',
      '    const file = args[args.indexOf("--secrets-file") + 1];',
      '    const values = JSON.parse(await readFile(file, "utf8"));',
      '    assert.equal(values.SANITY_API_TOKEN === "synthetic-token-$literal", true);',
      '    assert.equal(values.SANITY_UPLOAD_SECRET === "c".repeat(64), true);',
      '    assert.deepEqual(Object.keys(values).sort(), ["SANITY_API_TOKEN", "SANITY_UPLOAD_SECRET"]);',
      '    if (process.platform !== "win32") assert.equal((await stat(file)).mode & 0o777, 0o600);',
      '  }',
      '  process.exitCode = Number(process.env.WRANGLER_DEPLOY_STATUS);',
      '} else process.exitCode = 9;',
    ].join('\n')
  )
  const fetchMock = join(sandbox, 'mock-fetch.mjs')
  await writeFile(
    fetchMock,
    [
      'import { appendFile } from "node:fs/promises";',
      'globalThis.fetch = async (url, init) => {',
      '  const { name } = JSON.parse(init.body);',
      '  await appendFile(process.env.CALL_LOG, init.method + " " + url + " name=" + name + "\\n");',
      '  if (init.headers.Authorization !== "Bearer synthetic-wrangler-token") throw new Error("Wrong credentials");',
      '  if (process.env.API_ERROR) throw new Error("synthetic-wrangler-token");',
      '  if (process.env.API_COLLISION) return Response.json({ success: false, errors: [{ message: "Worker already exists." }] }, { status: 409 });',
      '  if (process.env.API_INVALID) return Response.json({ success: true });',
      '  return Response.json({ success: true, result: { id: "fake-worker-id", name } });',
      '};',
      '',
    ].join('\n')
  )
  const env = {
    ...process.env,
    PATH: sandbox,
    CALL_LOG: log,
    TMPDIR: sandbox,
    VERIFY_INJECTED_SECRETS: '',
    SANITY_API_TOKEN: '',
    SANITY_UPLOAD_SECRET: '',
    CLOUDFLARE_ACCOUNT_ID: '',
    CLOUDFLARE_API_TOKEN: '',
    CLOUDFLARE_API_BASE_URL: '',
    CLOUDFLARE_COMPLIANCE_REGION: 'public',
    WRANGLER_IDENTITY: JSON.stringify({ accounts: [{ id: accountId }] }),
    WRANGLER_AUTH: JSON.stringify({ token: 'synthetic-wrangler-token' }),
    API_COLLISION: '',
    API_INVALID: '',
    API_ERROR: '',
    WRANGLER_DEPLOY_STATUS: '',
  }
  const deploy = (...args: string[]) =>
    spawnSync(
      process.execPath,
      [
        '--preload',
        fetchMock,
        resolve(import.meta.dir, '../src/cli/index.ts'),
        'deploy',
        'cloudflare',
        ...args,
      ],
      { cwd: directory, encoding: 'utf8', env }
    )
  return { directory, log, env, deploy, sandbox }
}

describe('Cloudflare init CLI', () => {
  test('allows initialization without local secret files', async () => {
    expect(parseInitArgs(['init', 'cloudflare-worker', '--no-local-secrets'])).toEqual({
      localSecrets: false,
    })
    const { directory } = await run({ localSecrets: false })
    expect(await lstat(join(directory, '.dev.vars.example'))).toBeDefined()
    expect(await lstat(join(directory, '.dev.vars')).catch(() => null)).toBeNull()
    expect((await run()).unchanged).toBe(true)
  })

  test('respects injected secret settings on a fresh scaffold', async () => {
    const entry = resolve(import.meta.dir, '../src/cli/index.ts')
    const result = spawnSync(process.execPath, [entry, 'init', 'cloudflare-worker'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, SANITY_API_TOKEN: 'synthetic-injected-token' },
    })
    expect(result.status).toBe(0)
    expect(result.stdout + result.stderr).not.toContain('synthetic-injected-token')
    expect(await lstat(join(root, DEFAULT_DIRECTORY, '.dev.vars')).catch(() => null)).toBeNull()
  })

  test('parses the required command and both supported overrides', () => {
    expect(parseInitArgs(['init', 'cloudflare-worker'])).toEqual({})
    expect(
      parseInitArgs(['init', 'cloudflare-worker', '--name', 'sanity-edge', '--dir', 'workers/edge'])
    ).toEqual({
      name: 'sanity-edge',
      directory: 'workers/edge',
    })
    expect(() => parseInitArgs(['init', 'cloudflare-worker', '--overwrite'])).toThrow(
      'Invalid or incomplete option'
    )
    expect(() => parseInitArgs(['init', 'cloudflare-worker', '--dir'])).toThrow(
      'Invalid or incomplete option'
    )
  })

  test('the executable initializes relative to the consuming Payload application root', async () => {
    const entry = resolve(import.meta.dir, '../src/cli/index.ts')
    const result = spawnSync(process.execPath, [entry, 'init', 'cloudflare-worker'], {
      cwd: root,
      encoding: 'utf8',
    })
    expect(result.status).toBe(0)
    expect(result.stdout).toContain(join(root, DEFAULT_DIRECTORY))
    expect(await lstat(join(root, DEFAULT_DIRECTORY))).toBeDefined()
    expect(/\b[0-9a-f]{64}\b/.test(result.stdout + result.stderr)).toBe(false)
  })

  test('the executable runs through package-manager symlinks', async () => {
    const entry = resolve(import.meta.dir, '../src/cli/index.ts')
    const binDirectory = join(root, 'node_modules', '.bin')
    await mkdir(binDirectory, { recursive: true })
    const executable = join(binDirectory, 'payload-storage-sanity')
    await symlink(entry, executable)
    const result = spawnSync(process.execPath, [executable, 'init', 'cloudflare-worker'], {
      cwd: root,
      encoding: 'utf8',
    })
    expect(result.status).toBe(0)
    expect(result.stdout).toContain(join(root, DEFAULT_DIRECTORY))
    expect(await lstat(join(root, DEFAULT_DIRECTORY))).toBeDefined()
  })
})

describe('Cloudflare project initialization', () => {
  test('writes a minimal package-backed Worker project with safe account and environment names', async () => {
    const result = await run()
    const dir = join(root, DEFAULT_DIRECTORY)
    expect(result.directory).toBe(dir)
    expect(result.unchanged).toBe(false)
    expect(await readFile(join(dir, 'src/index.ts'), 'utf8')).toContain(
      'from "@klnap/payload-storage-sanity/cloudflare"'
    )
    const wrangler = JSON.parse(await readFile(join(dir, 'wrangler.jsonc'), 'utf8')) as {
      name: string
      account_id: string
      env: Record<string, object>
    }
    expect(wrangler.name).toBe(DEFAULT_WORKER_NAME)
    expect(wrangler.account_id).toBeUndefined()
    const secrets = { required: ['SANITY_API_TOKEN', 'SANITY_UPLOAD_SECRET'] }
    expect(wrangler).toHaveProperty('secrets', secrets)
    expect(wrangler.env.staging).toEqual({ secrets })
    expect(wrangler.env.production).toEqual({ secrets })
    expect(new Set(effectiveWorkerNames(wrangler.name)).size).toBe(3)
    const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>
      scripts: Record<string, string>
    }
    const packageJson = JSON.parse(
      await readFile(resolve(import.meta.dir, '../package.json'), 'utf8')
    ) as { version: string }
    expect(pkg.dependencies['@klnap/payload-storage-sanity']).toBe(packageJson.version)
    expect(pkg).not.toHaveProperty('packageManager')
    expect(await readdir(dir)).not.toContainEqual(
      expect.stringMatching(/^(?:bun\.lockb?|package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/)
    )
    expect(Object.values(pkg.scripts).join(' ')).not.toMatch(/\b(npm|npx|pnpm|yarn|bunx?)\b/)
    expect(pkg.scripts.dev).toBe('wrangler dev --var ALLOW_LOCAL_HTTP:true')
    expect(await readFile(join(dir, '.gitignore'), 'utf8')).toContain('!.dev.vars.example')
    expect(pkg.scripts.deploy).toBe('payload-storage-sanity deploy cloudflare')
    expect(pkg.scripts['deploy:staging']).toContain('--env staging')
    expect(await lstat(join(dir, 'scripts/predeploy.mjs')).catch(() => null)).toBeNull()
    const manifest = JSON.parse(await readFile(join(dir, MANIFEST_FILE), 'utf8'))
    expect(manifest).toHaveProperty('effectiveNames')
    expect(manifest.files).not.toHaveProperty('.dev.vars')
    const secretsFile = join(dir, '.dev.vars')
    expect((await readFile(secretsFile, 'utf8')).split('\n')).toEqual([
      'SANITY_API_TOKEN=',
      expect.stringMatching(/^SANITY_UPLOAD_SECRET=[0-9a-f]{64}$/),
      '',
    ])
    if (process.platform !== 'win32') expect((await lstat(secretsFile)).mode & 0o777).toBe(0o600)
  })

  test('fails before reservation if the local Wrangler executable is missing', async () => {
    const fixture = await guardFixture()
    await rm(join(fixture.directory, 'node_modules/wrangler/cli.mjs'))
    const result = fixture.deploy()
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('Install the Worker dependencies')
    expect(await lstat(fixture.log).catch(() => null)).toBeNull()
  })

  test('requires deployment secrets even when local secrets exist', async () => {
    const fixture = await guardFixture()
    await writeFile(
      join(fixture.directory, '.dev.vars'),
      await readFile(join(fixture.directory, '.env.deploy'))
    )
    await rm(join(fixture.directory, '.env.deploy'))
    const result = fixture.deploy()
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('.env.deploy')
    expect(await lstat(fixture.log).catch(() => null)).toBeNull()
  })

  test('deploys with injected secrets without leaving a file behind', async () => {
    const fixture = await guardFixture()
    fixture.env.VERIFY_INJECTED_SECRETS = '1'
    fixture.env.SANITY_API_TOKEN = 'synthetic-token-$literal'
    fixture.env.SANITY_UPLOAD_SECRET = 'c'.repeat(64)
    const result = fixture.deploy('--env', 'staging', '--secrets-from-env')
    expect(result.status).toBe(0)
    const output = result.stdout + result.stderr + (await readFile(fixture.log, 'utf8'))
    expect(output.includes(fixture.env.SANITY_API_TOKEN)).toBe(false)
    expect(output.includes(fixture.env.SANITY_UPLOAD_SECRET)).toBe(false)
    expect(await readdir(fixture.sandbox)).not.toContainEqual(
      expect.stringMatching(/^payload-sanity-worker-/)
    )
  })

  test('requires both injected values and rejects conflicting secret options before auth', async () => {
    const fixture = await guardFixture()
    const missing = fixture.deploy('--secrets-from-env')
    expect(missing.status).toBe(2)
    expect(missing.stderr).toContain('SANITY_API_TOKEN')
    const conflict = fixture.deploy('--secrets-from-env', '--secrets-file', '.env.deploy')
    expect(conflict.status).toBe(2)
    expect(conflict.stderr).toContain('Choose either --secrets-file or --secrets-from-env')
    expect(await lstat(fixture.log).catch(() => null)).toBeNull()
  })

  test('clears temporary credentials if creation or deployment fails', async () => {
    const fixture = await guardFixture()
    fixture.env.VERIFY_INJECTED_SECRETS = '1'
    fixture.env.SANITY_API_TOKEN = 'synthetic-token-$literal'
    fixture.env.SANITY_UPLOAD_SECRET = 'c'.repeat(64)
    fixture.env.API_COLLISION = '1'
    expect(fixture.deploy('--secrets-from-env').status).toBe(2)
    fixture.env.API_COLLISION = ''
    fixture.env.WRANGLER_DEPLOY_STATUS = '1'
    const result = fixture.deploy('--env', 'staging', '--secrets-from-env')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('.env.deploy.staging.json')
    expect(await readdir(fixture.sandbox)).not.toContainEqual(
      expect.stringMatching(/^payload-sanity-worker-/)
    )
  })

  test('never deploys if Cloudflare refuses to create the requested Worker', async () => {
    const fixture = await guardFixture()
    fixture.env.API_COLLISION = '1'
    const result = fixture.deploy()
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('already exists')
    const log = await readFile(fixture.log, 'utf8')
    expect(log).toContain(
      `POST https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/workers name=${DEFAULT_WORKER_NAME}`
    )
    expect(log).not.toContain('deploy --strict')
  })

  test('uses the same Wrangler credentials and selected account for a new deployment', async () => {
    const fixture = await guardFixture()
    const result = fixture.deploy()
    expect(result.status).toBe(0)
    expect(result.stdout + result.stderr).not.toContain('synthetic-wrangler-token')
    const log = await readFile(fixture.log, 'utf8')
    expect(log).toContain('whoami --json')
    expect(log).toContain('auth token --json')
    expect(log).toContain(`/accounts/${accountId}/workers/workers`)
    expect(log).toContain(
      `deploy --strict --config ${join(fixture.directory, 'wrangler.jsonc')} --name ${DEFAULT_WORKER_NAME} --secrets-file ${join(fixture.directory, '.env.deploy')} account=${accountId}`
    )
  })

  test('checks the exact named environment and uses its own secrets file', async () => {
    const fixture = await guardFixture()
    const configPath = join(fixture.directory, 'wrangler.jsonc')
    const config = JSON.parse(await readFile(configPath, 'utf8')) as {
      env: Record<string, { name?: string }>
    }
    config.env.staging!.name = 'custom-staging-worker'
    await writeFile(configPath, `// Customized Worker name\n${JSON.stringify(config)}`)
    const missing = fixture.deploy('--env', 'staging')
    expect(missing.status).toBe(2)
    expect(missing.stderr).toContain('.env.deploy.staging')
    const deploymentSecrets = await readFile(join(fixture.directory, '.env.deploy'))
    await writeFile(join(fixture.directory, '.env.deploy.staging'), deploymentSecrets)
    const result = fixture.deploy('--env', 'staging')
    expect(result.status).toBe(0)
    const log = await readFile(fixture.log, 'utf8')
    expect(log).toContain('name=custom-staging-worker')
    expect(log).toContain(
      `--name custom-staging-worker --secrets-file ${join(fixture.directory, '.env.deploy.staging')} --env staging`
    )
  })

  test('fails closed on API errors, invalid creation responses, and ambiguous accounts', async () => {
    const fixture = await guardFixture()
    fixture.env.API_ERROR = '1'
    const failed = fixture.deploy()
    expect(failed.status).toBe(1)
    expect(failed.stderr).toContain('No code was deployed')
    expect(failed.stdout + failed.stderr).not.toContain('synthetic-wrangler-token')
    fixture.env.API_ERROR = ''
    fixture.env.API_INVALID = '1'
    expect(fixture.deploy().status).toBe(1)
    fixture.env.WRANGLER_IDENTITY = JSON.stringify({
      accounts: [{ id: accountId }, { id: 'b'.repeat(32) }],
    })
    const ambiguous = fixture.deploy()
    expect(ambiguous.status).toBe(2)
    expect(ambiguous.stderr).toContain('CLOUDFLARE_ACCOUNT_ID')
    expect(await readFile(fixture.log, 'utf8')).not.toContain('deploy --strict')
  })

  test('rejects deploy-time settings or expansion in the secrets file before authentication', async () => {
    const fixture = await guardFixture()
    const file = join(fixture.directory, '.env.deploy')
    await writeFile(
      file,
      `SANITY_API_TOKEN=secret-looking-value\nSANITY_UPLOAD_SECRET=\${OTHER_TOKEN}\n`
    )
    const invalid = fixture.deploy()
    expect(invalid.status).toBe(2)
    expect(invalid.stdout + invalid.stderr).not.toContain('secret-looking-value')
    await writeFile(
      file,
      `SANITY_API_TOKEN=not-a-real-token\nSANITY_UPLOAD_SECRET=${'b'.repeat(64)}\nALLOW_LOCAL_HTTP=true\n`
    )
    expect(fixture.deploy().stderr).toContain('must contain only')
    expect(await lstat(fixture.log).catch(() => null)).toBeNull()
  })

  test('explains recovery with the same secrets file if Wrangler fails after reservation', async () => {
    const fixture = await guardFixture()
    const file = join(fixture.directory, '.env.deploy.staging')
    await writeFile(file, await readFile(join(fixture.directory, '.env.deploy')))
    fixture.env.WRANGLER_DEPLOY_STATUS = '1'
    const failed = fixture.deploy('--env', 'staging')
    expect(failed.status).toBe(1)
    expect(failed.stderr).toContain(`CLOUDFLARE_ACCOUNT_ID=${accountId}`)
    expect(failed.stderr).toContain('wrangler deploy --strict')
    expect(failed.stderr).toContain(`was created in account ${accountId}`)
    expect(failed.stderr).toContain(
      `--name ${DEFAULT_WORKER_NAME}-staging --secrets-file '${file}' --env 'staging'`
    )
    expect(failed.stderr).not.toContain('synthetic-wrangler-token')
  })

  test('reuses an existing workers directory and coexists with other projects', async () => {
    await mkdir(join(root, 'workers', 'payload-backups'), { recursive: true })
    await writeFile(
      join(root, 'workers', 'payload-backups', 'README.md'),
      'owned by another project\n'
    )
    await writeFile(
      join(root, 'workers', 'payload-backups', 'payload-backups.manifest.json'),
      JSON.stringify({ name: 'payload-backups', schemaVersion: 1 })
    )
    expect(
      (await failure(run({ name: 'payload-backups', directory: 'workers/duplicate-backup' }))).code
    ).toBe('WORKER_NAME_CONFLICT')
    const result = await run()
    expect(result.directory).toBe(join(root, DEFAULT_DIRECTORY))
    expect(await readFile(join(root, 'workers', 'payload-backups', 'README.md'), 'utf8')).toBe(
      'owned by another project\n'
    )
  })

  test('honors both overrides', async () => {
    const result = await run({ name: 'sanity-edge', directory: 'workers/custom-edge' })
    expect(result.directory).toBe(join(root, 'workers/custom-edge'))
    expect(JSON.parse(await readFile(join(result.directory, 'wrangler.jsonc'), 'utf8')).name).toBe(
      'sanity-edge'
    )
  })

  test('derives application names from package.json and detects sibling collisions', async () => {
    await writeFile(join(root, 'package.json'), '{"workspaces":["apps/*"]}')
    const app = async (directory: string, name: string) => {
      const path = join(root, 'apps', directory)
      await mkdir(join(path, 'src'), { recursive: true })
      await writeFile(join(path, 'src', 'payload.config.ts'), 'export default {}')
      await writeFile(join(path, 'package.json'), JSON.stringify({ name }))
      return path
    }
    const first = await app('first', '@team/cms')
    const second = await app('second', '@team/site')
    expect((await generateCloudflareProject({ applicationRoot: first })).name).toBe(
      'sanity-storage-team-cms'
    )
    expect((await generateCloudflareProject({ applicationRoot: second })).name).toBe(
      'sanity-storage-team-site'
    )
    expect(
      (
        await failure(
          generateCloudflareProject({
            applicationRoot: second,
            name: 'sanity-storage-team-cms-production',
            directory: 'workers/another',
          })
        )
      ).code
    ).toBe('WORKER_NAME_CONFLICT')
  })

  test('checks Worker names across a Git repository without workspace metadata', async () => {
    await writeFile(join(root, '.git'), 'gitdir: ../separate-worktree-metadata\n')
    const first = join(root, 'applications', 'one')
    const second = join(root, 'services', 'two')
    for (const app of [first, second]) {
      await mkdir(app, { recursive: true })
      await writeFile(join(app, 'payload.config.ts'), 'export default {}\n')
    }
    await generateCloudflareProject({
      applicationRoot: first,
      name: 'shared-storage',
    })
    expect(
      (
        await failure(
          generateCloudflareProject({ applicationRoot: second, name: 'shared-storage' })
        )
      ).code
    ).toBe('WORKER_NAME_CONFLICT')
    const result = await generateCloudflareProject({
      applicationRoot: second,
      name: 'another-storage',
    })
    expect(result.directory).toBe(join(second, DEFAULT_DIRECTORY))
  })

  test('keeps the existing name and ignores dependency symlinks after install', async () => {
    const { directory } = await run({ name: 'existing-site-worker' })
    await writeFile(join(root, 'package.json'), '{"name":"new-package-name"}')
    await mkdir(join(directory, 'node_modules'))
    await symlink(outside, join(directory, 'node_modules', 'workspace-dependency'))
    await writeFile(join(directory, '.dev.vars'), 'existing local settings')
    const repeat = await run()
    expect(repeat.name).toBe('existing-site-worker')
    expect(repeat.unchanged).toBe(true)
    expect(repeat.customized).toEqual([])
    expect(await readFile(join(directory, '.dev.vars'), 'utf8')).toBe('existing local settings')
  })

  test('preserves existing Wrangler dotenv settings when rerunning init', async () => {
    const { directory } = await run()
    const secretsFile = join(directory, '.dev.vars')
    await rm(secretsFile)
    await writeFile(join(directory, '.env.local'), 'SANITY_API_TOKEN=synthetic-token\n')
    expect((await run()).unchanged).toBe(true)
    expect(await lstat(secretsFile).catch(() => null)).toBeNull()
  })

  test('does not provision replacement local secrets on repeat initialization', async () => {
    const { directory } = await run()
    const secretsFile = join(directory, '.dev.vars')
    await rm(secretsFile)
    expect((await run()).unchanged).toBe(true)
    expect(await lstat(secretsFile).catch(() => null)).toBeNull()
  })

  test('reuses a legacy scaffold without replacing its files or deployment scripts', async () => {
    const { directory } = await run()
    const manifestPath = join(directory, MANIFEST_FILE)
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
    manifest.files['scripts/predeploy.mjs'] = '0'.repeat(64)
    await mkdir(join(directory, 'scripts'))
    const oldScript = join(directory, 'scripts', 'predeploy.mjs')
    await writeFile(oldScript, '// legacy script')
    const before = JSON.stringify(manifest)
    await writeFile(manifestPath, before)
    const result = await run()
    expect(result.legacy).toBe(true)
    expect(result.unchanged).toBe(true)
    expect(await readFile(oldScript, 'utf8')).toBe('// legacy script')
    expect(await readFile(manifestPath, 'utf8')).toBe(before)
  })

  test('repeat initialization is a no-op and preserves customized generated content', async () => {
    const first = await run()
    const readme = join(first.directory, 'README.md')
    const customized = '# My deployment notes\n'
    await writeFile(readme, customized)
    const repeat = await run()
    expect(repeat.unchanged).toBe(true)
    expect(repeat.written).toEqual([])
    expect(repeat.customized).toContain(readme)
    expect(await readFile(readme, 'utf8')).toBe(customized)
  })

  test('preserves and reports untracked user files inside an initialized project', async () => {
    const { directory } = await run()
    const notes = join(directory, 'notes.txt')
    await writeFile(notes, 'keep this file\n')
    const result = await run()
    expect(result.unchanged).toBe(true)
    expect(result.customized).toContain(notes)
    expect(await readFile(notes, 'utf8')).toBe('keep this file\n')
  })

  test('refuses unrelated non-empty directories and invalid or incomplete manifests', async () => {
    const target = join(root, DEFAULT_DIRECTORY)
    await mkdir(target, { recursive: true })
    await writeFile(join(target, 'notes.txt'), 'keep\n')
    expect((await failure(run())).code).toBe('DIRECTORY_CONFLICT')
    expect(await readFile(join(target, 'notes.txt'), 'utf8')).toBe('keep\n')

    await rm(join(target, 'notes.txt'))
    await writeFile(join(target, MANIFEST_FILE), '{bad json')
    expect((await failure(run())).code).toBe('SCAFFOLD_INCOMPLETE')
    expect(await readFile(join(target, MANIFEST_FILE), 'utf8')).toBe('{bad json')
  })

  test('rejects file targets and paths outside the Payload application root', async () => {
    await writeFile(join(root, 'workers'), 'not a directory')
    expect((await failure(run())).code).toBe('INVALID_TARGET_PATH')
    expect((await failure(run({ directory: outside }))).code).toBe('INVALID_TARGET_PATH')
  })

  test('rejects a missing Payload config without creating directories', async () => {
    await rm(join(root, 'payload.config.ts'))
    expect((await failure(run())).code).toBe('MISSING_CONFIGURATION')
    expect(await lstat(join(root, 'workers')).catch(() => null)).toBeNull()
  })

  test('restores a missing generated file only when a valid manifest proves ownership', async () => {
    const result = await run()
    const path = join(result.directory, 'src/index.ts')
    await rm(path)
    const repeat = await run()
    expect(repeat.written).toContain(path)
    expect(await readFile(path, 'utf8')).toContain('@klnap/payload-storage-sanity/cloudflare')
  })

  test('rejects target traversal and symlinks without writing outside the application', async () => {
    expect((await failure(run({ directory: '../outside' }))).code).toBe('INVALID_TARGET_PATH')
    await mkdir(join(root, 'workers'), { recursive: true })
    await symlink(outside, join(root, 'workers', 'payload-sanity-storage'))
    expect((await failure(run())).code).toBe('INVALID_TARGET_PATH')
    expect(await (async () => (await import('node:fs/promises')).readdir(outside))()).toEqual([])
  })

  test('rejects symlinked generated subdirectories after initialization', async () => {
    const result = await run()
    await rm(join(result.directory, 'src'), { recursive: true })
    await symlink(outside, join(result.directory, 'src'))
    expect((await failure(run())).code).toBe('INVALID_TARGET_PATH')
  })

  test('detects local duplicate base or effective environment names', async () => {
    await run()
    expect(
      (
        await failure(
          run({ name: 'payload-sanity-storage-staging', directory: 'custom/nested/other' })
        )
      ).code
    ).toBe('WORKER_NAME_CONFLICT')
    expect(
      (await failure(run({ name: 'payload-sanity-storage', directory: 'workers/another' }))).code
    ).toBe('WORKER_NAME_CONFLICT')
  })

  test.each([
    [
      'wrangler.jsonc',
      `{
        // Wrangler JSONC comments and trailing commas are valid.
        "name": "unrelated-worker",
        "env": { "preview": {}, },
      }`,
      'unrelated-worker-preview',
    ],
    [
      'wrangler.json',
      JSON.stringify({
        name: 'unrelated-worker',
        env: { preview: { name: 'payload-sanity-storage-staging' } },
      }),
      'payload-sanity-storage-staging',
    ],
    [
      'wrangler.toml',
      `name = "unrelated-worker"

[env.preview]
`,
      'unrelated-worker-preview',
    ],
  ])('detects effective name collisions in %s', async (file, content, collision) => {
    const project = join(root, 'nested', 'manual-worker')
    await mkdir(project, { recursive: true })
    await writeFile(join(project, file), content)
    const error = await failure(
      run({
        name:
          collision === 'unrelated-worker-preview'
            ? 'unrelated-worker-preview'
            : 'payload-sanity-storage',
        directory: 'workers/other',
      })
    )
    expect(error.code).toBe('WORKER_NAME_CONFLICT')
  })

  test('fails closed on malformed local Wrangler config', async () => {
    const project = join(root, 'manual-worker')
    await mkdir(project)
    await writeFile(join(project, 'wrangler.toml'), 'name = "manual-worker"\n[env.broken\n')
    expect((await failure(run({ directory: 'workers/other' }))).code).toBe(
      'LOCAL_CONFIG_UNREADABLE'
    )
  })

  test('rejects invalid names and overlong effective environment names', () => {
    for (const name of ['Payload', 'bad_name', '1bad', 'bad-', '']) {
      expect(() => assertWorkerName(name)).toThrow(ScaffoldError)
    }
    try {
      assertWorkerName(`a${'b'.repeat(54)}`)
      throw new Error('expected long effective name to fail')
    } catch (error) {
      expect(error).toBeInstanceOf(ScaffoldError)
      expect((error as ScaffoldError).message).toContain(`"${`a${'b'.repeat(54)}-production`}"`)
    }
  })

  test('reports actionable permission failures', async () => {
    if (process.getuid?.() === 0) return
    await chmod(root, 0o555)
    const error = await failure(run())
    expect(error.code).toBe('PERMISSION_DENIED')
    expect(error.message).toContain('write access')
  })

  test('a concurrent init is blocked by the initialization lock', async () => {
    await writeFile(join(root, '.payload-sanity-storage.payload-sanity-storage-init.lock'), '{}\n')
    expect((await failure(run())).code).toBe('INIT_IN_PROGRESS')
  })

  test('a stale init lock is reported without automatic removal', async () => {
    const lock = join(root, '.payload-sanity-storage.payload-sanity-storage-init.lock')
    const content = JSON.stringify({ startedAt: '2000-01-01T00:00:00.000Z' })
    await writeFile(lock, content)
    const error = await failure(run())
    expect(error.code).toBe('SCAFFOLD_INCOMPLETE')
    expect(await readFile(lock, 'utf8')).toBe(content)
  })
})

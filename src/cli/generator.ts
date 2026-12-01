import { createHash, randomBytes, randomUUID } from 'node:crypto'
import {
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  rm,
  rmdir,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { ScaffoldError } from './errors.js'
import { workerReadme } from './instructions.js'
import { assertWorkerName, effectiveEnvironmentName, effectiveWorkerNames } from './naming.js'
import { stripJsonc } from './wranglerConfig.js'

export const DEFAULT_WORKER_NAME = 'payload-sanity-storage'
export const DEFAULT_DIRECTORY = 'workers/payload-sanity-storage'
export const MANIFEST_FILE = 'payload-sanity-storage.manifest.json'
const GITIGNORE =
  'node_modules/\n.wrangler/\n.dev.vars*\n!.dev.vars.example\n.env*\n!.env.example\n'
const PACKAGE_NAME = '@klnap/payload-storage-sanity'
const LOCK_STALE_MS = 10 * 60 * 1000
const PAYLOAD_CONFIG = /^payload\.config\.(ts|js|mts|mjs|cts|cjs)$/
const PERMISSION_CODES = new Set(['EACCES', 'EPERM', 'EROFS'])
const ignoredDirectories = new Set(['.git', '.next', '.turbo', '.wrangler', 'node_modules'])

type Manifest = {
  schemaVersion: 1
  name: string
  packageVersion: string
  effectiveNames: string[]
  files: Record<string, string>
}

type Created = { path: string; directory: boolean }

export type GenerateCloudflareProjectOptions = {
  applicationRoot?: string
  name?: string
  directory?: string
}

export type GenerateCloudflareProjectResult = {
  directory: string
  name: string
  written: string[]
  customized: string[]
  unchanged: boolean
  legacy: boolean
}

const sha256 = (content: string | Buffer): string =>
  createHash('sha256').update(content).digest('hex')
const isCode = (error: unknown, code: string): boolean =>
  (error as NodeJS.ErrnoException | null)?.code === code

const packageVersion = async (): Promise<string> => {
  const packagePath = new URL('../../package.json', import.meta.url)
  const pkg = JSON.parse(await readFile(packagePath, 'utf8')) as { version: string }
  return pkg.version
}

const templates = (name: string, version: string): Record<string, string> => ({
  'src/index.ts': `export { default } from "${PACKAGE_NAME}/cloudflare";\n`,
  'wrangler.jsonc': `${JSON.stringify(
    {
      $schema: './node_modules/wrangler/config-schema.json',
      name,
      main: 'src/index.ts',
      compatibility_date: '2026-01-01',
      workers_dev: true,
      secrets: { required: ['SANITY_API_TOKEN', 'SANITY_UPLOAD_SECRET'] },
      env: {
        staging: { secrets: { required: ['SANITY_API_TOKEN', 'SANITY_UPLOAD_SECRET'] } },
        production: { secrets: { required: ['SANITY_API_TOKEN', 'SANITY_UPLOAD_SECRET'] } },
      },
    },
    null,
    2
  )}\n`,
  'package.json': `${JSON.stringify(
    {
      name,
      private: true,
      type: 'module',
      scripts: {
        dev: 'wrangler dev --var ALLOW_LOCAL_HTTP:true',
        deploy: 'payload-storage-sanity deploy cloudflare',
        'deploy:staging': 'payload-storage-sanity deploy cloudflare --env staging',
        'deploy:production': 'payload-storage-sanity deploy cloudflare --env production',
      },
      dependencies: { [PACKAGE_NAME]: version },
      devDependencies: { wrangler: '4.168.0' },
    },
    null,
    2
  )}\n`,
  '.dev.vars.example':
    '# Local Worker secrets. Init creates a private .dev.vars with a generated signing secret.\nSANITY_API_TOKEN=\nSANITY_UPLOAD_SECRET=\n',
  '.gitignore': GITIGNORE,
  'README.md': workerReadme(name),
})

const lstatOrNull = async (path: string) => {
  try {
    return await lstat(path)
  } catch (error) {
    if (isCode(error, 'ENOENT')) return null
    throw error
  }
}

const resolveTarget = (root: string, directory: string): string => {
  const target = resolve(root, directory)
  const inside = relative(root, target)
  if (!inside || isAbsolute(inside) || inside === '..' || inside.startsWith(`..${sep}`)) {
    throw new ScaffoldError(
      'INVALID_TARGET_PATH',
      `Target "${directory}" must be a directory inside the Payload application root ${root}.`
    )
  }
  return target
}

const assertRealPath = async (root: string, target: string): Promise<void> => {
  let current = root
  for (const part of relative(root, target).split(sep)) {
    current = join(current, part)
    const info = await lstatOrNull(current)
    if (!info) return
    if (info.isSymbolicLink()) {
      throw new ScaffoldError(
        'INVALID_TARGET_PATH',
        `${current} is a symbolic link; choose a path without symbolic links.`
      )
    }
    if (current !== target && !info.isDirectory()) {
      throw new ScaffoldError('INVALID_TARGET_PATH', `${current} is not a directory.`)
    }
  }
}

const assertApplicationRoot = async (root: string): Promise<void> => {
  for (const source of [root, join(root, 'src')]) {
    const entries = await readdir(source, { withFileTypes: true }).catch((error: unknown) => {
      if (isCode(error, 'ENOENT') || isCode(error, 'ENOTDIR')) return []
      throw error
    })
    if (entries.some((entry) => entry.isFile() && PAYLOAD_CONFIG.test(entry.name))) return
  }
  throw new ScaffoldError(
    'MISSING_CONFIGURATION',
    `No payload.config file found in ${root} or its src directory. Run init from the Payload application root.`
  )
}

async function applicationPackage(path: string): Promise<{ name?: string; workspaces?: unknown }> {
  try {
    return JSON.parse(await readFile(join(path, 'package.json'), 'utf8')) ?? {}
  } catch (error) {
    if (isCode(error, 'ENOENT')) return {}
    throw new ScaffoldError('INVALID_PACKAGE', `Could not read package.json in ${path}.`)
  }
}

async function workspaceRoot(root: string): Promise<string> {
  for (let path = root; ; path = dirname(path)) {
    if (
      (await applicationPackage(path)).workspaces ||
      (await lstatOrNull(join(path, 'pnpm-workspace.yaml')))
    )
      return path
    if (dirname(path) === path || (await lstatOrNull(join(path, '.git')))) return root
  }
}

function applicationWorkerName(packageName?: string): string {
  if (typeof packageName !== 'string') return DEFAULT_WORKER_NAME
  const suffix = packageName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  if (!suffix) return DEFAULT_WORKER_NAME
  const name = `sanity-storage-${suffix}`
  // Reserve space for the longest generated environment suffix.
  const maxLength = 63 - '-production'.length
  return name.length <= maxLength
    ? name
    : `${name.slice(0, maxLength - 9).replace(/-+$/g, '')}-${sha256(packageName).slice(0, 8)}`
}

const ensureDirectory = async (
  root: string,
  directory: string,
  created: Created[]
): Promise<void> => {
  let current = root
  for (const part of relative(root, directory).split(sep).filter(Boolean)) {
    current = join(current, part)
    if (await lstatOrNull(current)) continue
    try {
      await mkdir(current, { mode: 0o755 })
      created.push({ path: current, directory: true })
    } catch (error) {
      if (isCode(error, 'EEXIST')) continue
      throw error
    }
  }
}

const manifestFor = async (path: string): Promise<Manifest | null> => {
  const info = await lstatOrNull(path)
  if (!info) return null
  if (!info.isFile())
    throw new ScaffoldError('DIRECTORY_CONFLICT', `${path} is not a regular manifest file.`)
  try {
    const value = JSON.parse(await readFile(path, 'utf8')) as Partial<Manifest>
    if (
      value.schemaVersion === 1 &&
      typeof value.name === 'string' &&
      typeof value.packageVersion === 'string' &&
      Array.isArray(value.effectiveNames) &&
      value.effectiveNames.every((item) => typeof item === 'string') &&
      typeof value.files === 'object' &&
      value.files !== null &&
      Object.values(value.files).every(
        (hash) => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash)
      )
    )
      return value as Manifest
  } catch {
    // Invalid manifests are conflicts, not permission to overwrite.
  }
  throw new ScaffoldError(
    'SCAFFOLD_INCOMPLETE',
    `The manifest ${path} is invalid. Inspect the project and recover it manually.`
  )
}

const wranglerNames = (value: unknown): string[] => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Wrangler config must be an object')
  const config = value as { name?: unknown; env?: unknown }
  if (typeof config.name !== 'string' || config.name.length === 0)
    throw new Error('Wrangler config has no valid top-level name')
  const names = [config.name]
  if (config.env === undefined) return names
  if (!config.env || typeof config.env !== 'object' || Array.isArray(config.env))
    throw new Error('Wrangler env must be an object')
  for (const [environment, raw] of Object.entries(config.env)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
      throw new Error(`Wrangler env.${environment} must be an object`)
    const configuredName = (raw as { name?: unknown }).name
    if (
      configuredName !== undefined &&
      (typeof configuredName !== 'string' || configuredName.length === 0)
    )
      throw new Error(`Wrangler env.${environment}.name must be a non-empty string`)
    names.push(effectiveEnvironmentName(config.name, environment, configuredName))
  }
  return names
}

const tomlNames = (source: string): string[] => {
  let base: string | undefined
  const environments = new Map<string, string | undefined>()
  let environment: string | undefined
  let topLevel = true
  for (const original of source.split(/\r?\n/)) {
    let line = ''
    let quote: string | undefined
    let escaped = false
    for (const char of original) {
      if (quote) {
        line += char
        if (escaped) escaped = false
        else if (char === '\\' && quote === '"') escaped = true
        else if (char === quote) quote = undefined
      } else if (char === '"' || char === "'") {
        quote = char
        line += char
      } else if (char === '#') break
      else line += char
    }
    if (quote) throw new Error('Unterminated TOML string')
    const trimmed = line.trim()
    if (!trimmed) continue
    const section = /^\[env\.(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))\]$/.exec(trimmed)
    if (section) {
      environment = section[1] ?? section[2] ?? section[3]
      if (!environment) throw new Error('Empty Wrangler environment name')
      topLevel = false
      if (!environments.has(environment)) environments.set(environment, undefined)
      continue
    }
    if (/^\[/.test(trimmed)) {
      if (!/^\[{1,2}[A-Za-z0-9_.-]+\]{1,2}$/.test(trimmed))
        throw new Error('Malformed TOML section')
      environment = undefined
      topLevel = false
      continue
    }
    if (!trimmed.includes('=')) throw new Error('Malformed TOML assignment')
    const assignment = /^([A-Za-z0-9_-]+)\s*=\s*(.*)$/.exec(trimmed)
    if (!assignment || assignment[2]!.length === 0) throw new Error('Malformed TOML assignment')
    if (assignment[1] !== 'name') continue
    if (!environment && !topLevel) continue
    const raw = assignment[2]!
    let name: string
    if (raw.startsWith('"')) name = JSON.parse(raw) as string
    else if (raw.startsWith("'") && raw.endsWith("'")) name = raw.slice(1, -1)
    else throw new Error('Wrangler name must be a string')
    if (!name) throw new Error('Wrangler name must not be empty')
    if (environment) environments.set(environment, name)
    else base = name
  }
  if (!base) throw new Error('Wrangler config has no valid top-level name')
  return [
    base,
    ...[...environments].map(([key, name]) => effectiveEnvironmentName(base!, key, name)),
  ]
}

const assertNoNameConflict = async (
  root: string,
  directory: string,
  names: string[]
): Promise<void> => {
  const scan = async (current: string): Promise<void> => {
    if (current === directory) return
    const entries = await readdir(current, { withFileTypes: true })
    for (const entry of entries) {
      const path = join(current, entry.name)
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        if (!ignoredDirectories.has(entry.name)) await scan(path)
        continue
      }
      if (!entry.isFile() || !entry.name.endsWith('.manifest.json')) continue
      let manifest: { name?: unknown; effectiveNames?: unknown }
      try {
        manifest = JSON.parse(await readFile(path, 'utf8')) as typeof manifest
      } catch {
        continue
      }
      const existingNames = [
        ...(typeof manifest.name === 'string' ? [manifest.name] : []),
        ...(Array.isArray(manifest.effectiveNames)
          ? manifest.effectiveNames.filter((name): name is string => typeof name === 'string')
          : []),
      ]
      const collision = existingNames.find((name) => names.includes(name))
      if (collision) {
        throw new ScaffoldError(
          'WORKER_NAME_CONFLICT',
          `Effective Worker name "${collision}" is already initialized in ${dirname(path)}. Choose another --name.`
        )
      }
    }
    for (const entry of entries) {
      if (!entry.isFile() || !/^wrangler\.(jsonc|json|toml)$/.test(entry.name)) continue
      const path = join(current, entry.name)
      try {
        const source = await readFile(path, 'utf8')
        const existingNames = entry.name.endsWith('.toml')
          ? tomlNames(source)
          : wranglerNames(JSON.parse(stripJsonc(source)))
        const collision = existingNames.find((name) => names.includes(name))
        if (collision) {
          throw new ScaffoldError(
            'WORKER_NAME_CONFLICT',
            `Effective Worker name "${collision}" is already configured in ${dirname(path)}. Choose another --name.`
          )
        }
      } catch (error) {
        if (error instanceof ScaffoldError) throw error
        throw new ScaffoldError(
          'LOCAL_CONFIG_UNREADABLE',
          `Could not safely read Wrangler config ${path}. Fix or inspect it before initializing.`
        )
      }
    }
  }
  await scan(root)
}

const lockStartedAt = (text: string): number | undefined => {
  try {
    const time = Date.parse((JSON.parse(text) as { startedAt?: string }).startedAt ?? '')
    return Number.isNaN(time) ? undefined : time
  } catch {
    return undefined
  }
}

const lockToken = (text: string): string | undefined => {
  try {
    const token = (JSON.parse(text) as { token?: unknown }).token
    return typeof token === 'string' ? token : undefined
  } catch {
    return undefined
  }
}

const acquireLock = async (path: string, name: string, directory: string): Promise<string> => {
  const token = randomUUID()
  try {
    await writeFile(
      path,
      `${JSON.stringify({ pid: process.pid, token, startedAt: new Date().toISOString() })}\n`,
      { flag: 'wx' }
    )
    return token
  } catch (error) {
    if (!isCode(error, 'EEXIST')) throw error
  }
  const content = await readFile(path, 'utf8').catch(() => undefined)
  if (content === undefined)
    throw new ScaffoldError('INIT_IN_PROGRESS', `Initialization lock ${path} changed; retry.`)
  const time =
    lockStartedAt(content) ??
    (await stat(path).then(
      (info) => info.mtimeMs,
      () => Date.now()
    ))
  if (Date.now() - time > LOCK_STALE_MS) {
    throw new ScaffoldError(
      'SCAFFOLD_INCOMPLETE',
      `Stale init lock ${path}. Confirm no init is running, inspect ${directory}, remove only the stale lock, then retry.`,
      1
    )
  }
  throw new ScaffoldError(
    'INIT_IN_PROGRESS',
    `Another init for "${name}" is running (lock ${path}); retry after it finishes.`
  )
}

const writeNew = async (path: string, content: string, created: Created[]): Promise<void> => {
  await writeFile(path, content, { flag: 'wx' })
  created.push({ path, directory: false })
}

async function writeLocalSecrets(directory: string, created: Created[]): Promise<string | null> {
  const path = join(directory, '.dev.vars')
  const file = await open(path, 'wx', 0o600).catch((error: unknown) => {
    if (isCode(error, 'EEXIST')) return null
    throw error
  })
  if (!file) return null
  created.push({ path, directory: false })
  try {
    await file.writeFile(
      `SANITY_API_TOKEN=\nSANITY_UPLOAD_SECRET=${randomBytes(32).toString('hex')}\n`
    )
  } finally {
    await file.close()
  }
  return path
}

const rollback = async (created: Created[]): Promise<void> => {
  for (const item of [...created].reverse()) {
    if (item.directory) await rmdir(item.path).catch(() => undefined)
    else await unlink(item.path).catch(() => undefined)
  }
}

const normalizeError = (error: unknown): unknown => {
  const code = (error as NodeJS.ErrnoException | null)?.code
  if (code && PERMISSION_CODES.has(code)) {
    return new ScaffoldError(
      'PERMISSION_DENIED',
      `Permission denied (${code}). Check ownership and write access for the target directory, then retry.`,
      1
    )
  }
  return error
}

export const generateCloudflareProject = async (
  options: GenerateCloudflareProjectOptions = {}
): Promise<GenerateCloudflareProjectResult> => {
  const root = resolve(options.applicationRoot ?? process.cwd())
  const directory = resolveTarget(root, options.directory ?? DEFAULT_DIRECTORY)
  await assertApplicationRoot(root)
  await assertRealPath(root, directory)
  const targetInfo = await lstatOrNull(directory)
  if (targetInfo && !targetInfo.isDirectory()) {
    throw new ScaffoldError('DIRECTORY_CONFLICT', `${directory} exists and is not a directory.`)
  }
  const manifestPath = join(directory, MANIFEST_FILE)
  const name =
    options.name ??
    (await manifestFor(manifestPath))?.name ??
    applicationWorkerName((await applicationPackage(root)).name)
  assertWorkerName(name)
  const names = effectiveWorkerNames(name)
  const workspace = await workspaceRoot(root)
  const lockPaths = names
    .map((effective) => join(workspace, `.${effective}.payload-sanity-storage-init.lock`))
    .sort()
  const lockedPaths: Array<{ path: string; token: string }> = []
  const created: Created[] = []
  try {
    for (const lockPath of lockPaths) {
      const token = await acquireLock(lockPath, name, directory)
      lockedPaths.push({ path: lockPath, token })
    }
    await assertNoNameConflict(workspace, directory, names)
    const version = await packageVersion()
    const info = await lstatOrNull(directory)
    if (info && !info.isDirectory())
      throw new ScaffoldError('DIRECTORY_CONFLICT', `${directory} exists and is not a directory.`)
    const previous = info ? await manifestFor(manifestPath) : null
    const files = templates(name, version)
    if (!info || (await readdir(directory)).length === 0) {
      await ensureDirectory(root, directory, created)
      const hashes: Record<string, string> = {}
      const written: string[] = []
      for (const [path, content] of Object.entries(files)) {
        const file = join(directory, path)
        await ensureDirectory(directory, dirname(file), created)
        await writeNew(file, content, created)
        hashes[path] = sha256(content)
        written.push(file)
      }
      const secrets = await writeLocalSecrets(directory, created)
      if (secrets) written.push(secrets)
      const manifest: Manifest = {
        schemaVersion: 1,
        name,
        packageVersion: version,
        effectiveNames: names,
        files: hashes,
      }
      await writeNew(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, created)
      written.push(manifestPath)
      return { directory, name, written, customized: [], unchanged: false, legacy: false }
    }
    if (
      !previous ||
      previous.name !== name ||
      JSON.stringify(previous.effectiveNames) !== JSON.stringify(names)
    ) {
      throw new ScaffoldError(
        'DIRECTORY_CONFLICT',
        `${directory} is not an initialized project for "${name}". Choose another --dir, or rerun without --name to reuse the existing Worker.`
      )
    }
    const existingPaths = Object.keys(previous.files).sort()
    const legacy = existingPaths.includes('scripts/predeploy.mjs')
    if (!legacy && existingPaths.join('\0') !== Object.keys(files).sort().join('\0')) {
      throw new ScaffoldError(
        'SCAFFOLD_INCOMPLETE',
        `Manifest ${manifestPath} does not match this scaffold version. Inspect it before recovery.`
      )
    }
    const customized: string[] = []
    const missing: string[] = []
    for (const path of existingPaths) {
      const file = join(directory, path)
      resolveTarget(directory, path)
      await assertRealPath(directory, file)
      const fileInfo = await lstatOrNull(file)
      if (!fileInfo) {
        missing.push(path)
        continue
      }
      if (!fileInfo.isFile())
        throw new ScaffoldError(
          'SCAFFOLD_INCOMPLETE',
          `${file} is not a regular file. Inspect it before recovery.`
        )
      const current = sha256(await readFile(file))
      if (current !== previous.files[path]) customized.push(file)
    }
    const inspectExtras = async (path: string): Promise<string[]> => {
      const found: string[] = []
      for (const entry of await readdir(path, { withFileTypes: true })) {
        if (ignoredDirectories.has(entry.name) || /^\.(?:dev\.vars|env)(?:\.|$)/.test(entry.name))
          continue
        const fullPath = join(path, entry.name)
        if (entry.isSymbolicLink()) {
          throw new ScaffoldError(
            'INVALID_TARGET_PATH',
            `${fullPath} is a symbolic link; remove it only after checking its target.`
          )
        }
        if (entry.isDirectory()) found.push(...(await inspectExtras(fullPath)))
        else if (entry.isFile()) {
          const key = relative(directory, fullPath).split(sep).join('/')
          if (key !== MANIFEST_FILE && !(key in previous.files)) found.push(fullPath)
        }
      }
      return found
    }
    customized.push(...(await inspectExtras(directory)))
    const changed = [...missing]
    if (legacy && changed.length) {
      throw new ScaffoldError(
        'SCAFFOLD_INCOMPLETE',
        `The existing Worker is missing generated files: ${changed.join(', ')}. Restore them from version control before retrying.`
      )
    }
    for (const path of missing) {
      const file = join(directory, path)
      await ensureDirectory(directory, dirname(file), created)
      await writeNew(file, files[path]!, created)
    }
    const written = changed.map((path) => join(directory, path))
    if (!legacy && (await readFile(join(directory, '.gitignore'), 'utf8')) === GITIGNORE) {
      // Wrangler ignores .env files when .dev.vars exists.
      const existingEnv = (await readdir(directory)).some(
        (name) =>
          /^\.env(?:\.|$)/.test(name) &&
          name !== '.env.example' &&
          !/^\.env\.deploy(?:\.|$)/.test(name)
      )
      if (!existingEnv) {
        const secrets = await writeLocalSecrets(directory, created)
        if (secrets) written.push(secrets)
      }
    }
    if (changed.length) {
      const hashes = { ...previous.files }
      for (const path of changed) hashes[path] = sha256(files[path]!)
      const updated = { ...previous, packageVersion: version, files: hashes }
      await writeFile(manifestPath, `${JSON.stringify(updated, null, 2)}\n`)
    }
    if (changed.length) written.push(manifestPath)
    return { directory, name, written, customized, unchanged: written.length === 0, legacy }
  } catch (error) {
    await rollback(created)
    throw normalizeError(error)
  } finally {
    await Promise.all(
      lockedPaths.map(async ({ path, token }) => {
        const content = await readFile(path, 'utf8').catch(() => undefined)
        if (content && lockToken(content) === token) await rm(path, { force: true })
      })
    )
  }
}

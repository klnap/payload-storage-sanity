import { readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { ScaffoldError } from './errors.js'
import { effectiveEnvironmentName } from './naming.js'
import { stripJsonc } from './wranglerConfig.js'

/** Directories skipped by the workspace scans for Worker names and project extras. */
export const ignoredDirectories = new Set(['.git', '.next', '.turbo', '.wrangler', 'node_modules'])

export const wranglerNames = (value: unknown): string[] => {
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

export const tomlNames = (source: string): string[] => {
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

export const assertNoNameConflict = async (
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

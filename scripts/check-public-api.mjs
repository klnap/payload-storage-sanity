/**
 * Validates runtime public exports from dist against scripts/public-api.contract.json.
 * Type names are checked against the emitted declarations.
 * Run with Bun so extensionless dist imports resolve (bundler-first dist layout).
 */

import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { collectExportsFromDts, distTypesPath } from './public-types-snapshot-lib.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const contractPath = join(dirname(fileURLToPath(import.meta.url)), 'public-api.contract.json')

const SUBPATH_TO_DIST = {
  '.': 'dist/index.js',
  './server': 'dist/server.js',
  './admin': 'dist/admin/public.js',
  './admin/video': 'dist/admin/video.js',
  './client': 'dist/sanity/client/public.js',
  './folders': 'dist/sanity/folders/public.js',
  './upload-protocol': 'dist/upload-protocol.js',
  './cloudflare-transport': 'dist/cloudflare-transport.js',
  './cloudflare': 'dist/cloudflare.js',
  './consumers': 'dist/consumers/index.js',
  './consumers/next': 'dist/consumers/next/index.js',
  './consumers/next/loader': 'dist/consumers/next/loader.js',
}

function sortedUnique(arr) {
  return [...new Set(arr)].sort((a, b) => a.localeCompare(b))
}

function diffSets(label, expected, actual) {
  const missing = expected.filter((name) => !actual.includes(name))
  const extra = actual.filter((name) => !expected.includes(name))
  const lines = []
  if (missing.length) lines.push(`${label}: missing ${missing.join(', ')}`)
  if (extra.length) lines.push(`${label}: unexpected ${extra.join(', ')}`)
  return lines
}

function sourceFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return /\.(?:ts|tsx)$/.test(entry.name) ? [path] : []
  })
}

const contract = JSON.parse(readFileSync(contractPath, 'utf8'))
const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const errors = []
const expectedSubpaths = Object.keys(SUBPATH_TO_DIST)
const packageSubpaths = Object.keys(packageJson.exports).filter(
  (subpath) => subpath !== './styles/admin.css'
)
errors.push(...diffSets('package exports', expectedSubpaths, packageSubpaths))
errors.push(...diffSets('public API contract entries', expectedSubpaths, Object.keys(contract)))

for (const path of sourceFiles(join(root, 'src'))) {
  const source = readFileSync(path, 'utf8')
  for (const [, subpath, name] of source.matchAll(
    /@klnap\/payload-storage-sanity(\/admin(?:\/video)?)#([\w$]+)/g
  )) {
    const exportContract =
      subpath === '/admin/video' ? contract['./admin/video'] : contract['./admin']
    if (!(exportContract?.runtime ?? []).includes(name)) {
      errors.push(
        `admin import path ${name}: referenced in ${path.slice(root.length + 1)} but missing from ./admin exports`
      )
    }
  }
}

for (const subpath of Object.keys(SUBPATH_TO_DIST)) {
  const entry = contract[subpath]
  if (!entry) {
    errors.push(`${subpath}: missing contract entry`)
    continue
  }

  const distFile = join(root, SUBPATH_TO_DIST[subpath])
  let mod
  try {
    mod = await import(pathToFileURL(distFile).href)
  } catch (err) {
    errors.push(`${subpath}: failed to import ${SUBPATH_TO_DIST[subpath]}: ${err.message}`)
    continue
  }

  const hasDefault = 'default' in mod && mod.default !== undefined
  if (Boolean(entry.default) !== hasDefault) {
    errors.push(`${subpath}: default export expected=${entry.default} actual=${hasDefault}`)
  }

  const actualRuntime = sortedUnique(Object.keys(mod).filter((key) => key !== 'default'))
  const expectedRuntime = sortedUnique(entry.runtime ?? [])
  errors.push(...diffSets(`${subpath} runtime`, expectedRuntime, actualRuntime))

  const expectedTypes = sortedUnique(entry.types ?? [])
  const actualTypes = sortedUnique(
    collectExportsFromDts(distTypesPath(root, packageJson, subpath))
      .filter(({ kind }) => kind === 'type')
      .map(({ name }) => name)
  )
  errors.push(...diffSets(`${subpath} types`, expectedTypes, actualTypes))
}

if (process.env.PSS_UPDATE_PUBLIC_API_CONTRACT === '1') {
  console.error(
    'PSS_UPDATE_PUBLIC_API_CONTRACT is not implemented; edit public-api.contract.json intentionally.'
  )
  process.exit(1)
}

if (errors.length > 0) {
  console.error(errors.join('\n'))
  process.exit(1)
}

console.log(
  `public API contract OK (${Object.keys(SUBPATH_TO_DIST).length} subpaths, runtime from dist)`
)

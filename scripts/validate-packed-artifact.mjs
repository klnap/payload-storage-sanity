import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * @param {string} tgzPath absolute path to `bun pm pack` tarball
 * @returns {string[]} error messages (empty if valid)
 */
export function validatePackedTarball(tgzPath) {
  const errors = []
  const files = execFileSync('tar', ['-tzf', tgzPath], { encoding: 'utf8' }).trim().split('\n')
  const invalidPath = (file) => {
    const segments = file.split('/')
    return (
      !file.startsWith('package/') ||
      file.includes('\\') ||
      segments.some((segment) => segment === '' || segment === '.' || segment === '..')
    )
  }
  const allowedFile = (file) =>
    !invalidPath(file) &&
    ([
      'package/package.json',
      'package/README.md',
      'package/CHANGELOG.md',
      'package/PERFORMANCE.md',
      'package/SECURITY.md',
      'package/LICENSE',
      'package/docs/assets/media-gallery.png',
      'package/docs/assets/media-selection.png',
      'package/docs/assets/media-detail.png',
    ].includes(file) ||
      /^package\/dist\/.+$/.test(file))
  const unexpectedFile = files.find((file) => !allowedFile(file))
  if (unexpectedFile) errors.push(`unexpected or unsafe packed file: ${unexpectedFile}`)
  const verboseEntries = execFileSync('tar', ['-tvzf', tgzPath], { encoding: 'utf8' })
    .trim()
    .split('\n')
  if (verboseEntries.some((entry) => entry[0] !== '-')) {
    errors.push('packed artifacts may contain only regular files')
  }

  const pkgJsonRaw = execFileSync('tar', ['-xOzf', tgzPath, 'package/package.json'], {
    encoding: 'utf8',
  })
  const packed = JSON.parse(pkgJsonRaw)
  const source = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'))
  if (packed.name !== source.name || packed.version !== source.version) {
    errors.push('packed package name/version must match package.json')
  }
  if (packed.repository?.url !== source.repository?.url) {
    errors.push('packed repository metadata must match package.json')
  }
  for (const name of ['@sanity/client', 'next-video', 'player.style']) {
    if (
      !packed.dependencies?.[name] ||
      packed.peerDependencies?.[name] ||
      packed.peerDependenciesMeta?.[name]
    ) {
      errors.push(`${name} must ship as a regular dependency without a host peer requirement`)
    }
  }
  for (const file of [
    'package/package.json',
    'package/README.md',
    'package/CHANGELOG.md',
    'package/PERFORMANCE.md',
    'package/SECURITY.md',
    'package/LICENSE',
    'package/docs/assets/media-gallery.png',
    'package/docs/assets/media-selection.png',
    'package/docs/assets/media-detail.png',
  ]) {
    if (!files.includes(file)) errors.push(`required package file is missing: ${file}`)
  }

  for (const [subpath, entry] of Object.entries(packed.exports ?? {})) {
    const targets =
      typeof entry === 'string'
        ? [entry]
        : Object.values(entry).filter((value) => typeof value === 'string')
    if (!targets.length) errors.push(`${subpath}: packed export has no string targets`)
    for (const target of targets) {
      if (!target.startsWith('./dist/')) {
        errors.push(`${subpath}: packed export must point at dist, got ${target}`)
        continue
      }
      try {
        execFileSync('tar', ['-xOzf', tgzPath, `package/${target.slice(2)}`], {
          stdio: 'ignore',
        })
      } catch {
        errors.push(`${subpath}: packed export target missing: ${target}`)
      }
    }
  }

  for (const target of [packed.main, packed.types].filter((value) => typeof value === 'string')) {
    if (!target.startsWith('./dist/')) errors.push(`packed ${target} metadata must point at dist`)
  }

  if (packed.publishConfig?.exports) {
    errors.push('packed manifest must not rely on publishConfig.exports (unsupported by npm)')
  }

  for (const file of files.filter(
    (path) => path.startsWith('package/dist/') && path.endsWith('.js')
  )) {
    const js = execFileSync('tar', ['-xOzf', tgzPath, file], { encoding: 'utf8' })
    if (js.includes('@/')) errors.push(`${file} still contains @/ aliases`)
  }

  return errors
}

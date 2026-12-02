/**
 * Ensures packed package.json marks CSS as side-effectful (webpack/Turbopack tree-shaking).
 * Set PSS_CSS_WEBPACK=1 for the production webpack bundle (CI: `bun run check:css-side-effects`).
 */
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validatePackedTarball } from './validate-packed-artifact.mjs'

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const generatedRoot = join(packageRoot, '.test-output')
const fixtureSource = join(packageRoot, 'scripts', 'css-sidefx-fixture')

function assertCssSideEffectsInPackageJson(pkg) {
  const se = pkg.sideEffects
  if (se === false) {
    return 'package.json sideEffects must not be false when exporting ./styles/admin.css'
  }
  if (se === true) {
    return null
  }
  if (!Array.isArray(se) || se.length === 0) {
    return 'package.json sideEffects should list **/*.css (or equivalent) for the admin CSS export'
  }
  const joined = se.join(' ')
  if (!/\.css/.test(joined)) {
    return 'package.json sideEffects array must include a *.css pattern'
  }
  return null
}

function runWebpackCssRetentionCheck(tgzPath, fixtureDir) {
  for (const file of ['entry.js', 'webpack.config.cjs']) {
    copyFileSync(join(fixtureSource, file), join(fixtureDir, file))
  }
  const installedPackage = join(fixtureDir, 'node_modules', '@klnap', 'payload-storage-sanity')
  mkdirSync(installedPackage, { recursive: true })
  execFileSync(
    'tar',
    ['-xzf', tgzPath, '-C', installedPackage, '--strip-components=1', 'package'],
    { stdio: 'inherit' }
  )

  // Bun hoists binaries to the workspace root, so fall back to it when the package has none.
  const localWebpack = join(packageRoot, 'node_modules', '.bin', 'webpack')
  const webpackBin = existsSync(localWebpack)
    ? localWebpack
    : join(packageRoot, '..', '..', 'node_modules', '.bin', 'webpack')
  execFileSync(webpackBin, ['--config', 'webpack.config.cjs'], {
    cwd: fixtureDir,
    stdio: 'inherit',
  })

  const bundle = readFileSync(join(fixtureDir, 'out', 'bundle.js'), 'utf8')
  if (!/\.pss-/.test(bundle)) {
    throw new Error('CSS missing from production webpack bundle')
  }
  console.log('[verify-css-side-effects] Production webpack bundle retains admin CSS.')
}

mkdirSync(generatedRoot, { recursive: true })
const workDir = mkdtempSync(join(generatedRoot, 'pss-css-'))
try {
  const tarballArg = process.argv.indexOf('--tarball')
  const requestedTarball = tarballArg === -1 ? undefined : process.argv[tarballArg + 1]
  if (tarballArg !== -1 && !requestedTarball) throw new Error('--tarball requires a tarball path')
  const tgzPath = requestedTarball
    ? isAbsolute(requestedTarball)
      ? requestedTarball
      : resolve(packageRoot, requestedTarball)
    : (() => {
        const output = execFileSync('npm', ['pack', '--pack-destination', workDir, '--json'], {
          cwd: packageRoot,
          encoding: 'utf8',
        })
        const result = JSON.parse(output)
        const pack = Array.isArray(result) ? result[0] : Object.values(result)[0]
        if (!pack?.filename) throw new Error('npm pack did not produce a tarball')
        return join(workDir, pack.filename)
      })()
  if (!existsSync(tgzPath)) throw new Error(`Packed tarball does not exist: ${tgzPath}`)
  const packErrors = validatePackedTarball(tgzPath)
  if (packErrors.length) throw new Error(packErrors.join('\n'))

  const packedJson = execFileSync('tar', ['-xOf', tgzPath, 'package/package.json'], {
    encoding: 'utf8',
  })
  const sideEffectsError = assertCssSideEffectsInPackageJson(JSON.parse(packedJson))
  if (sideEffectsError) throw new Error(sideEffectsError)
  console.log('[verify-css-side-effects] Packed package.json marks CSS as side-effectful.')

  if (process.env.PSS_CSS_WEBPACK === '1') {
    runWebpackCssRetentionCheck(tgzPath, workDir)
  }
} finally {
  rmSync(workDir, { recursive: true, force: true })
}

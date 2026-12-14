import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validatePackedTarball } from './validate-packed-artifact.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const consumersRoot = join(root, 'release-consumers')

/** @type {{ id: string, nextBuild?: boolean, requiresPostgres?: boolean }[]} */
const FIXTURES = [
  { id: 'payload-main' },
  { id: 'payload-postgres', requiresPostgres: true },
  { id: 'client-only' },
  { id: 'admin' },
  { id: 'next-app', nextBuild: true },
  { id: 'next-asset-mapping' },
]
const fixtureArg = process.argv.indexOf('--fixture')
const requestedFixture = fixtureArg === -1 ? undefined : process.argv[fixtureArg + 1]
const tarballArg = process.argv.indexOf('--tarball')
const requestedTarball = tarballArg === -1 ? undefined : process.argv[tarballArg + 1]
const postgresURL =
  process.env.PSS_POSTGRES_CONSUMER_DATABASE_URL?.trim() ??
  process.env.PAYLOAD_STORAGE_SANITY_TEST_DATABASE_URL?.trim()
if (postgresURL) process.env.PSS_POSTGRES_CONSUMER_DATABASE_URL = postgresURL
const requirePostgres = process.env.PSS_REQUIRE_POSTGRES_CONSUMER === '1'
if (requirePostgres && !postgresURL) {
  throw new Error('PSS_POSTGRES_CONSUMER_DATABASE_URL is required for CI release qualification')
}
const requestedDefinition = FIXTURES.find(({ id }) => id === requestedFixture)
if (requestedFixture && !requestedDefinition) {
  throw new Error(`Unknown release consumer fixture: ${requestedFixture}`)
}
if (tarballArg !== -1 && !requestedTarball) {
  throw new Error('--tarball requires a tarball path')
}
if (requestedDefinition?.requiresPostgres && !postgresURL) {
  throw new Error(`${requestedFixture} requires PSS_POSTGRES_CONSUMER_DATABASE_URL`)
}
const eligibleFixtures = FIXTURES.filter(({ requiresPostgres }) => !requiresPostgres || postgresURL)
const fixtures = requestedFixture
  ? eligibleFixtures.filter(({ id }) => id === requestedFixture)
  : eligibleFixtures
function safeChildEnvironment(overrides = {}) {
  const env = { ...process.env }
  for (const key of ['SANITY_API_TOKEN', 'SANITY_UPLOAD_SECRET', 'NPM_TOKEN', 'NODE_AUTH_TOKEN']) {
    delete env[key]
  }
  return { ...env, ...overrides }
}

function run(args, cwd, overrides = {}) {
  execFileSync('bun', args, { cwd, stdio: 'inherit', env: safeChildEnvironment(overrides) })
}

function installFixture(cwd) {
  execFileSync('npm', ['install', '--strict-peer-deps', '--no-audit', '--no-fund'], {
    cwd,
    stdio: 'inherit',
    env: safeChildEnvironment(),
  })
  const { packages } = JSON.parse(readFileSync(join(cwd, 'package-lock.json'), 'utf8'))
  const payload = packages['node_modules/payload'].version
  for (const [path, entry] of Object.entries(packages)) {
    const name = path.split('node_modules/').at(-1)
    if (name !== 'payload' && !name.startsWith('@payloadcms/')) continue
    if (path !== `node_modules/${name}` || entry.version !== payload) {
      throw new Error(`Expected one copy of ${name}@${payload}, found ${path}@${entry.version}`)
    }
  }
}

function packTarball(destDir) {
  const output = execFileSync('npm', ['pack', '--pack-destination', destDir, '--json'], {
    cwd: root,
    encoding: 'utf8',
    env: process.env,
  })
  const result = JSON.parse(output)
  const pack = Array.isArray(result) ? result[0] : Object.values(result)[0]
  if (!pack?.filename) throw new Error('npm pack did not produce a tarball')
  return join(destDir, pack.filename)
}

function persistVerifiedArtifact(tgzPath) {
  const artifactDir = process.env.PSS_RELEASE_ARTIFACT_DIR?.trim()
  if (!artifactDir) return

  mkdirSync(artifactDir, { recursive: true })
  const name = basename(tgzPath)
  const artifactPath = join(artifactDir, name)
  copyFileSync(tgzPath, artifactPath)
  const sha256 = createHash('sha256').update(readFileSync(artifactPath)).digest('hex')
  writeFileSync(join(artifactDir, `${name}.sha256`), `${sha256}  ${name}\n`)
  const metadata = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  writeFileSync(
    join(artifactDir, 'qualification.json'),
    `${JSON.stringify(
      {
        package: metadata.name,
        version: metadata.version,
        fixtures: fixtures.map(({ id }) => id),
        tarball: name,
        sha256,
        revision: process.env.GITHUB_SHA ?? null,
      },
      null,
      2
    )}\n`
  )
}

function prepareFixtureWorkdir(fixtureId, tgzPath) {
  const src = join(consumersRoot, fixtureId)
  const workDir = mkdtempSync(join(tmpdir(), `pss-matrix-${fixtureId}-`))
  cpSync(src, workDir, {
    recursive: true,
    filter: (path) => !path.split('/').includes('node_modules'),
  })
  const pkgPath = join(workDir, 'package.json')
  const pkgRaw = readFileSync(pkgPath, 'utf8').replaceAll('__PSS_TARBALL__', tgzPath)
  writeFileSync(pkgPath, pkgRaw)
  return workDir
}

if (!requestedTarball && !process.argv.includes('--use-dist')) {
  console.log('release matrix: build dist')
  run(['run', 'build:dist'], root)
}

const packDir = requestedTarball ? undefined : mkdtempSync(join(tmpdir(), 'pss-matrix-pack-'))
let tgzPath
try {
  tgzPath = requestedTarball
    ? isAbsolute(requestedTarball)
      ? requestedTarball
      : resolve(root, requestedTarball)
    : packTarball(packDir)
  const packErrors = validatePackedTarball(tgzPath)
  if (packErrors.length > 0) {
    throw new Error(packErrors.join('\n'))
  }
  console.log(`release matrix: packed ${tgzPath}`)

  for (const fixture of fixtures) {
    const workDir = prepareFixtureWorkdir(fixture.id, tgzPath)
    try {
      console.log(`\n=== fixture: ${fixture.id} ===`)
      installFixture(workDir)
      run(['run', 'typecheck'], workDir)
      if (fixture.nextBuild) {
        run(['run', 'build'], workDir)
      }
      run(['run', 'smoke'], workDir)
      if (fixture.id === 'payload-postgres' && process.env.PSS_LIVE_SANITY === '1') {
        run(['live-sanity.mjs'], workDir, {
          SANITY_API_TOKEN: process.env.SANITY_API_TOKEN,
          SANITY_PROJECT_ID: process.env.SANITY_PROJECT_ID,
          SANITY_DATASET: process.env.SANITY_DATASET,
          SANITY_API_VERSION: process.env.SANITY_API_VERSION,
        })
      }
      console.log(`fixture ${fixture.id}: OK`)
    } finally {
      rmSync(workDir, { recursive: true, force: true })
    }
  }
  persistVerifiedArtifact(tgzPath)
} finally {
  if (packDir) rmSync(packDir, { recursive: true, force: true })
}

console.log('\nrelease matrix: all fixtures passed')

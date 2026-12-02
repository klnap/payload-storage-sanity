import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { build } from 'esbuild'

const root = resolve(import.meta.dirname, '..')
const sha256 = (value) => createHash('sha256').update(value).digest('hex')
const exceptionPath = resolve(root, 'security/exceptions/0.5.0.json')
const exceptionRaw = readFileSync(exceptionPath, 'utf8')
const approvedExceptionSha256 = 'c96982a3335d27252827e4cde2e3858b42cae0db80f1fcd92953ae1fc5e7978e'
if (sha256(exceptionRaw) !== approvedExceptionSha256)
  throw new Error('Security exception does not match the reviewed release authorization')
const exception = JSON.parse(exceptionRaw)

function audit(args, expected) {
  const result = spawnSync('bun', ['audit', '--json', ...args], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
  if (result.error) throw result.error
  if (result.stderr) throw new Error(`Audit emitted unexpected stderr: ${result.stderr}`)
  if (result.status !== expected.exitCode)
    throw new Error(`Audit exit code changed (${result.status})`)
  const report = JSON.parse(result.stdout)
  const findings = Object.entries(report)
    .flatMap(([name, entries]) =>
      entries.map((finding) => ({
        package: name,
        id: finding.url?.split('/').at(-1),
        severity: finding.severity,
        title: finding.title,
        vulnerable_versions: finding.vulnerable_versions,
      }))
    )
    .sort((a, b) => a.id.localeCompare(b.id) || a.package.localeCompare(b.package))
  if (sha256(JSON.stringify(findings)) !== expected.findingsSha256)
    throw new Error('Normalized advisories differ from the approved inventory')
  const high = findings
    .filter((finding) => finding.severity === 'high')
    .map(({ id, package: name }) => `${id}:${name}`)
    .sort()
  if (JSON.stringify(high) !== JSON.stringify([...expected.high].sort()))
    throw new Error('High-severity advisory inventory changed')
  if (findings.some((finding) => finding.severity === 'critical'))
    throw new Error('Critical security findings are not permitted')
}

async function main() {
  const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
  if (
    manifest.name !== exception.package ||
    ![exception.sourceVersion, exception.releaseVersion].includes(manifest.version)
  ) {
    throw new Error('Exception does not apply to this package version')
  }
  if (process.env.SECURITY_EXCEPTION_RELEASE !== exception.releaseVersion)
    throw new Error('Release exception is not explicitly enabled')
  const now = Date.now()
  const approvedAt = Date.parse(exception.approvedAt)
  const expiresAt = Date.parse(exception.expiresAt)
  if (
    !Number.isFinite(approvedAt) ||
    !Number.isFinite(expiresAt) ||
    approvedAt > now ||
    expiresAt <= now ||
    expiresAt - approvedAt > 14 * 86400000
  ) {
    throw new Error('Exception is expired or exceeds its 14-day authorization')
  }
  if (sha256(readFileSync(resolve(root, 'bun.lock'))) !== exception.lockSha256)
    throw new Error('Dependency lock changed; exception is invalid')
  const manifestForPin = { ...manifest, version: exception.sourceVersion }
  if (sha256(`${JSON.stringify(manifestForPin, null, 2)}\n`) !== exception.manifestSha256)
    throw new Error('Package manifest changed; exception is invalid')
  for (const profile of ['all', 'production']) {
    const evidence = exception.audit[profile]
    const baseline = readFileSync(resolve(root, evidence.evidencePath))
    if (sha256(baseline) !== evidence.evidenceSha256)
      throw new Error(`Retained ${profile} audit evidence changed`)
  }

  const changesets = exception.changesets
  if (manifest.version === exception.sourceVersion) {
    const names = readdirSync(resolve(root, '.changeset'))
      .filter((name) => name.endsWith('.md') && name !== 'README.md')
      .sort()
    if (JSON.stringify(names) !== JSON.stringify([...changesets.files].sort()))
      throw new Error('Changeset inventory differs from the authorized release')
    const changesetDigest = sha256(
      names
        .map((name) => `${name}\0${readFileSync(resolve(root, '.changeset', name), 'utf8')}`)
        .join('\0')
    )
    if (changesetDigest !== changesets.contentSha256)
      throw new Error('Changeset content differs from the authorized release')
    const status = spawnSync('bun', ['run', 'changeset', 'status', '--verbose'], {
      cwd: root,
      encoding: 'utf8',
    })
    const statusOutput = `${status.stdout ?? ''}\n${status.stderr ?? ''}`
    if (status.error) throw status.error
    if (status.status !== 0)
      throw new Error(`Changesets status failed (${status.status}): ${statusOutput.slice(0, 2000)}`)
    if (!statusOutput.includes(exception.releaseVersion))
      throw new Error(
        `Changesets no longer proposes the authorized release: ${statusOutput.slice(0, 2000)}`
      )
  } else if (
    !readFileSync(resolve(root, 'CHANGELOG.md'), 'utf8').includes(`## ${exception.releaseVersion}`)
  ) {
    throw new Error('Versioned release changelog does not contain the authorized release')
  } else if (
    readdirSync(resolve(root, '.changeset')).some(
      (name) => name.endsWith('.md') && name !== 'README.md'
    )
  ) {
    throw new Error('Versioned release still contains unconsumed Changesets')
  }

  const lock = Bun.JSONC.parse(readFileSync(resolve(root, 'bun.lock'), 'utf8'))
  const packages = lock.packages
  const version = (key, name) => {
    const value = packages[key]?.[0]
    return typeof value === 'string' && value.startsWith(`${name}@`)
      ? value.slice(name.length + 1)
      : undefined
  }
  if (
    manifest.devDependencies?.['next-video'] !== '2.8.3' ||
    version('next-video', 'next-video') !== '2.8.3' ||
    version('@vercel/blob', '@vercel/blob') !== '2.9.0' ||
    version('@vercel/oidc', '@vercel/oidc') !== '3.8.10' ||
    version('@vercel/cli-config', '@vercel/cli-config') !== '0.3.1' ||
    version('zod', 'zod') !== '4.1.11' ||
    version('miniflare', 'miniflare') !== '5.20261123.1-beta' ||
    version('miniflare/ws', 'ws') !== '8.21.0'
  )
    throw new Error('Approved dependency versions changed')
  if (
    packages['@vercel/blob']?.[2]?.dependencies?.['@vercel/oidc'] !== '^3.6.1' ||
    packages['@vercel/oidc']?.[2]?.dependencies?.['@vercel/cli-config'] !== '0.3.1' ||
    packages['@vercel/cli-config']?.[2]?.dependencies?.zod !== '4.1.11' ||
    packages.miniflare?.[2]?.dependencies?.ws !== '8.21.0'
  )
    throw new Error('Approved dependency paths changed')

  for (const entry of [
    'next-video/dist/components/players/default-player.js',
    'next-video/dist/components/players/background-player.js',
  ]) {
    const result = await build({
      absWorkingDir: root,
      entryPoints: [entry],
      bundle: true,
      write: false,
      platform: 'browser',
      format: 'esm',
      metafile: true,
    })
    const inputs = Object.keys(result.metafile.inputs)
    if (
      inputs.some((input) =>
        /node_modules\/(?:@vercel\/(?:blob|oidc|cli-config)|zod)\//u.test(input)
      )
    ) {
      throw new Error(`Supported browser player now reaches the approved Zod dependency: ${entry}`)
    }
  }

  audit([], exception.audit.all)
  audit(['--production'], exception.audit.production)
  console.log(
    `Validated exact ${exception.releaseVersion} security inventory. The consumer graph still contains ${exception.consumerHighAdvisory}; this is a time-limited exception, not a clean audit.`
  )
}

try {
  await main()
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Release security validation failed')
  process.exitCode = 1
}

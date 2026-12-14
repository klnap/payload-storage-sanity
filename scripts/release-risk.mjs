import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const sha = (data) => createHash('sha256').update(data).digest('hex')

// Order is not significant for either advisory map or for lists of paths and findings.
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical).sort()
  if (value && typeof value === 'object') {
    return JSON.stringify(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])])
    )
  }
  return value
}

const reports = {
  bun: 'e9b71404f75dc7dc50714ee59db34f88fff3747a6ea1991f41d216f50f8816aa',
  npm: '62dc7a9ae0380c78c642794450843e78dfd0665577147fcdc00cd6e7a767ba73',
}

export function checkScope() {
  const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
  if (
    pkg.name !== '@klnap/payload-storage-sanity' ||
    pkg.version !== '0.7.0' ||
    readdirSync(resolve(root, '.changeset')).some(
      (file) => file.endsWith('.md') && file !== 'README.md'
    ) ||
    Date.now() >= Date.parse('2026-12-21T00:00:00Z')
  )
    throw new Error('0.7.0 risk decision unavailable or expired')
  const paths = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0')
  const files = paths.filter((p) => p && p !== 'scripts/release-risk.mjs')
  const digest = sha(JSON.stringify(files.map((p) => [p, sha(readFileSync(resolve(root, p)))])))
  if (digest !== 'db7e14a9ff0dad8d91455eb30e961d83267ed0d533f521998f5e3c7266bbf4a4')
    throw new Error(`Reviewed release inputs changed: ${digest}`)
}

export function assess(profile, report, status) {
  const npm = profile === 'npm'
  if (
    !report ||
    typeof report !== 'object' ||
    Array.isArray(report) ||
    (npm && (report.auditReportVersion !== 2 || !report.vulnerabilities || report.error))
  ) {
    throw new Error('Invalid audit report')
  }
  if (
    status === 0 &&
    (npm
      ? report.metadata?.vulnerabilities?.total === 0 &&
        Object.keys(report.vulnerabilities).length === 0
      : Object.keys(report).length === 0)
  )
    return
  console.error(JSON.stringify(report))
  const digest = sha(JSON.stringify(canonical(report)))
  if (status !== 1 || digest !== reports[profile])
    throw new Error(`Unreviewed audit or command failure: ${digest}`)
  checkScope()
  console.warn(
    profile +
      ' audit has known findings. Applying the 0.7.0 decision through 2026-12-20 UTC. See SECURITY.md.'
  )
}

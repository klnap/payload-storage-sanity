import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { build } from 'esbuild'

const root = resolve(import.meta.dirname, '..')

async function audit(profile, args) {
  const result = spawnSync('bun', ['audit', '--json', ...args], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
  if (result.error) throw result.error
  if (result.stderr) throw new Error(`${profile} audit: ${result.stderr}`)
  const report = JSON.parse(result.stdout)
  if (
    result.status !== 0 ||
    !report ||
    typeof report !== 'object' ||
    Array.isArray(report) ||
    Object.keys(report).length !== 0
  ) {
    throw new Error(`${profile} audit failed (exit ${result.status}): ${result.stdout}`)
  }
}

async function checkPlayerIsolation() {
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
        /node_modules\/(?:@vercel\/(?:blob|oidc|cli-config)|zod|minimatch)\//u.test(input)
      )
    ) {
      throw new Error(`Browser player includes a provider dependency: ${entry}`)
    }
  }
}

if (process.env.SECURITY_EXCEPTION_RELEASE !== undefined) {
  throw new Error('No security exception is enabled for this release.')
}

// Run both audits even if one fails. Only an empty advisory map and exit code zero pass.
const checks = await Promise.allSettled([
  checkPlayerIsolation(),
  audit('Workspace', []),
  audit('Production', ['--production']),
])
for (const check of checks) {
  if (check.status === 'rejected') {
    console.error(check.reason)
    process.exitCode = 1
  }
}

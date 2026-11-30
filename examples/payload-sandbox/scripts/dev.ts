import { resolve } from 'node:path'
import { syncPluginDist } from './sync-plugin-dist'

const sandboxDir = resolve(import.meta.dir, '..')
const repositoryRoot = resolve(sandboxDir, '../..')

async function run(label: string, command: string[], cwd: string) {
  process.stdout.write(`\n[sandbox] ${label}\n`)
  const child = Bun.spawn(command, {
    cwd,
    stdin: 'inherit',
    stdout: 'inherit',
    stderr: 'inherit',
  })
  const exitCode = await child.exited

  if (exitCode !== 0) {
    throw new Error(`${label} failed with exit code ${exitCode}`)
  }
}

try {
  await run('Build the local plugin package', ['bun', 'run', 'build'], repositoryRoot)
  // The live sync copies dist only. Bun must refresh the file dependency when
  // the plugin adds or changes dependencies.
  await run('Refresh sandbox dependencies', ['bun', 'install'], sandboxDir)
  await syncPluginDist(repositoryRoot, sandboxDir)
  await run(
    'Start PostgreSQL in Docker and wait until it is healthy',
    ['docker', 'compose', 'up', '-d', '--wait', '--wait-timeout', '90', 'postgres'],
    sandboxDir
  )
  await run('Generate the Payload import map and types', ['bun', 'run', 'setup'], sandboxDir)
  process.stdout.write('\n[sandbox] Start the live plugin watcher and Payload locally\n')
  const watcher = Bun.spawn(['bun', 'scripts/watch-plugin.ts'], {
    cwd: sandboxDir,
    stdin: 'inherit',
    stdout: 'inherit',
    stderr: 'inherit',
  })
  const app = Bun.spawn(['bun', 'run', 'dev:local'], {
    cwd: sandboxDir,
    stdin: 'inherit',
    stdout: 'inherit',
    stderr: 'inherit',
  })
  const exitCode = await app.exited
  watcher.kill()
  await watcher.exited
  if (exitCode !== 0) {
    throw new Error(`Payload dev server failed with exit code ${exitCode}`)
  }
} catch (error) {
  process.stderr.write(`\n[sandbox] ${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
}

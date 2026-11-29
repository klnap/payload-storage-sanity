import { resolve } from 'node:path'

const sandboxDir = import.meta.dir.replaceAll('\\', '/')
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
  await run(
    'Start PostgreSQL in Docker and wait until it is healthy',
    ['docker', 'compose', 'up', '-d', '--wait', '--wait-timeout', '90', 'postgres'],
    sandboxDir
  )
  await run('Generate the Payload import map and types', ['bun', 'run', 'setup'], sandboxDir)
  await run('Start Payload locally', ['bun', 'run', 'dev:local'], sandboxDir)
} catch (error) {
  process.stderr.write(`\n[sandbox] ${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
}

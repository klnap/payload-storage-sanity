import { watch } from 'node:fs'
import { resolve } from 'node:path'

const repositoryRoot = resolve(import.meta.dir, '../../..')
const source = resolve(repositoryRoot, 'src')
let rebuildTimer: ReturnType<typeof setTimeout> | undefined
let building = false
let rebuildRequested = false

async function rebuild() {
  if (building) {
    rebuildRequested = true
    return
  }

  building = true
  do {
    rebuildRequested = false
    process.stdout.write('\n[sandbox] Rebuilding the plugin admin code…\n')
    const child = Bun.spawn(['bun', 'run', 'build:dist'], {
      cwd: repositoryRoot,
      stdin: 'inherit',
      stdout: 'inherit',
      stderr: 'inherit',
    })
    const exitCode = await child.exited
    if (exitCode !== 0) {
      process.stderr.write(`[sandbox] Plugin rebuild failed (exit code ${exitCode}).\n`)
    }
  } while (rebuildRequested)
  building = false
}

watch(source, { recursive: true }, () => {
  if (rebuildTimer) clearTimeout(rebuildTimer)
  rebuildTimer = setTimeout(() => void rebuild(), 200)
})

process.stdout.write('[sandbox] Watching src/ for live plugin updates.\n')

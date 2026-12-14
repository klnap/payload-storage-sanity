import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const appDir = resolve(import.meta.dir, '..')
const sandboxEnvPath = resolve(appDir, '../payload-sandbox/.env.local')
const port = String(process.env.NEXT_CONSUMER_PORT ?? '4800')
const envFile = await readFile(sandboxEnvPath, 'utf8').catch(() => {
  throw new Error(
    'Run `bun run dev` from the package root first. It starts Payload and creates the sandbox .env.local file.'
  )
})

const sandboxEnv = Object.fromEntries(
  envFile
    .split(/\r?\n/)
    .filter((line) => line.trim() && !line.trimStart().startsWith('#') && line.includes('='))
    .map((line) => {
      const separator = line.indexOf('=')
      const name = line.slice(0, separator).trim()
      let value = line.slice(separator + 1).trim()
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1)
      }
      return [name, value]
    })
)

const payloadOrigin =
  process.env.PAYLOAD_SERVER_URL ?? sandboxEnv.PAYLOAD_SERVER_URL ?? 'http://127.0.0.1:4700'
const previewUrl = new URL('/api/globals/frontend-playground?depth=1&locale=en', payloadOrigin)
let nextNoticeAt = Date.now() + 15_000

process.stdout.write('Waiting for Payload to serve the Frontend Playground…\n')
while (true) {
  const response = await fetch(previewUrl, { signal: AbortSignal.timeout(5_000) }).catch(
    () => undefined
  )
  await response?.body?.cancel().catch(() => undefined)
  if (response?.ok) break
  if (response?.status === 401 || response?.status === 403) {
    throw new Error(`Payload denied access to Frontend Playground (HTTP ${response.status}).`)
  }
  if (Date.now() >= nextNoticeAt) {
    process.stdout.write(
      `Payload is not ready yet (${response?.status ?? 'no response'}); checking again…\n`
    )
    nextNoticeAt = Date.now() + 15_000
  }
  await delay(1_000)
}

const child = spawn('bun', ['run', 'next', 'dev', '--hostname', '127.0.0.1', '--port', port], {
  cwd: appDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    NEXT_DIST_DIR: process.env.NEXT_DIST_DIR ?? '.next',
    PAYLOAD_SANITY_PROCESSING:
      process.env.PAYLOAD_SANITY_PROCESSING ?? sandboxEnv.PAYLOAD_SANITY_PROCESSING ?? 'browser',
    PAYLOAD_SERVER_URL: payloadOrigin,
  },
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => child.kill(signal))
}

child.once('error', (error) => {
  process.stderr.write(`Could not start the Next.js consumer: ${error.message}\n`)
  process.exitCode = 1
})
child.once('close', (code) => {
  process.exitCode = code ?? 1
})

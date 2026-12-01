import { spawn } from 'node:child_process'
import { chmod, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readCloudflareTransport, requireSanityUploadSettings } from '../src/cloudflareEnv'

const transport = readCloudflareTransport()
if (!transport) {
  throw new Error('Set SANITY_UPLOAD_WORKER_URL and SANITY_UPLOAD_SECRET in .env.local first.')
}
const { token } = requireSanityUploadSettings()
const { hostname, port } = new URL(transport.endpoint)
const directory = fileURLToPath(new URL('../workers/payload-sanity-storage/', import.meta.url))
const envFile = resolve(directory, '.dev.vars')
await writeFile(
  envFile,
  `SANITY_API_TOKEN=${JSON.stringify(token)}\nSANITY_UPLOAD_SECRET=${JSON.stringify(transport.secret)}\n`,
  { mode: 0o600 }
)
await chmod(envFile, 0o600)

const env = { ...process.env }
delete env.SANITY_API_TOKEN
delete env.SANITY_UPLOAD_SECRET
const child = spawn(process.execPath, ['run', 'dev', '--local', '--ip', hostname, '--port', port], {
  cwd: directory,
  env,
  stdio: 'inherit',
})
child.on('error', () => {
  process.stderr.write('Could not start the local upload Worker.\n')
  process.exitCode = 1
})
child.on('exit', (code) => {
  process.exitCode = code ?? 1
})

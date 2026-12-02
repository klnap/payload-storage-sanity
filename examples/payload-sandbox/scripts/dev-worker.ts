import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { readCloudflareTransport, requireSanityUploadSettings } from '../src/cloudflareEnv'

const transport = readCloudflareTransport()
if (!transport) {
  throw new Error('Set SANITY_UPLOAD_WORKER_URL and SANITY_UPLOAD_SECRET in .env.local first.')
}
const { protocol, hostname, port } = new URL(transport.endpoint)
if (protocol !== 'http:') {
  throw new Error(
    'dev:worker starts Wrangler locally. Set SANITY_UPLOAD_WORKER_URL to the local Worker origin.'
  )
}

const { token } = requireSanityUploadSettings()
const directory = fileURLToPath(new URL('../workers/payload-sanity-storage/', import.meta.url))
const child = spawn(
  process.execPath,
  // An explicit env file selects Wrangler's env path, even if a .dev.vars exists.
  ['run', 'dev', '--local', '--ip', hostname, '--port', port, '--env-file', '.dev.vars.example'],
  {
    cwd: directory,
    env: {
      ...process.env,
      CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'true',
      SANITY_API_TOKEN: process.env.SANITY_WORKER_API_TOKEN?.trim() || token,
      SANITY_UPLOAD_SECRET: transport.secret,
    },
    stdio: 'inherit',
  }
)
child.on('error', () => {
  process.stderr.write('Could not start the local upload Worker.\n')
  process.exitCode = 1
})
child.on('exit', (code) => {
  process.exitCode = code ?? 1
})

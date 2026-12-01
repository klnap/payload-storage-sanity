import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const config = JSON.parse(readFileSync(resolve(root, 'wrangler.jsonc'), 'utf8'))
const environment = process.argv[2] === '--env' ? process.argv[3] : undefined
if (process.argv.length > 2 && (!environment || !config.env?.[environment])) {
  process.stderr.write('Use no environment, --env staging, or --env production.' + '\n')
  process.exit(2)
}
const workerName = environment
  ? (config.env?.[environment]?.name ?? `${config.name}-${environment}`)
  : config.name
const accountId = config.account_id
if (!accountId || accountId === 'YOUR_CLOUDFLARE_ACCOUNT_ID') {
  process.stderr.write(
    'Set account_id in wrangler.jsonc to the intended Cloudflare account ID before deploying.' +
      '\n'
  )
  process.exit(2)
}

const run = (args, useWranglerLogin = false) => {
  const env = { ...process.env }
  if (useWranglerLogin) delete env.CLOUDFLARE_API_TOKEN
  return spawnSync('bunx', ['wrangler', ...args], { cwd: root, encoding: 'utf8', env })
}
const identity = run(['whoami'], true)
if (identity.error || identity.status !== 0) {
  process.stderr.write(
    'Wrangler authentication failed. Run `bunx wrangler login`, confirm the intended account with `bunx wrangler whoami`, then retry.' +
      '\n'
  )
  process.exit(identity.status ?? 1)
}
const token = process.env.CLOUDFLARE_API_TOKEN
if (!token) {
  process.stderr.write(
    'Set CLOUDFLARE_API_TOKEN with read-only Workers Scripts permission for the configured account. Nothing was deployed.' +
      '\n'
  )
  process.exit(1)
}
const apiUrl = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/workers/scripts-search`
const scripts = []
let page = 1
let totalPages
let totalCount
let pageSize
try {
  while (totalPages === undefined || page <= totalPages) {
    const response = await fetch(`${apiUrl}?page=${page}&per_page=100`, {
      headers: { Authorization: `Bearer ${token}` },
      redirect: 'error',
    })
    if (!response.ok) throw new Error('HTTP error')
    const body = await response.json()
    const info = body?.result_info
    if (
      body?.success !== true ||
      !Array.isArray(body.result) ||
      !Number.isInteger(info?.page) ||
      info.page !== page ||
      !Number.isInteger(info?.per_page) ||
      info.per_page < 1 ||
      info.per_page > 100 ||
      !Number.isInteger(info?.count) ||
      info.count !== body.result.length ||
      !Number.isInteger(info?.total_count) ||
      info.total_count < 0 ||
      !Number.isInteger(info?.total_pages) ||
      info.total_pages < 0 ||
      info.total_pages !== Math.ceil(info.total_count / info.per_page)
    )
      throw new Error('Malformed response')
    if (totalPages === undefined) {
      totalPages = info.total_pages
      totalCount = info.total_count
      pageSize = info.per_page
    } else if (info.total_count !== totalCount || info.per_page !== pageSize)
      throw new Error('Incomplete pagination')
    for (const item of body.result) {
      if (
        !item ||
        typeof item.id !== 'string' ||
        item.id.length === 0 ||
        typeof item.script_name !== 'string' ||
        item.script_name.length === 0
      )
        throw new Error('Malformed script')
      scripts.push(item.script_name)
    }
    page++
  }
  if (scripts.length !== totalCount) throw new Error('Incomplete pagination')
} catch {
  process.stderr.write(
    'Could not verify every Worker Script in the configured Cloudflare account. Check the account ID, API token permission, network, and API response. Nothing was deployed.' +
      '\n'
  )
  process.exit(1)
}
if (scripts.includes(workerName)) {
  process.stderr.write(
    `Worker name ${JSON.stringify(workerName)} already exists in account ${accountId}. The guard will not adopt, overwrite, rename, or deploy it.\n`
  )
  process.stderr.write(
    'Choose a new Worker name or have the account owner resolve the conflict; then run this guard again.' +
      '\n'
  )
  process.exit(2)
}
if (process.stdin.isTTY !== true) {
  process.stderr.write(
    'No Worker Script with this name was found. Rerun interactively and confirm the exact name before deploying.' +
      '\n'
  )
  process.exit(2)
}
const prompt = createInterface({ input: process.stdin, output: process.stderr })
const confirmation = await prompt.question(
  `Confirm the Worker name is unused in this account by typing ${JSON.stringify(workerName)}: `
)
prompt.close()
if (confirmation !== workerName) {
  process.stderr.write('Name confirmation did not match. Nothing was deployed.' + '\n')
  process.exit(2)
}
const deploy = run(environment ? ['deploy', '--env', environment] : ['deploy'], true)
if (deploy.stdout) process.stdout.write(deploy.stdout)
if (deploy.stderr) process.stderr.write(deploy.stderr)
process.exit(deploy.status ?? 1)

#!/usr/bin/env node
import { realpathSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { deployCloudflare } from './deploy.js'
import { ScaffoldError } from './errors.js'
import { generateCloudflareProject } from './generator.js'
import { initInstructions } from './instructions.js'

type Parsed = { name?: string; directory?: string; localSecrets?: boolean }
const USAGE = [
  'Usage:',
  '  payload-storage-sanity init cloudflare-worker [--name <worker-name>] [--dir <directory>] [--no-local-secrets]',
  '  payload-storage-sanity deploy cloudflare [--env <environment>] [--secrets-file <dotenv-file> | --secrets-from-env]',
].join('\n')

function parseOptions<const T extends Record<string, { type: 'string' | 'boolean' }>>(
  args: string[],
  options: T
) {
  try {
    const { values, tokens } = parseArgs({ args, options, tokens: true })
    const seen = new Set<string>()
    for (const token of tokens) {
      if (token.kind !== 'option') continue
      if (token.value === '' || seen.has(token.name)) throw new Error('Empty or repeated option')
      seen.add(token.name)
    }
    return values
  } catch {
    throw new ScaffoldError('USAGE', `Invalid or incomplete option.\n${USAGE}`)
  }
}

export const parseInitArgs = (args: string[]): Parsed => {
  if (args[0] !== 'init' || args[1] !== 'cloudflare-worker') {
    throw new ScaffoldError('USAGE', USAGE)
  }
  const {
    dir,
    name,
    'no-local-secrets': noLocalSecrets,
  } = parseOptions(args.slice(2), {
    name: { type: 'string' },
    dir: { type: 'string' },
    'no-local-secrets': { type: 'boolean' },
  })
  return {
    ...(name ? { name } : {}),
    ...(dir ? { directory: dir } : {}),
    ...(noLocalSecrets ? { localSecrets: false } : {}),
  }
}

export const runCli = async (args: string[]): Promise<number> => {
  try {
    if (args.includes('--help') || args.includes('-h')) {
      process.stdout.write(`${USAGE}\n`)
      return 0
    }
    if (args[0] === 'deploy' && args[1] === 'cloudflare') {
      const {
        env,
        'secrets-file': secretsFile,
        'secrets-from-env': secretsFromEnv,
      } = parseOptions(args.slice(2), {
        env: { type: 'string' },
        'secrets-file': { type: 'string' },
        'secrets-from-env': { type: 'boolean' },
      })
      return await deployCloudflare({ environment: env, secretsFile, secretsFromEnv })
    }
    const result = await generateCloudflareProject(parseInitArgs(args))
    process.stdout.write(
      `${result.unchanged ? 'Worker project already initialized' : 'Initialized Worker project'}: ${result.directory}\n`
    )
    process.stdout.write(`Worker name: ${result.name}\n`)
    if (result.customized.length) {
      process.stdout.write(`Preserved customized files: ${result.customized.join(', ')}\n`)
    }
    process.stdout.write(
      result.legacy
        ? 'Existing Worker kept as-is. See the Cloudflare setup guide for upgrading its configuration.\n'
        : initInstructions(
            result.directory,
            result.written.includes(join(result.directory, '.dev.vars'))
          )
    )
    return 0
  } catch (error) {
    if (error instanceof ScaffoldError) {
      process.stderr.write(`${error.message}\n`)
      return error.exitStatus
    }
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    return 1
  }
}

if (process.argv[1]) {
  try {
    if (import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
      process.exitCode = await runCli(process.argv.slice(2))
    }
  } catch {
    // The module may be imported without an executable path.
  }
}

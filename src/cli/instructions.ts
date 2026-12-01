import { SANITY_STORAGE_PATHS } from '@/core/endpointPaths'

export function workerReadme(name: string): string {
  return [
    `# ${name}`,
    '',
    'This Worker imports the upload runtime from the published Payload Storage Sanity package.',
    '',
    '## Run locally',
    '',
    '```sh',
    'bun install',
    '```',
    '',
    'If init created `.dev.vars`, fill in the Worker’s `SANITY_API_TOKEN`. Otherwise supply both secrets through Wrangler’s dotenv or process environment.',
    'Use the same `SANITY_UPLOAD_SECRET` in the private Payload environment.',
    'Run `bun run dev` and set `SANITY_UPLOAD_WORKER_URL=http://127.0.0.1:8787` in Payload.',
    '',
    '## First deployment',
    '',
    'Create an ignored `.env.deploy` from `.dev.vars.example` with the deployment token and a separate signing secret.',
    'Set the same deployment signing secret in the corresponding Payload app. Use a dedicated Sanity robot token for the Worker.',
    'Run `bunx wrangler login` and `bun run deploy` from this directory. The deploy command uses',
    'the same Wrangler account and credentials to reserve the name and deploy. Cloudflare rejects an occupied name.',
    'If your deployment runner injects the required secrets, use `bun run deploy --secrets-from-env`.',
    'If Wrangler lists multiple accounts, set `CLOUDFLARE_ACCOUNT_ID` to the intended account ID.',
    'Set `SANITY_UPLOAD_WORKER_URL` in Payload to the HTTPS origin printed by Wrangler.',
    '',
    '## Enable it in Payload',
    '',
    '```ts',
    'import { cloudflareTransport } from "@klnap/payload-storage-sanity/cloudflare-transport"',
    '',
    '// In your existing sanityStorage({...}) config:',
    'upload: {',
    '  transport: cloudflareTransport({',
    '    workerUrl: process.env.SANITY_UPLOAD_WORKER_URL!,',
    '    secret: process.env.SANITY_UPLOAD_SECRET!,',
    '  }),',
    '},',
    '```',
    '',
    `The Worker accepts uploads at \`${SANITY_STORAGE_PATHS.workerUpload}\`.`,
    'Payload also needs its own reachable `serverURL` so the Worker can claim each upload.',
    'Use a distinct secrets file per environment, such as `.env.deploy.staging` with `bun run deploy:staging`.',
    'See the [Cloudflare setup guide](https://github.com/klnap/payload-storage-sanity/blob/main/docs/cloudflare-upload-transport.md)',
    'for updates, rotation, and troubleshooting.',
    '',
  ].join('\n')
}

export function initInstructions(directory: string, createdLocalSecrets: boolean): string {
  return [
    '',
    `  cd ${quoteShellArgument(directory)}`,
    '  bun install',
    createdLocalSecrets
      ? '  # Set SANITY_API_TOKEN in the generated .dev.vars.'
      : '  # Supply Worker secrets using .dev.vars, dotenv, or the process environment.',
    '  # Copy SANITY_UPLOAD_SECRET to Payload’s private environment.',
    '  bun run dev',
    '',
    'Enable the following in your existing Payload plugin config:',
    '  import { cloudflareTransport } from "@klnap/payload-storage-sanity/cloudflare-transport"',
    '  upload: { transport: cloudflareTransport({',
    '    workerUrl: process.env.SANITY_UPLOAD_WORKER_URL!,',
    '    secret: process.env.SANITY_UPLOAD_SECRET!,',
    '  }) },',
    '',
    'Set SANITY_UPLOAD_WORKER_URL=http://127.0.0.1:8787 for local development.',
    'For first deployment, configure .env.deploy, then run bunx wrangler login and bun run deploy.',
    'With secrets supplied by the process environment, run bun run deploy --secrets-from-env.',
    'See the generated README.md for details.',
    '',
  ].join('\n')
}

export function quoteShellArgument(argument: string): string {
  return `'${argument.replaceAll("'", "'\\''")}'`
}

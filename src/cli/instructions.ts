import { SANITY_STORAGE_PATHS } from '@/core/endpointPaths'

export function workerReadme(name: string): string {
  return [
    `# ${name}`,
    '',
    'This Worker imports the upload runtime from the published Payload Storage Sanity package.',
    '',
    '## Run locally',
    '',
    'Run the scripts from this directory. If the Worker belongs to a workspace, include it in the workspace configuration and install from the root.',
    'For a standalone Worker inside a Yarn project, create an empty `yarn.lock` here before the first install.',
    'If pnpm stops for dependency build scripts, review them with `pnpm approve-builds` and rerun the install.',
    '',
    '| Manager | Install | Develop | Sign in | Deploy |',
    '| --- | --- | --- | --- | --- |',
    '| npm | `npm install` | `npm run dev` | `npx wrangler login` | `npm run deploy` |',
    '| pnpm | `pnpm install` | `pnpm run dev` | `pnpm exec wrangler login` | `pnpm run deploy` |',
    '| Yarn | `yarn install` | `yarn run dev` | `yarn run wrangler login` | `yarn run deploy` |',
    '| Bun | `bun install` | `bun run dev` | `bunx wrangler login` | `bun run deploy` |',
    '',
    'If init created `.dev.vars`, fill in the Worker’s `SANITY_API_TOKEN`. Otherwise supply both secrets through Wrangler’s dotenv or process environment.',
    'Use the same `SANITY_UPLOAD_SECRET` in the private Payload environment.',
    'Run the `dev` script and set `SANITY_UPLOAD_WORKER_URL=http://127.0.0.1:8787` in Payload.',
    '',
    '## First deployment',
    '',
    'Create an ignored `.env.deploy` from `.dev.vars.example` with the deployment token and a separate signing secret.',
    'Set the same deployment signing secret in the corresponding Payload app. Use a dedicated Sanity robot token for the Worker.',
    'Sign in with Wrangler and run the `deploy` script. The deploy command uses',
    'the same Wrangler account and credentials to reserve the name and deploy. Cloudflare rejects an occupied name.',
    'If your deployment runner injects the required secrets, append `--secrets-from-env` to the deploy command. With npm, use `npm run deploy -- --secrets-from-env`.',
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
    'Use a distinct secrets file per environment, such as `.env.deploy.staging` with the `deploy:staging` script.',
    'See the [package README](https://github.com/klnap/payload-storage-sanity#upload-transports)',
    'for updates, rotation, and troubleshooting.',
    '',
  ].join('\n')
}

export function initInstructions(directory: string, createdLocalSecrets: boolean): string {
  return [
    '',
    `  cd ${quoteShellArgument(directory)}`,
    '  # Install dependencies with npm, pnpm, Yarn or Bun.',
    createdLocalSecrets
      ? '  # Set SANITY_API_TOKEN in the generated .dev.vars.'
      : '  # Supply Worker secrets using .dev.vars, dotenv, or the process environment.',
    '  # Copy SANITY_UPLOAD_SECRET to Payload’s private environment.',
    '  # Run the dev script.',
    '',
    'Enable the following in your existing Payload plugin config:',
    '  import { cloudflareTransport } from "@klnap/payload-storage-sanity/cloudflare-transport"',
    '  upload: { transport: cloudflareTransport({',
    '    workerUrl: process.env.SANITY_UPLOAD_WORKER_URL!,',
    '    secret: process.env.SANITY_UPLOAD_SECRET!,',
    '  }) },',
    '',
    'Set SANITY_UPLOAD_WORKER_URL=http://127.0.0.1:8787 for local development.',
    'For first deployment, configure .env.deploy, sign in with Wrangler and run the deploy script.',
    'See the generated README.md for details.',
    '',
  ].join('\n')
}

export function quoteShellArgument(argument: string): string {
  return `'${argument.replaceAll("'", "'\\''")}'`
}

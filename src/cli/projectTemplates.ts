import { workerReadme } from './instructions.js'

const GITIGNORE =
  'node_modules/\n.wrangler/\n.dev.vars*\n!.dev.vars.example\n.env*\n!.env.example\n'
const PACKAGE_NAME = '@klnap/payload-storage-sanity'

/** Files written into a new Cloudflare Worker project, keyed by relative path. */
export const templates = (name: string, version: string): Record<string, string> => ({
  'src/index.ts': `export { default } from "${PACKAGE_NAME}/cloudflare";\n`,
  'wrangler.jsonc': `${JSON.stringify(
    {
      $schema: './node_modules/wrangler/config-schema.json',
      name,
      main: 'src/index.ts',
      compatibility_date: '2026-01-01',
      workers_dev: true,
      secrets: { required: ['SANITY_API_TOKEN', 'SANITY_UPLOAD_SECRET'] },
      env: {
        staging: { secrets: { required: ['SANITY_API_TOKEN', 'SANITY_UPLOAD_SECRET'] } },
        production: { secrets: { required: ['SANITY_API_TOKEN', 'SANITY_UPLOAD_SECRET'] } },
      },
    },
    null,
    2
  )}\n`,
  'package.json': `${JSON.stringify(
    {
      name,
      private: true,
      type: 'module',
      scripts: {
        dev: 'wrangler dev --var ALLOW_LOCAL_HTTP:true',
        deploy: 'payload-storage-sanity deploy cloudflare',
        'deploy:staging': 'payload-storage-sanity deploy cloudflare --env staging',
        'deploy:production': 'payload-storage-sanity deploy cloudflare --env production',
      },
      dependencies: { [PACKAGE_NAME]: version },
      devDependencies: { wrangler: '4.171.0' },
    },
    null,
    2
  )}\n`,
  '.dev.vars.example':
    '# Local Worker secrets. Init creates a private .dev.vars with a generated signing secret.\nSANITY_API_TOKEN=\nSANITY_UPLOAD_SECRET=\n',
  '.gitignore': GITIGNORE,
  'README.md': workerReadme(name),
})

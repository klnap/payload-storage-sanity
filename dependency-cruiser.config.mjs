import { buildMatrixForbiddenRules } from './scripts/domain-matrix.mjs'

const BANNED_FOLDER_SEGMENT = '(^|/)(morph|lib|utils|common|helpers|misc|shared)(/|$)'

/** @type {import('dependency-cruiser').IConfiguration} */
const config = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'no-orphans',
      severity: 'error',
      from: {
        orphan: true,
        pathNot: [
          '^src/server\\.ts$',
          '^src/index\\.ts$',
          '^src/payload/plugin\\.ts$',
          '^src/consumers/index\\.ts$',
          '^src/consumers/next/index\\.ts$',
          '^src/consumers/next/loader\\.ts$',
        ],
      },
      to: {},
    },
    {
      name: 'core-contracts-allowlist',
      comment:
        'src/core/contracts/ contains shared value contracts and the upload metadata exchanged with admin',
      severity: 'error',
      from: {
        path: '^src/core/contracts/',
        pathNot: [
          '^src/core/contracts/index\\.ts$',
          '^src/core/contracts/jsonValue\\.ts$',
          '^src/core/contracts/documentId\\.ts$',
          '^src/core/contracts/posterDraft\\.ts$',
          '^src/core/contracts/videoUploadMeasurement\\.ts$',
        ],
      },
      to: {},
    },
    {
      name: 'banned-folder-segments',
      comment: 'No morph/lib/utils/common/helpers/misc/shared directory names',
      severity: 'error',
      from: { path: BANNED_FOLDER_SEGMENT },
      to: {},
    },
    {
      name: 'consumer-image-no-react-next',
      comment: 'consumers/image is framework-agnostic (no React or Next runtime imports)',
      severity: 'error',
      from: { path: '^src/consumers/image/' },
      to: {
        dependencyTypes: ['npm'],
        dependencyTypesNot: ['type-only'],
        path: '(^|/)node_modules/(react|react-dom|next)(/|$)',
      },
    },
    {
      name: 'consumer-framework-independent-no-framework-or-node-imports',
      comment:
        'Framework-independent consumer exports must not import server, Node, React, or Next modules',
      severity: 'error',
      from: { path: '^src/consumers/(?!next/)' },
      to: {
        dependencyTypes: ['npm'],
        path: '(^|/)node_modules/(next/|next$|react/|react$|react-dom/)',
      },
    },
    {
      name: 'consumer-no-payload-imports',
      comment: 'Frontend consumers must not import Payload server packages',
      severity: 'error',
      from: { path: '^src/consumers/' },
      to: {
        dependencyTypes: ['npm'],
        path: '(^|/)node_modules/(payload|@payloadcms/)',
      },
    },
    {
      name: 'consumer-no-node-builtins',
      comment: 'Frontend consumers must not import Node.js built-ins',
      severity: 'error',
      from: { path: '^src/consumers/' },
      to: {
        dependencyTypes: ['core'],
      },
    },
    {
      name: 'consumer-no-payload-server-source',
      comment:
        'Frontend consumers must not depend on Payload server implementations or credentials',
      severity: 'error',
      from: { path: '^src/consumers/' },
      to: { path: '^src/(admin/|payload/|core/config/)' },
    },
    {
      name: 'server-src-no-admin',
      comment: 'Server and consumer modules must not import the admin UI tree',
      severity: 'error',
      from: {
        path: '^src/',
        pathNot: ['^src/admin/', '^src/payload/plugin\\.ts$', '^src/index\\.ts$'],
      },
      to: { path: '^src/admin/' },
    },
    {
      name: 'server-src-no-next-consumers',
      comment: 'Non-consumer src must not import Next.js consumer modules',
      severity: 'error',
      from: {
        path: '^src/',
        pathNot: ['^src/consumers/next/'],
      },
      to: { path: '^src/consumers/next/' },
    },
    {
      name: 'asset-rules-and-transports-no-payload-runtime',
      severity: 'error',
      from: { path: '^src/(assets|transports)/' },
      to: {
        dependencyTypesNot: ['type-only'],
        path: '(^|/)node_modules/(payload|@payloadcms)(/|$)',
      },
    },
    {
      name: 'worker-no-node-builtins',
      severity: 'error',
      from: { path: '^src/(transports/|cloudflare\\.ts$|admin/upload/.*\\.worker\\.ts$)' },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'browser-media-worker-no-ui-or-server-runtime',
      severity: 'error',
      from: { path: '^src/admin/upload/.*\\.worker\\.ts$' },
      to: {
        dependencyTypesNot: ['type-only'],
        path: '^src/payload/|(^|/)node_modules/(payload|@payloadcms|react|react-dom|next)(/|$)',
      },
    },
    {
      name: 'native-processing-entrypoint-only',
      severity: 'error',
      from: { path: '^src/', pathNot: ['^src/server\\.ts$', '^src/native/'] },
      to: { path: '^src/native/' },
    },
    ...buildMatrixForbiddenRules(),
  ],
  options: {
    exclude: { path: '\\.(?:test|spec)\\.tsx?$' },
    doNotFollow: { path: 'node_modules' },
    parser: 'swc',
    tsConfig: {
      fileName: 'tsconfig.json',
    },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default'],
    },
  },
}

export default config

import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { withPayload } from '@payloadcms/next/withPayload'

const callbackOrigin = URL.parse(process.env.PAYLOAD_SERVER_URL ?? '')
const sandboxDir = path.dirname(fileURLToPath(import.meta.url))

export default withPayload({
  ...(callbackOrigin?.protocol === 'https:' && { allowedDevOrigins: [callbackOrigin.hostname] }),
  distDir: process.env.NEXT_DIST_DIR || '.next',
  transpilePackages: ['@klnap/payload-storage-sanity'],
  turbopack: { root: path.resolve(sandboxDir, '../..') },
})

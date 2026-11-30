import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { withPayload } from '@payloadcms/next/withPayload'

const sandboxDir = path.dirname(fileURLToPath(import.meta.url))

export default withPayload({
  transpilePackages: ['@klnap/payload-storage-sanity'],
  turbopack: { root: path.resolve(sandboxDir, '../..') },
})

import { getPayload } from 'payload'
import { fixtureConfig } from './fixture.mjs'

const payload = await getPayload({
  config: fixtureConfig(process.env.PAYLOAD_STORAGE_SANITY_TEST_DATABASE_URL, true),
})
await payload.destroy()

process.exit(0)

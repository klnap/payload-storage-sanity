import assert from 'node:assert/strict'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { createLocalReq, getPayload } from 'payload'
import { crop, fixtureConfig, wide } from '../../../fixture.mjs'
export const dynamic = 'force-dynamic'

export async function POST(request) {
  const size = Number(request.headers.get('content-length'))
  if (!Number.isSafeInteger(size) || size <= 0 || size > 1024 * 1024) {
    return Response.json({ error: 'Send a small local MP4 fixture.' }, { status: 400 })
  }
  const videoBytes = Buffer.from(await request.arrayBuffer())
  assert.equal(videoBytes.length, size)
  const { env } = getCloudflareContext()
  const steps = []
  try {
    const payload = await getPayload({ config: fixtureConfig(env.HYPERDRIVE.connectionString) })
    assert.equal(Boolean(payload.config.sharp), false)
    assert.equal((await payload.db.pool.query('select 1::int as value')).rows[0].value, 1)
    steps.push('Payload initialized without Sharp through local Hyperdrive')
    const email = 'worker-fixture@example.test'
    const password = 'local-only-password'
    await payload.create({ collection: 'users', data: { email, password } })
    const { token } = await payload.login({ collection: 'users', data: { email, password } })
    const headers = new Headers({ authorization: `JWT ${token}` })
    const { user } = await payload.auth({ headers, canSetHeaders: false })
    assert.ok(user)
    const actor = { user, overrideAccess: false }
    const imageFile = (data) => ({
      data,
      name: 'wide.png',
      mimetype: 'image/png',
      size: data.length,
    })
    const image = await payload.create({
      ...actor,
      collection: 'media',
      data: {},
      file: imageFile(wide),
    })
    assert.match(image.sanity.asset._id, /^image-.*-4x2-png$/)
    const imageURL = new URL(image.url)
    assert.equal(imageURL.protocol, 'https:')
    assert.equal(imageURL.hostname, 'cdn.sanity.io')
    steps.push('Authenticated image creation and Sanity metadata finalization')
    const oldFetch = globalThis.fetch
    let cropped
    try {
      globalThis.fetch = async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input))
        if (url.hostname === 'cdn.sanity.io' && url.searchParams.get('rect') === '0,0,1,1')
          return new Response(crop, { headers: { 'content-type': 'image/png' } })
        return oldFetch(input, init)
      }
      cropped = await payload.update({
        ...actor,
        collection: 'media',
        id: image.id,
        data: {},
        req: {
          query: {
            uploadEdits: {
              sourceAssetId: image.sanity.asset._id,
              crop: { unit: 'px', x: 0, y: 0, width: 1, height: 1 },
            },
          },
        },
      })
    } finally {
      globalThis.fetch = oldFetch
    }
    assert.equal(cropped.id, image.id)
    assert.match(cropped.sanity.asset._id, /^image-.*-1x1-png$/)
    assert.notEqual(cropped.sanity.asset._id, image.sanity.asset._id)
    steps.push('Sharp-free physical image crop')
    const video = await payload.update({
      ...actor,
      collection: 'media',
      id: image.id,
      data: {},
      file: { data: videoBytes, name: 'video.mp4', mimetype: 'video/mp4', size: videoBytes.length },
    })
    assert.equal(video.mimeType, 'video/mp4')
    assert.match(video.sanity.asset._id, /^file-/)
    steps.push('Media replacement')
    const focal = await payload.update({
      ...actor,
      collection: 'media',
      id: image.id,
      data: { focalX: 30, focalY: 60 },
    })
    assert.equal(focal.focalX, 30)
    assert.equal(focal.focalY, 60)
    assert.equal(focal.sanity.asset._id, video.sanity.asset._id)
    steps.push('Metadata update')
    const poster = payload.config.endpoints.find(
      (endpoint) =>
        endpoint.path === '/sanity-storage/poster/media/:id' && endpoint.method === 'post'
    )
    const req = await createLocalReq(
      {
        user,
        req: {
          headers: new Headers({
            ...Object.fromEntries(headers),
            'content-type': 'image/png',
            'x-sanity-poster-timestamp': '0.25',
            'x-sanity-video-asset-id': video.sanity.asset._id,
          }),
          routeParams: { id: image.id },
          body: new Response(crop).body,
        },
      },
      payload
    )
    const response = await poster.handler(req)
    assert.equal(response.status, 200, await response.text())
    const withPoster = await payload.findByID({ ...actor, collection: 'media', id: image.id })
    assert.equal(withPoster.poster.timestamp, 0.25)
    assert.match(withPoster.poster.sanity.asset._id, /^image-.*-1x1-png$/)
    steps.push('Poster association')
    await payload.create({ collection: 'articles', data: { cover: image.id } })
    await assert.rejects(payload.delete({ ...actor, collection: 'media', id: image.id }))
    assert.equal(
      (await payload.findByID({ ...actor, collection: 'media', id: image.id })).id,
      image.id
    )
    steps.push('Reference protection')
    return Response.json({ steps })
  } catch (error) {
    return Response.json({ steps, error: String(error) }, { status: 500 })
  }
}

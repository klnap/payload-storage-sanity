import { readFile } from 'node:fs/promises'
import { getPayload } from 'payload'
import config from '../src/payload.config.js'
import { createPng, uploadFile } from '../src/sanityFixture.js'

const payload = await getPayload({ config })
const email = 'admin@fixture.test'
const password = 'fixture-admin-password-1'
const existingUser = await payload.find({
  collection: 'users',
  where: { email: { equals: email } },
  limit: 1,
  overrideAccess: true,
})
if (!existingUser.docs.length) {
  await payload.create({ collection: 'users', data: { email, password }, overrideAccess: true })
}

const count = await payload.count({ collection: 'media', overrideAccess: true })
if (count.totalDocs === 0) {
  for (let index = 0; index < 12; index += 1) {
    const width = [320, 640, 900, 480, 720, 1024][index % 6]!
    const height = [240, 360, 240, 720, 960, 200][index % 6]!
    const bytes = createPng(width, height, index + 1)
    await payload.create({
      collection: 'media',
      data: { caption: `Fixture image ${String(index + 1).padStart(2, '0')}` },
      file: uploadFile(bytes, `fixture-${index + 1}.png`),
      overrideAccess: true,
    } as never)
  }
}
const existingVideo = await payload.find({
  collection: 'media',
  where: { caption: { equals: 'Fixture video' } },
  limit: 1,
  overrideAccess: true,
})
if (!existingVideo.docs.length) {
  const videoBytes = await readFile(new URL('../assets/flower.mp4', import.meta.url))
  await payload.create({
    collection: 'media',
    data: { caption: 'Fixture video' },
    file: uploadFile(videoBytes, 'fixture-video.mp4', 'video/mp4'),
    overrideAccess: true,
  } as never)
}
for (const media of [
  { caption: 'Fixture audio', filename: 'fixture-audio.mp3', mimeType: 'audio/mpeg' },
  { caption: 'Fixture PDF', filename: 'fixture-guide.pdf', mimeType: 'application/pdf' },
]) {
  const existing = await payload.find({
    collection: 'media',
    where: { caption: { equals: media.caption } },
    limit: 1,
    overrideAccess: true,
  })
  if (!existing.docs.length) {
    const bytes = Buffer.from(
      media.mimeType === 'application/pdf' ? '%PDF-1.7\nfixture\n%%EOF\n' : 'fixture audio bytes'
    )
    await payload.create({
      collection: 'media',
      data: { caption: media.caption },
      file: uploadFile(bytes, media.filename, media.mimeType),
      overrideAccess: true,
    } as never)
  }
}
const mediaCount = await payload.count({ collection: 'media', overrideAccess: true })
console.log(JSON.stringify({ user: email, mediaCount: mediaCount.totalDocs }))
await payload.destroy()

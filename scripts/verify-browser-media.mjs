import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const chrome = process.env.CHROME_BIN ?? 'chromium'
const ffmpeg = process.env.FFMPEG_BIN ?? 'ffmpeg'
const directory = await mkdtemp(join(tmpdir(), 'pss-media-engine-'))
const source = join(directory, 'source.mp4')
const output = join(directory, 'output.mp4')

function runFFmpeg(...args) {
  const result = spawnSync(ffmpeg, ['-hide_banner', ...args])
  assert.equal(result.status, 0, result.error?.message ?? result.stderr.toString())
  return result
}

let browser
let server
let socket
try {
  // The crop is strictly inside the green right half, with a separate audio track.
  runFFmpeg(
    '-f',
    'lavfi',
    '-i',
    'color=red:s=64x48:r=24:d=1,drawbox=x=32:y=0:w=32:h=48:c=green:t=fill',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=1',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-shortest',
    source
  )
  runFFmpeg(
    '-i',
    source,
    '-map',
    '0:v',
    '-map',
    '0:v',
    '-c',
    'copy',
    join(directory, 'unsupported.mp4')
  )
  runFFmpeg('-i', source, '-map', '0:v', '-c:v', 'ffv1', join(directory, 'unsupported-codec.mkv'))
  const build = await Bun.build({
    entrypoints: [
      './src/admin/upload/physicalImageCrop.ts',
      './src/admin/upload/videoCrop.ts',
      './src/admin/upload/videoCrop.worker.ts',
    ],
    outdir: directory,
    target: 'browser',
  })
  assert.ok(build.success, String(build.logs))
  const files = new Set([
    'source.mp4',
    'unsupported.mp4',
    'unsupported-codec.mkv',
    'physicalImageCrop.js',
    'videoCrop.js',
    'videoCrop.worker.js',
  ])
  server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const pathname = new URL(request.url).pathname.slice(1)
      if (request.method === 'POST' && pathname === 'output.mp4') {
        await writeFile(output, new Uint8Array(await request.arrayBuffer()))
        return new Response(null, { status: 204 })
      }
      if (files.has(pathname))
        return new Response(Bun.file(join(directory, pathname)), {
          headers: { 'content-type': pathname.endsWith('.js') ? 'text/javascript' : 'video/mp4' },
        })
      return new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })
    },
  })

  const profile = join(directory, 'profile')
  browser = Bun.spawn(
    [
      chrome,
      '--headless',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      server.url.href,
    ],
    { stdout: 'ignore', stderr: 'inherit' }
  )
  let port
  for (let tries = 0; tries < 100 && !port; tries++) {
    port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split(
      '\n'
    )[0]
    if (!port) await sleep(100)
  }
  assert.ok(port, 'Chromium did not open the debugging socket')
  let target
  for (let tries = 0; tries < 100 && !target; tries++) {
    const pages = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) =>
      response.json()
    )
    target = pages.find((page) => page.type === 'page' && page.url === server.url.href)
    if (!target) await sleep(100)
  }
  assert.ok(target)
  await sleep(700)
  socket = new WebSocket(target.webSocketDebuggerUrl)

  const response = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Browser processing timed out')), 45_000)
    socket.addEventListener('error', () => reject(new Error('Could not connect to Chromium')))
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
      if (message.id !== 1) return
      clearTimeout(timeout)
      if (message.error) reject(new Error(JSON.stringify(message.error)))
      else resolve(message.result)
    })
    socket.addEventListener('open', () =>
      socket.send(
        JSON.stringify({
          id: 1,
          method: 'Runtime.evaluate',
          params: {
            awaitPromise: true,
            returnByValue: true,
            expression: `(async () => {
        const check = (pass, reason) => { if (!pass) throw new Error(reason) }
        const { createPhysicallyCroppedImage } = await import('${server.url}physicalImageCrop.js')
        const { cropVideoFile } = await import('${server.url}videoCrop.js')
        const pixels = new OffscreenCanvas(4, 2)
        const ctx = pixels.getContext('2d')
        ctx.fillStyle = '#ff0000'
        ctx.fillRect(0, 0, 2, 2)
        ctx.fillStyle = '#00ff00'
        ctx.fillRect(2, 0, 1, 2)
        const image = await createPhysicallyCroppedImage(
          await pixels.convertToBlob(), 'image.png', { unit: 'px', x: 2, y: 0, width: 2, height: 2 }
        )
        const bitmap = await createImageBitmap(image.file)
        check(bitmap.width === 2 && bitmap.height === 2, 'Image dimensions do not match crop')
        const preview = new OffscreenCanvas(2, 2).getContext('2d')
        preview.drawImage(bitmap, 0, 0)
        bitmap.close()
        check(String(preview.getImageData(0, 0, 2, 1).data) === '0,255,0,255,0,0,0,0', 'Image crop lost pixels or transparency')

        const file = async (name) => new File([await (await fetch('${server.url}' + name)).blob()], name, { type: 'video/mp4' })
        const source = await file('source.mp4')
        const crop = { left: 36, top: 4, width: 24, height: 32 }
        const controller = new AbortController()
        const cancelled = cropVideoFile({ source, crop, signal: controller.signal })
        controller.abort()
        await cancelled.then(() => check(false, 'Cancelled crop completed'), (error) => check(error.name === 'AbortError', error.message))

        await cropVideoFile({ source: await file('unsupported.mp4'), crop }).then(
          () => check(false, 'Unsupported multiple video tracks were accepted'),
          (error) => check(error.message.includes('exactly one'), error.message)
        )
        await cropVideoFile({ source: await file('unsupported-codec.mkv'), crop }).then(
          () => check(false, 'The unsupported FFV1 source was encoded'),
          (error) => check(/cannot be safely converted|video track|unsupported/i.test(error.message), error.message)
        )
        check(await VideoEncoder.isConfigSupported({ codec: 'avc1.42001f', width: 24, height: 32, bitrate: 1000000 }).then((c) => c.supported), 'Chromium does not support encoding H.264')
        const result = await cropVideoFile({ source, crop })
        check(result.width === 24 && result.height === 32, 'Unexpected encoded dimensions')
        check(Math.abs(result.duration - 1) < 0.12, 'Video duration changed')
        await fetch('${server.url}output.mp4', { method: 'POST', body: result.file })

        const video = document.createElement('video')
        video.preload = 'auto'
        const objectURL = URL.createObjectURL(source)
        try {
          await new Promise((resolve, reject) => {
            video.onloadeddata = resolve
            video.onerror = () => reject(new Error('Cannot decode source poster frame'))
            video.src = objectURL
          })
          const canvas = new OffscreenCanvas(video.videoWidth, video.videoHeight)
          canvas.getContext('2d').drawImage(video, 0, 0)
          const poster = await createPhysicallyCroppedImage(await canvas.convertToBlob({ type: 'image/jpeg' }), 'poster.jpg', {
            unit: 'px', x: crop.left, y: crop.top, width: crop.width, height: crop.height,
          })
          const frame = await createImageBitmap(poster.file)
          const context = new OffscreenCanvas(24, 32).getContext('2d')
          context.drawImage(frame, 0, 0)
          const [r, g, b] = context.getImageData(12, 16, 1, 1).data
          check(frame.width === result.width && frame.height === result.height && g > 100 && r < 25 && b < 25, 'Poster crop does not match framing')
          frame.close()
        } finally {
          video.removeAttribute('src')
          video.load()
          URL.revokeObjectURL(objectURL)
        }
        return { duration: result.duration, video: [result.width, result.height], image: [image.dimensions.width, image.dimensions.height] }
      })()`,
          },
        })
      )
    )
  })
  assert.ok(!response.exceptionDetails, JSON.stringify(response.exceptionDetails))
  assert.deepEqual(response.result.value.video, [24, 32])

  for (const timestamp of ['0.1', '0.7']) {
    const frame = runFFmpeg(
      '-ss',
      timestamp,
      '-i',
      output,
      '-map',
      '0:v:0',
      '-frames:v',
      '1',
      '-pix_fmt',
      'rgb24',
      '-f',
      'rawvideo',
      'pipe:1'
    ).stdout
    assert.equal(frame.length, 24 * 32 * 3)
    for (let index = 0; index < frame.length; index += 3) {
      assert.ok(frame[index] < 25 && frame[index + 1] > 100 && frame[index + 2] < 25)
    }
  }
  const audio = runFFmpeg('-i', output, '-map', '0:a:0', '-f', 's16le', 'pipe:1')
  assert.match(audio.stderr.toString(), /Audio: aac/)
  assert.ok(audio.stdout.length >= 80_000, 'Output has no one-second audio track')
  console.log(
    'Chromium media processing and independent FFmpeg decoding passed',
    response.result.value
  )
} finally {
  socket?.close()
  browser?.kill('SIGTERM')
  await browser?.exited
  server?.stop(true)
  await rm(directory, { recursive: true, force: true })
}

import { describe, expect, test } from 'bun:test'

import { classifyMedia } from '@/core/config'
import { resolveSanityUploadBody } from './uploadBody'

describe('asset classification by filename', () => {
  test('recognizes all supported image formats', () => {
    const images = [
      'photo.jpg',
      'photo.jpeg',
      'logo.png',
      'graphic.webp',
      'anim.gif',
      'vector.svg',
      'scan.tiff',
      'scan.tif',
      'shot.heic',
      'shot.heif',
      'modern.avif',
      'raw.bmp',
      'icon.ico',
    ]

    for (const filename of images) {
      expect(classifyMedia({ filename }).mediaType).toBe('image')
    }
  })

  test('recognizes non-image files as file asset type', () => {
    const files = [
      'document.pdf',
      'sheet.xlsx',
      'archive.zip',
      'video.mp4',
      'audio.mp3',
      'data.csv',
      'doc.docx',
    ]

    for (const filename of files) {
      expect(classifyMedia({ filename }).mediaType).not.toBe('image')
    }
  })
})

describe('normalized MIME type', () => {
  test('infers mime type from extension when unknown or generic', () => {
    expect(classifyMedia({ filename: 'test.png' }).mimeType).toBe('image/png')
    expect(
      classifyMedia({ mimeType: 'application/octet-stream', filename: 'document.pdf' }).mimeType
    ).toBe('application/pdf')
    expect(
      classifyMedia({ mimeType: 'application/octet-stream', filename: 'archive.zip' }).mimeType
    ).toBe('application/zip')
    expect(
      classifyMedia({ mimeType: 'application/octet-stream', filename: 'song.mp3' }).mimeType
    ).toBe('audio/mpeg')
    expect(
      classifyMedia({ mimeType: 'application/octet-stream', filename: 'movie.mp4' }).mimeType
    ).toBe('video/mp4')
  })
})

describe('resolveSanityUploadBody', () => {
  test('extracts buffer from file.data', () => {
    const buffer = Buffer.from('hello')
    const body = resolveSanityUploadBody({ data: buffer, filename: 'a.png', mimeType: 'image/png' })
    expect(body).toBe(buffer)
  })

  test('converts array to buffer', () => {
    const body = resolveSanityUploadBody({
      data: [1, 2, 3] as never,
      filename: 'a.png',
      mimeType: 'image/png',
    })
    expect(Buffer.isBuffer(body)).toBe(true)
  })
})

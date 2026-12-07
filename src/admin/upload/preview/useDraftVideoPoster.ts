'use client'

import { useEffect, useState } from 'react'
import type { VideoCropRect } from '../videoCropGeometry'

type Poster = HTMLCanvasElement | string
export type DraftPosterCrop = {
  sourceWidth: number
  sourceHeight: number
  rect?: VideoCropRect
}

export function useDraftVideoPoster(source: Poster | undefined, crop: DraftPosterCrop | undefined) {
  const [preview, setPreview] = useState<{ source: Poster; rect?: VideoCropRect; url: string }>()
  const { rect, sourceWidth, sourceHeight } = crop ?? {}

  useEffect(() => {
    if (!source || (typeof source === 'string' && !rect)) return
    let disposed = false
    let url: string | undefined
    const render = (frame: HTMLCanvasElement | HTMLImageElement) => {
      if (disposed) return
      const naturalWidth = frame instanceof HTMLImageElement ? frame.naturalWidth : frame.width
      const naturalHeight = frame instanceof HTMLImageElement ? frame.naturalHeight : frame.height
      if (!naturalWidth || !naturalHeight) return
      const scaleX = sourceWidth ? naturalWidth / sourceWidth : 1
      const scaleY = sourceHeight ? naturalHeight / sourceHeight : 1
      const width = rect ? rect.width * scaleX : naturalWidth
      const height = rect ? rect.height * scaleY : naturalHeight
      const scale = Math.min(1, 960 / Math.max(width, height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(width * scale))
      canvas.height = Math.max(1, Math.round(height * scale))
      const context = canvas.getContext('2d')
      if (!context) return
      context.drawImage(
        frame,
        rect ? rect.left * scaleX : 0,
        rect ? rect.top * scaleY : 0,
        width,
        height,
        0,
        0,
        canvas.width,
        canvas.height
      )
      try {
        canvas.toBlob(
          (blob) => {
            if (disposed || !blob) return
            url = URL.createObjectURL(blob)
            setPreview({ source, rect, url })
          },
          'image/jpeg',
          0.9
        )
      } catch {
        // A browser may display a remote frame without allowing a local snapshot.
      }
    }
    const image = typeof source === 'string' ? new Image() : undefined
    if (image && typeof source === 'string') {
      image.crossOrigin = 'anonymous'
      image.onload = () => render(image)
      image.src = source
    } else if (typeof source !== 'string') {
      render(source)
    }
    return () => {
      disposed = true
      if (image) {
        image.onload = null
        image.removeAttribute('src')
      }
      if (url) URL.revokeObjectURL(url)
    }
  }, [rect, source, sourceWidth, sourceHeight])

  return preview && preview.source === source && preview.rect === rect
    ? preview.url
    : typeof source === 'string'
      ? source
      : undefined
}

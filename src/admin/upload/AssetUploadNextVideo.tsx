'use client'

import Player from 'next-video/player'
import YT from 'player.style/yt/react'
import { type ComponentProps, type ComponentRef, useLayoutEffect, useRef } from 'react'
import { AssetUpload } from './AssetUpload'
import type { VideoPreviewPlayerProps } from './preview/VideoAssetPreview'

type UploadProps = ComponentProps<typeof AssetUpload>

function attachThemeStyles(root: ShadowRoot, url: URL) {
  const stylesheet = document.createElement('link')
  stylesheet.rel = 'stylesheet'
  stylesheet.href = url.href
  root.append(stylesheet)
  return () => stylesheet.remove()
}

function attachEditorControls(theme: ComponentRef<typeof YT> | null) {
  const root = theme?.shadowRoot
  if (!theme || !root) return

  const removeStyles = attachThemeStyles(
    root,
    new URL('../styles/video-editor.css', import.meta.url)
  )
  root.querySelectorAll('media-control-bar, media-time-range').forEach((control) => {
    control.setAttribute('noautohide', '')
  })

  const menu = root.querySelector('media-settings-menu')
  let observer: MutationObserver | undefined
  if (menu) {
    observer = new MutationObserver(() => {
      theme.toggleAttribute('data-editor-menu-open', !menu.hasAttribute('hidden'))
    })
    observer.observe(menu, { attributes: true, attributeFilter: ['hidden'] })
  }

  return () => {
    removeStyles()
    observer?.disconnect()
    theme.removeAttribute('data-editor-menu-open')
  }
}

function EditorYouTubeTheme(props: ComponentProps<typeof YT>) {
  const themeRef = useRef<ComponentRef<typeof YT>>(null)
  useLayoutEffect(() => attachEditorControls(themeRef.current), [])
  return <YT {...props} ref={themeRef} />
}

function DetailYouTubeTheme(props: ComponentProps<typeof YT>) {
  const themeRef = useRef<ComponentRef<typeof YT>>(null)
  useLayoutEffect(() => {
    const root = themeRef.current?.shadowRoot
    if (root) {
      return attachThemeStyles(root, new URL('../styles/video-fullscreen.css', import.meta.url))
    }
  }, [])
  return <YT {...props} ref={themeRef} />
}

function YouTubeVideoPreview({
  className,
  detachedControls,
  preload = 'metadata',
  ...props
}: VideoPreviewPlayerProps) {
  const playerProps = { ...props, preload } as ComponentProps<typeof Player>

  return (
    <Player
      {...playerProps}
      className={['pss-video-player', className].filter(Boolean).join(' ')}
      controls
      playsInline
      theme={detachedControls ? EditorYouTubeTheme : DetailYouTubeTheme}
    />
  )
}

export function AssetUploadNextVideo(props: UploadProps) {
  return <AssetUpload {...props} VideoPlayer={YouTubeVideoPreview} />
}

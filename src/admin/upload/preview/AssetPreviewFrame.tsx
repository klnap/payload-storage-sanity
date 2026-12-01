'use client'

import { type CSSProperties, type ReactNode, useLayoutEffect, useRef } from 'react'

/** Shared preview shell with composable action slots for each media type. */
export function AssetPreviewFrame({
  children,
  className,
  endAction,
  fitViewport = false,
  style,
  startAction,
}: {
  children: ReactNode
  className?: string
  startAction?: ReactNode
  endAction?: ReactNode
  fitViewport?: boolean
  style?: CSSProperties
}) {
  const frameRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const frame = frameRef.current
    if (!fitViewport || !frame) return
    const viewport = window.visualViewport
    const drawer = frame.closest<HTMLElement>('.drawer__content-children')
    const measure = () => {
      if (!frame.getClientRects().length) return

      const viewportTop = viewport?.offsetTop ?? 0
      const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight)
      const drawerBounds = drawer?.getBoundingClientRect()
      const bottom = drawerBounds ? Math.min(viewportBottom, drawerBounds.bottom) : viewportBottom
      // Use the drawer's unscrolled position so scrolling cannot grow the preview.
      const top = Math.max(
        viewportTop,
        frame.getBoundingClientRect().top + (drawer?.scrollTop ?? 0)
      )
      // Leave a little breathing room below the frame. On a very short
      // viewport keep the toolbar and media usable and let the page scroll.
      const height = `${Math.max(180, Math.floor(bottom - top - 16))}px`
      if (frame.style.getPropertyValue('--pss-detail-preview-height') !== height) {
        frame.style.setProperty('--pss-detail-preview-height', height)
      }
    }

    measure()
    window.addEventListener('resize', measure)
    viewport?.addEventListener('resize', measure)
    const observer = new ResizeObserver(measure)
    if (frame.parentElement) observer.observe(frame.parentElement)
    if (drawer) {
      observer.observe(drawer)
      const header = drawer.querySelector('.doc-drawer__header')
      if (header) observer.observe(header)
    }
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
      viewport?.removeEventListener('resize', measure)
      frame.style.removeProperty('--pss-detail-preview-height')
    }
  }, [fitViewport])

  return (
    <div
      className={`pss-asset-preview${fitViewport ? ' pss-asset-preview--fit-viewport' : ''}${className ? ` ${className}` : ''}`}
      ref={frameRef}
      style={style}
    >
      {/* Bottom padding mirrors the toolbar so media stays centered below the controls. */}
      <div className='pss-asset-preview__toolbar'>
        {startAction ?? <span />}
        {endAction}
      </div>
      <div className='pss-asset-preview-body'>{children}</div>
    </div>
  )
}

'use client'

import { Button } from '@payloadcms/ui'
import { ExternalLinkIcon } from '@payloadcms/ui/icons/ExternalLink'
import {
  type ComponentProps,
  type CSSProperties,
  createContext,
  type ReactNode,
  type RefObject,
  use,
  useLayoutEffect,
  useRef,
} from 'react'
import { ambientBackdropImage } from './ambientBackdrop'
import { previewFrameHeight } from './frameSizing'
import { RevertReplacementIcon } from './RevertReplacementIcon'

export type AssetPreviewAction = {
  label: string
  onClick: () => void
}

export type AssetPreviewLink = {
  label: string
  href: string
}

type AssetPreviewActions = {
  edit?: AssetPreviewAction
  replace?: AssetPreviewAction & { revert?: boolean }
  open?: AssetPreviewLink
  download?: AssetPreviewLink
}

const AssetPreviewContext = createContext<AssetPreviewActions | null>(null)

function useAssetPreview() {
  const context = use(AssetPreviewContext)
  if (!context) throw new Error('AssetPreview components must be rendered inside Root.')
  return context
}

function useAssetPreviewFrameSizing(
  frameRef: RefObject<HTMLDivElement | null>,
  fitViewport: boolean
) {
  useLayoutEffect(() => {
    const frame = frameRef.current
    if (!fitViewport || !frame) return
    const viewport = window.visualViewport
    const drawer = frame.closest<HTMLElement>('.drawer__content-children')
    // Measured from the frame's place in its scroll container, so scrolling never changes it.
    const measure = () => {
      if (!frame.getClientRects().length) return
      const frameTop = frame.getBoundingClientRect().top
      const viewportHeight = viewport?.height ?? window.innerHeight
      const available = drawer
        ? Math.min(drawer.clientHeight, viewportHeight) -
          (frameTop - drawer.getBoundingClientRect().top + drawer.scrollTop) -
          16
        : viewportHeight - (frameTop + window.scrollY) - 16
      const previous = Number.parseFloat(
        frame.style.getPropertyValue('--pss-detail-preview-height')
      )
      const height = `${previewFrameHeight(available, Number.isFinite(previous) ? previous : undefined)}px`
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
  }, [fitViewport, frameRef])
}

function Root({ actions, children }: { actions: AssetPreviewActions; children: ReactNode }) {
  return (
    <AssetPreviewContext value={actions}>
      <section className='pss-detail-preview'>{children}</section>
    </AssetPreviewContext>
  )
}

function Frame({
  children,
  className,
  fitViewport = true,
  style,
}: {
  children: ReactNode
  className?: string
  fitViewport?: boolean
  style?: CSSProperties
}) {
  const frameRef = useRef<HTMLDivElement>(null)
  useAssetPreviewFrameSizing(frameRef, fitViewport)
  return (
    <div
      className={`pss-asset-preview${fitViewport ? ' pss-asset-preview--fit-viewport' : ''}${className ? ` ${className}` : ''}`}
      ref={frameRef}
      style={style}
    >
      {children}
    </div>
  )
}

function Toolbar({ children }: { children: ReactNode }) {
  return <div className='pss-asset-preview__toolbar'>{children}</div>
}

function ActionGroup({ children }: { children?: ReactNode }) {
  return <div className='pss-asset-preview__action-group'>{children}</div>
}

function Edit() {
  const actions = useAssetPreview()
  const action = actions.edit
  if (!action) return null
  return (
    <Button
      aria-label={action.label}
      buttonStyle='icon-label'
      icon='edit'
      iconStyle='none'
      margin={false}
      onClick={action.onClick}
      size='large'
    />
  )
}

function Replace() {
  const actions = useAssetPreview()
  const action = actions.replace
  if (!action) return null
  return (
    <Button
      aria-label={action.label}
      buttonStyle='icon-label'
      icon={action.revert ? <RevertReplacementIcon /> : 'x'}
      iconStyle='none'
      margin={false}
      onClick={action.onClick}
      size='large'
      type='button'
    />
  )
}

function Open() {
  const actions = useAssetPreview()
  const action = actions.open
  if (!action) return null
  return (
    <Button
      aria-label={action.label}
      buttonStyle='icon-label'
      el='anchor'
      icon={<ExternalLinkIcon />}
      iconStyle='none'
      margin={false}
      newTab
      size='large'
      url={action.href}
    />
  )
}

function Download() {
  const actions = useAssetPreview()
  const action = actions.download
  if (!action) return null
  return (
    <Button
      buttonStyle='secondary'
      el='anchor'
      extraButtonProps={{ download: '' }}
      margin={false}
      size='small'
      url={action.href}
    >
      {action.label}
    </Button>
  )
}

/** Decorative blurred copy of the media, painted behind the sharp contained foreground. */
function AmbientBackdrop({ source }: { source?: string }) {
  return source ? (
    <span
      aria-hidden='true'
      className='pss-ambient-backdrop'
      style={{ backgroundImage: ambientBackdropImage(source) }}
    />
  ) : null
}

function Content({ backdrop, children }: { backdrop?: string; children: ReactNode }) {
  return (
    <div className='pss-asset-preview-surface pss-asset-preview-body'>
      <AmbientBackdrop key={backdrop} source={backdrop} />
      {children}
    </div>
  )
}

function ThumbnailSurface({
  backdrop,
  children,
  className,
}: {
  backdrop?: string
  children: ReactNode
  className?: string
}) {
  return (
    <span
      aria-hidden='true'
      className={`pss-asset-preview-surface pss-asset-preview-thumbnail${className ? ` ${className}` : ''}`}
    >
      <AmbientBackdrop key={backdrop} source={backdrop} />
      {children}
    </span>
  )
}

function Footer({ children }: { children: ReactNode }) {
  return <div className='pss-detail-preview__footer'>{children}</div>
}

function Image(props: ComponentProps<'img'>) {
  return <img {...props} />
}

function NativeVideo(props: ComponentProps<'video'>) {
  return <video {...props} />
}

/** Compatibility composition retained for the existing public AssetPreviewFrame export. */
export function RelationshipFrame({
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
  return (
    <Frame className={className} fitViewport={fitViewport} style={style}>
      <Toolbar>
        {startAction ?? <span />}
        {endAction}
      </Toolbar>
      <Content>{children}</Content>
    </Frame>
  )
}

export const AssetPreview = {
  Root,
  Frame,
  Toolbar,
  Actions: Toolbar,
  ActionGroup,
  Edit,
  Open,
  Download,
  Replace,
  Content,
  Footer,
  Image,
  ThumbnailSurface,
  NativeVideo,
}

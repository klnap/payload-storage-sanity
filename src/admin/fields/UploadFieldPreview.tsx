'use client'

import {
  Thumbnail,
  UploadField,
  useConfig,
  useDocumentEvents,
  useFieldPath,
  useFormFields,
  useLocale,
  useTranslation,
} from '@payloadcms/ui'
import type { UploadFieldClientProps } from 'payload'
import { formatAdminURL } from 'payload/shared'
import {
  type CSSProperties,
  Fragment,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { applyImageParams, isImagePath } from '@/consumers/imageParams'
import { mediaTypeFromMimeType } from '@/core/asset-kind'
import { type ResolvedPreviewSize, resolvePreviewSize } from '@/core/config/previewSize'
import { isSanityCompatibleHost } from '@/sanity/cdn'
import { justify } from '../gallery/justified'
import { AssetPreview } from '../upload/preview/AssetPreview'
import { useJustifiedDropAnimation } from './useJustifiedDropAnimation'

const detailsClass = 'upload-relationship-details'
const defaultSize = resolvePreviewSize(undefined, 'admin.previewSize')
const tileThumbnailSide = 390
const largeThumbnail = resolvePreviewSize('large', 'admin.previewSize')
const minTileSize = 80

type SelectedAsset = { collection: string; id: string }
type PreviewDocument = {
  id: string | number
  filename?: string
  height?: number
  mimeType?: string
  thumbnailURL?: string
  url?: string
  width?: number
}
type PreviewRow = {
  node: HTMLElement
  drag?: HTMLElement | null
  filenameNode: HTMLElement | null
  sortableItem?: HTMLElement | null
  url?: string
  filename?: string
  key: number
}

function selectedAssets(value: unknown, relationTo: UploadFieldClientProps['field']['relationTo']) {
  const allowed = Array.isArray(relationTo) ? relationTo : [relationTo]
  return (Array.isArray(value) ? value : [value]).flatMap((selection): SelectedAsset[] => {
    const relation = selection && typeof selection === 'object' && 'relationTo' in selection
    const collection = relation ? selection.relationTo : allowed[0]
    const selected = relation && 'value' in selection ? selection.value : selection
    const id = selected && typeof selected === 'object' && 'id' in selected ? selected.id : selected
    return typeof collection === 'string' &&
      allowed.includes(collection) &&
      (typeof id === 'number' || (typeof id === 'string' && id.length > 0))
      ? [{ collection, id: String(id) }]
      : []
  })
}

function usePreviewDocuments(selection: SelectedAsset[], api: string, locale: string) {
  const { mostRecentUpdate } = useDocumentEvents()
  // Reordering a field changes display order without changing the documents to fetch.
  const request = JSON.stringify(
    [...selection].sort(
      (a, b) => a.collection.localeCompare(b.collection) || a.id.localeCompare(b.id)
    )
  )
  const revision = selection.some(
    ({ collection, id }) =>
      mostRecentUpdate?.entitySlug === collection && String(mostRecentUpdate.id) === id
  )
    ? mostRecentUpdate?.updatedAt
    : undefined
  const [results, setResults] = useState<{
    locale: string
    revision?: string
    request: string
    docs: Map<string, PreviewDocument>
  }>()
  useEffect(() => {
    const selection = JSON.parse(request) as SelectedAsset[]
    if (!selection.length) return
    const controller = new AbortController()
    const groups = new Map<string, Set<string>>()
    for (const { collection, id } of selection) {
      const ids = groups.get(collection) ?? new Set<string>()
      ids.add(id)
      groups.set(collection, ids)
    }
    void Promise.allSettled(
      [...groups].map(async ([collection, ids]) => {
        // Match Payload UploadInput's read operation, including draft and locale selection.
        const body = new URLSearchParams({
          depth: '0',
          draft: 'true',
          limit: String(ids.size),
          locale,
        })
        for (const [index, id] of [...ids].entries()) body.set(`where[id][in][${index}]`, id)
        const response = await fetch(formatAdminURL({ apiRoute: api, path: `/${collection}` }), {
          body,
          credentials: 'same-origin',
          headers: { 'X-Payload-HTTP-Method-Override': 'GET' },
          method: 'POST',
          signal: controller.signal,
        })
        if (!response.ok) return []
        const { docs } = (await response.json()) as { docs?: PreviewDocument[] }
        return Array.isArray(docs)
          ? docs
              .filter((doc) => doc && ids.has(String(doc.id)))
              .map((doc) => [JSON.stringify([collection, String(doc.id)]), doc] as const)
          : []
      })
    ).then((batches) => {
      if (!controller.signal.aborted) {
        const docs = new Map(
          batches.flatMap((batch) => (batch.status === 'fulfilled' ? batch.value : []))
        )
        setResults({ locale, revision, request, docs })
      }
    })
    return () => controller.abort()
  }, [request, api, locale, revision])
  return results?.request === request && results.locale === locale && results.revision === revision
    ? results.docs
    : undefined
}

function absoluteURL(input: unknown, base?: string): URL | undefined {
  if (typeof input !== 'string' || !input) return
  try {
    const url = new URL(
      input,
      base || (typeof document === 'undefined' ? undefined : document.baseURI)
    )
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url
  } catch {
    return
  }
}

function RowPreview({ children }: { children: ReactNode }) {
  return (
    <AssetPreview.ThumbnailSurface className='pss-upload-field-preview__thumbnail'>
      {children}
    </AssetPreview.ThumbnailSurface>
  )
}

function RelationshipImagePreview({ src }: { src?: string }) {
  return src ? (
    <AssetPreview.Image alt='' decoding='async' loading='lazy' src={src} />
  ) : (
    <Thumbnail size='none' />
  )
}

function RelationshipVideoPreview({
  hoverTarget,
  poster,
  showVideoIndicator,
  src,
}: {
  hoverTarget?: HTMLElement | null
  poster?: string
  showVideoIndicator: boolean
  src?: string
}) {
  const [preview, setPreview] = useState<'idle' | 'loading' | 'playing'>('idle')
  const frameRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // The native drag surface covers the thumbnail in sortable cards.
    const target = hoverTarget ?? frameRef.current
    if (!src || !target) return

    const start = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') setPreview('loading')
    }
    const stop = () => setPreview('idle')
    target.addEventListener('pointerenter', start)
    target.addEventListener('pointerleave', stop)
    return () => {
      target.removeEventListener('pointerenter', start)
      target.removeEventListener('pointerleave', stop)
    }
  }, [hoverTarget, src])

  return (
    <div className='pss-upload-field-preview__video-content' ref={frameRef}>
      <RelationshipImagePreview src={poster} />
      {src && preview !== 'idle' && (
        <AssetPreview.NativeVideo
          autoPlay
          className='pss-upload-field-preview__video'
          data-playing={preview === 'playing'}
          loop
          muted
          onError={() => setPreview('idle')}
          onPlaying={() => setPreview('playing')}
          playsInline
          src={src}
        />
      )}
      {showVideoIndicator && preview !== 'playing' && (
        <svg className='pss-upload-field-preview__play' fill='currentColor' viewBox='0 0 24 24'>
          <path d='M8 5.5v13l10-6.5z' />
        </svg>
      )}
    </div>
  )
}

type UploadFieldPreviewProps = UploadFieldClientProps & {
  cdnBaseUrl?: string
  managedCollections?: string[]
  previewCollections?: string[]
  schemaReadOnly?: boolean
  size?: ResolvedPreviewSize
}

export function UploadFieldPreview({
  cdnBaseUrl,
  managedCollections,
  previewCollections,
  schemaReadOnly,
  size = defaultSize,
  ...props
}: UploadFieldPreviewProps) {
  const { field, path } = props
  const multiple = field.hasMany === true
  const tileSide = size.tallCover ? tileThumbnailSide : Math.max(size.width, tileThumbnailSide)
  const thumbnailWidth = multiple ? tileSide : size.width
  const thumbnailHeight = multiple ? tileSide : size.height
  // Compact frames can display the poster beyond its preset width. Request extra pixels for sharp
  // previews, up to the cover bounds, without downscaling any explicitly larger custom size.
  const posterWidth = Math.max(thumbnailWidth, Math.min(thumbnailWidth * 2, largeThumbnail.width))
  const posterHeight = Math.max(
    thumbnailHeight,
    Math.min(thumbnailHeight * 2, largeThumbnail.height)
  )
  const { config } = useConfig()
  const { code: locale } = useLocale()
  const { t } = useTranslation()
  const fieldPath = useFieldPath() || path
  const value = useFormFields(([fields]) => fields[fieldPath]?.value)
  const relationTo = field.relationTo
  const disabled = field.displayPreview === false
  const selection = useMemo(
    () => (disabled ? [] : selectedAssets(value, relationTo)),
    [disabled, value, relationTo]
  )
  const docs = usePreviewDocuments(selection, config.routes.api, locale)
  const root = useRef<HTMLDivElement>(null)
  const [rows, setRows] = useState<PreviewRow[]>([])
  const [tileList, setTileList] = useState<HTMLElement | null>(null)
  const [tileListWidth, setTileListWidth] = useState(0)
  const animateDrop = useJustifiedDropAnimation(tileList)

  useEffect(() => {
    if (disabled) return
    const wrapper = root.current
    if (!wrapper) return
    const keys = new WeakMap<HTMLElement, number>()
    let nextKey = 0
    const sync = () => {
      // Payload also puts `.upload` on the inner has-one and has-many cards.
      const cardList = wrapper.querySelector(':scope > .upload > .upload__dropzoneAndUpload')
      if (multiple) {
        setTileList(
          cardList?.querySelector<HTMLElement>('.upload--has-many__draggable-rows') ?? null
        )
      }
      const nodes =
        cardList?.querySelectorAll<HTMLElement>(`.${detailsClass}__imageAndDetails`) ?? []
      const current = [...nodes]
        .filter((node) => node.closest('.upload__dropzoneAndUpload') === cardList)
        .map((node) => {
          if (!keys.has(node)) keys.set(node, ++nextKey)
          const drag = multiple
            ? node
                .closest('.upload-field-card')
                ?.querySelector<HTMLElement>(':scope > .upload--has-many__drag')
            : undefined
          const filenameNode = node.querySelector<HTMLElement>(`.${detailsClass}__filename`)
          const nativeLink = filenameNode?.querySelector<HTMLAnchorElement>(
            ':scope > a:not(.pss-upload-field-preview__link)'
          )
          return {
            drag,
            filename: nativeLink?.textContent ?? filenameNode?.textContent ?? undefined,
            filenameNode,
            key: keys.get(node) ?? 0,
            node,
            sortableItem: multiple
              ? node.closest<HTMLElement>('.upload--has-many__dragItem')
              : undefined,
            url: nativeLink?.href,
          }
        })
      setRows((previous) =>
        previous.length === current.length &&
        previous.every(
          (row, i) =>
            row.node === current[i]?.node &&
            row.filenameNode === current[i]?.filenameNode &&
            row.drag === current[i]?.drag &&
            row.sortableItem === current[i]?.sortableItem &&
            row.url === current[i]?.url &&
            row.filename === current[i]?.filename
        )
          ? previous
          : current
      )
    }
    const observer = new MutationObserver(sync)
    observer.observe(wrapper, { attributeFilter: ['href'], childList: true, subtree: true })
    sync()
    return () => observer.disconnect()
  }, [disabled, multiple])

  useLayoutEffect(() => {
    if (!tileList) return
    const measure = () => {
      const width = Math.floor(tileList.getBoundingClientRect().width)
      if (width > 0) setTileListWidth(width)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(tileList)
    measure()
    return () => observer.disconnect()
  }, [tileList])

  const items = useMemo(() => {
    const assets = selection.map(({ collection, id }) => {
      const doc = docs?.get(JSON.stringify([collection, id]))
      return { collection, doc, url: absoluteURL(doc?.url, config.serverURL) }
    })
    return rows.map((row, index) => {
      // Use Payload's current row to avoid showing a stale preview during reloads.
      const matches = assets.filter(({ url }) => url?.href && url.href === row.url)
      const named = matches.filter(({ doc }) => doc?.filename === row.filename)
      const candidates = named.length ? named : matches
      const ordered = rows.length === assets.length ? assets[index] : undefined
      const asset =
        candidates.length === 1
          ? candidates[0]
          : ordered && candidates.includes(ordered)
            ? ordered
            : undefined
      const collection = (asset ?? ordered)?.collection
      const enabled = !collection || !previewCollections || previewCollections.includes(collection)
      const media = mediaTypeFromMimeType(
        typeof asset?.doc?.mimeType === 'string' ? asset.doc.mimeType : undefined
      )
      return { row, asset, enabled, media }
    })
  }, [selection, docs, config.serverURL, rows, previewCollections])

  const sizes = useMemo(() => {
    if (!tileList || !docs || !items.every(({ enabled, row }) => enabled && row.sortableItem))
      return []
    return justify(
      items.map(({ asset }) => {
        const { width, height } = asset?.doc ?? {}
        return width && height ? width / height : 4 / 3
      }),
      tileListWidth
    )
  }, [docs, items, tileList, tileListWidth])

  useLayoutEffect(() => {
    const positioned = items.flatMap(({ row }, index) => {
      const size = sizes[index]
      if (!size || !row.sortableItem) return []
      const { style } = row.sortableItem
      style.setProperty('--pss-upload-tile-width', `${size.width}px`)
      style.setProperty('--pss-upload-tile-height', `${size.height}px`)
      style.setProperty('--pss-upload-tile-row-end', `${size.marginInlineEnd ?? 0}px`)
      return [row.sortableItem]
    })
    animateDrop(positioned)
    return () => {
      for (const { style } of positioned) {
        style.removeProperty('--pss-upload-tile-width')
        style.removeProperty('--pss-upload-tile-height')
        style.removeProperty('--pss-upload-tile-row-end')
      }
    }
  }, [items, sizes, animateDrop])

  const readOnly = props.readOnly || schemaReadOnly || field.admin?.readOnly
  if (disabled) return <UploadField {...props} readOnly={readOnly} />

  return (
    <div
      className={
        multiple
          ? `pss-upload-field-preview pss-upload-field-preview--multiple${sizes.length ? ' pss-upload-field-preview--justified' : ''}`
          : 'pss-upload-field-preview'
      }
      ref={root}
      style={
        multiple ? ({ '--pss-upload-tile-min': `${minTileSize}px` } as CSSProperties) : undefined
      }
    >
      <UploadField {...props} field={{ ...field, displayPreview: false }} readOnly={readOnly} />
      {items.map(({ row, asset, enabled, media }) => {
        if (!enabled) return null
        const doc = asset?.doc
        const tinyMedia =
          multiple &&
          [doc?.width, doc?.height].some(
            (dimension) => typeof dimension === 'number' && dimension > 0 && dimension < minTileSize
          )
        const managed = asset && (managedCollections?.includes(asset.collection) ?? true)
        const visual = Boolean(managed && (media === 'image' || media === 'video'))
        const file = asset?.url
        const thumbnail = absoluteURL(doc?.thumbnailURL, config.serverURL)
        const isSanitySource = (url?: URL) =>
          Boolean(
            url && url.protocol === 'https:' && isSanityCompatibleHost(url.href, { cdnBaseUrl })
          )
        const poster =
          media === 'video' && isSanitySource(thumbnail) && isImagePath(thumbnail?.href ?? '')
            ? thumbnail
            : undefined
        const still = media === 'image' && isSanitySource(file) ? file : poster
        const image =
          still && isImagePath(still.href)
            ? applyImageParams(still.href, {
                width: poster ? posterWidth : thumbnailWidth,
                height: poster ? posterHeight : thumbnailHeight,
                fit: 'max',
              })
            : managed && media !== 'image'
              ? undefined
              : (still?.href ?? thumbnail?.href ?? (media === 'image' ? file?.href : undefined))
        const video =
          media === 'video' &&
          managed &&
          isSanitySource(file) &&
          file?.pathname.split('/').includes('files')
            ? file.href
            : undefined
        const cover = !multiple && visual
        const compact = cover && !size.tallCover
        const previewTarget = (cover || multiple) && row.node.parentElement
        const link = !cover && !multiple && managed && isSanitySource(file) ? file?.href : undefined
        const preview = (
          <RowPreview key={video ?? image}>
            {media === 'video' ? (
              <RelationshipVideoPreview
                hoverTarget={
                  multiple ? row.node.closest<HTMLElement>('.upload-field-card') : undefined
                }
                poster={image}
                showVideoIndicator={multiple || Boolean(video)}
                src={video}
              />
            ) : (
              <RelationshipImagePreview src={image} />
            )}
          </RowPreview>
        )
        return (
          <Fragment key={row.key}>
            {createPortal(
              <div
                className={
                  multiple
                    ? `pss-upload-field-preview__slot pss-upload-field-preview__slot--tile${tinyMedia ? ' pss-upload-field-preview__slot--tiny-media' : ''}`
                    : cover
                      ? `pss-upload-field-preview__slot pss-upload-field-preview__slot--cover${compact ? ' pss-upload-field-preview__slot--compact' : ''}`
                      : 'pss-upload-field-preview__slot'
                }
                style={
                  compact
                    ? ({ '--pss-upload-cover-height': `${size.height}px` } as CSSProperties)
                    : undefined
                }
              >
                {cover ? (
                  <AssetPreview.Frame fitViewport={false}>
                    <AssetPreview.Toolbar>
                      <span />
                    </AssetPreview.Toolbar>
                    <AssetPreview.Content>{preview}</AssetPreview.Content>
                  </AssetPreview.Frame>
                ) : (
                  preview
                )}
              </div>,
              previewTarget || row.node
            )}
            {row.drag &&
              createPortal(
                <span className='pss-gallery-visually-hidden'>
                  {t('general:sort')} {row.filename}
                </span>,
                row.drag
              )}
            {link &&
              row.filenameNode &&
              createPortal(
                <a
                  className='pss-upload-field-preview__link'
                  href={link}
                  rel='noopener noreferrer'
                  target='_blank'
                >
                  {link}
                </a>,
                row.filenameNode
              )}
          </Fragment>
        )
      })}
    </div>
  )
}

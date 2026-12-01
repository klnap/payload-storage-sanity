'use client'

import {
  Thumbnail,
  UploadField,
  useConfig,
  useDocumentEvents,
  useFieldPath,
  useFormFields,
  useLocale,
} from '@payloadcms/ui'
import type { UploadFieldClientProps } from 'payload'
import { formatAdminURL } from 'payload/shared'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { applyImageParams, isImagePath } from '@/consumers/imageParams'
import { mediaTypeFromMimeType } from '@/core/asset-kind'
import { type PreviewDimensions, resolvePreviewSize } from '@/core/config/previewSize'
import { isSanityCompatibleHost } from '@/sanity/cdn'

const detailsClass = 'upload-relationship-details'
const defaultSize = resolvePreviewSize(undefined, 'admin.previewSize')

type SelectedAsset = { collection: string; id: string }
type PreviewDocument = {
  id: string | number
  filename?: string
  mimeType?: string
  thumbnailURL?: string
  url?: string
}
type PreviewRow = { node: HTMLElement; url?: string; filename?: string; key: number }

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
  const revision = selection.some(
    ({ collection, id }) =>
      mostRecentUpdate?.entitySlug === collection && String(mostRecentUpdate.id) === id
  )
    ? mostRecentUpdate?.updatedAt
    : undefined
  const [results, setResults] = useState<{
    locale: string
    revision?: string
    selection: SelectedAsset[]
    docs: Map<string, PreviewDocument>
  }>()
  useEffect(() => {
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
        setResults({ locale, revision, selection, docs })
      }
    })
    return () => controller.abort()
  }, [selection, api, locale, revision])
  return results?.selection === selection &&
    results.locale === locale &&
    results.revision === revision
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

function RowPreview({ image, video, visual }: { image?: string; video?: string; visual: boolean }) {
  const [preview, setPreview] = useState<'idle' | 'loading' | 'playing'>('idle')
  return (
    <div
      aria-hidden='true'
      className={`pss-upload-field-preview__thumbnail${visual ? ' pss-upload-field-preview__thumbnail--visual' : ''}`}
      onPointerEnter={(event) => {
        if (video && event.pointerType !== 'touch') setPreview('loading')
      }}
      onPointerLeave={() => setPreview('idle')}
    >
      <Thumbnail fileSrc={image} size='none' />
      {video && preview !== 'idle' && (
        <video
          autoPlay
          className='pss-upload-field-preview__video'
          data-playing={preview === 'playing'}
          loop
          muted
          onError={() => setPreview('idle')}
          onPlaying={() => setPreview('playing')}
          playsInline
          src={video}
        />
      )}
      {video && preview !== 'playing' && (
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
  size?: PreviewDimensions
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
  const { config } = useConfig()
  const { code: locale } = useLocale()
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

  useEffect(() => {
    if (disabled) return
    const wrapper = root.current
    if (!wrapper) return
    const keys = new WeakMap<HTMLElement, number>()
    let nextKey = 0
    const sync = () => {
      const upload = wrapper.querySelector(':scope > .upload')
      const nodes = upload?.querySelectorAll<HTMLElement>(`.${detailsClass}__imageAndDetails`) ?? []
      const current = [...nodes]
        .filter((node) => node.closest('.upload') === upload)
        .map((node) => {
          if (!keys.has(node)) keys.set(node, ++nextKey)
          const filename = node.querySelector(`.${detailsClass}__filename`)
          return {
            filename: filename?.textContent ?? undefined,
            key: keys.get(node) ?? 0,
            node,
            url: filename?.querySelector('a')?.href,
          }
        })
      setRows((previous) =>
        previous.length === current.length &&
        previous.every(
          (row, i) =>
            row.node === current[i]?.node &&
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
  }, [disabled])

  const readOnly = props.readOnly || schemaReadOnly || field.admin?.readOnly
  if (disabled) return <UploadField {...props} readOnly={readOnly} />

  const assets = selection.map(({ collection, id }) => {
    const doc = docs?.get(JSON.stringify([collection, id]))
    return { collection, doc, url: absoluteURL(doc?.url, config.serverURL) }
  })

  return (
    <div className='pss-upload-field-preview' ref={root}>
      <UploadField {...props} field={{ ...field, displayPreview: false }} readOnly={readOnly} />
      {rows.map((row, index) => {
        // Use the URL on Payload's current row to avoid showing a stale preview during reloads.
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
        if (collection && previewCollections && !previewCollections.includes(collection))
          return null
        const doc = asset?.doc
        const managed = asset && (managedCollections?.includes(asset.collection) ?? true)
        const media = mediaTypeFromMimeType(
          typeof doc?.mimeType === 'string' ? doc.mimeType : undefined
        )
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
            ? applyImageParams(still.href, { ...size, fit: 'max' })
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
        return createPortal(
          <div
            className='pss-upload-field-preview__slot'
            style={{
              inlineSize: visual ? size.width : undefined,
              aspectRatio: visual ? `${size.width} / ${size.height}` : undefined,
            }}
          >
            <RowPreview key={video ?? image} image={image} video={video} visual={visual} />
          </div>,
          row.node,
          row.key
        )
      })}
    </div>
  )
}

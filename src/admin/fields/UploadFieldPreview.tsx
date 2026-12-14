'use client'

import {
  Spinner,
  UploadField,
  useConfig,
  useFieldPath,
  useFormFields,
  useLocale,
  useTranslation,
} from '@payloadcms/ui'
import { ExternalLinkIcon } from '@payloadcms/ui/icons/ExternalLink'
import type { UploadFieldClientProps } from 'payload'
import { type CSSProperties, Fragment, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { applyImageParams, isImagePath } from '@/consumers/imageParams'
import { type ResolvedPreviewSize, resolvePreviewSize } from '@/core/config/previewSize'
import { isSanityCompatibleHost } from '@/sanity/cdn'
import { AssetPreview } from '../upload/preview/AssetPreview'
import { RelationshipImagePreview, RelationshipVideoPreview } from './RelationshipMedia'
import { absoluteURL, matchPreviewRows, selectedAssets } from './relationshipPreview'
import { useGalleryDropzone } from './useGalleryDropzone'
import { useJustifiedTiles } from './useJustifiedTiles'
import { usePreviewDocuments } from './usePreviewDocuments'
import { useUploadRows } from './useUploadRows'

const defaultSize = resolvePreviewSize(undefined, 'admin.previewSize')
const tileThumbnailSide = 390
const largeThumbnail = resolvePreviewSize('large', 'admin.previewSize')
const minTileSize = 80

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

  const { loadingRows, rows, tileList } = useUploadRows(root, { disabled, multiple })

  const items = useMemo(() => {
    const assets = selection.map(({ collection, id }) => {
      const doc = docs?.get(JSON.stringify([collection, id]))
      return { collection, doc, url: absoluteURL(doc?.url, config.serverURL) }
    })
    return matchPreviewRows(rows, assets, previewCollections)
  }, [selection, docs, config.serverURL, rows, previewCollections])

  useGalleryDropzone(tileList)
  const sizes = useJustifiedTiles({ docs, items, tileList })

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
      {loadingRows &&
        createPortal(
          <div aria-label={t('general:loading')} role='status'>
            <Spinner loadingText={null} size='md' />
          </div>,
          loadingRows
        )}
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
          <AssetPreview.ThumbnailSurface
            className='pss-upload-field-preview__thumbnail'
            key={video ?? image}
          >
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
          </AssetPreview.ThumbnailSurface>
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
                  <AssetPreview.Frame fitViewport={false}>{preview}</AssetPreview.Frame>
                ) : (
                  preview
                )}
              </div>,
              previewTarget || row.node
            )}
            {row.openIconSlot &&
              createPortal(
                <>
                  {multiple ? (
                    <svg
                      aria-hidden='true'
                      className='pss-upload-field-preview__open'
                      fill='none'
                      viewBox='0 0 20 20'
                    >
                      <path className='stroke' d='M5 15 15 5M6 5h9v9' />
                    </svg>
                  ) : (
                    <ExternalLinkIcon className='pss-upload-field-preview__open' />
                  )}
                  <span className='pss-gallery-visually-hidden'>
                    {t('general:open')} {row.filename}
                  </span>
                </>,
                row.openIconSlot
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

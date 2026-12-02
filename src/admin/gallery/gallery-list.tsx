'use client'

import {
  DefaultListView,
  Spinner,
  toast,
  useAuth,
  useConfig,
  useListDrawerContext,
  useListQuery,
  useLocale,
  usePreferences,
  useSelection,
} from '@payloadcms/ui'
import type { ListViewClientProps } from 'payload'
import { formatAdminURL } from 'payload/shared'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { SanityUsageToolbarSlot } from '../usage/SanityUsageToolbarSlot'
import { useMediaTranslation } from '../useMediaTranslation'
import { presentMedia } from './asset'
import { type GalleryLayout, MediaCard } from './asset-card'
import { GalleryControls, type GalleryView, isGalleryView } from './gallery-controls'
import { justifiedRatio, justifyRows, type TileSize } from './justified'
import { MediaTypeFilter } from './media-type-filter'

// Payload 3.93 hides the list's beforeActions slot at its small breakpoint.
const smallToolbar = () => window.matchMedia('(max-width: 768px)')
function subscribeToToolbarSize(update: () => void) {
  const query = smallToolbar()
  query.addEventListener('change', update)
  return () => query.removeEventListener('change', update)
}

function hoverPreviewAvailable() {
  return (
    window.matchMedia('(hover: hover) and (pointer: fine)').matches &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function subscribeToHoverPreview(update: () => void) {
  const pointer = window.matchMedia('(hover: hover) and (pointer: fine)')
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  pointer.addEventListener('change', update)
  motion.addEventListener('change', update)
  return () => {
    pointer.removeEventListener('change', update)
    motion.removeEventListener('change', update)
  }
}

export function isGalleryQueryReady(
  querySlug: string | undefined,
  collectionSlug: string
): boolean {
  return querySlug === collectionSlug
}

function useGalleryView(collectionSlug: string, enabled: boolean) {
  const { user } = useAuth()
  const { getPreference, setPreference } = usePreferences()
  const key = `media-gallery-view-${encodeURIComponent(collectionSlug)}`
  const scope = user ? `${user.collection}:${user.id}:${key}` : key
  const [choice, setChoice] = useState<{ scope: string; view: GalleryView }>()
  const local = useRef<typeof choice>(undefined)
  const mt = useMediaTranslation()
  const saving = useRef(Promise.resolve())
  const authenticated = Boolean(user)

  useEffect(() => {
    if (!enabled || !authenticated || local.current?.scope === scope) return
    let cancelled = false
    const reading = saving.current.then(() => getPreference<unknown>(key))
    // A pending read can otherwise replace the freshly saved value in Payload's cache.
    saving.current = reading.then(
      () => undefined,
      () => undefined
    )
    void reading
      .then((saved) => {
        if (!cancelled && local.current?.scope !== scope && isGalleryView(saved)) {
          setChoice({ scope, view: saved })
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [authenticated, enabled, getPreference, key, scope])

  function changeView(view: GalleryView) {
    const next = { scope, view }
    local.current = next
    setChoice(next)
    if (authenticated) {
      saving.current = saving.current
        .then(() => setPreference(key, view))
        .catch(() => {
          toast.error(mt(K.gallerySaveLayoutFailed))
        })
    }
  }

  return {
    view: choice?.scope === scope ? choice.view : 'justified',
    changeView,
  } as const
}

function GalleryResults({
  collectionSlug,
  enableRowSelections,
  layout,
  cdnBaseUrl,
}: Pick<ListViewClientProps, 'collectionSlug' | 'enableRowSelections'> & {
  layout: GalleryLayout
  cdnBaseUrl?: string
}) {
  const mt = useMediaTranslation()
  const { data, collectionSlug: querySlug } = useListQuery()
  const { config } = useConfig()
  const { code } = useLocale()
  const { isInDrawer, onBulkSelect, onSelect } = useListDrawerContext()
  const { user } = useAuth()
  const { selected, setSelection } = useSelection()
  const canSelectMany = enableRowSelections && (!isInDrawer || Boolean(onBulkSelect))
  const docs = data?.docs
  // Use dimensions from already loaded previews when stored dimensions are missing or inaccurate.
  const [previewRatios, setPreviewRatios] = useState<ReadonlyMap<string, number>>(() => new Map())
  const items = useMemo(
    () =>
      (docs ?? []).flatMap((doc) => {
        const { id } = doc
        if (typeof id !== 'string' && typeof id !== 'number') return []
        const media = presentMedia(doc, code, cdnBaseUrl, mt)
        const ratio =
          (media.videoUrl ? previewRatios.get(media.videoUrl) : undefined) ??
          (media.poster ? previewRatios.get(media.poster) : undefined) ??
          media.ratio
        return [{ id, doc, media: { ...media, ratio } }]
      }),
    [docs, code, cdnBaseUrl, mt, previewRatios]
  )

  const resultsRef = useRef<HTMLUListElement>(null)
  const lastMeasuredWidth = useRef(0)
  const subscribeToResultsWidth = useCallback(
    (notify: () => void) => {
      if (layout !== 'justified') return () => {}
      const element = resultsRef.current
      if (!element) return () => {}
      const measure = () => {
        const width = Math.floor(element.getBoundingClientRect().width)
        if (width > 0) lastMeasuredWidth.current = width
        notify()
      }
      const observer = new ResizeObserver(measure)
      observer.observe(element)
      measure()
      return () => observer.disconnect()
    },
    [layout]
  )
  const getResultsWidth = useCallback(() => {
    if (layout !== 'justified') return 0
    const width = Math.floor(resultsRef.current?.getBoundingClientRect().width ?? 0)
    return width > 0 ? width : lastMeasuredWidth.current
  }, [layout])
  // Commit justified row sizes with the observed width, before the browser paints.
  // Keep the last positive width while Payload's full-screen mobile nav hides the content.
  const width = useSyncExternalStore(subscribeToResultsWidth, getResultsWidth, () => 0)
  const rows = useMemo(
    () =>
      layout === 'justified'
        ? justifyRows(
            items.map(({ media }) =>
              media.kind === 'video' ? media.ratio : justifiedRatio(media.ratio)
            ),
            width
          )
        : [],
    [items, layout, width]
  )
  const rowItems = useMemo(() => {
    let next = 0
    return rows.map((row) => row.map((size) => ({ item: items[next++], size })))
  }, [items, rows])
  const hoverPreviewAllowed = useSyncExternalStore(
    subscribeToHoverPreview,
    hoverPreviewAvailable,
    () => false
  )
  const [activePreviewId, setActivePreviewId] = useState<string>()
  const previewTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const previousLayout = useRef(layout)

  useEffect(() => () => clearTimeout(previewTimer.current), [])
  useEffect(() => {
    if (previousLayout.current === layout) return
    previousLayout.current = layout
    clearTimeout(previewTimer.current)
    previewTimer.current = undefined
    setActivePreviewId(undefined)
  }, [layout])

  if (!data || !isGalleryQueryReady(querySlug, collectionSlug))
    return (
      <div aria-label={mt(K.galleryLoading)} role='status'>
        <Spinner loadingText={null} size='lg' />
      </div>
    )

  const renderCard = (item: (typeof items)[number], size?: TileSize) => {
    const { id, doc, media } = item
    const editor: unknown = doc._userEditing
    const locked =
      doc._isLocked === true &&
      !!editor &&
      typeof editor === 'object' &&
      'id' in editor &&
      editor.id !== user?.id
    const href = isInDrawer
      ? undefined
      : formatAdminURL({
          adminRoute: config.routes.admin,
          path: `/collections/${collectionSlug}/${encodeURIComponent(String(id))}`,
        })

    return (
      <MediaCard
        href={href}
        key={id}
        layout={layout}
        media={media}
        onActivate={
          isInDrawer && onSelect
            ? () => onSelect({ collectionSlug, doc, docID: String(id) })
            : undefined
        }
        onPreviewEnter={
          hoverPreviewAllowed && media.kind === 'video' && media.videoUrl
            ? () => {
                clearTimeout(previewTimer.current)
                previewTimer.current = setTimeout(() => setActivePreviewId(String(id)), 350)
              }
            : undefined
        }
        onPreviewLeave={() => {
          clearTimeout(previewTimer.current)
          previewTimer.current = undefined
          setActivePreviewId(undefined)
        }}
        onVideoRatio={
          media.kind === 'video'
            ? (source, ratio) => {
                if (!Number.isFinite(ratio) || ratio <= 0 || ratio === media.ratio) return
                setPreviewRatios((previous) =>
                  previous.get(source) === ratio ? previous : new Map(previous).set(source, ratio)
                )
              }
            : undefined
        }
        previewing={hoverPreviewAllowed && activePreviewId === String(id)}
        selection={
          canSelectMany
            ? {
                checked: selected.get(id) === true,
                disabled: locked,
                toggle: () => setSelection(id),
              }
            : undefined
        }
        size={size}
      />
    )
  }

  return (
    <ul
      aria-label={mt(K.galleryResults)}
      className={`pss-gallery-results${layout === 'grid' ? ' pss-gallery-results--grid' : ' pss-gallery-results--justified'}`}
      ref={resultsRef}
    >
      {layout === 'justified'
        ? rowItems.map((row, index) => (
            <li className='pss-gallery-results__row' key={index} role='none'>
              <ul className='pss-gallery-results__row-items' role='none'>
                {row.map(({ item, size }) => renderCard(item, size))}
              </ul>
            </li>
          ))
        : items.map((item) => renderCard(item))}
    </ul>
  )
}

export function GalleryList({
  gallery = true,
  hasCustomDocumentLinks,
  cdnBaseUrl,
  mongo,
  ...props
}: ListViewClientProps & {
  gallery?: boolean
  hasCustomDocumentLinks?: boolean
  cdnBaseUrl?: string
  mongo?: boolean
}) {
  const { isGroupingBy } = useListQuery()
  const { isInDrawer } = useListDrawerContext()
  const enabled =
    gallery && props.viewType === 'list' && !isGroupingBy && (!hasCustomDocumentLinks || isInDrawer)
  const { view, changeView } = useGalleryView(props.collectionSlug, enabled)
  const mobile = useSyncExternalStore(
    subscribeToToolbarSize,
    () => smallToolbar().matches,
    () => false
  )

  const beforeActions =
    props.viewType === 'list' && !isInDrawer
      ? [...(props.beforeActions ?? []), <SanityUsageToolbarSlot key='sanity-usage' />]
      : props.beforeActions

  if (!enabled) {
    return <DefaultListView {...props} beforeActions={beforeActions} />
  }

  return (
    <DefaultListView
      {...props}
      beforeActions={
        mobile
          ? beforeActions
          : [
              ...(beforeActions ?? []),
              <GalleryControls
                key='media-views'
                mobile={false}
                onChange={changeView}
                view={view}
              />,
              <MediaTypeFilter key='media-type' mongo={mongo} />,
            ]
      }
      listMenuItems={
        mobile
          ? [
              ...(props.listMenuItems ?? []),
              <MediaTypeFilter key='media-type' mongo={mongo} />,
              <GalleryControls key='media-views' mobile onChange={changeView} view={view} />,
            ]
          : props.listMenuItems
      }
      Table={
        view === 'list' ? (
          props.Table
        ) : (
          <GalleryResults
            collectionSlug={props.collectionSlug}
            enableRowSelections={props.enableRowSelections}
            layout={view}
            cdnBaseUrl={cdnBaseUrl}
          />
        )
      }
    />
  )
}

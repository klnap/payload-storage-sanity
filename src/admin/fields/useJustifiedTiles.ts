'use client'

import { useLayoutEffect, useMemo, useState } from 'react'
import { justify } from '../gallery/justified'
import type { PreviewDocument, PreviewRow } from './relationshipPreview'
import { useJustifiedDropAnimation } from './useJustifiedDropAnimation'

/** Lays has-many previews out as justified rows and sizes each sortable card to its tile. */
export function useJustifiedTiles({
  docs,
  items,
  tileList,
}: {
  docs: Map<string, PreviewDocument> | undefined
  items: { asset?: { doc?: PreviewDocument }; enabled: boolean; row: PreviewRow }[]
  tileList: HTMLElement | null
}) {
  const [tileListWidth, setTileListWidth] = useState(0)
  const animateDrop = useJustifiedDropAnimation(tileList)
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
  return sizes
}

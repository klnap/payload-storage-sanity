'use client'

import { type RefObject, useEffect, useState } from 'react'
import type { PreviewRow } from './relationshipPreview'

const detailsClass = 'upload-relationship-details'

/**
 * Follows the rows Payload renders for an upload field. The plugin draws its previews into those
 * rows, so it observes Payload's DOM and exposes the rows and, for has-many fields, the tile list.
 */
export function useUploadRows(
  root: RefObject<HTMLElement | null>,
  { disabled, multiple }: { disabled: boolean; multiple: boolean }
) {
  const [rows, setRows] = useState<PreviewRow[]>([])
  const [loadingRows, setLoadingRows] = useState<HTMLElement | null>(null)
  const [tileList, setTileList] = useState<HTMLElement | null>(null)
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
        setLoadingRows(
          cardList?.querySelector<HTMLElement>(':scope > .upload__loadingRows') ?? null
        )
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
            openIconSlot: node.parentElement?.querySelector<HTMLElement>(
              `:scope > .${detailsClass}__actions > .${detailsClass}__edit .btn__icon`
            ),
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
            row.openIconSlot === current[i]?.openIconSlot &&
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
  }, [disabled, multiple, root])
  return { loadingRows, rows, tileList }
}

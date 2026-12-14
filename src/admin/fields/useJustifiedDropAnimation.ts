import { useCallback, useEffect, useRef } from 'react'
import { dropTarget } from './dropTarget'

const itemSelector = ':scope > .upload--has-many__dragItem'
const cardSelector = ':scope > .upload-field-card'
const activeHandleSelector = '.upload--has-many__drag[aria-pressed="true"]'

export function useJustifiedDropAnimation(list: HTMLElement | null) {
  const pending = useRef<{ measuredAt: number; rects: Map<HTMLElement, DOMRect> } | undefined>(
    undefined
  )
  const animations = useRef(new Set<Animation>())

  useEffect(() => {
    if (!list) return
    const movedCards = new Set<HTMLElement>()
    const clearPosition = (card: HTMLElement) => {
      card.style.removeProperty('--pss-upload-drag-translate')
      movedCards.delete(card)
    }
    const clearPreview = () => {
      for (const card of movedCards) clearPosition(card)
      list.removeAttribute('data-pss-drop-preview')
      list.style.removeProperty('--pss-upload-drop-slot')
      list.style.removeProperty('--pss-upload-drop-extra-height')
    }
    const updateSlots = () => {
      const items = [...list.querySelectorAll<HTMLElement>(itemSelector)]
      const activeIndex = items.findIndex((item) => item.querySelector(activeHandleSelector))
      if (activeIndex === -1 || !list.closest('.pss-upload-field-preview--justified')) {
        clearPreview()
        return
      }

      // Payload's native strategy moves the neighbours between the source and destination.
      // Use that range to preview the same order while keeping each tile's original dimensions.
      const shifted: number[] = []
      for (const [index, item] of items.entries()) {
        if (index === activeIndex || !item.style.transform) continue
        const { m41, m42 } = new DOMMatrixReadOnly(item.style.transform)
        if (m41 !== 0 || m42 !== 0) shifted.push(index)
      }
      const targetIndex = dropTarget(activeIndex, shifted)
      if (activeIndex === targetIndex) {
        clearPreview()
        return
      }

      const slots = items.map((item) => ({
        item,
        left: item.offsetLeft,
        top: item.offsetTop,
        width: item.offsetWidth,
        height: item.offsetHeight,
      }))
      const containerWidth = list.clientWidth
      const { columnGap, rowGap, direction } = getComputedStyle(list)
      const horizontalGap = Number.parseFloat(columnGap)
      const verticalGap = Number.parseFloat(rowGap)
      const originalHeight = Math.max(...slots.map(({ top, height }) => top + height))
      const [active] = slots.splice(activeIndex, 1)
      if (!active) return
      slots.splice(targetIndex, 0, active)

      let x = 0
      let y = 0
      let rowHeight = 0
      for (const { item, left, top, width, height } of slots) {
        if (x > 0 && x + width > containerWidth) {
          x = 0
          y += rowHeight + verticalGap
          rowHeight = 0
        }
        const projectedLeft = direction === 'rtl' ? containerWidth - x - width : x
        if (item === active.item) {
          list.style.setProperty(
            '--pss-upload-drop-slot',
            `inset(${y}px ${containerWidth - projectedLeft - width}px calc(100% - ${y + height}px) ${projectedLeft}px)`
          )
        } else {
          const card = item.querySelector<HTMLElement>(cardSelector)
          if (card) {
            card.style.setProperty(
              '--pss-upload-drag-translate',
              `${projectedLeft - left}px ${y - top}px`
            )
            movedCards.add(card)
          }
        }
        x += width + horizontalGap
        rowHeight = Math.max(rowHeight, height)
      }
      list.style.setProperty(
        '--pss-upload-drop-extra-height',
        `${Math.max(0, y + rowHeight - originalHeight)}px`
      )
      list.setAttribute('data-pss-drop-preview', '')
    }
    const observer = new MutationObserver((mutations) => {
      if (
        mutations.some(({ attributeName, target }) =>
          attributeName === 'aria-pressed'
            ? target instanceof HTMLElement && target.matches('.upload--has-many__drag')
            : target instanceof HTMLElement &&
              target.parentElement === list &&
              !target.querySelector(activeHandleSelector)
        )
      ) {
        updateSlots()
      }
    })
    observer.observe(list, {
      attributes: true,
      attributeFilter: ['aria-pressed', 'style'],
      subtree: true,
    })

    const reset = () => {
      pending.current = undefined
      for (const animation of animations.current) animation.cancel()
      animations.current.clear()
    }
    const capture = () => {
      if (
        window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
        !list.closest('.pss-upload-field-preview--justified') ||
        !list.querySelector(activeHandleSelector)
      )
        return

      // Capture before the native sensor commits the drop, including the moving tile's position.
      const rects = new Map(
        [...list.querySelectorAll<HTMLElement>(itemSelector)].map((item) => [
          item,
          (item.querySelector(cardSelector) ?? item).getBoundingClientRect(),
        ])
      )
      pending.current = { measuredAt: performance.now(), rects }
    }

    list.addEventListener('pointerdown', reset, true)
    window.addEventListener('mouseup', capture, true)
    window.addEventListener('touchend', capture, true)
    return () => {
      observer.disconnect()
      clearPreview()
      list.removeEventListener('pointerdown', reset, true)
      window.removeEventListener('mouseup', capture, true)
      window.removeEventListener('touchend', capture, true)
      reset()
    }
  }, [list])

  return useCallback((items: HTMLElement[]) => {
    const before = pending.current
    if (!before) return
    if (
      performance.now() - before.measuredAt > 1000 ||
      items.length !== before.rects.size ||
      !items.every((item) => before.rects.has(item))
    ) {
      pending.current = undefined
      return
    }
    if ([...before.rects.keys()].every((item, index) => items[index] === item)) return
    pending.current = undefined

    const after = items.map((item) => item.getBoundingClientRect())
    for (const [index, item] of items.entries()) {
      const start = before.rects.get(item)
      const end = after[index]
      if (!start?.width || !start.height || !end?.width || !end.height) continue
      const x = start.left - end.left
      const y = start.top - end.top
      if (!x && !y) continue

      // Independent transforms leave Payload's inline drag transform untouched.
      const animation = item.animate([{ translate: `${x}px ${y}px` }, { translate: '0px 0px' }], {
        duration: 200,
        easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
      })
      animations.current.add(animation)
      animation.onfinish = () => {
        animations.current.delete(animation)
      }
    }
  }, [])
}

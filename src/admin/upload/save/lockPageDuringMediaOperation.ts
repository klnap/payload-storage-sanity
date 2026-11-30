type MediaPageLock = { label: string; cancel?: () => void }

const pageLocks = new Set<MediaPageLock>()
let overlay: ReturnType<typeof createOverlay> | undefined

function activeLock() {
  const locks = [...pageLocks]
  return locks.findLast((lock) => lock.cancel) ?? locks.at(-1)
}

function createOverlay() {
  const previousFocus = document.activeElement
  const shield = document.createElement('div')
  shield.className = 'pss-media-operation-shield'
  shield.tabIndex = -1
  shield.setAttribute('role', 'dialog')
  shield.setAttribute('aria-modal', 'true')
  shield.setAttribute('aria-busy', 'true')

  const block = (event: Event) => {
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  const keydown = (event: KeyboardEvent) => {
    block(event)
    if (event.key === 'Escape') activeLock()?.cancel?.()
  }

  shield.setAttribute('aria-label', activeLock()?.label ?? '')
  document.body.appendChild(shield)
  shield.focus({ preventScroll: true })
  window.addEventListener('pointerdown', block, true)
  window.addEventListener('click', block, true)
  window.addEventListener('keydown', keydown, true)
  window.addEventListener('wheel', block, { capture: true, passive: false })

  const remove = () => {
    window.removeEventListener('pointerdown', block, true)
    window.removeEventListener('click', block, true)
    window.removeEventListener('keydown', keydown, true)
    window.removeEventListener('wheel', block, true)
    shield.remove()
    if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
      previousFocus.focus({ preventScroll: true })
    }
  }
  return { shield, remove }
}

export function lockPageDuringMediaOperation(lock: MediaPageLock): () => void {
  pageLocks.add(lock)
  overlay ??= createOverlay()
  overlay.shield.setAttribute('aria-label', activeLock()?.label ?? '')

  return () => {
    if (!pageLocks.delete(lock)) return
    const next = activeLock()
    if (next) {
      overlay?.shield.setAttribute('aria-label', next.label)
    } else {
      const current = overlay
      overlay = undefined
      current?.remove()
    }
  }
}

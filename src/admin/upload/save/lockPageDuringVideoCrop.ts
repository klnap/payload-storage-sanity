export function lockPageDuringVideoCrop(cancel: () => void) {
  const previousFocus = document.activeElement
  const shield = document.createElement('div')
  shield.className = 'pss-video-crop-shield'
  shield.tabIndex = -1
  shield.setAttribute('role', 'dialog')
  shield.setAttribute('aria-modal', 'true')
  shield.setAttribute('aria-label', 'Cropping video. Press Escape to cancel.')

  const block = (event: Event) => {
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  const keydown = (event: KeyboardEvent) => {
    block(event)
    if (event.key === 'Escape') cancel()
  }

  document.body.appendChild(shield)
  shield.focus({ preventScroll: true })
  window.addEventListener('pointerdown', block, true)
  window.addEventListener('click', block, true)
  window.addEventListener('keydown', keydown, true)
  window.addEventListener('wheel', block, { capture: true, passive: false })

  return () => {
    window.removeEventListener('pointerdown', block, true)
    window.removeEventListener('click', block, true)
    window.removeEventListener('keydown', keydown, true)
    window.removeEventListener('wheel', block, true)
    shield.remove()
    if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
      previousFocus.focus({ preventScroll: true })
    }
  }
}

import { useEffect } from 'react'

/** Let Payload handle selection, permissions and file drops on the populated gallery. */
export function useGalleryDropzone(list: HTMLElement | null) {
  useEffect(() => {
    const gallery = list?.closest<HTMLElement>('.upload--has-many')
    const field = gallery?.parentElement
    if (!gallery || !field) return

    const open = (event: MouseEvent) => {
      if (event.target !== gallery && event.target !== list) return
      field
        .querySelector<HTMLButtonElement>(':scope > .dropzone .upload__listToggler:enabled')
        ?.click()
    }

    // Only external file drags should put the native dropzone in front of sortable tiles.
    let dragDepth = 0
    const enter = (event: DragEvent) => {
      if (
        event.dataTransfer?.types.includes('Files') &&
        field.querySelector(':scope > .dropzone .upload__createNewToggler:enabled')
      ) {
        dragDepth++
        field.setAttribute('data-pss-file-drag', '')
      }
    }
    const clear = () => {
      dragDepth = 0
      field.removeAttribute('data-pss-file-drag')
    }
    // Moving from a tile onto the dropzone enters the new target before leaving the old one.
    const leave = () => {
      if (dragDepth > 0 && --dragDepth === 0) clear()
    }

    gallery.addEventListener('click', open)
    field.addEventListener('dragenter', enter, true)
    field.addEventListener('dragleave', leave, true)
    field.addEventListener('drop', clear, true)
    return () => {
      gallery.removeEventListener('click', open)
      field.removeEventListener('dragenter', enter, true)
      field.removeEventListener('dragleave', leave, true)
      field.removeEventListener('drop', clear, true)
      clear()
    }
  }, [list])
}

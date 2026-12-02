import { Button } from '@payloadcms/ui'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { useMediaTranslation } from '../useMediaTranslation'

const views = [
  {
    value: 'justified',
    label: K.galleryJustified,
    path: 'M1 2h9v5H1z M12 2h3v5h-3z M1 9h5v5H1z M8 9h7v5H8z',
  },
  {
    value: 'grid',
    label: K.galleryGrid,
    path: 'M1 1h6v6H1z M9 1h6v6H9z M1 9h6v6H1z M9 9h6v6H9z',
  },
  {
    value: 'list',
    label: K.galleryList,
    path: 'M1 2h14v2H1z M1 7h14v2H1z M1 12h14v2H1z',
  },
] as const

export type GalleryView = (typeof views)[number]['value']

export function isGalleryView(value: unknown): value is GalleryView {
  return views.some((view) => view.value === value)
}

export function GalleryControls({
  mobile,
  onChange,
  view,
}: {
  mobile: boolean
  onChange: (view: GalleryView) => void
  view: GalleryView
}) {
  const mt = useMediaTranslation()
  return (
    <div
      className={
        mobile ? 'pss-gallery-controls pss-gallery-controls--mobile' : 'pss-gallery-controls'
      }
    >
      <div
        aria-label={mt(K.galleryLayout)}
        className='pss-gallery-controls__group'
        role='group'
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          if (!(event.target instanceof HTMLButtonElement)) return
          const buttons = Array.from(event.currentTarget.querySelectorAll('button'))
          const index = buttons.indexOf(event.target)
          if (index < 0) return
          event.preventDefault()
          const step = event.key === 'ArrowRight' ? 1 : -1
          buttons[(index + step + buttons.length) % buttons.length]?.focus()
        }}
      >
        {views.map(({ value, label, path }) => (
          <Button
            key={value}
            aria-label={mt(label)}
            buttonStyle='none'
            className='pss-gallery-controls__trigger'
            extraButtonProps={{ 'aria-pressed': value === view, title: mt(label) }}
            margin={false}
            onClick={() => onChange(value)}
            type='button'
          >
            <svg aria-hidden='true' fill='currentColor' height='16' viewBox='0 0 16 16' width='16'>
              <path d={path} />
            </svg>
          </Button>
        ))}
      </div>
    </div>
  )
}

import type { GlobalConfig } from 'payload'

/** Media selected here is shown by the local Next.js consumer example. */
export const FrontendPlayground: GlobalConfig = {
  slug: 'frontend-playground',
  access: { read: () => true },
  fields: [
    { name: 'image', label: 'Image', type: 'upload', relationTo: 'media' },
    { name: 'video', label: 'Video', type: 'upload', relationTo: 'media' },
  ],
}

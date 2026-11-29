import type { CollectionConfig } from 'payload'

const authenticated = ({ req }: { req: { user?: unknown } }): boolean => Boolean(req.user)

export const Media: CollectionConfig = {
  slug: 'media',
  access: {
    create: authenticated,
    delete: authenticated,
    read: authenticated,
    update: authenticated,
  },
  admin: {
    defaultColumns: ['filename', 'caption', 'updatedAt'],
    useAsTitle: 'filename',
  },
  upload: {
    crop: true,
    focalPoint: true,
    mimeTypes: ['image/*', 'video/*', 'audio/*', 'application/pdf', 'text/plain'],
  },
  fields: [
    { name: 'caption', type: 'text' },
    { name: 'credit', type: 'text' },
  ],
}

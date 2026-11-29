import type { CollectionConfig } from 'payload'

const authenticated = ({ req }: { req: { user?: unknown } }): boolean => Boolean(req.user)

export const Articles: CollectionConfig = {
  slug: 'articles',
  access: {
    create: authenticated,
    delete: authenticated,
    read: authenticated,
    update: authenticated,
  },
  admin: {
    defaultColumns: ['title', 'heroMedia', '_status', 'updatedAt'],
    useAsTitle: 'title',
  },
  versions: { drafts: true },
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'heroMedia', type: 'upload', relationTo: 'media' },
    { name: 'body', type: 'richText' },
  ],
}

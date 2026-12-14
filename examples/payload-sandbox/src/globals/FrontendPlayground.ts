import type { PreviewSize } from '@klnap/payload-storage-sanity'
import type { Field, GlobalConfig, UploadField } from 'payload'

const preview = (name: string, label: string, previewSize?: PreviewSize): UploadField => ({
  name,
  label,
  type: 'upload',
  relationTo: 'media',
  ...(previewSize !== undefined && { custom: { sanityStorage: { previewSize } } }),
})

const typedPreview = (name: string, label: string, mimeKind: 'image' | 'video'): UploadField => ({
  name,
  label,
  type: 'upload',
  relationTo: 'media',
  filterOptions: { mimeType: { contains: `${mimeKind}/` } },
  custom: { sanityStorage: { previewSize: 'large' } },
})

const hideField = (field: Field): Field =>
  ({
    ...field,
    admin: {
      ...('admin' in field ? field.admin : {}),
      condition: () => false,
    },
  }) as Field

const legacyFields: Field[] = [
  preview('image', 'Image'),
  preview('video', 'Video'),
  preview('mediumImage', 'Medium image (plugin default)'),
  preview('mediumVideo', 'Medium video (plugin default)'),
  preview('largeImage', 'Large image'),
  preview('largeVideo', 'Large video'),
  preview('customImage', 'Custom image (480 × 270)', { width: 480, height: 270 }),
  preview('customVideo', 'Custom video (480 × 270)', { width: 480, height: 270 }),
  preview('cover', 'Cover', 'large'),
  { ...preview('multipleAssets', 'Multiple assets', 'large'), hasMany: true as const },
  {
    name: 'galleries',
    type: 'array',
    labels: { singular: 'Gallery', plural: 'Galleries' },
    fields: [
      { name: 'title', label: 'Title', type: 'text', required: true },
      { ...preview('assets', 'Multiple assets', 'large'), hasMany: true as const },
    ],
  },
]

/** Media selected here is shown by the local Next.js consumer example. */
export const FrontendPlayground: GlobalConfig = {
  slug: 'frontend-playground',
  access: { read: () => true },
  fields: [
    typedPreview('imageForRenderer', 'Image', 'image'),
    typedPreview('videoForRenderer', 'Video', 'video'),
    // Keep old playground values in the schema to avoid dropping local data, but hide them.
    ...legacyFields.map(hideField),
  ],
}

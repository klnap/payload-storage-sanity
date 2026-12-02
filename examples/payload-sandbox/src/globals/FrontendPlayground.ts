import type { PreviewSize } from '@klnap/payload-storage-sanity'
import type { GlobalConfig, UploadField } from 'payload'

const preview = (name: string, label: string, previewSize?: PreviewSize): UploadField => ({
  name,
  label,
  type: 'upload',
  relationTo: 'media',
  ...(previewSize !== undefined && { custom: { sanityStorage: { previewSize } } }),
})

/** Media selected here is shown by the local Next.js consumer example. */
export const FrontendPlayground: GlobalConfig = {
  slug: 'frontend-playground',
  access: { read: () => true },
  fields: [
    preview('image', 'Small image', 'small'),
    preview('video', 'Small video', 'small'),
    preview('mediumImage', 'Medium image (plugin default)'),
    preview('mediumVideo', 'Medium video (plugin default)'),
    preview('largeImage', 'Large image', 'large'),
    preview('largeVideo', 'Large video', 'large'),
    preview('customImage', 'Custom image (480 × 270)', { width: 480, height: 270 }),
    preview('customVideo', 'Custom video (480 × 270)', { width: 480, height: 270 }),
    preview('cover', 'Cover', 'large'),
    { ...preview('multipleAssets', 'Multiple assets', 'large'), hasMany: true },
    {
      name: 'galleries',
      type: 'array',
      labels: { singular: 'Gallery', plural: 'Galleries' },
      fields: [
        { name: 'title', label: 'Title', type: 'text', required: true },
        { ...preview('assets', 'Multiple assets', 'large'), hasMany: true },
      ],
    },
  ],
}

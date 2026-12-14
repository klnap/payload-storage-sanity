import type { Block, Config, Field, UploadField } from 'payload'
import { fieldHasSubFields } from 'payload/shared'
import { type ResolvedPreviewSize, resolvePreviewSize } from '@/core/config/previewSize'

const previewComponent = '@klnap/payload-storage-sanity/admin#UploadFieldPreview'

export function applyUploadFieldPreviews(
  config: Config,
  managedSlugs: ReadonlySet<string>,
  defaultSize: ResolvedPreviewSize,
  cdnBaseUrl?: string
): Config {
  if (!managedSlugs.size) return config
  const nativePreviewDisabled = new Set(
    config.collections?.flatMap(({ slug, upload }) =>
      typeof upload === 'object' && upload?.displayPreview === false ? [slug] : []
    )
  )

  const mapBlock = (block: Block, path: string, readOnly = false): Block => ({
    ...block,
    fields: mapFields(block.fields, `${path}.${block.slug}`, readOnly),
  })

  function mapFields(fields: Field[], parent: string, inheritedReadOnly = false): Field[] {
    return fields.map((field) => {
      const path = 'name' in field ? `${parent}.${field.name}` : parent
      const fieldReadOnly =
        field.admin && 'readOnly' in field.admin ? field.admin.readOnly : undefined
      const readOnly = typeof fieldReadOnly === 'boolean' ? fieldReadOnly : inheritedReadOnly
      if (field.type === 'blocks') {
        return {
          ...field,
          blocks: (field.blocks ?? []).map((block) => mapBlock(block, path, readOnly)),
          ...(field.blockReferences && {
            blockReferences: field.blockReferences.map((block) =>
              typeof block === 'string' ? block : mapBlock(block, path, readOnly)
            ),
          }),
        }
      }
      if (field.type === 'tabs') {
        return {
          ...field,
          tabs: field.tabs.map((tab) => ({
            ...tab,
            fields: mapFields(tab.fields, 'name' in tab ? `${path}.${tab.name}` : path, readOnly),
          })),
        }
      }
      if (fieldHasSubFields(field))
        return { ...field, fields: mapFields(field.fields, path, readOnly) }
      if (field.type !== 'upload') return field

      const slugs = Array.isArray(field.relationTo) ? field.relationTo : [field.relationTo]
      const managedCollections = slugs.filter((slug) => managedSlugs.has(slug))
      if (!managedCollections.length) return field
      const size = resolvePreviewSize(
        field.custom?.sanityStorage?.previewSize,
        `${path}.custom.sanityStorage.previewSize`,
        defaultSize
      )
      if (field.displayPreview === false || field.admin?.components?.Field !== undefined)
        return field
      const previewCollections = slugs.filter(
        (slug) => field.displayPreview === true || !nativePreviewDisabled.has(slug)
      )
      if (!previewCollections.length) return field

      // Only the shared admin component config changes for either UploadField variant.
      return {
        ...field,
        admin: {
          ...field.admin,
          components: {
            ...field.admin?.components,
            Field: {
              path: previewComponent,
              clientProps: {
                cdnBaseUrl,
                managedCollections,
                previewCollections,
                schemaReadOnly: readOnly,
                size,
              },
            },
          },
        },
      } as UploadField
    })
  }

  return {
    ...config,
    collections: config.collections?.map((collection) => ({
      ...collection,
      fields: mapFields(collection.fields, `collections.${collection.slug}`),
    })),
    globals: config.globals?.map((global) => ({
      ...global,
      fields: mapFields(global.fields, `globals.${global.slug}`),
    })),
    blocks: config.blocks?.map((block) => mapBlock(block, 'blocks')),
  }
}

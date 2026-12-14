import type { Field } from 'payload'
import type { SanityStorageCollectionOptions } from '@/core/config'
import { POSTER_DRAFT_FIELD, VIDEO_UPLOAD_MEASUREMENT_FIELD } from '@/core/contracts'
import {
  collectionHasAltField,
  collectTopLevelFieldNames,
  finalizeSanityMediaCollectionFields,
  type LocaleLike,
  localizedAltGroupField,
  localizedTextField,
  plainAltTextField,
  plainTitleField,
} from '@/payload/fields'
import type { ResolvedCollectionAltOptions } from '@/payload/fields/localizedAltGroup'

type LocalizedFieldOption = NonNullable<SanityStorageCollectionOptions['localizedFields']>[number]

/** Names reserved on every media collection, in addition to the host's own top-level fields. */
const PLUGIN_MANAGED_FIELD_NAMES = [
  'alt',
  'title',
  'sanity',
  'poster',
  'sync',
  'mediaReferences',
  '_objectKey',
]

/** Top-level field names the host defines; throws when the host claims `poster`. */
export function hostFieldNames(slug: string, fields: Field[]): Set<string> {
  const names = new Set(collectTopLevelFieldNames(fields))
  if (names.has('poster')) {
    throw new Error(`The "poster" field is reserved by Sanity media collection "${slug}".`)
  }
  return names
}

const hiddenVirtualJsonField = (name: string): Field => ({
  name,
  type: 'json',
  virtual: true,
  admin: { hidden: true },
})

export type MediaFieldInput = {
  slug: string
  fields: Field[]
  userFieldNames: Set<string>
  alt: ResolvedCollectionAltOptions
  titleInput: boolean
  localizedFields: LocalizedFieldOption[]
  localizationLocales: LocaleLike[]
  posterDraft: boolean
}

/**
 * Builds the media field list: alt, localized text groups, title and poster-draft fields,
 * then the Sanity media finalization. Also reports whether alt is a localized group.
 */
export function buildMediaFields(input: MediaFieldInput): {
  fields: Field[]
  localizedAltGroup: boolean
} {
  const { slug, fields, userFieldNames, alt, titleInput, localizedFields, posterDraft } = input
  const locales = input.localizationLocales
  const hasAlt = collectionHasAltField(fields)
  const altFields: Field[] = []

  if (alt.enabled) {
    if (hasAlt) {
      if (process.env.NODE_ENV !== 'production') {
        // biome-ignore lint/suspicious/noConsole: development-only collection configuration warning
        console.warn(
          `[@klnap/payload-storage-sanity] collections.${slug}.alt.enabled but the collection already has an "alt" field; skipping alt injection.`
        )
      }
    } else if (locales.length === 0) {
      altFields.push(plainAltTextField({ required: alt.required }))
    } else {
      altFields.push(localizedAltGroupField(locales, { required: alt.required }))
    }
  }

  if (localizedFields.length > 0 && locales.length === 0) {
    throw new Error(
      `payload-storage-sanity: collections.${slug}.localizedFields requires Payload localization with at least one locale`
    )
  }

  const localizedNames = new Set<string>()
  const reservedNames = new Set([...userFieldNames, ...PLUGIN_MANAGED_FIELD_NAMES])
  for (const localizedField of localizedFields) {
    if (reservedNames.has(localizedField.name) || localizedNames.has(localizedField.name)) {
      throw new Error(
        `payload-storage-sanity: collections.${slug}.localizedFields field "${localizedField.name}" conflicts with an existing or plugin-managed field`
      )
    }
    localizedNames.add(localizedField.name)
    altFields.push(localizedTextField(localizedField, locales))
  }

  // The asset title is on by default; a collection that defines its own `title` keeps it.
  if (titleInput) altFields.push(plainTitleField())

  if (posterDraft && userFieldNames.has(POSTER_DRAFT_FIELD)) {
    throw new Error(`payload-storage-sanity: reserved poster draft field conflicts on "${slug}"`)
  }
  if (posterDraft && userFieldNames.has(VIDEO_UPLOAD_MEASUREMENT_FIELD)) {
    throw new Error(
      `payload-storage-sanity: reserved video measurement field conflicts on "${slug}"`
    )
  }

  const posterFields = posterDraft
    ? [
        hiddenVirtualJsonField(POSTER_DRAFT_FIELD),
        hiddenVirtualJsonField(VIDEO_UPLOAD_MEASUREMENT_FIELD),
      ]
    : []

  return {
    localizedAltGroup: alt.enabled && locales.length > 0 && !hasAlt,
    fields: finalizeSanityMediaCollectionFields(
      [...fields, ...altFields, ...posterFields],
      userFieldNames,
      true
    ),
  }
}

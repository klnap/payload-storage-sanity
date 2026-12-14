import type { SanitizedConfig, TypeWithID } from 'payload'
import type { SanityMediaDocument } from '@/assets/document'
import { getSanityAssetFromMedia } from '@/sanity/assets'
import { buildMediaUsageAdminPath } from '../report/assetUsageAdminPath'
import type { MediaUsageEntry, MediaUsageReferenceLayer } from '../report/assetUsageEntry'
import { resolveAdminLabel } from '../report/resolveAdminLabel'
import type { MediaUploadTarget } from './collectAssetUploadTargets'

/** Config and request locale used to label scan results. */
export type UsageLabelContext = {
  config: SanitizedConfig
  locale?: string | null
  fallbackLocale?: string | null
  localeCodes: string[]
}

export type VersionRecord = { id: number | string; parent: number | string; version: unknown }

function collectionLabel(config: SanitizedConfig, slug: string): string {
  const collection = config.collections.find((entry) => entry.slug === slug)
  if (!collection) return slug
  const labels = collection.labels
  if (labels?.singular != null && labels.singular !== '') return String(labels.singular)
  return slug
}

export function documentTitle(
  doc: TypeWithID,
  useAsTitle: string,
  locale?: string | null,
  fallbackLocale?: string | null
): string {
  const record = doc as TypeWithID & Record<string, unknown>

  const name = resolveAdminLabel(record.name, locale, fallbackLocale)
  if (name) return name

  const assetOriginal = getSanityAssetFromMedia(doc as SanityMediaDocument)?.originalFilename
  if (typeof assetOriginal === 'string' && assetOriginal.trim().length > 0) {
    return assetOriginal.trim()
  }

  const originalFilename = resolveAdminLabel(record.originalFilename, locale, fallbackLocale)
  if (originalFilename) return originalFilename

  if (useAsTitle !== 'name' && useAsTitle !== 'originalFilename') {
    const byTitle = resolveAdminLabel(record[useAsTitle], locale, fallbackLocale)
    if (byTitle) return byTitle
  }

  if (doc.id != null) return String(doc.id)
  return 'Document'
}

export function versionReferenceLayer(
  version: unknown,
  localeCodes: string[]
): MediaUsageReferenceLayer {
  if (version == null || typeof version !== 'object') return 'version'
  const status = (version as Record<string, unknown>)._status
  if (status === 'published') return 'published'
  if (status === 'draft') return 'draft'
  if (status != null && typeof status === 'object') {
    const localizedStatus = status as Record<string, unknown>
    if (localeCodes.some((locale) => localizedStatus[locale] === 'published')) {
      return 'published'
    }
    if (localeCodes.some((locale) => localizedStatus[locale] === 'draft')) {
      return 'draft'
    }
  }
  return 'version'
}

function makeUsageEntry(
  args: Omit<MediaUsageEntry, 'adminPath'> & {
    config: SanitizedConfig
    target: MediaUploadTarget
  }
): MediaUsageEntry {
  const { config, target, referenceLayer, versionId, ...rest } = args
  return {
    ...rest,
    referenceLayer,
    versionId,
    adminPath: buildMediaUsageAdminPath({
      config,
      target,
      documentId: rest.id,
      versionId,
    }),
  }
}

function adminUseAsTitle(config: SanitizedConfig, slug: string): string {
  return config.collections?.find((entry) => entry.slug === slug)?.admin?.useAsTitle ?? 'id'
}

function globalTitle(ctx: UsageLabelContext, slug: string): string {
  const label = ctx.config.globals?.find((entry) => entry.slug === slug)?.label
  return resolveAdminLabel(label, ctx.locale, ctx.fallbackLocale) || slug
}

/** Entry for a collection document, or for a version when `versionId` is set (`titled` is then the version snapshot). */
export function collectionUsageEntry(
  ctx: UsageLabelContext,
  target: MediaUploadTarget,
  source: {
    id: number | string
    titled: TypeWithID
    referenceLayer: MediaUsageReferenceLayer
    versionId?: number | string
  }
): MediaUsageEntry {
  const slug = target.collectionSlug
  return makeUsageEntry({
    config: ctx.config,
    target,
    type: 'collection',
    id: source.id,
    title: documentTitle(
      source.titled,
      adminUseAsTitle(ctx.config, slug),
      ctx.locale,
      ctx.fallbackLocale
    ),
    name: target.label,
    collectionSlug: slug,
    collectionLabel: collectionLabel(ctx.config, slug),
    fieldPath: target.fieldPath,
    fieldLabel: target.fieldLabel,
    referenceLayer: source.referenceLayer,
    versionId: source.versionId,
  })
}

export function globalUsageEntry(
  ctx: UsageLabelContext,
  target: MediaUploadTarget,
  referenceLayer: MediaUsageReferenceLayer,
  versionId?: number | string
): MediaUsageEntry {
  const title = globalTitle(ctx, target.collectionSlug)
  return makeUsageEntry({
    config: ctx.config,
    target,
    type: 'global',
    id: target.collectionSlug,
    title,
    name: title,
    collectionSlug: target.collectionSlug,
    collectionLabel: title,
    fieldPath: target.fieldPath,
    fieldLabel: target.fieldLabel,
    referenceLayer,
    versionId,
  })
}

export function versionUsageEntry(
  ctx: UsageLabelContext,
  target: MediaUploadTarget,
  versionDoc: VersionRecord
): MediaUsageEntry {
  const version = versionDoc.version as TypeWithID & Record<string, unknown>
  const referenceLayer = versionReferenceLayer(version, ctx.localeCodes)
  if (target.type === 'global') {
    return globalUsageEntry(ctx, target, referenceLayer, versionDoc.id)
  }
  return collectionUsageEntry(ctx, target, {
    id: versionDoc.parent,
    titled: version,
    referenceLayer,
    versionId: versionDoc.id,
  })
}

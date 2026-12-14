import type { CollectionSlug, GlobalSlug, Payload, SanitizedConfig, Where } from 'payload'
import type { MediaUsageEntry } from '../report/assetUsageEntry'
import { collapseMediaUsageEntries } from '../report/collapseAssetUsageEntries'
import { getLocaleCodes, readLocalesOption, valueMatchesMediaId } from './assetReferenceScanUtils'
import type { MediaUploadTarget } from './collectAssetUploadTargets'
import { collectMediaUploadTargets, collectRichTextHosts } from './collectAssetUploadTargets'
import { forEachMediaReference } from './richTextReferences'
import {
  collectionUsageEntry,
  globalUsageEntry,
  type UsageLabelContext,
  type VersionRecord,
  versionUsageEntry,
} from './usageEntries'
import { compareUsageEntries, createUsageMatches, type UsageMatches } from './usageMatches'

export type FindMediaUsageArgs = {
  config: SanitizedConfig
  mediaCollectionSlug: string
  mediaId: number | string
  payload: Payload
  req?: Parameters<Payload['find']>[0]['req']
  /** Number of results requested per Payload page; scans continue until complete. */
  limitPerField?: number
  stopOnFirstMatch?: boolean
  /**
   * When true (default), scans **published** (`draft: false`) and **draft** (`draft: true`) layers.
   * Draft-only scans miss references still live on published versions after a draft removes the field.
   */
  includePublishedAndDraft?: boolean
  /**
   * When true (default), returns one row per document+field (published wins over draft).
   * Set false only if you need every scanned layer separately.
   */
  collapseForDisplay?: boolean
  /**
   * Access mode for the reference scan.
   * - `true` (default): privileged scan of **every** reference. Required for integrity checks
   *   (the delete guard must see references the caller cannot read).
   * - `false`: scan as the requester (`req.user`). Use for user-visible usage listings so the
   *   caller never sees titles, slugs or ids of documents they cannot read.
   */
  overrideAccess?: boolean
}

const DEFAULT_PER_FIELD_LIMIT = 50
// Rich text is scanned by walking documents. A host larger than this fails the scan (the delete is refused).
const RICH_TEXT_PAGE_SIZE = 200
const MAX_RICH_TEXT_SCAN_DOCS = 5_000
const VERSION_PAGE_SIZE = 200
const MAX_VERSION_SCAN_DOCS = 5_000
/**
 * True when a rich text JSON value (or any nested value) holds an `upload` node or a link to the media
 * document. Unknown or pathologically deep structures count as a reference, so the delete guard fails closed.
 */
export function containsMediaUploadNode(
  value: unknown,
  mediaCollectionSlug: string,
  mediaId: number | string
): boolean {
  const targetId = String(mediaId)
  let found = false
  const deep = forEachMediaReference(value, mediaCollectionSlug, (raw) => {
    if (valueMatchesMediaId(raw, targetId)) found = true
  })
  return found || deep
}

/** Inputs shared by every scan step of one `findMediaUsage` call. */
type ScanState = {
  payload: Payload
  req: FindMediaUsageArgs['req']
  config: SanitizedConfig
  mediaCollectionSlug: string
  mediaId: number | string
  limitPerField: number
  overrideAccess: boolean
  readLocales: 'all' | undefined
  labels: UsageLabelContext
  matches: UsageMatches
}

function defaultLocale(config: SanitizedConfig): string | undefined {
  const loc = config.localization
  if (loc && typeof loc === 'object' && 'defaultLocale' in loc) {
    return loc.defaultLocale as string | undefined
  }
  return undefined
}

function whereForTarget(
  fieldPath: string,
  mediaId: number | string,
  hasMany: boolean,
  polymorphic: boolean,
  mediaCollectionSlug: string
): Where {
  if (polymorphic) {
    return {
      and: [
        {
          [`${fieldPath}.value`]: hasMany ? { in: [mediaId] } : { equals: mediaId },
        },
        { [`${fieldPath}.relationTo`]: { equals: mediaCollectionSlug } },
      ],
    }
  }

  if (hasMany) {
    return {
      [fieldPath]: {
        in: [mediaId],
      },
    }
  }

  return {
    [fieldPath]: {
      equals: mediaId,
    },
  }
}

function versionWhereForTarget(
  fieldPath: string,
  mediaId: number | string,
  hasMany: boolean,
  polymorphic: boolean,
  mediaCollectionSlug: string
): Where {
  return whereForTarget(`version.${fieldPath}`, mediaId, hasMany, polymorphic, mediaCollectionSlug)
}

function getFieldValueByPath(obj: unknown, path: string): unknown {
  if (obj == null || typeof obj !== 'object') return undefined
  const parts = path.split('.')
  let current: unknown = obj
  for (const part of parts) {
    if (current == null || typeof current !== 'object') return undefined
    current = (current as Record<string, unknown>)[part]
  }
  return current
}

/** Visits each page until the last one, or until `stopOnFirstMatch` has a result. */
async function walkPages<T>(
  scan: ScanState,
  fetchPage: (page: number) => Promise<{ docs: T[]; hasNextPage: boolean }>,
  visitPage: (docs: T[]) => void
): Promise<void> {
  let page = 1
  let hasNextPage = true
  while (hasNextPage) {
    const found = await fetchPage(page)
    visitPage(found.docs)
    if (scan.matches.shouldStop()) return
    hasNextPage = found.hasNextPage === true
    page += 1
  }
}

/** Returns a counter that throws once more than `limit` documents or versions have been read. */
function boundedCounter(limit: number, message: string): (count: number) => void {
  let scanned = 0
  return (count) => {
    scanned += count
    if (scanned > limit) throw new Error(message)
  }
}

async function scanVersions(
  scan: ScanState,
  target: MediaUploadTarget,
  fetchPage: (page: number) => Promise<{ docs: VersionRecord[]; hasNextPage: boolean }>,
  countScanned: (count: number) => void,
  include: (version: unknown) => boolean
): Promise<void> {
  await walkPages(scan, fetchPage, (versions) => {
    countScanned(versions.length)
    for (const versionDoc of versions) {
      if (!include(versionDoc.version)) continue
      scan.matches.add(versionUsageEntry(scan.labels, target, versionDoc))
      if (scan.matches.shouldStop()) return
    }
  })
}

async function scanRelationshipTarget(
  scan: ScanState,
  target: MediaUploadTarget,
  draftLayers: boolean[]
): Promise<void> {
  const { payload, config, req, overrideAccess, readLocales, labels } = scan
  const collectionConfig = config.collections?.find((entry) => entry.slug === target.collectionSlug)
  const globalConfig = config.globals?.find((entry) => entry.slug === target.collectionSlug)

  for (const draft of draftLayers) {
    const referenceLayer = draft ? 'draft' : 'published'
    if (target.type === 'collection') {
      if (!collectionConfig) continue
      await walkPages(
        scan,
        (page) =>
          payload.find({
            collection: target.collectionSlug as CollectionSlug,
            depth: 0,
            limit: scan.limitPerField,
            page,
            pagination: true,
            draft,
            locale: readLocales,
            overrideAccess,
            req,
            where: whereForTarget(
              target.fieldPath,
              scan.mediaId,
              target.hasMany,
              target.polymorphic,
              scan.mediaCollectionSlug
            ),
          }),
        (docs) => {
          for (const doc of docs) {
            scan.matches.add(
              collectionUsageEntry(labels, target, { id: doc.id, titled: doc, referenceLayer })
            )
          }
        }
      )
    } else {
      const globalDoc = await payload.findGlobal({
        slug: target.collectionSlug as GlobalSlug,
        depth: 0,
        draft,
        locale: readLocales,
        overrideAccess,
        req,
      })
      if (globalDoc) {
        const val = getFieldValueByPath(globalDoc, target.fieldPath)
        if (valueMatchesMediaId(val, scan.mediaId, labels.localeCodes)) {
          scan.matches.add(globalUsageEntry(labels, target, referenceLayer))
        }
      }
    }
    if (scan.matches.shouldStop()) return
  }

  if (target.type === 'collection' && collectionConfig?.versions) {
    await scanVersions(
      scan,
      target,
      (page) =>
        payload.findVersions({
          collection: target.collectionSlug as CollectionSlug,
          depth: 0,
          limit: VERSION_PAGE_SIZE,
          page,
          pagination: true,
          locale: readLocales,
          overrideAccess,
          req,
          where: versionWhereForTarget(
            target.fieldPath,
            scan.mediaId,
            target.hasMany,
            target.polymorphic,
            scan.mediaCollectionSlug
          ),
        }),
      boundedCounter(
        MAX_VERSION_SCAN_DOCS,
        `Media usage version scan exceeded ${MAX_VERSION_SCAN_DOCS} versions in ${target.collectionSlug}`
      ),
      () => true
    )
  } else if (target.type === 'global' && globalConfig?.versions) {
    await scanVersions(
      scan,
      target,
      (page) =>
        payload.findGlobalVersions({
          slug: target.collectionSlug as GlobalSlug,
          depth: 0,
          limit: VERSION_PAGE_SIZE,
          page,
          pagination: true,
          locale: readLocales,
          overrideAccess,
          req,
          where: versionWhereForTarget(
            target.fieldPath,
            scan.mediaId,
            target.hasMany,
            target.polymorphic,
            scan.mediaCollectionSlug
          ),
        }),
      boundedCounter(
        MAX_VERSION_SCAN_DOCS,
        `Media usage version scan exceeded ${MAX_VERSION_SCAN_DOCS} versions in ${target.collectionSlug}`
      ),
      () => true
    )
  }
}

/** Rich text references are found by walking JSON, because upload nodes have no foreign key. */
async function scanRichTextHost(
  scan: ScanState,
  host: MediaUploadTarget,
  draftLayers: boolean[]
): Promise<void> {
  const { payload, config, req, overrideAccess, readLocales, labels } = scan
  const collection = config.collections?.find((entry) => entry.slug === host.collectionSlug)
  const globalConfig = config.globals?.find((entry) => entry.slug === host.collectionSlug)
  const isMediaNode = (value: unknown) =>
    containsMediaUploadNode(value, scan.mediaCollectionSlug, scan.mediaId)

  for (const draft of draftLayers) {
    const referenceLayer = draft ? 'draft' : 'published'
    if (host.type === 'collection') {
      const bound = boundedCounter(
        MAX_RICH_TEXT_SCAN_DOCS,
        `Media usage rich text scan exceeded ${MAX_RICH_TEXT_SCAN_DOCS} documents in ${host.collectionSlug}`
      )
      await walkPages(
        scan,
        (page) =>
          payload.find({
            collection: host.collectionSlug as CollectionSlug,
            depth: 0,
            limit: RICH_TEXT_PAGE_SIZE,
            page,
            pagination: true,
            draft,
            locale: readLocales,
            overrideAccess,
            req,
          }),
        (docs) => {
          bound(docs.length)
          for (const doc of docs) {
            if (!isMediaNode(doc)) continue
            scan.matches.add(
              collectionUsageEntry(labels, host, { id: doc.id, titled: doc, referenceLayer })
            )
          }
        }
      )
    } else {
      const globalDoc = await payload.findGlobal({
        slug: host.collectionSlug as GlobalSlug,
        depth: 0,
        draft,
        locale: readLocales,
        overrideAccess,
        req,
      })
      if (globalDoc && isMediaNode(globalDoc)) {
        scan.matches.add(globalUsageEntry(labels, host, referenceLayer))
      }
    }
    if (scan.matches.shouldStop()) return
  }

  if (host.type === 'collection' && collection?.versions) {
    await scanVersions(
      scan,
      host,
      (page) =>
        payload.findVersions({
          collection: host.collectionSlug as CollectionSlug,
          depth: 0,
          limit: RICH_TEXT_PAGE_SIZE,
          page,
          pagination: true,
          locale: readLocales,
          overrideAccess,
          req,
        }),
      boundedCounter(
        MAX_RICH_TEXT_SCAN_DOCS,
        `Media usage rich text version scan exceeded ${MAX_RICH_TEXT_SCAN_DOCS} versions in ${host.collectionSlug}`
      ),
      isMediaNode
    )
  } else if (host.type === 'global' && globalConfig?.versions) {
    await scanVersions(
      scan,
      host,
      (page) =>
        payload.findGlobalVersions({
          slug: host.collectionSlug as GlobalSlug,
          depth: 0,
          limit: RICH_TEXT_PAGE_SIZE,
          page,
          pagination: true,
          locale: readLocales,
          overrideAccess,
          req,
        }),
      boundedCounter(
        MAX_RICH_TEXT_SCAN_DOCS,
        `Media usage rich text version scan exceeded ${MAX_RICH_TEXT_SCAN_DOCS} versions in ${host.collectionSlug}`
      ),
      isMediaNode
    )
  }
}

export async function findMediaUsage(args: FindMediaUsageArgs): Promise<MediaUsageEntry[]> {
  const {
    config,
    mediaCollectionSlug,
    mediaId,
    payload,
    req,
    limitPerField = DEFAULT_PER_FIELD_LIMIT,
    stopOnFirstMatch = false,
    includePublishedAndDraft = true,
    collapseForDisplay = true,
    overrideAccess = true,
  } = args
  const scan: ScanState = {
    payload,
    req,
    config,
    mediaCollectionSlug,
    mediaId,
    limitPerField,
    overrideAccess,
    readLocales: readLocalesOption(config),
    labels: {
      config,
      locale: req?.locale,
      fallbackLocale: defaultLocale(config),
      localeCodes: getLocaleCodes(config),
    },
    matches: createUsageMatches(stopOnFirstMatch),
  }
  const draftLayers: boolean[] = includePublishedAndDraft ? [false, true] : [true]

  const language = req?.i18n?.language ?? req?.locale ?? scan.labels.fallbackLocale ?? undefined
  for (const target of collectMediaUploadTargets(config, mediaCollectionSlug, language)) {
    await scanRelationshipTarget(scan, target, draftLayers)
    if (scan.matches.shouldStop()) return scan.matches.entries
  }

  for (const host of collectRichTextHosts(config, mediaCollectionSlug, language)) {
    await scanRichTextHost(scan, host, draftLayers)
    if (scan.matches.shouldStop()) return scan.matches.entries
  }

  const sorted = scan.matches.entries.sort(compareUsageEntries)
  return collapseForDisplay ? collapseMediaUsageEntries(sorted) : sorted
}

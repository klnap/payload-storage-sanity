import { canAccessAdmin, type Field, type PayloadRequest, UnauthorizedError } from 'payload'
import { isNativeMediaRestore, isTrustedUpstreamWrite } from '@/payload/internalRequestMarkers'

export const SANITY_POSTER_SOURCE_ASSET_CONTEXT_KEY = 'sanityPosterSourceAssetId' as const

/** Client REST/Local writes (`overrideAccess: false`) cannot set `sanity.asset`; the plugin's own writes can. */
const isSanityUpstreamWrite = ({ req }: { req: PayloadRequest }): boolean =>
  isTrustedUpstreamWrite(req) || isNativeMediaRestore(req)

async function canReadSanitySnapshots({ req }: { req: PayloadRequest }): Promise<boolean> {
  if (!req.user || req.user.collection !== req.payload.config.admin.user) return false
  try {
    await canAccessAdmin({ req })
    return true
  } catch (error) {
    if (error instanceof UnauthorizedError) return false
    throw error
  }
}

/** Upstream Sanity asset document — only Sanity persistence key (`sanity.asset` JSON). */
export const sanityAssetJsonGroup = (restrictReads = true): Field => ({
  name: 'sanity',
  type: 'group',
  label: false,
  access: {
    create: () => false,
    update: isSanityUpstreamWrite,
    ...(restrictReads && { read: canReadSanitySnapshots }),
  },
  admin: { readOnly: true, hidden: true },
  fields: [
    {
      name: 'asset',
      type: 'json',
      label: false,
      admin: { readOnly: true },
    },
  ],
})

export const sanityMediaPosterGroup = (restrictReads = true): Field => ({
  name: 'poster',
  type: 'group',
  label: false,
  access: {
    create: () => false,
    update: isSanityUpstreamWrite,
    ...(restrictReads && { read: canReadSanitySnapshots }),
  },
  admin: { readOnly: true, hidden: true },
  fields: [
    sanityAssetJsonGroup(restrictReads),
    {
      name: 'timestamp',
      type: 'number',
      admin: { readOnly: true, description: 'Seconds into the source video.' },
    },
  ],
})

/** Sync diagnostics — always hidden in admin; kept for persistence / reconcile. */
const sanitySyncFields = (): Field[] => [
  {
    name: 'status',
    type: 'text',
    label: 'Status',
    admin: {
      readOnly: true,
    },
  },
  {
    name: 'checkedAt',
    type: 'date',
    label: 'Checked at',
    admin: {
      readOnly: true,
      date: {
        pickerAppearance: 'dayAndTime',
      },
    },
  },
  {
    name: 'errorAt',
    type: 'text',
    label: 'Last error',
    admin: {
      readOnly: true,
    },
  },
  { name: 'poster', type: 'json', admin: { readOnly: true } },
]

/** Same access as `sanity.asset`: client writes cannot set sync.status to missing/error or clear the URL. */
export const sanityMediaSyncFields = (): Field => ({
  name: 'sync',
  type: 'group',
  label: false,
  hidden: true,
  access: {
    create: () => false,
    update: isSanityUpstreamWrite,
    read: canReadSanitySnapshots,
  },
  admin: {
    readOnly: true,
  },
  fields: sanitySyncFields(),
})

export const sanityMediaAdminFields = (): Field[] => [
  sanityMediaSyncFields(),
  sanityAssetJsonGroup(true),
]

export function collectTopLevelFieldNames(fields: Field[]): string[] {
  const names: string[] = []

  for (const field of fields) {
    if (field.type === 'tabs') {
      for (const tab of field.tabs) {
        if ('name' in tab && tab.name) names.push(tab.name)
        else names.push(...collectTopLevelFieldNames(tab.fields))
      }
      continue
    }

    if (field.type === 'collapsible' || field.type === 'row') {
      names.push(...collectTopLevelFieldNames(field.fields))
      continue
    }

    if ('name' in field && field.name != null && field.name !== '' && field.type !== 'ui') {
      names.push(field.name)
    }
  }

  return names
}

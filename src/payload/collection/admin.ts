import type { CollectionConfig } from 'payload'
import type {
  ResolvedImageOptimization,
  ResolvedVideoOptimization,
} from '@/core/config/assetOptimization'
import type { SanityUsageAccess } from '@/core/config/usageAccess'
import type { ProcessingMode } from '@/core/processing/options'
import {
  ASSET_UPLOAD_IMPORT,
  ASSET_UPLOAD_NEXT_VIDEO_IMPORT,
  MEDIA_GALLERY_LIST_IMPORT,
  MEDIA_UPLOAD_BUSY_SHIELD_IMPORT,
  SANITY_USAGE_ACTION_IMPORT,
} from '@/payload/fields'

type Admin = NonNullable<CollectionConfig['admin']>

export type MediaAdminInput = {
  gallery?: boolean
  busyShield?: boolean
  videoPlayer?: 'native' | 'next-video'
  titleInput: boolean
  usageAccess?: SanityUsageAccess
  projectId: string
  mongo?: boolean
  cdnBaseUrl?: string
  hasVideoSource: boolean
  hasPosterDraft: boolean
  imageOptimization?: ResolvedImageOptimization
  videoOptimization: ResolvedVideoOptimization
  nativeProcessing?: Record<'image' | 'video', ProcessingMode>
  imageMaxOutputBytes: number
  videoMaxOutputBytes: number
}

/**
 * Wires the media admin: gallery and usage list view, upload component props, and the busy shield.
 * Host list and edit components win over the plugin's defaults.
 */
export function mediaAdmin(collection: CollectionConfig, input: MediaAdminInput): Admin {
  const admin = collection.admin
  const existingList = admin?.components?.views?.list
  const existingEdit = admin?.components?.edit
  const galleryEnabled = input.gallery && !existingList?.Component
  const usageToolbarEnabled = Boolean(input.usageAccess && !existingList?.Component)
  const cdnProps = input.cdnBaseUrl ? { cdnBaseUrl: input.cdnBaseUrl } : {}
  const uploadBusyShieldControls = input.busyShield
    ? [...(existingEdit?.beforeDocumentControls ?? []), MEDIA_UPLOAD_BUSY_SHIELD_IMPORT]
    : undefined

  return {
    ...admin,
    disableCopyToLocale: admin?.disableCopyToLocale ?? true,
    useAsTitle: admin?.useAsTitle ?? 'id',
    defaultColumns: admin?.defaultColumns ?? ['filename', 'id', 'updatedAt'],
    components: {
      ...admin?.components,
      ...(galleryEnabled || usageToolbarEnabled
        ? {
            views: {
              ...admin?.components?.views,
              list: {
                ...existingList,
                ...(usageToolbarEnabled && {
                  actions: [
                    ...(existingList?.actions ?? []),
                    {
                      path: SANITY_USAGE_ACTION_IMPORT,
                      serverProps: { access: input.usageAccess, projectId: input.projectId },
                    },
                  ],
                }),
                Component: {
                  path: MEDIA_GALLERY_LIST_IMPORT,
                  clientProps: {
                    gallery: galleryEnabled,
                    hasCustomDocumentLinks: Boolean(admin?.formatDocURL),
                    mongo: input.mongo,
                    ...cdnProps,
                  },
                },
              },
            },
          }
        : undefined),
      edit: {
        ...existingEdit,
        Upload: existingEdit?.Upload ?? {
          path:
            input.videoPlayer === 'next-video'
              ? ASSET_UPLOAD_NEXT_VIDEO_IMPORT
              : ASSET_UPLOAD_IMPORT,
          clientProps: {
            ...cdnProps,
            filenameTitleFallback: admin?.useAsTitle == null || admin.useAsTitle === 'title',
            serveVideoSource: input.hasVideoSource,
            savePosterWithDocument: input.hasPosterDraft,
            titleInput: input.titleInput,
            imageOptimization: input.imageOptimization ?? false,
            processing: input.nativeProcessing,
            ...(Number.isFinite(input.imageMaxOutputBytes) && {
              imageMaxOutputBytes: input.imageMaxOutputBytes,
            }),
            videoOptimization: input.hasPosterDraft ? input.videoOptimization : false,
            ...(Number.isFinite(input.videoMaxOutputBytes) && {
              videoMaxOutputBytes: input.videoMaxOutputBytes,
            }),
          },
        },
        ...(uploadBusyShieldControls
          ? { beforeDocumentControls: uploadBusyShieldControls }
          : undefined),
      },
    },
  }
}

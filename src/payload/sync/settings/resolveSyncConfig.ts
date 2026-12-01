import { isSanitySyncEnabled, type SanityStorageSyncConfig } from '@/core/config'
import { DEFAULT_SANITY_WEBHOOK_MAX_BODY_BYTES } from '@/payload/sync/webhook/readWebhookBody'
import { defaultSanitySyncAccess } from './defaultSyncAccess'
import type { SanitySyncAccessFn } from './sanitySyncAccess'

export type ResolvedSanitySyncWebhook = {
  secret: string
  collectionSlug: string
  maxBodySizeBytes: number
}

export type ResolvedSanitySyncReconcile = {
  collectionSlug: string
}

export type ResolvedSanitySyncConfig = {
  enabled: boolean
  onDeleted: 'mark' | 'delete'
  access: SanitySyncAccessFn
  webhook: ResolvedSanitySyncWebhook | null
  reconcile: ResolvedSanitySyncReconcile | null
}

export function resolveSanitySyncConfig(
  sync: SanityStorageSyncConfig | undefined,
  fallbackCollectionSlug: string | undefined
): ResolvedSanitySyncConfig {
  const enabled = isSanitySyncEnabled(sync)
  const collectionSlug = fallbackCollectionSlug ?? ''

  const onDeleted = sync?.onDeleted ?? 'mark'
  const access = sync?.access ?? defaultSanitySyncAccess

  let webhook: ResolvedSanitySyncWebhook | null = null
  if (enabled && sync?.webhook?.secret) {
    webhook = {
      secret: sync.webhook.secret,
      collectionSlug: sync.webhook.collection ?? collectionSlug,
      maxBodySizeBytes: sync.webhook.maxBodySizeBytes ?? DEFAULT_SANITY_WEBHOOK_MAX_BODY_BYTES,
    }
  }

  let reconcile: ResolvedSanitySyncReconcile | null = null
  if (enabled && sync?.reconcile !== false) {
    const reconcileConfig = sync?.reconcile === undefined ? {} : sync.reconcile
    reconcile = {
      collectionSlug: reconcileConfig.collection ?? collectionSlug,
    }
  }

  return {
    enabled,
    onDeleted,
    access,
    webhook,
    reconcile,
  }
}

import type { SanityClient } from '@sanity/client'
import type { Config, Endpoint } from 'payload'
import type { SanityStoragePluginOptions } from '@/core/config'
import { SANITY_STORAGE_NAMESPACE } from '@/core/endpointPaths'
import type { SanityUsageAccess } from '@/core/config/usageAccess'
import { createSanityAssetCleanupEndpoint } from '@/payload/lifecycle/assetCleanup'
import {
  createSanityReconcileEndpoint,
  createSanityWebhookEndpoint,
  type resolveSanitySyncConfig,
} from '@/payload/sync'
import { createSanityUploadTransportEndpoints } from '@/payload/upload-transport'
import { createSanityUsageReader } from '@/sanity/usage/read'
import { createSanityUsageEndpoint } from './endpoints/sanityUsageEndpoint'

export type UploadTransportOption = NonNullable<
  NonNullable<SanityStoragePluginOptions['upload']>['transport']
>
type UsageOptions = NonNullable<NonNullable<SanityStoragePluginOptions['admin']>['usage']>

export type PluginEndpointsInput = {
  client: SanityClient
  projectId: string
  dataset: string
  usage?: { access: SanityUsageAccess; options?: UsageOptions }
  uploadTransport?: UploadTransportOption
  maxSizeFor: Parameters<typeof createSanityUploadTransportEndpoints>[0]['maxSizeFor']
  sync: ReturnType<typeof resolveSanitySyncConfig>
  assetCleanup?: { collectionSlugs: string[] }
}

/** Endpoints the plugin adds to the host, in registration order. */
export function createPluginEndpoints(input: PluginEndpointsInput): Endpoint[] {
  const { client, projectId, dataset, sync } = input
  const endpoints: Endpoint[] = []

  if (input.usage) {
    endpoints.push(
      createSanityUsageEndpoint(
        input.usage.access,
        createSanityUsageReader(client, projectId, input.usage.options)
      )
    )
  }
  if (input.uploadTransport) {
    endpoints.push(
      ...createSanityUploadTransportEndpoints({
        dataset,
        projectId,
        transport: input.uploadTransport,
        maxSizeFor: input.maxSizeFor,
      })
    )
  }
  if (sync.webhook?.collectionSlug) {
    endpoints.push(
      createSanityWebhookEndpoint({
        client,
        collectionSlug: sync.webhook.collectionSlug,
        webhookSecret: sync.webhook.secret,
        maxBodySizeBytes: sync.webhook.maxBodySizeBytes,
        projectId,
        dataset,
        onDeleted: sync.onDeleted,
      })
    )
  }
  if (sync.reconcile?.collectionSlug) {
    endpoints.push(
      createSanityReconcileEndpoint({
        client,
        collectionSlug: sync.reconcile.collectionSlug,
        access: sync.access,
      })
    )
  }
  if (input.assetCleanup) {
    endpoints.push(
      createSanityAssetCleanupEndpoint({
        access: sync.access,
        client,
        collectionSlugs: input.assetCleanup.collectionSlugs,
      })
    )
  }
  return endpoints
}

/** Plugin endpoints may not shadow host routes or the plugin's own collection namespace. */
export function assertEndpointRouting(config: Config, endpoints: Endpoint[]): void {
  // Payload dispatches a first segment matching a collection slug to collection routes.
  if (
    endpoints.length &&
    config.collections?.some(({ slug }) => slug === SANITY_STORAGE_NAMESPACE)
  ) {
    throw new Error(
      `payload-storage-sanity: collection slug "${SANITY_STORAGE_NAMESPACE}" is reserved for plugin endpoints`
    )
  }
  for (const endpoint of config.endpoints ?? []) {
    if (
      endpoints.some(
        (sanityEndpoint) =>
          endpoint.method.toLowerCase() === sanityEndpoint.method.toLowerCase() &&
          endpoint.path === sanityEndpoint.path
      )
    ) {
      throw new Error(
        `payload-storage-sanity: endpoint ${endpoint.method.toUpperCase()} ${endpoint.path} conflicts with a host endpoint`
      )
    }
  }
}

import type { SanityStorageAdminOptions, SanityStorageCollectionOptions } from './pluginOptions'

export function resolveCollectionAdmin(
  pluginAdmin: SanityStorageAdminOptions | undefined,
  collOptions: true | SanityStorageCollectionOptions
): SanityStorageAdminOptions {
  const collAdmin = collOptions === true ? undefined : collOptions.admin
  const titleInput = collAdmin?.titleInput ?? pluginAdmin?.titleInput

  const videoOptimization = collAdmin?.videoOptimization ?? pluginAdmin?.videoOptimization

  return {
    ...(videoOptimization === undefined ? {} : { videoOptimization }),
    ...(titleInput === undefined ? {} : { titleInput }),
    uploadBusyShield: collAdmin?.uploadBusyShield ?? pluginAdmin?.uploadBusyShield ?? true,
    gallery: collAdmin?.gallery ?? pluginAdmin?.gallery ?? true,
    videoPlayer: collAdmin?.videoPlayer ?? pluginAdmin?.videoPlayer ?? 'native',
  }
}

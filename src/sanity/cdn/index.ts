export { fetchSanityOriginalImage } from './availability/fetchSanityOriginalImage'
export { fetchSanityUpstreamAsset } from './availability/fetchSanityUpstream'
export {
  isSanityCompatibleHost,
  type SanityCompatibleHostContext,
} from './availability/isSanityCompatibleHost'
export {
  deriveBaseCdnUrlFromThumbnail,
  isPersistedHttpUrl,
} from './urls/deriveBaseCdnUrlFromThumbnail'
export { joinCdnOriginAndPath, trimTrailingSlash } from './urls/joinCdnOriginAndPath'
export { rewriteToCdnOrigin } from './urls/rewriteToCdnOrigin'

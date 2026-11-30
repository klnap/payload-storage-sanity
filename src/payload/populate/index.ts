export { presetUsesDefaultPopulate } from '../../assets/projection/presets'
export { hasExplicitMediaPopulateSelect } from './explicit/explicitAssetPopulate'
export {
  createPopulate,
  fullPopulate,
  getFullPopulateBase,
  type PopulateFn,
  type PopulateOptions,
  type PopulateSelect,
} from './explicit/fullPopulate'
export { resolvePopulateRequestLocale } from './metadata/resolvePopulateRequestLocale'
export { applyPopulatePreset } from './options/applyPopulatePreset'
export { sanityMediaDefaultPopulateSelect } from './options/assetDefaultPopulateSelect'
export { sanityMediaForceSelect } from './options/forceSelect'
export { resolvePopulateOptionsForCollection } from './options/resolvePopulateOptions'
export { shouldApplyDefaultPopulate } from './options/shouldApplyDefaultPopulate'
export {
  mergeSanityStorageContext,
  readSanityStorageContext,
  SANITY_STORAGE_CONTEXT_KEY,
  type SanityStorageRequestContext,
  shouldMorphMediaPopulate,
} from './requestContext'

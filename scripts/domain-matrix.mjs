/** Allowed internal dependencies between source modules. Package entry points compose them. */
const allowedImports = {
  core: [],
  assets: ['core', 'sanity', 'consumers'],
  payload: ['assets', 'core', 'sanity', 'transports', 'consumers'],
  sanity: ['core'],
  transports: ['core', 'sanity'],
  consumers: ['core', 'sanity'],
  admin: ['assets', 'core', 'payload', 'sanity', 'consumers'],
  cli: ['core', 'sanity', 'transports'],
}

export function buildMatrixForbiddenRules() {
  const modules = Object.keys(allowedImports)
  return modules.flatMap((source) =>
    modules
      .filter((target) => target !== source && !allowedImports[source].includes(target))
      .map((target) => ({
        name: `module-${source}-not-${target}`,
        comment: `${source}/ must be independent of ${target}/`,
        severity: 'error',
        from: { path: `^src/${source}/` },
        to: { path: `^src/${target}/` },
      }))
  )
}

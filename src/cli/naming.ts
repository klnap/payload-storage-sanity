import { ScaffoldError } from './errors.js'

const VALID_WORKER_NAME = /^[a-z][a-z0-9-]{0,62}$/

export const effectiveWorkerNames = (name: string): string[] => [
  name,
  `${name}-staging`,
  `${name}-production`,
]

export const effectiveEnvironmentName = (
  name: string,
  environment: string,
  configuredName?: string
): string => configuredName ?? `${name}-${environment}`

export function assertEffectiveWorkerName(name: string): void {
  if (!VALID_WORKER_NAME.test(name) || name.endsWith('-')) {
    throw new ScaffoldError(
      'INVALID_WORKER_NAME',
      `Invalid effective Worker name "${name}". Use lowercase letters, digits and hyphens, start with a letter, and keep each name within 63 characters.`
    )
  }
}

export const assertWorkerName = (name: string): void => {
  effectiveWorkerNames(name).forEach(assertEffectiveWorkerName)
}

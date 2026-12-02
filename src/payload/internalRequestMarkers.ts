import type {
  CollectionAfterOperationHook,
  CollectionBeforeOperationHook,
  PayloadRequest,
} from 'payload'

const trustedRestoreRequests = new WeakSet<object>()
const trustedUpstreamWriteRequests = new WeakSet<object>()
const trustedDedupeDeleteRequests = new WeakSet<object>()

function markerTargets(req: object): object[] {
  const context = (req as { context?: unknown }).context
  return context != null && typeof context === 'object' ? [req, context] : [req]
}

export function markNativeMediaRestore(req: PayloadRequest): void {
  for (const target of markerTargets(req)) trustedRestoreRequests.add(target)
}

function clearNativeMediaRestore(req: object): void {
  for (const target of markerTargets(req)) trustedRestoreRequests.delete(target)
}

export const markNativeMediaRestoreBeforeOperation: CollectionBeforeOperationHook = ({
  args,
  operation,
  req,
}) => {
  if (operation === 'restoreVersion') markNativeMediaRestore(req)
  else clearNativeMediaRestore(req)
  return args
}

export const clearNativeMediaRestoreAfterOperation: CollectionAfterOperationHook = ({
  operation,
  req,
  result,
}) => {
  if (operation === 'restoreVersion') clearNativeMediaRestore(req)
  return result
}

export function isNativeMediaRestore(req: object): boolean {
  return markerTargets(req).some((target) => trustedRestoreRequests.has(target))
}

export async function withTrustedUpstreamWrite<T>(
  req: object | undefined,
  operation: () => Promise<T>
): Promise<T> {
  if (!req) return operation()
  const targets = markerTargets(req)
  for (const target of targets) trustedUpstreamWriteRequests.add(target)
  try {
    return await operation()
  } finally {
    for (const target of targets) trustedUpstreamWriteRequests.delete(target)
  }
}

export function isTrustedUpstreamWrite(req: object): boolean {
  return markerTargets(req).some((target) => trustedUpstreamWriteRequests.has(target))
}

export async function withTrustedDedupeDelete<T>(
  req: object,
  operation: () => Promise<T>
): Promise<T> {
  const targets = markerTargets(req)
  for (const target of targets) trustedDedupeDeleteRequests.add(target)
  try {
    return await operation()
  } finally {
    for (const target of targets) trustedDedupeDeleteRequests.delete(target)
  }
}

export function isTrustedDedupeDelete(req: object): boolean {
  return markerTargets(req).some((target) => trustedDedupeDeleteRequests.has(target))
}

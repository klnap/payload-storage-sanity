import type { PayloadRequest } from 'payload'

export type SanityUsageAccess = (args: { req: PayloadRequest }) => boolean | Promise<boolean>

export async function checkSanityUsageAccess(
  req: PayloadRequest,
  access: SanityUsageAccess | undefined
) {
  if (!req.user) return 'unauthorized'
  try {
    return (await access?.({ req })) === true ? 'allowed' : 'forbidden'
  } catch {
    // A host policy failure never grants access or exposes application error details.
    return 'forbidden'
  }
}

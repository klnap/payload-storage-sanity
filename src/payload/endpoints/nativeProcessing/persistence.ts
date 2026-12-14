import type { PayloadRequest } from 'payload'
import { SANITY_UPLOAD_SESSION_COLLECTION } from '@/payload/upload-transport/sessionCollection'

export const collectionSlug = SANITY_UPLOAD_SESSION_COLLECTION as never

export async function transaction<T>(
  req: PayloadRequest,
  run: (scoped: PayloadRequest) => Promise<T>
) {
  const { db } = req.payload
  if (req.transactionID != null) throw new Error('Processing endpoint already has a transaction.')
  const id = await db.beginTransaction()
  if (id == null) throw new Error('Processing requires PostgreSQL transactions.')
  // Payload requests inherit web Request accessors. Scope only the transaction ID.
  req.transactionID = id
  try {
    const value = await run(req)
    await db.commitTransaction(id)
    return value
  } catch (error) {
    await db.rollbackTransaction(id)
    throw error
  } finally {
    delete req.transactionID
  }
}

export async function getClaim(req: PayloadRequest, id: string) {
  return req.payload.findByID({
    collection: collectionSlug,
    id,
    overrideAccess: true,
    disableErrors: true,
    depth: 0,
    req,
  })
}

export async function readCurrent(req: PayloadRequest, collection: string, id: number | string) {
  return req.payload.findByID({
    collection: collection as never,
    id,
    overrideAccess: false,
    depth: 0,
    req,
    draft: true,
    disableErrors: true,
  })
}

import type { PayloadRequest, ViewTypes } from 'payload'
import { checkSanityUsageAccess, type SanityUsageAccess } from '@/core/config/usageAccess'
import { SanityUsageDrawer } from './SanityUsageDrawer'

export async function SanityUsageAction({
  access,
  collectionSlug,
  projectId,
  req,
  viewType,
}: {
  access: SanityUsageAccess
  collectionSlug?: string
  projectId: string
  req: PayloadRequest
  viewType?: ViewTypes
}) {
  if (viewType !== 'list' || !collectionSlug || !req?.user) return null
  const { collection, id } = req.user
  if ((await checkSanityUsageAccess(req, access)) !== 'allowed') return null

  return (
    <SanityUsageDrawer
      key={JSON.stringify([collectionSlug, projectId, collection, id])}
      collectionSlug={collectionSlug}
      projectId={projectId}
      userCollection={collection}
      userId={id}
    />
  )
}

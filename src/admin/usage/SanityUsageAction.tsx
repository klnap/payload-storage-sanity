import type { PayloadRequest, ViewTypes } from 'payload'
import { checkSanityUsageAccess, type SanityUsageAccess } from '@/core/config/usageAccess'
import { SanityUsageDrawer } from './SanityUsageDrawer'

export async function SanityUsageAction({
  access,
  projectId,
  req,
  viewType,
}: {
  access: SanityUsageAccess
  projectId: string
  req: PayloadRequest
  viewType?: ViewTypes
}) {
  if (viewType !== 'list' || !req?.user) return null
  const { collection, id } = req.user
  if ((await checkSanityUsageAccess(req, access)) !== 'allowed') return null

  return (
    <SanityUsageDrawer
      key={JSON.stringify([projectId, collection, id])}
      projectId={projectId}
      userCollection={collection}
      userId={id}
    />
  )
}

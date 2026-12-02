'use client'

import { useActions } from '@payloadcms/ui'
import { createContext } from 'react'
import { SANITY_USAGE_ACTION_IMPORT } from '@/core/sanityUsage'

export const SanityUsageToolbarContext = createContext(false)

export function SanityUsageToolbarSlot() {
  const { Actions } = useActions()
  return (
    <SanityUsageToolbarContext.Provider value>
      {Actions[SANITY_USAGE_ACTION_IMPORT]}
    </SanityUsageToolbarContext.Provider>
  )
}

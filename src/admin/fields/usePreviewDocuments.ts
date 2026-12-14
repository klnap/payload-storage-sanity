'use client'

import { useDocumentEvents } from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'
import { useEffect, useState } from 'react'
import type { PreviewDocument, SelectedAsset } from './relationshipPreview'

export function usePreviewDocuments(selection: SelectedAsset[], api: string, locale: string) {
  const { mostRecentUpdate } = useDocumentEvents()
  // Reordering a field changes display order without changing the documents to fetch.
  const request = JSON.stringify(
    [...selection].sort(
      (a, b) => a.collection.localeCompare(b.collection) || a.id.localeCompare(b.id)
    )
  )
  const revision = selection.some(
    ({ collection, id }) =>
      mostRecentUpdate?.entitySlug === collection && String(mostRecentUpdate.id) === id
  )
    ? mostRecentUpdate?.updatedAt
    : undefined
  const [results, setResults] = useState<{
    locale: string
    revision?: string
    request: string
    docs: Map<string, PreviewDocument>
  }>()
  useEffect(() => {
    const selection = JSON.parse(request) as SelectedAsset[]
    if (!selection.length) return
    const controller = new AbortController()
    const groups = new Map<string, Set<string>>()
    for (const { collection, id } of selection) {
      const ids = groups.get(collection) ?? new Set<string>()
      ids.add(id)
      groups.set(collection, ids)
    }
    void Promise.allSettled(
      [...groups].map(async ([collection, ids]) => {
        // Match Payload UploadInput's read operation, including draft and locale selection.
        const body = new URLSearchParams({
          depth: '0',
          draft: 'true',
          limit: String(ids.size),
          locale,
        })
        for (const [index, id] of [...ids].entries()) body.set(`where[id][in][${index}]`, id)
        const response = await fetch(formatAdminURL({ apiRoute: api, path: `/${collection}` }), {
          body,
          credentials: 'same-origin',
          headers: { 'X-Payload-HTTP-Method-Override': 'GET' },
          method: 'POST',
          signal: controller.signal,
        })
        if (!response.ok) return []
        const { docs } = (await response.json()) as { docs?: PreviewDocument[] }
        return Array.isArray(docs)
          ? docs
              .filter((doc) => doc && ids.has(String(doc.id)))
              .map((doc) => [JSON.stringify([collection, String(doc.id)]), doc] as const)
          : []
      })
    ).then((batches) => {
      if (!controller.signal.aborted) {
        const docs = new Map(
          batches.flatMap((batch) => (batch.status === 'fulfilled' ? batch.value : []))
        )
        setResults({ locale, revision, request, docs })
      }
    })
    return () => controller.abort()
  }, [request, api, locale, revision])
  return results?.request === request && results.locale === locale && results.revision === revision
    ? results.docs
    : undefined
}

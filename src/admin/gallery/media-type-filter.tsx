'use client'

import { ChevronIcon, Pill, Popup, PopupList, useListQuery, useTranslation } from '@payloadcms/ui'
import type { Where } from 'payload'
import { transformWhereQuery, validateWhereQuery } from 'payload/shared'
import { useId } from 'react'
import {
  SANITY_STORAGE_I18N_KEYS as K,
  type SanityStorageTranslateFn,
  sanityStorageTranslate,
} from '@/core/i18n'

const mediaLabels = {
  all: K.galleryTypeAll,
  image: K.galleryTypeImages,
  video: K.galleryTypeVideos,
  audio: K.galleryTypeAudio,
  file: K.galleryTypeFiles,
}
type MediaFilter = keyof typeof mediaLabels
const typedMedia = ['image', 'video', 'audio'] as const
const missingMime: Where = { mimeType: { exists: false } }

function matchesClause(actual: Where, expected: Where) {
  const match = actual.mimeType
  if (!match || Array.isArray(match) || Object.keys(actual).length !== 1) return false
  const expectedMime = expected.mimeType
  if (!expectedMime || Array.isArray(expectedMime) || Object.keys(match).length !== 1) return false
  return (
    (match.exists === expectedMime.exists &&
      match.like === expectedMime.like &&
      match.not_like === expectedMime.not_like) ||
    (expectedMime.exists === false && String(match.exists) === 'false')
  )
}

export function MediaTypeFilter({ mongo }: { mongo?: boolean }) {
  const { query, refineListData } = useListQuery()
  const { t } = useTranslation()
  const id = useId()
  const translate = (key: (typeof K)[keyof typeof K]) =>
    sanityStorageTranslate(t as SanityStorageTranslateFn, key)

  // Both adapters support substring search via like. SQL not_like uses an
  // explicit wildcard pattern, while MongoDB builds its own escaped regex.
  const exclusions: Where[] = typedMedia.map((type) => ({
    mimeType: { not_like: mongo ? `${type}/` : `%${type}/%` },
  }))
  const include = (type: (typeof typedMedia)[number]): Where => ({
    mimeType: { like: `${type}/` },
  })
  const raw = query?.where
  const normalized = raw ? transformWhereQuery(raw) : undefined
  const branches: Where[][] =
    normalized && validateWhereQuery(normalized)
      ? (normalized.or ?? []).flatMap(({ and }) => (and?.length ? [and] : []))
      : raw
        ? [[raw]]
        : []

  const fileClauses = (branch: Where[]) => {
    if (exclusions.every((clause) => branch.some((entry) => matchesClause(entry, clause)))) {
      return exclusions
    }
    return branch.some((entry) => matchesClause(entry, missingMime)) ? [missingMime] : []
  }
  const detectedFile =
    branches.some((branch) => fileClauses(branch) === exclusions) &&
    branches.every((branch) => fileClauses(branch).length > 0)
  const active = detectedFile
    ? 'file'
    : (typedMedia.find(
        (type) =>
          branches.length > 0 &&
          branches.every((branch) => branch.some((entry) => matchesClause(entry, include(type))))
      ) ?? 'all')

  const change = (next: MediaFilter) => {
    if (next === active) return
    const base = branches.map((branch) => {
      const remaining = [...branch]
      const clauses =
        active === 'file' ? fileClauses(branch) : active === 'all' ? [] : [include(active)]
      for (const clause of clauses) {
        const index = remaining.findLastIndex((entry) => matchesClause(entry, clause))
        if (index >= 0) remaining.splice(index, 1)
      }
      return remaining
    })
    // File queries duplicate each filter branch to include records with no MIME.
    const distinct = new Map(base.map((branch) => [JSON.stringify(branch), branch]))
    const groups = distinct.size ? [...distinct.values()] : [[]]
    const filtered =
      next === 'all'
        ? groups
        : groups.flatMap((group) =>
            next === 'file'
              ? [
                  [...group, ...exclusions],
                  [...group, missingMime],
                ]
              : [[...group, include(next)]]
          )
    void refineListData({
      page: 1,
      where: filtered.some((and) => and.length === 0)
        ? undefined
        : { or: filtered.map((and) => ({ and })) },
    })
  }

  return (
    <Popup
      button={
        <Pill icon={<ChevronIcon direction='down' />} pillStyle='light' size='small'>
          <span className='pss-gallery-type-filter__label'>{translate(K.galleryMediaType)}: </span>
          {translate(mediaLabels[active])}
        </Pill>
      }
      buttonType='custom'
      className='pss-gallery-type-filter'
      horizontalAlign='right'
      id={id}
      render={({ close }) => (
        <PopupList.ButtonGroup buttonSize='small'>
          {(Object.keys(mediaLabels) as MediaFilter[]).map((value) => (
            <PopupList.Button
              active={value === active}
              key={value}
              onClick={() => {
                change(value)
                close()
              }}
            >
              {translate(mediaLabels[value])}
            </PopupList.Button>
          ))}
        </PopupList.ButtonGroup>
      )}
      size='fit-content'
    />
  )
}

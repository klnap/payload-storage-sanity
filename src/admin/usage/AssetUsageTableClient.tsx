'use client'

import { ChevronIcon, FieldLabel, Pill, Table, useTranslation } from '@payloadcms/ui'
import { SearchBar } from '@payloadcms/ui/elements/SearchBar'
import type { Column } from 'payload'
import { useCallback, useMemo, useState } from 'react'
import {
  SANITY_STORAGE_I18N_KEYS,
  type SanityStorageTranslateFn,
  sanityStorageTranslate,
} from '@/core/i18n'
import type { MediaUsageEntry } from '@/payload/usage'

const sortButtonClass = (direction: SortOrder, active: boolean) =>
  `pss-usage-sort-column__button pss-usage-sort-column__${direction}${active ? ' pss-usage-sort-column__button--active' : ''}`

type SortColumn = 'type' | 'model' | 'status' | 'document' | 'id' | 'field'

type SortOrder = 'asc' | 'desc'

export function MediaUsageTableClient({
  usages,
  scanFailed = false,
}: {
  usages: MediaUsageEntry[]
  scanFailed?: boolean
}) {
  const { t } = useTranslation()
  const st = t as SanityStorageTranslateFn
  const [search, setSearch] = useState('')
  const [sortCol, setSortCol] = useState<SortColumn>('type')
  const [sortDir, setSortDir] = useState<SortOrder>('asc')

  const layerLabel = useCallback(
    (layer: MediaUsageEntry['referenceLayer']) =>
      layer === 'published'
        ? sanityStorageTranslate(st, SANITY_STORAGE_I18N_KEYS.usagePublished)
        : layer === 'draft'
          ? sanityStorageTranslate(st, SANITY_STORAGE_I18N_KEYS.usageDraft)
          : sanityStorageTranslate(st, SANITY_STORAGE_I18N_KEYS.usageHistorical),
    [st]
  )

  const filtered = useMemo(() => {
    let result = [...usages]

    if (search.trim()) {
      const q = search.trim().toLowerCase()
      result = result.filter(
        (u) =>
          u.type.toLowerCase().includes(q) ||
          u.collectionLabel.toLowerCase().includes(q) ||
          u.title.toLowerCase().includes(q) ||
          String(u.id).toLowerCase().includes(q) ||
          u.fieldLabel.toLowerCase().includes(q) ||
          layerLabel(u.referenceLayer).toLowerCase().includes(q)
      )
    }

    const dir = sortDir === 'asc' ? 1 : -1
    result.sort((a, b) => {
      let av: string
      let bv: string
      switch (sortCol) {
        case 'type':
          av = a.type
          bv = b.type
          break
        case 'model':
          av = a.collectionLabel
          bv = b.collectionLabel
          break
        case 'status':
          av = layerLabel(a.referenceLayer)
          bv = layerLabel(b.referenceLayer)
          break
        case 'document':
          av = a.title
          bv = b.title
          break
        case 'id':
          av = String(a.id)
          bv = String(b.id)
          break
        case 'field':
          av = a.fieldLabel
          bv = b.fieldLabel
          break
      }
      return av.localeCompare(bv) * dir
    })

    return result
  }, [layerLabel, search, sortCol, sortDir, usages])

  const toggleSort = useCallback((col: SortColumn, dir: SortOrder) => {
    setSortCol(col)
    setSortDir(dir)
  }, [])

  const columns: Column[] = useMemo(() => {
    function renderHeading(
      column: SortColumn,
      label: (typeof SANITY_STORAGE_I18N_KEYS)[keyof typeof SANITY_STORAGE_I18N_KEYS],
      ascending: typeof label,
      descending: typeof label
    ) {
      return (
        <div className='pss-usage-sort-column'>
          <FieldLabel label={sanityStorageTranslate(st, label)} unstyled />
          <div className='pss-usage-sort-column__buttons'>
            {(['asc', 'desc'] as const).map((direction) => {
              const active = sortCol === column && sortDir === direction
              return (
                <button
                  key={direction}
                  aria-label={sanityStorageTranslate(
                    st,
                    direction === 'asc' ? ascending : descending
                  )}
                  aria-pressed={active}
                  className={sortButtonClass(direction, active)}
                  onClick={() => toggleSort(column, direction)}
                  type='button'
                >
                  <ChevronIcon direction={direction === 'asc' ? 'up' : 'down'} />
                </button>
              )
            })}
          </div>
        </div>
      )
    }

    return [
      {
        accessor: 'type',
        active: true,
        field: { name: 'type', type: 'text' } as Column['field'],
        Heading: renderHeading(
          'type',
          SANITY_STORAGE_I18N_KEYS.usageType,
          SANITY_STORAGE_I18N_KEYS.usageSortByTypeAscending,
          SANITY_STORAGE_I18N_KEYS.usageSortByTypeDescending
        ),
        renderedCells: filtered.map((usage) => (
          <Pill
            key={`type-${usage.collectionSlug}-${usage.id}-${usage.fieldPath}-${usage.referenceLayer}`}
            pillStyle={usage.type === 'global' ? 'warning' : 'light'}
            size='small'
          >
            {usage.type === 'global'
              ? sanityStorageTranslate(st, SANITY_STORAGE_I18N_KEYS.usageGlobal)
              : sanityStorageTranslate(st, SANITY_STORAGE_I18N_KEYS.usageCollection)}
          </Pill>
        )),
      },
      {
        accessor: 'model',
        active: true,
        field: { name: 'model', type: 'text' } as Column['field'],
        Heading: renderHeading(
          'model',
          SANITY_STORAGE_I18N_KEYS.usageModel,
          SANITY_STORAGE_I18N_KEYS.usageSortByModelAscending,
          SANITY_STORAGE_I18N_KEYS.usageSortByModelDescending
        ),
        renderedCells: filtered.map((usage) => (
          <span
            key={`model-${usage.collectionSlug}-${usage.id}-${usage.fieldPath}-${usage.referenceLayer}`}
          >
            {usage.collectionLabel}
          </span>
        )),
      },
      {
        accessor: 'status',
        active: true,
        field: { name: 'status', type: 'text' } as Column['field'],
        Heading: renderHeading(
          'status',
          SANITY_STORAGE_I18N_KEYS.usageStatus,
          SANITY_STORAGE_I18N_KEYS.usageSortByStatusAscending,
          SANITY_STORAGE_I18N_KEYS.usageSortByStatusDescending
        ),
        renderedCells: filtered.map((usage) => (
          <Pill
            key={`snap-${usage.collectionSlug}-${usage.id}-${usage.fieldPath}-${usage.referenceLayer}`}
            pillStyle={usage.referenceLayer === 'published' ? 'success' : 'light'}
            size='small'
          >
            {layerLabel(usage.referenceLayer)}
          </Pill>
        )),
      },
      {
        accessor: 'document',
        active: true,
        field: { name: 'document', type: 'text' } as Column['field'],
        Heading: renderHeading(
          'document',
          SANITY_STORAGE_I18N_KEYS.usageDocument,
          SANITY_STORAGE_I18N_KEYS.usageSortByDocumentAscending,
          SANITY_STORAGE_I18N_KEYS.usageSortByDocumentDescending
        ),
        renderedCells: filtered.map((usage) => (
          <a
            href={usage.adminPath}
            key={`doc-${usage.collectionSlug}-${usage.id}-${usage.fieldPath}-${usage.referenceLayer}`}
            rel='noreferrer'
            target='_blank'
          >
            {usage.title}
          </a>
        )),
      },
      {
        accessor: 'id',
        active: true,
        field: { name: 'id', type: 'text' } as Column['field'],
        Heading: renderHeading(
          'id',
          SANITY_STORAGE_I18N_KEYS.usageId,
          SANITY_STORAGE_I18N_KEYS.usageSortByIdAscending,
          SANITY_STORAGE_I18N_KEYS.usageSortByIdDescending
        ),
        renderedCells: filtered.map((usage) => (
          <span
            key={`id-${usage.collectionSlug}-${usage.id}-${usage.fieldPath}-${usage.referenceLayer}`}
          >
            {String(usage.id)}
          </span>
        )),
      },
      {
        accessor: 'field',
        active: true,
        field: { name: 'field', type: 'text' } as Column['field'],
        Heading: renderHeading(
          'field',
          SANITY_STORAGE_I18N_KEYS.usageField,
          SANITY_STORAGE_I18N_KEYS.usageSortByFieldAscending,
          SANITY_STORAGE_I18N_KEYS.usageSortByFieldDescending
        ),
        renderedCells: filtered.map((usage) => (
          <span
            key={`field-${usage.collectionSlug}-${usage.id}-${usage.fieldPath}-${usage.referenceLayer}`}
          >
            {usage.fieldLabel}
          </span>
        )),
      },
    ]
  }, [filtered, layerLabel, sortCol, sortDir, st, toggleSort])

  if (scanFailed) {
    return (
      <div className='pss-usage-no-results' role='alert'>
        <p>{sanityStorageTranslate(st, SANITY_STORAGE_I18N_KEYS.apiMediaUsageFailed)}</p>
      </div>
    )
  }

  if (usages.length === 0) {
    // Match Payload list empty state (`.no-results`) — copy is reference-specific
    return (
      <div className='pss-usage-no-results'>
        <h3>{t('general:noResultsFound')}</h3>
        <p>{sanityStorageTranslate(st, SANITY_STORAGE_I18N_KEYS.usageNotReferenced)}</p>
      </div>
    )
  }

  return (
    <div className='group-field group-field--top-level'>
      <div className='collection-list__wrap'>
        <div className='list-controls'>
          <SearchBar
            label={sanityStorageTranslate(st, SANITY_STORAGE_I18N_KEYS.usageSearch)}
            onSearchChange={setSearch}
          />
        </div>
        <div className='collection-list__tables'>
          <div
            aria-label={sanityStorageTranslate(st, SANITY_STORAGE_I18N_KEYS.usageTableScroll)}
            className='table-wrap pss-usage-table-scroll'
            role='region'
            tabIndex={0}
          >
            <Table columns={columns} data={filtered} />
          </div>
        </div>
      </div>
    </div>
  )
}

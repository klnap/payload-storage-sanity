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
import { referenceRows, type SortColumn, type SortOrder } from './referenceRows'

const sortButtonClass = (direction: SortOrder, active: boolean) =>
  `pss-usage-sort-column__button pss-usage-sort-column__${direction}${active ? ' pss-usage-sort-column__button--active' : ''}`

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
  const [sortCol, setSortCol] = useState<SortColumn>('collectionGlobal')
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

  const filtered = useMemo(
    () => referenceRows(usages, search, sortCol, sortDir, layerLabel),
    [layerLabel, search, sortCol, sortDir, usages]
  )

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
        accessor: 'collectionGlobal',
        active: true,
        field: { name: 'collectionGlobal', type: 'text' } as Column['field'],
        Heading: renderHeading(
          'collectionGlobal',
          SANITY_STORAGE_I18N_KEYS.usageCollectionGlobal,
          SANITY_STORAGE_I18N_KEYS.usageSortByCollectionGlobalAscending,
          SANITY_STORAGE_I18N_KEYS.usageSortByCollectionGlobalDescending
        ),
        renderedCells: filtered.map((usage) => (
          <div
            className='pss-usage-source'
            key={`source-${usage.collectionSlug}-${usage.id}-${usage.fieldPath}-${usage.referenceLayer}`}
          >
            <Pill pillStyle={usage.type === 'global' ? 'warning' : 'light'} size='small'>
              {usage.type === 'global'
                ? sanityStorageTranslate(st, SANITY_STORAGE_I18N_KEYS.usageGlobal)
                : sanityStorageTranslate(st, SANITY_STORAGE_I18N_KEYS.usageCollection)}
            </Pill>
            <span>{usage.collectionLabel}</span>
          </div>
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
    return (
      <div className='no-results pss-reference-no-results'>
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

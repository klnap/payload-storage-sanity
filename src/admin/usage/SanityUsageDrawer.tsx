'use client'

import {
  Banner,
  Button,
  Drawer,
  DrawerContentContainer,
  Gutter,
  Pill,
  Spinner,
  Tooltip,
  useAuth,
  useConfig,
  useDrawerSlug,
  useModal,
  useTranslation,
} from '@payloadcms/ui'
import { ExternalLinkIcon } from '@payloadcms/ui/icons/ExternalLink'
import { RefreshIcon } from '@payloadcms/ui/icons/Refresh'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { payloadApiPath, SANITY_STORAGE_PATHS } from '@/core/endpointPaths'
import {
  SANITY_STORAGE_I18N_KEYS as K,
  type SanityStorageTranslateFn,
  sanityStorageTranslate,
} from '@/core/i18n'
import {
  SANITY_USAGE_FRESH_MS,
  SANITY_USAGE_METRICS,
  type SanityUsageErrorCode,
  type SanityUsageSnapshot,
} from '@/core/sanityUsage'
import { storageQuota } from './storageQuota'
import '../styles/sanity-usage.css'

const errors = {
  unauthorized: K.sanityUsageUnauthorized,
  forbidden: K.sanityUsageForbidden,
  sanityForbidden: K.sanityUsageSanityForbidden,
  configuration: K.sanityUsageConfiguration,
  timeout: K.sanityUsageTimeout,
  rateLimited: K.sanityUsageRateLimited,
  unavailable: K.sanityUsageUnavailable,
} satisfies Record<SanityUsageErrorCode, string>

const labels = { assets: K.sanityUsageAssets, bandwidth: K.sanityUsageBandwidth } as const

function BillingPeriod({ label, period }: { label: string; period: string }) {
  const [show, setShow] = useState(false)
  const tooltipId = useId()
  return (
    <span className='pss-sanity-usage__period'>
      <Button
        buttonStyle='none'
        className='pss-sanity-usage__period-label'
        extraButtonProps={{
          'aria-describedby': tooltipId,
          onBlur: () => setShow(false),
          onFocus: () => setShow(true),
          onPointerEnter: () => setShow(true),
          onPointerLeave: () => setShow(false),
        }}
        margin={false}
        onClick={() => setShow(true)}
        type='button'
      >
        {label}
      </Button>
      <Tooltip show={show} staticPositioning alignCaret='left'>
        <span id={tooltipId}>{period}</span>
      </Tooltip>
    </span>
  )
}

function isAccessError(code: SanityUsageErrorCode) {
  return code === 'unauthorized' || code === 'forbidden' || code === 'sanityForbidden'
}

async function getError(response: Response): Promise<SanityUsageErrorCode> {
  if (response.status === 401) return 'unauthorized'
  const value = await response.json().catch(() => null)
  if (response.status === 403)
    return value?.code === 'sanityForbidden' ? 'sanityForbidden' : 'forbidden'
  if (typeof value?.code === 'string' && Object.hasOwn(errors, value.code)) return value.code
  if (response.status === 429) return 'rateLimited'
  return 'unavailable'
}

export function SanityUsageDrawer({
  collectionSlug,
  projectId,
  userCollection,
  userId,
}: {
  collectionSlug: string
  projectId: string
  userCollection: string
  userId: string | number
}) {
  const { user } = useAuth()
  if (!user || user.collection !== userCollection || user.id !== userId) return null
  return <UsageDrawer collectionSlug={collectionSlug} projectId={projectId} />
}

function UsageDrawer({ collectionSlug, projectId }: { collectionSlug: string; projectId: string }) {
  const { config } = useConfig()
  const { i18n, t } = useTranslation()
  const mt = (key: Parameters<typeof sanityStorageTranslate>[1], vars?: Record<string, string>) =>
    sanityStorageTranslate(t as SanityStorageTranslateFn, key, vars)
  const { openModal, modalState } = useModal()
  const slug = useDrawerSlug(`pss-sanity-usage-${projectId}`)
  const open = Boolean(modalState[slug]?.isOpen)
  const endpoint = payloadApiPath(config.routes.api, SANITY_STORAGE_PATHS.usage)
  const [toolbar, setToolbar] = useState<HTMLElement | null>(null)
  const [showTriggerTooltip, setShowTriggerTooltip] = useState(false)
  const [data, setData] = useState<SanityUsageSnapshot>()
  const [verified, setVerified] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<SanityUsageErrorCode>()
  const cache = useRef<{ data: SanityUsageSnapshot; receivedAt: number } | undefined>(undefined)
  const failed = useRef(false)
  const request = useRef<AbortController | undefined>(undefined)

  useEffect(() => {
    // Keep Payload's authorized list action, but mount its trigger after the native list controls.
    const layout = document.querySelector('.template-default__wrap')
    if (!layout) return
    const selector = `.collection-list--${CSS.escape(collectionSlug)} .list-controls .search-bar__actions`
    let toolbar: HTMLElement | null = null
    const findToolbar = () => {
      if (toolbar && layout.contains(toolbar)) return
      const next =
        Array.from(layout.querySelectorAll<HTMLElement>(selector)).find(
          (element) => !element.closest('.drawer, .list-drawer, .doc-drawer')
        ) ?? null
      if (next === toolbar) return
      toolbar = next
      setToolbar(next)
    }
    findToolbar()
    const observer = new MutationObserver(findToolbar)
    observer.observe(layout, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [collectionSlug])

  const load = useCallback(
    async (force = false) => {
      if (request.current) return
      const controller = new AbortController()
      request.current = controller
      const cached = cache.current
      const cachedIsFresh =
        !force &&
        !failed.current &&
        cached &&
        Date.now() - cached.receivedAt < SANITY_USAGE_FRESH_MS

      setLoading(true)
      const report = (code: SanityUsageErrorCode) => {
        if (controller.signal.aborted || request.current !== controller) return
        failed.current = true
        if (isAccessError(code)) {
          cache.current = undefined
          setData(undefined)
          setVerified(false)
        }
        setError(code)
      }
      try {
        // Re-check the current Payload principal before revealing even a fresh local snapshot.
        const response = await fetch(
          cachedIsFresh || (!force && cached) ? `${endpoint}?check=access` : endpoint,
          {
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
            cache: 'no-store',
            credentials: 'same-origin',
          }
        )
        if (controller.signal.aborted || request.current !== controller) return
        if (!response.ok) return report(await getError(response))
        if (cachedIsFresh && response.status === 204) {
          setVerified(true)
          setError(undefined)
          return
        }

        let result = response
        if (response.status === 204) {
          setVerified(true)
          result = await fetch(endpoint, {
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
            cache: 'no-store',
            credentials: 'same-origin',
          })
          if (!result.ok) return report(await getError(result))
        }
        const snapshot: SanityUsageSnapshot = await result.json()
        if (controller.signal.aborted || request.current !== controller) return
        if (snapshot.projectId !== projectId || !Array.isArray(snapshot.metrics)) {
          return report('unavailable')
        }
        cache.current = { data: snapshot, receivedAt: Date.now() }
        failed.current = false
        setData(snapshot)
        setVerified(true)
        setError(undefined)
      } catch (cause) {
        report(
          cause instanceof DOMException && cause.name === 'TimeoutError' ? 'timeout' : 'unavailable'
        )
      } finally {
        if (request.current === controller) {
          request.current = undefined
          if (!controller.signal.aborted) setLoading(false)
        }
      }
    },
    [endpoint, projectId]
  )

  useEffect(() => {
    if (!open) return
    void load()
    return () => {
      const current = request.current
      request.current = undefined
      current?.abort()
    }
  }, [load, open])

  const shown = verified ? data : undefined
  const metrics = SANITY_USAGE_METRICS.map((id) =>
    shown?.metrics.find((metric) => metric.id === id)
  )
  const recordedAt = metrics.reduce<string | undefined>((latest, metric) => {
    const time = metric?.recordedAt
    return time && (!latest || time > latest) ? time : latest
  }, undefined)
  const percent = new Intl.NumberFormat(i18n.language, {
    style: 'percent',
    maximumFractionDigits: 2,
  })
  const size = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 })
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' })
  const period = new Intl.DateTimeFormat(i18n.language, {
    year: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  })
  const amount = (value: number) => {
    const suffixes = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
    let index = 0
    while (value >= 1000 && index < suffixes.length - 1) {
      value /= 1000
      index++
    }
    return `${size.format(value)} ${suffixes[index]}`
  }
  const canRetry = error !== 'unauthorized' && error !== 'forbidden'

  return (
    <>
      {canRetry &&
        toolbar &&
        createPortal(
          <div
            className='pss-sanity-usage__toolbar-action'
            onBlur={() => setShowTriggerTooltip(false)}
            onFocus={() => setShowTriggerTooltip(true)}
            onPointerEnter={() => setShowTriggerTooltip(true)}
            onPointerLeave={() => setShowTriggerTooltip(false)}
          >
            <Pill
              aria-expanded={open}
              aria-label={mt(K.sanityUsageTitle)}
              onClick={() => {
                setShowTriggerTooltip(false)
                setVerified(false)
                setError(undefined)
                setLoading(true)
                openModal(slug)
              }}
              pillStyle='light'
              size='small'
            >
              <svg aria-hidden='true' fill='none' viewBox='0 0 24 24'>
                <path
                  d='M4 20h16M7 16v-4m5 4V8m5 8V4'
                  stroke='currentColor'
                  strokeLinecap='round'
                  strokeWidth='1.8'
                />
              </svg>
            </Pill>
            <Tooltip alignCaret='right' show={showTriggerTooltip && !open} staticPositioning>
              {mt(K.sanityUsageTitle)}
            </Tooltip>
          </div>,
          toolbar
        )}
      <Drawer slug={slug} title={mt(K.sanityUsageDrawerTitle)}>
        {/* DrawerContentContainer supplies its own gutters below the native header. */}
        <Gutter left={false} right={false} negativeLeft negativeRight>
          <DrawerContentContainer>
            {loading && !shown && (
              <div role='status'>
                <Spinner size='sm' />
              </div>
            )}
            {error && (
              <div role='alert'>
                <Banner type={shown ? 'warning' : 'error'}>
                  {shown && <p>{mt(K.sanityUsageStale)}</p>}
                  {mt(errors[error])}
                </Banner>
              </div>
            )}
            {shown && (
              <ul className='pss-sanity-usage__metrics' aria-busy={loading}>
                {SANITY_USAGE_METRICS.map((id, index) => {
                  const metric = metrics[index]
                  const utilization =
                    metric && storageQuota(metric.used, metric.limit, metric.quotaBehavior)
                  const label = mt(labels[id])
                  return (
                    <li key={id} data-level={utilization?.level}>
                      <div className='pss-sanity-usage__metric-heading'>
                        {id === 'bandwidth' ? (
                          <BillingPeriod
                            label={label}
                            period={mt(K.sanityUsageBillingPeriod, {
                              period: period.format(new Date(shown.periodStart)),
                            })}
                          />
                        ) : (
                          <span>{label}</span>
                        )}
                        {utilization && <span>{percent.format(utilization.ratio)}</span>}
                      </div>
                      {metric?.used == null ? (
                        <small className='pss-sanity-usage__detail'>
                          {mt(
                            metric?.state === 'missing'
                              ? K.sanityUsageNoData
                              : K.sanityUsageMetricUnavailable
                          )}
                        </small>
                      ) : (
                        <div className='pss-sanity-usage__amount'>
                          <strong>{amount(metric.used)}</strong>
                          <small className='pss-sanity-usage__detail'>
                            {utilization && metric.limit != null
                              ? `/ ${amount(metric.limit)}`
                              : mt(K.sanityUsageQuotaUnavailable)}
                          </small>
                        </div>
                      )}
                      {utilization && (
                        <progress
                          aria-label={label}
                          max={1}
                          value={Math.min(1, utilization.ratio)}
                        />
                      )}
                      {utilization?.warning && (
                        <small className='pss-sanity-usage__warning'>
                          {mt(utilization.warning)}
                        </small>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
            <footer className='pss-sanity-usage__footer'>
              {shown && (
                <small
                  title={mt(K.sanityUsageFetched, { time: date.format(new Date(shown.fetchedAt)) })}
                >
                  {mt(recordedAt ? K.sanityUsageUpdated : K.sanityUsageFetched, {
                    time: date.format(new Date(recordedAt ?? shown.fetchedAt)),
                  })}
                </small>
              )}
              <div className='pss-sanity-usage__footer-actions'>
                <Button
                  buttonStyle='secondary'
                  disabled={loading || !canRetry}
                  icon={<RefreshIcon />}
                  iconPosition='left'
                  margin={false}
                  onClick={() => void load(true)}
                  size='small'
                  type='button'
                >
                  {mt(K.sanityUsageRefresh)}
                </Button>
                <Button
                  buttonStyle='secondary'
                  el='anchor'
                  icon={<ExternalLinkIcon />}
                  margin={false}
                  newTab
                  size='small'
                  url={`https://www.sanity.io/manage/project/${encodeURIComponent(projectId)}`}
                >
                  {mt(K.sanityUsageManage)}
                </Button>
              </div>
            </footer>
          </DrawerContentContainer>
        </Gutter>
      </Drawer>
    </>
  )
}

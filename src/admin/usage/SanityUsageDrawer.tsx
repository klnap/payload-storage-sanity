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
  toast,
  useAuth,
  useConfig,
  useDrawerSlug,
  useModal,
  useTranslation,
} from '@payloadcms/ui'
import { ExternalLinkIcon } from '@payloadcms/ui/icons/ExternalLink'
import { RefreshIcon } from '@payloadcms/ui/icons/Refresh'
import { formatAdminURL } from 'payload/shared'
import { useCallback, useContext, useEffect, useId, useRef, useState } from 'react'
import { SANITY_STORAGE_PATHS } from '@/core/endpointPaths'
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
  sanityUsageRetryAfter,
} from '@/core/sanityUsage'
import { SanityUsageToolbarContext } from './SanityUsageToolbarSlot'
import { storageQuota } from './storageQuota'
import '../styles/sanity-usage.css'

const errors = {
  unauthorized: K.sanityUsageUnauthorized,
  forbidden: K.sanityUsageForbidden,
  sanityForbidden: K.sanityUsageSanityForbidden,
  configuration: K.sanityUsageConfiguration,
  timeout: K.sanityUsageTimeout,
  rateLimited: K.sanityUsageRateLimited,
  sanityRateLimited: K.sanityUsageSanityRateLimited,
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
  projectId,
  userCollection,
  userId,
}: {
  projectId: string
  userCollection: string
  userId: string | number
}) {
  const inToolbar = useContext(SanityUsageToolbarContext)
  const { user } = useAuth()
  if (!inToolbar || !user || user.collection !== userCollection || user.id !== userId) return null
  return <UsageDrawer projectId={projectId} />
}

function UsageDrawer({ projectId }: { projectId: string }) {
  const { config } = useConfig()
  const { i18n, t } = useTranslation()
  const mt = (key: Parameters<typeof sanityStorageTranslate>[1], vars?: Record<string, string>) =>
    sanityStorageTranslate(t as SanityStorageTranslateFn, key, vars)
  const { openModal, modalState } = useModal()
  const slug = useDrawerSlug(`pss-sanity-usage-${projectId}`)
  const open = Boolean(modalState[slug]?.isOpen)
  const endpoint = formatAdminURL({ apiRoute: config.routes.api, path: SANITY_STORAGE_PATHS.usage })
  const [data, setData] = useState<SanityUsageSnapshot>()
  const [verified, setVerified] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<SanityUsageErrorCode>()
  const cache = useRef<{ data: SanityUsageSnapshot; receivedAt: number } | undefined>(undefined)
  const [retryAt, setRetryAt] = useState(0)
  const retryDeadline = useRef(0)
  const request = useRef<AbortController | undefined>(undefined)

  useEffect(() => {
    if (!retryAt) return
    const timer = setTimeout(
      () => setRetryAt(0),
      Math.max(0, Math.min(2_147_483_647, retryAt - Date.now()))
    )
    return () => clearTimeout(timer)
  }, [retryAt])

  const load = useCallback(
    async (force = false, snapshotVisible = false) => {
      const waiting = Date.now() < retryDeadline.current
      if (request.current || (force && waiting)) return

      const controller = new AbortController()
      request.current = controller
      const cached = cache.current
      const cachedIsFresh = Boolean(
        cached && Date.now() - cached.receivedAt < SANITY_USAGE_FRESH_MS
      )
      const active = () => !controller.signal.aborted && request.current === controller
      let cacheVerified = force && snapshotVisible

      setLoading(true)
      const report = (code: SanityUsageErrorCode) => {
        if (!active()) return
        if (isAccessError(code)) {
          cache.current = undefined
          setData(undefined)
          setVerified(false)
        } else if (cacheVerified) {
          toast.error(sanityStorageTranslate(t as SanityStorageTranslateFn, errors[code]))
          return
        }
        setError(code)
      }
      const fetchUsage = async (path: string) => {
        const response = await fetch(path, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
          cache: 'no-store',
          credentials: 'same-origin',
        })
        if (!active()) return
        if (!response.ok) {
          const code = await getError(response)
          if (!active()) return
          if (response.status === 429) {
            const seconds = sanityUsageRetryAfter(response.headers.get('Retry-After'))
            retryDeadline.current = Date.now() + (seconds ?? 0) * 1000
            setRetryAt(seconds ? retryDeadline.current : 0)
          }
          report(code)
          return
        }
        return response
      }

      try {
        if (!force && (cached || waiting)) {
          // Reauthorize the Payload principal before revealing the local snapshot.
          if (!(await fetchUsage(`${endpoint}?check=access`))) return
          cacheVerified = Boolean(cached)
          setVerified(cacheVerified)
          if (cachedIsFresh || waiting) return
        }

        const response = await fetchUsage(endpoint)
        if (!response) return
        const snapshot: SanityUsageSnapshot = await response.json()
        if (!active()) return
        if (snapshot.projectId !== projectId || !Array.isArray(snapshot.metrics)) {
          return report('unavailable')
        }
        cache.current = { data: snapshot, receivedAt: Date.now() }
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
    [endpoint, projectId, t]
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
      <Pill
        aria-expanded={open}
        aria-label={mt(K.sanityUsageTitle)}
        className='pss-sanity-usage__toolbar-action'
        onClick={() => {
          setVerified(false)
          openModal(slug)
        }}
        pillStyle='light'
        size='small'
      >
        <svg
          aria-hidden='true'
          fill='none'
          stroke='currentColor'
          strokeLinecap='round'
          strokeLinejoin='round'
          strokeWidth='1.8'
          viewBox='0 0 24 24'
        >
          <path d='M4.6 18a9 9 0 1 1 14.8 0M12 14l4-4M7 14h.01M12 9h.01M17 14h.01' />
          <circle cx='12' cy='14' r='1' />
        </svg>
      </Pill>
      <Drawer slug={slug} title={mt(K.sanityUsageDrawerTitle)}>
        {/* DrawerContentContainer supplies its own gutters below the native header. */}
        <Gutter left={false} right={false} negativeLeft negativeRight>
          <DrawerContentContainer>
            {loading && !shown && (
              <div role='status'>
                <Spinner size='sm' />
              </div>
            )}
            {error && !shown && !loading && <Banner type='error'>{mt(errors[error])}</Banner>}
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
                          {utilization && metric.limit != null && (
                            <small className='pss-sanity-usage__detail'>
                              / {amount(metric.limit)}
                            </small>
                          )}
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
                  disabled={loading || !canRetry || Boolean(retryAt)}
                  icon={<RefreshIcon />}
                  iconPosition='left'
                  margin={false}
                  onClick={() => void load(true, Boolean(shown))}
                  size='small'
                  type='button'
                >
                  {mt(error && !shown ? K.sanityUsageRetry : K.sanityUsageRefresh)}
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

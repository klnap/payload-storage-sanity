'use client'

import {
  Banner,
  Button,
  Drawer,
  Spinner,
  useAuth,
  useConfig,
  useDrawerSlug,
  useModal,
  useTranslation,
} from '@payloadcms/ui'
import { RefreshIcon } from '@payloadcms/ui/icons/Refresh'
import { useCallback, useEffect, useRef, useState } from 'react'
import { payloadApiPath, SANITY_STORAGE_PATHS } from '@/core/endpointPaths'
import {
  SANITY_STORAGE_I18N_KEYS as K,
  type SanityStorageTranslateFn,
  sanityStorageTranslate,
} from '@/core/i18n'
import {
  SANITY_USAGE_FRESH_MS,
  type SanityUsageErrorCode,
  type SanityUsageSnapshot,
} from '@/core/sanityUsage'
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

const names = {
  assets: K.sanityUsageAssets,
  bandwidth: K.sanityUsageBandwidth,
  apirequests: K.sanityUsageApiRequests,
  apicdnrequests: K.sanityUsageCdnRequests,
  documents: K.sanityUsageDocuments,
} as const

const statuses = {
  active: K.sanityUsageActive,
  blocked: K.sanityUsageBlocked,
  disabled: K.sanityUsageDisabled,
} as const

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
  const { user } = useAuth()
  if (!user || user.collection !== userCollection || user.id !== userId) return null
  return <UsageDrawer projectId={projectId} />
}

function UsageDrawer({ projectId }: { projectId: string }) {
  const { config } = useConfig()
  const { i18n, t } = useTranslation()
  const mt = (key: Parameters<typeof sanityStorageTranslate>[1], vars?: Record<string, string>) =>
    sanityStorageTranslate(t as SanityStorageTranslateFn, key, vars)
  const { openModal, closeModal, modalState } = useModal()
  const slug = useDrawerSlug(`pss-sanity-usage-${projectId}`)
  const open = Boolean(modalState[slug]?.isOpen)
  const endpoint = payloadApiPath(config.routes.api, SANITY_STORAGE_PATHS.usage)
  const [data, setData] = useState<SanityUsageSnapshot>()
  const [verified, setVerified] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<SanityUsageErrorCode>()
  const cache = useRef<{ data: SanityUsageSnapshot; receivedAt: number } | undefined>(undefined)
  const failed = useRef(false)
  const request = useRef<AbortController | undefined>(undefined)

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
  const available = shown?.metrics.some((metric) => metric.state === 'available')
  const partial =
    shown?.projectDetailsUnavailable ||
    shown?.metrics.some((metric) => metric.state !== 'available')
  const number = new Intl.NumberFormat(i18n.language, { maximumSignificantDigits: 15 })
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' })
  const period = new Intl.DateTimeFormat(i18n.language, {
    year: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  })
  const canRetry = error !== 'unauthorized' && error !== 'forbidden'

  return (
    <>
      {canRetry && (
        <Button
          aria-label={mt(K.sanityUsageTitle)}
          buttonStyle='icon-label'
          icon={
            <svg aria-hidden='true' fill='none' viewBox='0 0 24 24'>
              <path
                d='M4 20h16M7 16v-4m5 4V8m5 8V4'
                stroke='currentColor'
                strokeLinecap='round'
                strokeWidth='1.8'
              />
            </svg>
          }
          iconStyle='none'
          margin={false}
          onClick={() => {
            setVerified(false)
            setError(undefined)
            setLoading(true)
            openModal(slug)
          }}
          size='small'
          tooltip={mt(K.sanityUsageTitle)}
          type='button'
        />
      )}
      <Drawer
        className='pss-sanity-usage'
        slug={slug}
        Header={
          <header className='pss-sanity-usage__header'>
            <h2>{mt(K.sanityUsageTitle)}</h2>
            <Button
              aria-label={mt(K.sanityUsageRefresh)}
              buttonStyle='icon-label'
              disabled={loading || !canRetry}
              icon={<RefreshIcon />}
              iconStyle='none'
              margin={false}
              onClick={() => void load(true)}
              size='small'
              tooltip={mt(K.sanityUsageRefresh)}
              type='button'
            />
            <Button
              aria-label={t('general:close')}
              buttonStyle='icon-label'
              icon='x'
              iconStyle='none'
              margin={false}
              onClick={() => closeModal(slug)}
              size='small'
              tooltip={t('general:close')}
              type='button'
            />
          </header>
        }
      >
        <div className='pss-sanity-usage__body'>
          <p>{mt(K.sanityUsageScope)}</p>
          {loading && (
            <div role='status'>
              <Spinner size='sm' loadingText={shown ? mt(K.sanityUsageRefreshing) : undefined} />
            </div>
          )}
          {error && (
            <div role='alert'>
              <Banner type={shown ? 'warning' : 'error'}>
                {shown && <p>{mt(K.sanityUsageStale)}</p>}
                {mt(errors[error])}
              </Banner>
              {canRetry && (
                <Button
                  buttonStyle='secondary'
                  disabled={loading}
                  onClick={() => void load(true)}
                  size='small'
                  type='button'
                >
                  {mt(K.sanityUsageRetry)}
                </Button>
              )}
            </div>
          )}
          {shown && (
            <>
              <dl className='pss-sanity-usage__project'>
                {shown.projectName && (
                  <div>
                    <dt>{mt(K.sanityUsageProject)}</dt>
                    <dd>{shown.projectName}</dd>
                  </div>
                )}
                <div>
                  <dt>{mt(K.sanityUsageProjectId)}</dt>
                  <dd>{projectId}</dd>
                </div>
                <div>
                  <dt>{mt(K.sanityUsagePeriod)}</dt>
                  <dd>{period.format(new Date(shown.periodStart))} (UTC)</dd>
                </div>
                {shown.projectStatus && (
                  <div>
                    <dt>{mt(K.sanityUsageStatus)}</dt>
                    <dd>{mt(statuses[shown.projectStatus])}</dd>
                  </div>
                )}
              </dl>
              {!available ? (
                <Banner type='info'>{mt(K.sanityUsageEmpty)}</Banner>
              ) : (
                partial && <Banner type='info'>{mt(K.sanityUsagePartial)}</Banner>
              )}
              {available && (
                <ul className='pss-sanity-usage__metrics'>
                  {shown.metrics.map((metric) => {
                    const percent =
                      metric.used != null && metric.limit != null && metric.limit > 0
                        ? (metric.used / metric.limit) * 100
                        : null
                    const label = mt(names[metric.id])
                    return (
                      <li key={metric.id}>
                        <span className='pss-sanity-usage__metric-label'>{label}</span>
                        <span>
                          {metric.used == null
                            ? mt(
                                metric.state === 'missing'
                                  ? K.sanityUsageNoData
                                  : K.sanityUsageMetricUnavailable
                              )
                            : number.format(metric.used)}
                          {metric.used != null && metric.unit === 'unreported' && (
                            <small> · {mt(K.sanityUsageUnreportedUnit)}</small>
                          )}
                        </span>
                        {percent != null && metric.limit != null && (
                          <div
                            data-level={
                              percent >= 100 ? 'limit' : percent >= 80 ? 'warning' : 'normal'
                            }
                          >
                            <progress aria-label={label} max={100} value={Math.min(100, percent)} />
                            <small>
                              {number.format(metric.limit)} · {number.format(percent)}%{' '}
                              {percent >= 100 ? mt(K.sanityUsageLimit) : ''}
                            </small>
                          </div>
                        )}
                        <small className='pss-sanity-usage__recorded'>
                          {metric.recordedAt &&
                            mt(K.sanityUsageRecorded, {
                              time: date.format(new Date(metric.recordedAt)),
                            })}
                        </small>
                      </li>
                    )
                  })}
                </ul>
              )}
              <p>{mt(K.sanityUsageFetched, { time: date.format(new Date(shown.fetchedAt)) })}</p>
            </>
          )}
          <a
            href={`https://www.sanity.io/manage/project/${encodeURIComponent(projectId)}`}
            target='_blank'
            rel='noreferrer'
          >
            {mt(K.sanityUsageManage)}
          </a>
        </div>
      </Drawer>
    </>
  )
}

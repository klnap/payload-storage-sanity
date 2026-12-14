'use client'

import { Button, DrawerContentContainer, Gutter, Tooltip } from '@payloadcms/ui'
import { ExternalLinkIcon } from '@payloadcms/ui/icons/ExternalLink'
import { RefreshIcon } from '@payloadcms/ui/icons/Refresh'
import { useId, useState } from 'react'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { SANITY_USAGE_METRICS, type SanityUsageSnapshot } from '@/core/sanityUsage'
import { useMediaTranslation } from '../useMediaTranslation'
import { storageQuota } from './storageQuota'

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

export function SanityUsageContent({
  shown,
  loading,
  projectId,
  retryAt,
  error,
  canRetry,
  language,
  onRefresh,
}: {
  shown: SanityUsageSnapshot | undefined
  loading: boolean
  projectId: string
  retryAt: number
  error?: string
  canRetry: boolean
  language: string
  onRefresh: () => void
}) {
  const mt = useMediaTranslation()
  const metrics = SANITY_USAGE_METRICS.map((id) =>
    shown?.metrics.find((metric) => metric.id === id)
  )
  const recordedAt = metrics.reduce<string | undefined>((latest, metric) => {
    const time = metric?.recordedAt
    return time && (!latest || time > latest) ? time : latest
  }, undefined)
  const percent = new Intl.NumberFormat(language, {
    style: 'percent',
    maximumFractionDigits: 2,
  })
  const size = new Intl.NumberFormat(language, { maximumFractionDigits: 2 })
  const date = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' })
  const period = new Intl.DateTimeFormat(language, {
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

  return (
    <Gutter left={false} right={false} negativeLeft negativeRight>
      <DrawerContentContainer>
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
                        <small className='pss-sanity-usage__detail'>/ {amount(metric.limit)}</small>
                      )}
                    </div>
                  )}
                  {utilization && (
                    <progress aria-label={label} max={1} value={Math.min(1, utilization.ratio)} />
                  )}
                  {utilization?.warning && (
                    <small className='pss-sanity-usage__warning'>{mt(utilization.warning)}</small>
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
              onClick={onRefresh}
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
  )
}

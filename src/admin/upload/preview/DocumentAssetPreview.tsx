'use client'

import { Button, useTranslation } from '@payloadcms/ui'
import { ExternalLinkIcon } from '@payloadcms/ui/icons/ExternalLink'
import { useEffect, useState } from 'react'
import {
  SANITY_STORAGE_I18N_KEYS as K,
  type SanityStorageTranslateFn,
  sanityStorageTranslate,
} from '@/core/i18n'
import { AssetPreviewFrame } from './AssetPreviewFrame'
import { AssetPreviewSpinner } from './AssetPreviewSpinner'
import {
  type DocumentFormat,
  type DocumentLinks,
  readDocumentText,
  verifyInlinePdf,
} from './documentPreview'

export function DocumentDownload({ href }: { href: string }) {
  const { t } = useTranslation()
  const label = sanityStorageTranslate(t as SanityStorageTranslateFn, K.documentPreviewDownload)
  return (
    <Button
      buttonStyle='secondary'
      el='anchor'
      extraButtonProps={{ download: '' }}
      margin={false}
      size='small'
      url={href}
    >
      {label}
    </Button>
  )
}

type PreviewState =
  | { kind: 'pdf' }
  | { kind: 'unavailable' | 'unsupportedPdf' }
  | Awaited<ReturnType<typeof readDocumentText>>

export function DocumentAssetPreview({
  format,
  links,
  filename,
  onReplace,
  replaceLabel,
}: {
  format: DocumentFormat
  links: DocumentLinks
  filename: string
  onReplace?: () => void
  replaceLabel: string
}) {
  const { t } = useTranslation()
  const mt = (key: Parameters<typeof sanityStorageTranslate>[1]) =>
    sanityStorageTranslate(t as SanityStorageTranslateFn, key)
  const [state, setState] = useState<PreviewState>()
  const [allowOpen, setAllowOpen] = useState(false)
  const { preview, download } = links

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)])
    // A configured CDN can share the admin origin. Never frame or navigate to inline content there.
    const external = new URL(preview).origin !== window.location.origin
    setAllowOpen(external)

    const apply = (next: PreviewState) => {
      if (!controller.signal.aborted) setState(next)
    }
    const load = async () => {
      if (format !== 'pdf') {
        apply(await readDocumentText(format, preview, signal))
      } else if (!external || navigator.pdfViewerEnabled === false) {
        apply({ kind: 'unsupportedPdf' })
      } else {
        const inline = await verifyInlinePdf(preview, signal)
        apply({ kind: inline ? 'pdf' : 'unavailable' })
      }
    }
    void load().catch(() => apply({ kind: 'unavailable' }))
    return () => controller.abort()
  }, [format, preview])

  return (
    <AssetPreviewFrame
      fitViewport
      startAction={
        <div className='pss-document-preview__actions'>
          {allowOpen && (
            <Button
              aria-label={mt(K.documentPreviewOpen)}
              buttonStyle='icon-label'
              el='anchor'
              icon={<ExternalLinkIcon />}
              iconStyle='none'
              margin={false}
              newTab
              size='small'
              tooltip={mt(K.documentPreviewOpen)}
              url={preview}
            />
          )}
          <DocumentDownload href={download} />
        </div>
      }
      endAction={
        onReplace && (
          <Button
            aria-label={replaceLabel}
            buttonStyle='icon-label'
            icon='x'
            iconStyle='none'
            margin={false}
            onClick={onReplace}
            size='large'
            tooltip={replaceLabel}
            type='button'
          />
        )
      }
    >
      {!state ? (
        <AssetPreviewSpinner label={mt(K.documentPreviewLoading)} />
      ) : state.kind === 'pdf' ? (
        <iframe
          className='pss-document-preview__pdf'
          onError={() => setState({ kind: 'unavailable' })}
          referrerPolicy='no-referrer'
          src={preview}
          title={filename}
        />
      ) : state.kind === 'text' || state.kind === 'csv' ? (
        <div
          className='pss-document-preview__scroll'
          role='region'
          aria-label={filename}
          tabIndex={0}
        >
          {state.truncated && (
            <p className='pss-document-preview__notice'>{mt(K.documentPreviewTruncated)}</p>
          )}
          {state.kind === 'text' ? (
            state.content ? (
              <pre>{state.content}</pre>
            ) : (
              <p>{mt(K.documentPreviewEmpty)}</p>
            )
          ) : state.rows.length ? (
            <table aria-label={filename}>
              <tbody>
                {state.rows.map((row, i) => (
                  <tr key={i}>
                    {row.map((cell, j) => (
                      <td key={j}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p>{mt(K.documentPreviewEmpty)}</p>
          )}
        </div>
      ) : (
        <p role='status'>
          {mt(
            state.kind === 'unsupportedPdf'
              ? K.documentPreviewUnsupportedPdf
              : K.documentPreviewUnavailable
          )}
        </p>
      )}
    </AssetPreviewFrame>
  )
}

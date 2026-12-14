'use client'

import { useTranslation } from '@payloadcms/ui'
import { useEffect, useState } from 'react'
import {
  SANITY_STORAGE_I18N_KEYS as K,
  type SanityStorageTranslateFn,
  sanityStorageTranslate,
} from '@/core/i18n'
import { AssetPreviewLoading, AssetPreviewMessage } from './AssetPreviewSpinner'
import { type DocumentFormat, readDocumentText, verifyInlinePdf } from './documentPreview'

type PreviewState =
  | { kind: 'pdf' }
  | { kind: 'unavailable' | 'unsupportedPdf' }
  | Awaited<ReturnType<typeof readDocumentText>>

export function DocumentAssetPreview({
  format,
  preview,
  external = false,
  filename,
}: {
  format: DocumentFormat
  preview: string
  external?: boolean
  filename: string
}) {
  const { t } = useTranslation()
  const mt = (key: Parameters<typeof sanityStorageTranslate>[1]) =>
    sanityStorageTranslate(t as SanityStorageTranslateFn, key)
  const [state, setState] = useState<PreviewState>()

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)])
    const apply = (next: PreviewState) => {
      if (!controller.signal.aborted) setState(next)
    }
    const load = async () => {
      if (format !== 'pdf') {
        apply(await readDocumentText(format, preview, signal))
      } else if (
        (external && new URL(preview).origin === window.location.origin) ||
        navigator.pdfViewerEnabled === false
      ) {
        apply({ kind: 'unsupportedPdf' })
      } else {
        const inline = await verifyInlinePdf(preview, signal)
        apply({ kind: inline ? 'pdf' : 'unavailable' })
      }
    }
    void load().catch(() => apply({ kind: 'unavailable' }))
    return () => controller.abort()
  }, [external, format, preview])

  return (
    <div className='pss-document-preview'>
      {!state ? (
        <AssetPreviewLoading label={mt(K.documentPreviewLoading)} />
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
        <AssetPreviewMessage>
          {mt(
            state.kind === 'unsupportedPdf'
              ? K.documentPreviewUnsupportedPdf
              : K.documentPreviewUnavailable
          )}
        </AssetPreviewMessage>
      )}
    </div>
  )
}

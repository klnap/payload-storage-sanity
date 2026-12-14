import type { ProgressHandler } from './types'

/**
 * Streams progress as NDJSON, then the final status and parsed body. Closing the stream aborts
 * `connection`, which cancels the processing run.
 */
export function progressStream(
  connection: AbortController,
  run: (onProgress: ProgressHandler) => Promise<Response>
) {
  const encoder = new TextEncoder()
  return new Response(
    new ReadableStream({
      async start(output) {
        const send = (event: object) => {
          if (!connection.signal.aborted)
            output.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
        }
        const last = { processing: 0, upload: 0 }
        try {
          const response = await run((progress, phase) => {
            const percent = Math.floor(progress * 100)
            if (percent > last[phase]) {
              last[phase] = percent
              send({ progress, phase })
            }
          })
          if (!connection.signal.aborted) {
            send({
              status: response.status,
              result: await response.json().catch(() => undefined),
            })
            if (!connection.signal.aborted) output.close()
          }
        } catch (error) {
          if (!connection.signal.aborted) output.error(error)
        }
      },
      cancel() {
        connection.abort()
      },
    }),
    {
      headers: {
        'Content-Type': 'application/x-ndjson',
        // no-transform keeps proxies and Next from compressing and buffering the stream.
        'Cache-Control': 'no-store, no-transform',
        'X-Accel-Buffering': 'no',
      },
    }
  )
}

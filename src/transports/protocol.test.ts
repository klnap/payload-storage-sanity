import { describe, expect, test } from 'bun:test'
import {
  SANITY_UPLOAD_POSTER_PROTOCOL_VERSION,
  SANITY_UPLOAD_PROTOCOL_VERSION,
  signSanityUploadReceipt,
  signSanityUploadTicket,
  verifyFinalizableSanityUploadContext,
  verifySanityClientUploadContext,
  verifySanityUploadReceipt,
  verifySanityUploadTicket,
} from './protocol'

const secret = 'a test secret with at least thirty-two bytes'
const ticketClaims = {
  audience: 'https://uploads.example.test/v1',
  claimEndpoint: 'https://payload.example.test/api/sanity-storage/upload/claim',
  collection: 'media',
  dataset: 'production',
  documentId: 'media-1',
  expiresAt: 2_000,
  filename: 'video.mp4',
  issuedAt: 1_000,
  mimeType: 'video/mp4',
  maxSize: 1_000,
  nonce: 'session-1',
  operation: 'update' as const,
  projectId: 'project',
  size: 100,
  subject: 'user-1',
  version: SANITY_UPLOAD_PROTOCOL_VERSION,
}

describe('upload protocol', () => {
  test('signs and verifies a ticket with operation claims and audience', async () => {
    const ticket = await signSanityUploadTicket(ticketClaims, secret)
    expect(
      await verifySanityUploadTicket(ticket.token, secret, {
        audience: ticketClaims.audience,
        now: 1_500,
      })
    ).toEqual(ticketClaims)
  })

  test('rejects ticket tampering, audience mismatch, and expiry', async () => {
    const ticket = await signSanityUploadTicket(ticketClaims, secret)
    await expect(verifySanityUploadTicket(`${ticket.token}x`, secret)).rejects.toThrow()
    await expect(
      verifySanityUploadTicket(ticket.token, secret, { audience: 'https://other.test' })
    ).rejects.toThrow('Upload ticket audience mismatch.')
    await expect(
      verifySanityUploadTicket(ticket.token, secret, { now: ticketClaims.expiresAt })
    ).rejects.toThrow('Upload ticket has expired.')
  })

  test('allows bounded finalization after expiry without admitting a new transfer', async () => {
    const ticket = await signSanityUploadTicket(ticketClaims, secret)
    const receipt = await signSanityUploadReceipt(
      {
        assetId: 'file-asset-123',
        audience: ticketClaims.audience,
        dataset: ticketClaims.dataset,
        filename: ticketClaims.filename,
        issuedAt: ticketClaims.expiresAt + 1_000,
        mimeType: ticketClaims.mimeType,
        nonce: ticketClaims.nonce,
        projectId: ticketClaims.projectId,
        size: ticketClaims.size,
        version: ticketClaims.version,
      },
      secret
    )
    const context = {
      sanityUpload: {
        protocolVersion: ticketClaims.version,
        ticket: ticket.token,
        receipt: receipt.token,
      },
    }
    const now = ticketClaims.expiresAt + 2_000
    await expect(verifySanityUploadTicket(ticket.token, secret, { now })).rejects.toThrow('expired')
    await expect(verifySanityClientUploadContext(context, secret, { now })).rejects.toThrow(
      'expired'
    )
    expect(await verifyFinalizableSanityUploadContext(context, secret, { now })).toEqual({
      ticket: ticket.claims,
      receipt: receipt.claims,
    })
    await expect(
      verifyFinalizableSanityUploadContext(context, secret, {
        now: ticketClaims.expiresAt + 15 * 60 * 1_000,
      })
    ).rejects.toThrow('expired')
  })

  test('signs and verifies transport receipts and rejects a different signing secret', async () => {
    const receiptClaims = {
      assetId: 'file-asset-123',
      audience: ticketClaims.audience,
      dataset: ticketClaims.dataset,
      filename: ticketClaims.filename,
      issuedAt: 1_500,
      mimeType: ticketClaims.mimeType,
      nonce: ticketClaims.nonce,
      projectId: ticketClaims.projectId,
      size: ticketClaims.size,
      version: SANITY_UPLOAD_PROTOCOL_VERSION,
    }
    const receipt = await signSanityUploadReceipt(receiptClaims, secret)
    expect(
      await verifySanityUploadReceipt(receipt.token, secret, {
        audience: ticketClaims.audience,
        now: 1_500,
      })
    ).toEqual(receiptClaims)
    await expect(verifySanityUploadReceipt(receipt.token, `${secret}x`)).rejects.toThrow(
      'Invalid upload token signature.'
    )
  })

  test('rejects malformed claims and short secrets', async () => {
    const ticket = await signSanityUploadTicket(ticketClaims, secret)
    await expect(verifySanityUploadTicket('not-a-valid-token', secret)).rejects.toThrow(
      'Invalid upload token format.'
    )
    await expect(signSanityUploadTicket(ticketClaims, 'short')).rejects.toThrow(
      'Upload transport secret must be at least 32 UTF-8 bytes.'
    )
    await expect(
      verifySanityUploadTicket(ticket.token, secret, { now: ticketClaims.expiresAt + 1 })
    ).rejects.toThrow('Upload ticket has expired.')
  })

  test('binds v2 poster tickets and receipts to one video document and frame time', async () => {
    const posterTicketClaims = {
      ...ticketClaims,
      filename: 'poster.jpg',
      mimeType: 'image/jpeg',
      posterTimestamp: 4.25,
      role: 'poster' as const,
      sourceAssetId: 'file-video-asset',
      version: SANITY_UPLOAD_POSTER_PROTOCOL_VERSION,
    }
    const posterReceiptClaims = {
      assetId: 'image-poster',
      audience: posterTicketClaims.audience,
      collection: posterTicketClaims.collection,
      dataset: posterTicketClaims.dataset,
      documentId: posterTicketClaims.documentId,
      filename: posterTicketClaims.filename,
      issuedAt: 1_500,
      mimeType: posterTicketClaims.mimeType,
      nonce: posterTicketClaims.nonce,
      operation: 'update' as const,
      posterTimestamp: posterTicketClaims.posterTimestamp,
      projectId: posterTicketClaims.projectId,
      role: 'poster' as const,
      size: posterTicketClaims.size,
      sourceAssetId: posterTicketClaims.sourceAssetId,
      subject: posterTicketClaims.subject,
      version: SANITY_UPLOAD_POSTER_PROTOCOL_VERSION,
    }
    const ticket = await signSanityUploadTicket(posterTicketClaims, secret)
    const receipt = await signSanityUploadReceipt(posterReceiptClaims, secret)

    await expect(
      verifySanityClientUploadContext(
        {
          sanityUpload: {
            protocolVersion: SANITY_UPLOAD_POSTER_PROTOCOL_VERSION,
            receipt: receipt.token,
            ticket: ticket.token,
          },
        },
        secret,
        { audience: posterTicketClaims.audience, now: 1_500 }
      )
    ).resolves.toMatchObject({ ticket: posterTicketClaims, receipt: posterReceiptClaims })
    await expect(
      verifySanityUploadTicket(
        (
          await signSanityUploadTicket(
            { ...posterTicketClaims, documentId: undefined } as never,
            secret
          )
        ).token,
        secret
      )
    ).rejects.toThrow('Invalid upload ticket claims.')
    await expect(
      verifySanityClientUploadContext(
        {
          sanityUpload: {
            protocolVersion: SANITY_UPLOAD_PROTOCOL_VERSION,
            receipt: receipt.token,
            ticket: ticket.token,
          },
        },
        secret,
        { audience: posterTicketClaims.audience, now: 1_500 }
      )
    ).rejects.toThrow('Upload context version does not match its ticket.')
  })
})

import { describe, expect, test } from 'bun:test'
import { classifyDeleteRejection } from './sanityDeletion'

function sanityError(statusCode: number, description?: string) {
  return Object.assign(new Error(`status ${statusCode}`), {
    statusCode,
    details: description ? { items: [{ error: { description } }] } : undefined,
  })
}

describe('classifyDeleteRejection', () => {
  test('classifies a 409 that names referencing documents as a reference conflict', () => {
    expect(
      classifyDeleteRejection(
        sanityError(409, 'Document has references to it from other documents')
      )
    ).toBe('reference-conflict')
  })

  test.each([400, 401, 403, 422, 429])('classifies status %i as a rejection', (status) => {
    expect(classifyDeleteRejection(sanityError(status))).toBe('rejected')
  })

  test('keeps an unclassified 409 unexpected so the reuse fence is not cleared', () => {
    expect(classifyDeleteRejection(sanityError(409, 'revision mismatch'))).toBe('unexpected')
  })

  test('keeps transport failures and non-object errors unexpected', () => {
    expect(classifyDeleteRejection(sanityError(500))).toBe('unexpected')
    expect(classifyDeleteRejection(new Error('socket hang up'))).toBe('unexpected')
    expect(classifyDeleteRejection(undefined)).toBe('unexpected')
  })

  test('reads the status from a nested response object', () => {
    expect(classifyDeleteRejection({ response: { statusCode: 429 } })).toBe('rejected')
  })
})

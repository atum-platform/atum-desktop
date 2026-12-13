import { describe, expect, it, vi } from 'vitest'

import { handleMatrixContactsRequest, type MatrixContactsIpcContext } from './main-contacts'

const CONTACT_ID = '0b6f5c9b-1c2d-4e5f-8a9b-0c1d2e3f4a5b'
const IDENTITY = { userId: '@alice:chat.example', deviceId: 'DEV_A' }
const UI_URL = 'https://app.test/'

function makeContext(overrides: Partial<MatrixContactsIpcContext> = {}): MatrixContactsIpcContext {
  const mainFrame = { url: UI_URL }
  const ui = { mainFrame }

  return {
    event: { sender: ui, senderFrame: mainFrame },
    ui,
    uiUrl: UI_URL,
    closing: false,
    available: () => true,
    currentIdentity: () => IDENTITY,
    request: vi.fn(async () => ({ outcome: 'ok' as const, bookRevision: 0, contacts: [] })),
    ...overrides
  }
}

describe('handleMatrixContactsRequest IPC boundary', () => {
  it('refuses untrusted callers before processing any payload', async () => {
    const context = makeContext({ uiUrl: 'https://other.test/' })

    await expect(handleMatrixContactsRequest({ kind: 'contacts', op: 'list' }, context)).rejects.toThrow(
      'matrix_ipc_denied'
    )
  })

  it('returns unavailable while closing and unauthenticated when signed out or identity mismatched', async () => {
    expect(
      await handleMatrixContactsRequest({ kind: 'contacts', op: 'list' }, makeContext({ closing: true }))
    ).toEqual({ outcome: 'unavailable' })

    expect(
      await handleMatrixContactsRequest({ kind: 'contacts', op: 'list' }, makeContext({ available: () => false }))
    ).toEqual({ outcome: 'unauthenticated' })

    expect(
      await handleMatrixContactsRequest(
        { kind: 'contacts', op: 'list', identity: { userId: '@bob:chat.example', deviceId: 'DEV_B' } },
        makeContext()
      )
    ).toEqual({ outcome: 'unauthenticated' })
  })

  it('rejects malformed envelopes, unknown keys, forbidden keys, and invalid UUIDs with invalid', async () => {
    const context = makeContext()

    expect(
      await handleMatrixContactsRequest({ kind: 'contacts', op: 'list', extra: 1 }, context)
    ).toEqual({ outcome: 'invalid' })

    expect(
      await handleMatrixContactsRequest({ kind: 'contacts', op: 'read', contactId: '../evil' }, context)
    ).toEqual({ outcome: 'invalid' })

    expect(
      await handleMatrixContactsRequest(
        {
          kind: 'contacts',
          op: 'save',
          input: {
            schemaVersion: 1,
            expectedBookRevision: 0,
            subject: { matrixUser: '@binh:chat.example' },
            requestId: 'forbidden'
          }
        },
        context
      )
    ).toEqual({ outcome: 'invalid' })

    expect(
      await handleMatrixContactsRequest(
        {
          kind: 'contacts',
          op: 'update',
          contactId: CONTACT_ID,
          input: { schemaVersion: 1, expectedRevision: 1 }
        },
        context
      )
    ).toEqual({ outcome: 'invalid' })

    expect(context.request).not.toHaveBeenCalled()
  })

  it('dispatches valid operations with verified identity and maps unexpected errors safely', async () => {
    const request = vi.fn(async () => ({ outcome: 'ok' as const, bookRevision: 2, contacts: [] }))
    const context = makeContext({ request })

    expect(
      await handleMatrixContactsRequest({ kind: 'contacts', op: 'list', identity: IDENTITY }, context)
    ).toEqual({ outcome: 'ok', bookRevision: 2, contacts: [] })
    expect(request).toHaveBeenCalledWith({ op: 'list' }, IDENTITY)

    const signedOutContext = makeContext({
      request: vi.fn(async () => {
        throw new Error('matrix_domain_signed_out')
      })
    })

    expect(await handleMatrixContactsRequest({ kind: 'contacts', op: 'list' }, signedOutContext)).toEqual({
      outcome: 'unauthenticated'
    })

    const crashContext = makeContext({
      request: vi.fn(async () => {
        throw new Error('boom')
      })
    })

    expect(await handleMatrixContactsRequest({ kind: 'contacts', op: 'list' }, crashContext)).toEqual({
      outcome: 'unavailable'
    })
  })
})

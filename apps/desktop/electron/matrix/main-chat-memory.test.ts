import { describe, expect, it, vi } from 'vitest'

import { handleMatrixChatMemoryRequest, type MatrixChatMemoryIpcContext } from './main-chat-memory'

const ROOM_ID = '!personal1:chat.example'
const REQUEST_ID = '11111111-1111-4111-8111-1111111111aa'
const IDENTITY = { userId: '@alice:chat.example', deviceId: 'DEV_A' }
const UI_URL = 'https://app.test/'

function makeContext(overrides: Partial<MatrixChatMemoryIpcContext> = {}): MatrixChatMemoryIpcContext {
  const mainFrame = { url: UI_URL }
  const ui = { mainFrame }

  return {
    event: { sender: ui, senderFrame: mainFrame },
    ui,
    uiUrl: UI_URL,
    closing: false,
    available: () => true,
    currentIdentity: () => IDENTITY,
    request: vi.fn(async () => ({ outcome: 'ok' as const, revision: 0, rooms: [] })),
    ...overrides
  }
}

describe('handleMatrixChatMemoryRequest IPC boundary', () => {
  it('refuses untrusted callers before processing any payload', async () => {
    const context = makeContext({ uiUrl: 'https://other.test/' })

    await expect(handleMatrixChatMemoryRequest({ kind: 'chat-memory', op: 'list' }, context)).rejects.toThrow(
      'matrix_ipc_denied'
    )
  })

  it('returns unknown/unavailable while closing and unauthorized when signed out or identity mismatched', async () => {
    expect(
      await handleMatrixChatMemoryRequest({ kind: 'chat-memory', op: 'list' }, makeContext({ closing: true }))
    ).toEqual({ outcome: 'unknown', reason: 'unavailable' })

    expect(
      await handleMatrixChatMemoryRequest({ kind: 'chat-memory', op: 'list' }, makeContext({ available: () => false }))
    ).toEqual({ outcome: 'unauthorized' })

    expect(
      await handleMatrixChatMemoryRequest(
        { kind: 'chat-memory', op: 'list', identity: { userId: '@bob:chat.example', deviceId: 'DEV_B' } },
        makeContext()
      )
    ).toEqual({ outcome: 'unauthorized' })
  })

  it('rejects malformed envelopes, unknown keys, owner field (T6.7), and room aliases with invalid', async () => {
    const context = makeContext()

    expect(await handleMatrixChatMemoryRequest({ kind: 'chat-memory', op: 'list', extra: 1 }, context)).toEqual({
      outcome: 'invalid'
    })

    expect(
      await handleMatrixChatMemoryRequest({ kind: 'chat-memory', op: 'readRoom', roomId: '#alias:chat.example' }, context)
    ).toEqual({ outcome: 'invalid' })

    expect(
      await handleMatrixChatMemoryRequest(
        {
          kind: 'chat-memory',
          op: 'set',
          input: {
            v: 1,
            roomId: ROOM_ID,
            excluded: true,
            expectedGeneration: 0,
            requestId: REQUEST_ID,
            owner: '00000000-0000-4000-8000-0000000000a1'
          }
        },
        context
      )
    ).toEqual({ outcome: 'invalid' })

    expect(context.request).not.toHaveBeenCalled()
  })

  it('dispatches valid list/readRoom/set with verified identity and maps unexpected errors safely', async () => {
    const request = vi.fn(async () => ({ outcome: 'ok' as const, revision: 3, rooms: [] }))
    const context = makeContext({ request })

    expect(
      await handleMatrixChatMemoryRequest({ kind: 'chat-memory', op: 'list', identity: IDENTITY }, context)
    ).toEqual({ outcome: 'ok', revision: 3, rooms: [] })
    expect(request).toHaveBeenCalledWith({ op: 'list' }, IDENTITY)

    const signedOutContext = makeContext({
      request: vi.fn(async () => {
        throw new Error('matrix_domain_signed_out')
      })
    })

    expect(await handleMatrixChatMemoryRequest({ kind: 'chat-memory', op: 'list' }, signedOutContext)).toEqual({
      outcome: 'unauthorized'
    })

    const crashContext = makeContext({
      request: vi.fn(async () => {
        throw new Error('boom')
      })
    })

    expect(await handleMatrixChatMemoryRequest({ kind: 'chat-memory', op: 'list' }, crashContext)).toEqual({
      outcome: 'unknown',
      reason: 'unavailable'
    })
  })
})

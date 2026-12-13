import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  type ChatMemoryPutRequest,
  type ChatMemoryRoom
} from '../../shared/matrix-chat-memory'

import {
  requestChatMemory,
  requestChatMemoryList,
  requestChatMemoryRoom,
  requestChatMemorySet
} from './chat-memory'

const RESOURCE = 'https://api.test/api/matrix/v1'
const GRANT = { accessToken: 'mas-human-bearer-token' }
const ROOM_ID = '!personal1:chat.example'
const REQUEST_ID = '11111111-1111-4111-8111-1111111111aa'

const SAMPLE_ROOM: ChatMemoryRoom = {
  roomId: ROOM_ID,
  eligible: true,
  capability: { enforced: true },
  state: 'excluded',
  generation: 1,
  enforcement: 'confirmed',
  knowledgeBase: 'purged'
}

const FORBIDDEN_HEADERS = [
  'cookie',
  'origin',
  'x-atum-principal',
  'x-atum-controller',
  'x-atum-runtime-credential',
  'x-atum-executor'
]

function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...extraHeaders }
  })
}

function assertCleanNativeRequest(init: RequestInit | undefined, expectedMethod: 'GET' | 'PUT'): void {
  expect(init?.method).toBe(expectedMethod)
  expect(init?.redirect).toBe('error')
  expect(init?.credentials).toBe('omit')
  expect(init?.cache).toBe('no-store')

  const headers = new Headers(init?.headers)

  expect(headers.get('authorization')).toBe(`Bearer ${GRANT.accessToken}`)
  expect(headers.get('accept')).toBe('application/json')

  if (expectedMethod === 'PUT') {
    expect(headers.get('content-type')).toBe('application/json')
  }

  for (const forbidden of FORBIDDEN_HEADERS) {
    expect(headers.has(forbidden), `must never send ${forbidden}`).toBe(false)
  }
}

describe('Electron per-chat memory HTTP client (atum.chat-memory/1)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('calls fixed URLs for list, single-room GET, and PUT with clean MAS bearer headers and no owner field (T6.7)', async () => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = []

    const responses = [
      jsonResponse({ v: 1, revision: 2, rooms: [SAMPLE_ROOM] }, 200),
      jsonResponse(SAMPLE_ROOM, 200),
      jsonResponse({ ...SAMPLE_ROOM, generation: 2, state: 'resuming' }, 200)
    ]

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init })

        return responses.shift()!
      })
    )

    const signal = AbortSignal.timeout(5_000)

    expect(await requestChatMemory(RESOURCE, GRANT, { op: 'list' }, signal)).toEqual({
      outcome: 'ok',
      revision: 2,
      rooms: [SAMPLE_ROOM]
    })

    expect(await requestChatMemory(RESOURCE, GRANT, { op: 'readRoom', roomId: ROOM_ID }, signal)).toEqual({
      outcome: 'ok',
      room: SAMPLE_ROOM
    })

    const putBody: ChatMemoryPutRequest = {
      v: 1,
      roomId: ROOM_ID,
      excluded: false,
      expectedGeneration: 1,
      requestId: REQUEST_ID
    }

    expect(await requestChatMemory(RESOURCE, GRANT, { op: 'set', input: putBody }, signal)).toEqual({
      outcome: 'ok',
      room: { ...SAMPLE_ROOM, generation: 2, state: 'resuming' }
    })

    expect(calls).toHaveLength(3)
    expect(calls[0]!.url).toBe('https://api.test/api/matrix/v1/chat-memory')
    assertCleanNativeRequest(calls[0]!.init, 'GET')

    expect(calls[1]!.url).toBe(`https://api.test/api/matrix/v1/chat-memory?roomId=${encodeURIComponent(ROOM_ID)}`)
    assertCleanNativeRequest(calls[1]!.init, 'GET')

    expect(calls[2]!.url).toBe('https://api.test/api/matrix/v1/chat-memory')
    assertCleanNativeRequest(calls[2]!.init, 'PUT')

    const serialized = JSON.parse(String(calls[2]!.init?.body)) as Record<string, unknown>

    expect(Object.keys(serialized).sort()).toEqual(['excluded', 'expectedGeneration', 'requestId', 'roomId', 'v'])
    expect(serialized).not.toHaveProperty('owner')
  })

  it('T6.7: rejects PUT payload containing owner or non-canonical roomId before touching network', async () => {
    const fetchSpy = vi.fn()

    vi.stubGlobal('fetch', fetchSpy)
    const signal = AbortSignal.timeout(5_000)

    const withOwner = {
      v: 1,
      roomId: ROOM_ID,
      excluded: true,
      expectedGeneration: 0,
      requestId: REQUEST_ID,
      owner: '00000000-0000-4000-8000-0000000000a1'
    } as unknown as ChatMemoryPutRequest

    expect(await requestChatMemorySet(RESOURCE, GRANT, withOwner, signal)).toEqual({ outcome: 'invalid' })
    expect(await requestChatMemoryRoom(RESOURCE, GRANT, '#alias:chat.example', signal)).toEqual({ outcome: 'invalid' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('maps 409 generation_conflict (with Room), 409 enforcement_unavailable, 422 ineligible, 403, 401, 400 cleanly', async () => {
    const putInput: ChatMemoryPutRequest = {
      v: 1,
      roomId: ROOM_ID,
      excluded: false,
      expectedGeneration: 0,
      requestId: REQUEST_ID
    }

    const signal = AbortSignal.timeout(5_000)

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ error: 'generation_conflict', room: SAMPLE_ROOM }, 409))
        .mockResolvedValueOnce(jsonResponse({ error: 'enforcement_unavailable', message: 'runtime not ready' }, 409))
        .mockResolvedValueOnce(jsonResponse({ error: 'ineligible', reason: 'company_cos_room' }, 422))
        .mockResolvedValueOnce(jsonResponse({ error: 'not_owner_room' }, 403))
        .mockResolvedValueOnce(jsonResponse({ error: 'unauthorized' }, 401))
        .mockResolvedValueOnce(jsonResponse({ error: 'invalid', message: 'bad field' }, 400))
    )

    expect(await requestChatMemorySet(RESOURCE, GRANT, putInput, signal)).toEqual({
      outcome: 'generation_conflict',
      room: SAMPLE_ROOM
    })
    expect(await requestChatMemorySet(RESOURCE, GRANT, putInput, signal)).toEqual({
      outcome: 'enforcement_unavailable',
      message: 'runtime not ready'
    })
    expect(await requestChatMemorySet(RESOURCE, GRANT, putInput, signal)).toEqual({
      outcome: 'ineligible',
      reason: 'company_cos_room'
    })
    expect(await requestChatMemorySet(RESOURCE, GRANT, putInput, signal)).toEqual({ outcome: 'not_owner_room' })
    expect(await requestChatMemorySet(RESOURCE, GRANT, putInput, signal)).toEqual({ outcome: 'unauthorized' })
    expect(await requestChatMemorySet(RESOURCE, GRANT, putInput, signal)).toEqual({
      outcome: 'invalid',
      message: 'bad field'
    })
  })

  it.each([400, 401, 403])('treats malformed or mismatched %i envelopes as unknown', async status => {
    const signal = AbortSignal.timeout(5_000)

    const input: ChatMemoryPutRequest = {
      v: 1, roomId: ROOM_ID, excluded: true, expectedGeneration: 0, requestId: REQUEST_ID
    }

    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response('{', { status, headers: { 'content-type': 'application/json' } }))
      .mockResolvedValueOnce(jsonResponse({ error: 'enforcement_unavailable' }, status)))
    expect(await requestChatMemorySet(RESOURCE, GRANT, input, signal)).toEqual({ outcome: 'unknown', reason: 'malformed' })
    expect(await requestChatMemoryRoom(RESOURCE, GRANT, ROOM_ID, signal)).toEqual({ outcome: 'unknown', reason: 'malformed' })
  })

  it.each([404, 501])('treats an older Shell status %i as an unknown room without logging or retrying', async status => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status }))
    vi.stubGlobal('fetch', fetch)
    const error = vi.spyOn(console, 'error')
    const warn = vi.spyOn(console, 'warn')

    try {
      expect(await requestChatMemoryRoom(RESOURCE, GRANT, ROOM_ID, AbortSignal.timeout(5_000))).toEqual({
        outcome: 'unknown', reason: 'server_error'
      })
      expect(fetch).toHaveBeenCalledOnce()
      expect(error).not.toHaveBeenCalled()
      expect(warn).not.toHaveBeenCalled()
    } finally {
      error.mockRestore()
      warn.mockRestore()
    }
  })

  it('classifies timeouts, network errors, 503/5xx, malformed JSON, and roomId mismatches as unknown (never "did not apply")', async () => {
    const signal = AbortSignal.timeout(5_000)

    // 503 unavailable
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse({ error: 'unavailable' }, 503)))
    expect(await requestChatMemoryList(RESOURCE, GRANT, signal)).toEqual({
      outcome: 'unknown',
      reason: 'unavailable'
    })

    // 502 server_error
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('bad gateway', { status: 502 })))
    expect(await requestChatMemoryRoom(RESOURCE, GRANT, ROOM_ID, signal)).toEqual({
      outcome: 'unknown',
      reason: 'server_error'
    })

    // Malformed JSON / wrong schema
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(jsonResponse({ ...SAMPLE_ROOM, resumeToken: 'leaked' }, 200))
    )
    expect(await requestChatMemoryRoom(RESOURCE, GRANT, ROOM_ID, signal)).toEqual({
      outcome: 'unknown',
      reason: 'malformed'
    })

    // Room ID mismatch on single-room GET
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(jsonResponse({ ...SAMPLE_ROOM, roomId: '!other:chat.example' }, 200))
    )
    expect(await requestChatMemoryRoom(RESOURCE, GRANT, ROOM_ID, signal)).toEqual({
      outcome: 'unknown',
      reason: 'malformed'
    })

    // Network rejection
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new TypeError('network down')))
    expect(await requestChatMemoryList(RESOURCE, GRANT, signal)).toEqual({
      outcome: 'unknown',
      reason: 'network'
    })

    // Aborted / timed-out signal
    const aborted = new AbortController()

    aborted.abort()
    expect(await requestChatMemoryRoom(RESOURCE, GRANT, ROOM_ID, aborted.signal)).toEqual({
      outcome: 'unknown',
      reason: 'timeout'
    })
  })
})

// @vitest-environment node
import { EventEmitter } from 'node:events'

import { ClientEvent, type MatrixClient } from 'matrix-js-sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createConversation } from '../conversations'

import { atumDevicePolicy } from './call-key-adapter'

import { matrixCallsFor, registerMatrixCalls } from '.'

const ME = '@me:atum.test'
const PEER = '@peer:atum.test'
const ON = { calls: { enabled: true, sfuOrigins: ['wss://sfu.atum.test'] } }

function fakeClient() {
  let n = 0

  return Object.assign(new EventEmitter(), {
    getUserId: () => ME,
    getSafeUserId: () => ME,
    getDeviceId: () => 'DEV',
    getHomeserverUrl: () => 'https://chat.atum.test',
    getAccessToken: () => 'tok',
    createRoom: vi.fn(async () => ({ room_id: `!created-${(n += 1)}:atum.test` }))
  }) as unknown as MatrixClient & EventEmitter & { createRoom: ReturnType<typeof vi.fn> }
}

const enableCalls = () => {
  const fetch = vi.fn(async () => new Response(JSON.stringify({ status: 'enabled' }), { status: 200 }))
  vi.stubGlobal('fetch', fetch)

  return fetch
}

const enabledRooms = (fetch: ReturnType<typeof enableCalls>) =>
  fetch.mock.calls.map(call => JSON.parse(String((call as unknown as [URL, RequestInit])[1].body)).room_id)

afterEach(() => vi.unstubAllGlobals())

describe('registerMatrixCalls (the sdk.ts hook)', () => {
  it('is off by default: no controller', () => {
    const client = fakeClient()
    expect(registerMatrixCalls(client, {})).toBeUndefined()
    expect(registerMatrixCalls(client, { calls: { enabled: false, sfuOrigins: [] } })).toBeUndefined()
    expect(matrixCallsFor(client)).toBeUndefined()
  })

  it('never enables calls from room discovery (initial sync, rooms created elsewhere)', async () => {
    const fetch = enableCalls()
    const client = fakeClient()
    registerMatrixCalls(client, ON)
    expect(client.listenerCount(ClientEvent.Room)).toBe(0)
    client.emit(ClientEvent.Room, { roomId: '!old:atum.test' })
    await new Promise(resolve => setTimeout(resolve, 5))
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('createConversation turns calls on for a locally created human room', () => {
  it('direct and group rooms call the enable resource once, with the created room', async () => {
    const fetch = enableCalls()
    const client = fakeClient()
    registerMatrixCalls(client, ON)
    const dm = await createConversation(client, { name: '', invite: [PEER], direct: true })
    const group = await createConversation(client, { name: 'Team', invite: [PEER, '@other:atum.test'] })
    expect(enabledRooms(fetch)).toEqual([dm.room_id, group.room_id])
    const [url, init] = fetch.mock.calls[0] as unknown as [URL, RequestInit]
    expect(String(url)).toBe('https://chat.atum.test/_synapse/client/atum/rtc/v1/enable')
    expect(init.headers).toMatchObject({ Authorization: 'Bearer tok' })
    // No power-level write or events override in the creation request.
    expect(JSON.stringify(client.createRoom.mock.calls)).not.toMatch(/power_level_content_override|call\.member/)
  })

  it('assistant, agent and app rooms never call it; calls off registers nothing', async () => {
    const fetch = enableCalls()
    const client = fakeClient()
    await createConversation(client, { name: '', invite: [PEER], direct: true })
    registerMatrixCalls(client, ON)
    await createConversation(client, { name: '', invite: ['@agent-x:atum.test'], direct: true }, true)
    await createConversation(client, { name: 'Team', invite: [PEER, '@agent-x:atum.test'] })
    await createConversation(client, { name: 'App', invite: ['@agent-app:atum.test'] }, false, '@agent-app:atum.test')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('a failed enable leaves calls off and never fails room creation', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"errcode":"M_FORBIDDEN","error":"mixed_room"}', { status: 403 }))
    )
    const client = fakeClient()
    registerMatrixCalls(client, ON)
    await expect(createConversation(client, { name: '', invite: [PEER], direct: true })).resolves.toMatchObject({
      room_id: expect.any(String)
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('offline')))
    )
    await expect(createConversation(client, { name: '', invite: [PEER], direct: true })).resolves.toBeDefined()
    await expect(matrixCallsFor(client)!.roomCreated('!x:atum.test', [PEER])).resolves.toBe('left_with_calls_off')
  })
})

describe('atumDevicePolicy (F-2) on the store’s view', () => {
  const crypto = (devices: Record<string, number>, status: { signedByOwner: boolean; verified: boolean }) => ({
    getCrypto: () => ({
      getUserDeviceInfo: async () =>
        new Map([[PEER, new Map(Object.entries(devices).map(([id, verified]) => [id, { verified }]))]]),
      getDeviceVerificationStatus: async () => ({
        signedByOwner: status.signedByOwner,
        isVerified: () => status.verified
      })
    })
  })

  it.each([
    ['signed', undefined, { signedByOwner: true, verified: false }, 'allowed'],
    ['signed', 'all', { signedByOwner: false, verified: true }, 'excluded'],
    ['all', undefined, { signedByOwner: true, verified: false }, 'excluded'],
    ['all', 'verified', { signedByOwner: false, verified: true }, 'allowed'],
    ['all', 'all', { signedByOwner: false, verified: false }, 'allowed']
  ] as const)('%s / keySharing %s / %o → %s', async (isolation, keySharing, status, verdict) => {
    const policy = atumDevicePolicy(crypto({ D: 0 }, status) as never, isolation, keySharing)
    await expect(policy(PEER, 'D')).resolves.toBe(verdict)
  })

  it('a blocked device is always excluded; a device missing from the store is unknown', async () => {
    const policy = atumDevicePolicy(crypto({ D: -1 }, { signedByOwner: true, verified: true }) as never, 'all', 'all')
    await expect(policy(PEER, 'D')).resolves.toBe('excluded')
    await expect(policy(PEER, 'LATE')).resolves.toBe('unknown')
  })
})

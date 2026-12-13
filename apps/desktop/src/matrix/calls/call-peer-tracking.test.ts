// @vitest-environment node
/**
 * Addendum §3.5 F11-1, F11-2, F11-3 on real Rust crypto (one `OlmMachine` per device, faked HTTP).
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

import { ClientEvent } from 'matrix-js-sdk'
import { CryptoEvent } from 'matrix-js-sdk/lib/crypto-api'
import { MatrixRTCSession } from 'matrix-js-sdk/lib/matrixrtc'
import type { ReceivedToDeviceMessage } from 'matrix-js-sdk/lib/sync-accumulator'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createCallKeyAdapter } from './call-key-adapter'
import { assertCallPeerTrackingContract, CallRefusedError, ensureCallPeersReady } from './call-peer-tracking'
import { startCallSession } from './call-session'
import {
  allowAll,
  callDevice,
  CallTestServer,
  CallWorld,
  KEY_TYPE,
  keyContent,
  muteSdkLogs
} from './calls.test-support'

const ALICE = '@alice:calls.test'
const BOB = '@bob:calls.test'
const repo = join(__dirname, '../../../../..')

beforeEach(muteSdkLogs)
afterEach(() => vi.restoreAllMocks())

async function setup() {
  const server = new CallTestServer()
  const world = new CallWorld()
  world.joined.add(ALICE).add(BOB)
  const alice = await callDevice(server, world, ALICE, 'A1')
  const bob = await callDevice(server, world, BOB, 'B1')

  return { server, world, alice, bob }
}

const sessionOptions = (keys: unknown[] = []) => ({
  intent: 'audio' as const,
  notification: 'ring' as const,
  transports: [{ type: 'livekit', livekit_service_url: 'https://calls.test/livekit' }],
  devicePolicy: allowAll,
  keyChannel: (message: unknown) => void keys.push(message),
  joinConfig: { useKeyDelay: 5 }
})

describe('F11-1 pinned SDK and contract shape', () => {
  it('pins matrix-js-sdk 42.4.0 with exactly one matrix-sdk-crypto-wasm, and RustCrypto exposes the contract', async () => {
    const require = createRequire(import.meta.url)
    expect(require('matrix-js-sdk/package.json').version).toBe('42.4.0')

    const lock = JSON.parse(readFileSync(join(repo, 'package-lock.json'), 'utf8')) as {
      packages: Record<string, unknown>
    }

    expect(
      Object.keys(lock.packages).filter(path => path.endsWith('node_modules/@matrix-org/matrix-sdk-crypto-wasm'))
    ).toHaveLength(1)

    const { alice, world } = await setup()
    const crypto = alice.client.getCrypto() as unknown as Record<string, Record<string, unknown>>
    expect(typeof crypto.olmMachine!.updateTrackedUsers).toBe('function')
    expect(typeof crypto.outgoingRequestsManager!.doProcessOutgoingRequests).toBe('function')
    const session = new MatrixRTCSession(alice.client, world.view(alice.client), { application: 'm.call', id: 'ROOM' })
    expect(typeof session._onRTCSessionMemberUpdate).toBe('function')
    expect(() => assertCallPeerTrackingContract(alice.client, session)).not.toThrow()
    await session.stop()
  })

  it.each([
    ['olmMachine.updateTrackedUsers', (c: any) => (c.olmMachine = { ...c.olmMachine, updateTrackedUsers: undefined })],
    ['outgoingRequestsManager.doProcessOutgoingRequests', (c: any) => (c.outgoingRequestsManager = {})],
    ['session._onRTCSessionMemberUpdate', undefined]
  ])('without %s, startCallSession throws contract_broken and writes no state', async (_name, remove) => {
    const { alice, world } = await setup()
    const sendStateEvent = vi.spyOn(alice.client, 'sendStateEvent')
    const delayed = vi.spyOn(alice.client, '_unstable_sendDelayedStateEvent')

    if (remove) {
      remove(alice.client.getCrypto())
    } else {
      // The SDK defines this member per instance (babel `_defineProperty`): with an accessor on the
      // prototype it takes the `Object.defineProperty` path, which is skipped for this one key.
      const define = Object.defineProperty
      define(MatrixRTCSession.prototype, '_onRTCSessionMemberUpdate', { configurable: true, get: () => undefined })
      vi.spyOn(Object, 'defineProperty').mockImplementation((target, key, descriptor) =>
        key === '_onRTCSessionMemberUpdate' ? target : define(target, key, descriptor)
      )
    }

    try {
      await expect(startCallSession(alice.client, world.view(alice.client), sessionOptions())).rejects.toMatchObject({
        code: 'contract_broken'
      })
    } finally {
      delete (MatrixRTCSession.prototype as { _onRTCSessionMemberUpdate?: unknown })._onRTCSessionMemberUpdate
    }

    expect(sendStateEvent).not.toHaveBeenCalled()
    expect(delayed).not.toHaveBeenCalled()
  })
})

describe('F11-2 tracking seam, plain room', () => {
  it('control: an untracked Bob gets an empty batch without the seam', async () => {
    const { alice } = await setup()

    const batch = await alice.client
      .getCrypto()!
      .encryptToDeviceMessages(KEY_TYPE, [{ userId: BOB, deviceId: 'B1' }], {})

    expect(batch.batch).toHaveLength(0)
  })

  it('seam: one /keys/query then one Olm message; a second send queries nothing and reads no private member', async () => {
    const { server, world, alice, bob } = await setup()
    const membership = world.member(BOB, 'B1')
    const member = { sender: BOB, deviceId: 'B1', createdTs: () => membership.getTs() }

    const adapter = createCallKeyAdapter(alice.client, {
      roomId: world.roomId,
      liveMembers: () => [member],
      devicePolicy: allowAll
    })

    const queriesBefore = server.count('/keys/query', `${ALICE}|A1`)
    await adapter.client.encryptAndSendToDevice(
      KEY_TYPE,
      [{ userId: BOB, deviceId: 'B1' }],
      keyContent(world.roomId, ALICE, 'A1')
    )
    await server.settle()
    expect(server.count('/keys/query', `${ALICE}|A1`) - queriesBefore).toBe(1)
    expect(server.sent.filter(m => m.recipient === BOB && m.type === 'm.room.encrypted')).toHaveLength(1)

    const received: ReceivedToDeviceMessage[] = []
    bob.client.on(ClientEvent.ReceivedToDeviceMessage, message => void received.push(message))
    await bob.sync()
    expect(received).toHaveLength(1)
    expect(received[0]!.message.type).toBe(KEY_TYPE)
    expect(received[0]!.encryptionInfo).toMatchObject({ sender: ALICE, senderDevice: 'A1' })

    const crypto = alice.client.getCrypto() as unknown as Record<string, unknown>
    let privateReads = 0

    for (const name of ['olmMachine', 'outgoingRequestsManager']) {
      const value = crypto[name]
      Object.defineProperty(crypto, name, {
        configurable: true,
        // Only reads made from Atum's seam count; the SDK reads its own members everywhere.
        get: () => (
          (new Error().stack ?? '').split('\n')[2]?.includes('call-peer-tracking.ts') && (privateReads += 1),
          value
        )
      })
    }

    const queries = server.count('/keys/query')
    await adapter.client.encryptAndSendToDevice(
      KEY_TYPE,
      [{ userId: BOB, deviceId: 'B1' }],
      keyContent(world.roomId, ALICE, 'A1', 1)
    )
    await server.settle()
    expect(server.count('/keys/query') - queries).toBe(0)
    expect(server.sent.filter(m => m.recipient === BOB && m.type === 'm.room.encrypted')).toHaveLength(2)
    expect(privateReads).toBe(0)
  })
})

describe('F11-3 a rejected /keys/query for a really tracked user', () => {
  it('asserts the trap, refuses keys and the sole-peer call, then heals once on DevicesUpdated', async () => {
    const { server, world, alice, bob } = await setup()
    server.keysQuery = requester => (requester.userId === ALICE ? 'reject' : undefined)

    const crypto = alice.client.getCrypto() as unknown as {
      olmMachine: { updateTrackedUsers(users: unknown[]): Promise<void> }
      outgoingRequestsManager: { doProcessOutgoingRequests(): Promise<void> }
    }

    const { UserId } = await import('@matrix-org/matrix-sdk-crypto-wasm')

    // The trap: the private sequence "succeeds" and the store has an EMPTY entry for Bob.
    await crypto.olmMachine.updateTrackedUsers([new UserId(BOB)])
    await expect(crypto.outgoingRequestsManager.doProcessOutgoingRequests()).resolves.toBeUndefined()
    const trapped = await alice.client.getCrypto()!.getUserDeviceInfo([BOB], false)
    expect(trapped.get(BOB)?.size).toBe(0)

    expect(await ensureCallPeersReady(alice.client, [{ userId: BOB, deviceId: 'B1' }])).toEqual([
      { userId: BOB, deviceId: 'B1', verdict: 'keys_unavailable' }
    ])

    // The adapter sends nothing and keeps Bob's device in its ledger.
    const membership = world.member(BOB, 'B1')
    const member = { sender: BOB, deviceId: 'B1', createdTs: () => membership.getTs() }

    const adapter = createCallKeyAdapter(alice.client, {
      roomId: world.roomId,
      liveMembers: () => [member],
      devicePolicy: allowAll
    })

    const sendsBefore = server.count('/sendToDevice')
    await adapter.client.encryptAndSendToDevice(
      KEY_TYPE,
      [{ userId: BOB, deviceId: 'B1' }],
      keyContent(world.roomId, ALICE, 'A1')
    )
    expect(server.count('/sendToDevice') - sendsBefore).toBe(0)
    expect(adapter.stats().ledger).toBe(1)
    expect(adapter.status(BOB, 'B1').sent).toBe(false)

    // With Bob the only other member, the call is refused before any membership is written.
    world.state.clear()
    const sendStateEvent = vi.spyOn(alice.client, 'sendStateEvent')
    await expect(startCallSession(alice.client, world.view(alice.client), sessionOptions())).rejects.toEqual(
      new CallRefusedError('keys_unavailable')
    )
    expect(sendStateEvent).not.toHaveBeenCalled()
    expect(world.state.size).toBe(0)

    // The next sync's query succeeds, DevicesUpdated fires, and the key is delivered once.
    world.member(BOB, 'B1')
    server.keysQuery = undefined
    const updated = vi.fn()
    alice.client.on(CryptoEvent.DevicesUpdated, users => {
      updated(users)

      if (adapter.concerns(users)) {
        void adapter.flush()
      }
    })
    await alice.sync([BOB])
    await adapter.idle()
    await server.settle()
    expect(updated).toHaveBeenCalledWith(expect.arrayContaining([BOB]))
    expect(server.sent.filter(m => m.recipient === BOB && m.type === 'm.room.encrypted')).toHaveLength(1)
    expect(adapter.status(BOB, 'B1').sent).toBe(true)
    await alice.sync([BOB])
    await adapter.idle()
    expect(server.sent.filter(m => m.recipient === BOB && m.type === 'm.room.encrypted')).toHaveLength(1)

    const received: ReceivedToDeviceMessage[] = []
    bob.client.on(ClientEvent.ReceivedToDeviceMessage, message => void received.push(message))
    await bob.sync()
    expect(received.map(m => m.message.type)).toEqual([KEY_TYPE])
  })
})

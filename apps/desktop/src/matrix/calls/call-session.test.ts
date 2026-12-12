// @vitest-environment node
/**
 * Two or more real `MatrixRTCSession`s (matrix-js-sdk 42.4.0), each on `startCallSession` and its
 * authenticated adapter, each device with its own real `OlmMachine`. Every to-device message is
 * delivered through `processSyncChanges` → `receiveSyncChanges`; nothing synthetic is decrypted.
 */
import { ClientEvent, EventType, MatrixError, RoomStateEvent } from 'matrix-js-sdk'
import { CryptoEvent } from 'matrix-js-sdk/lib/crypto-api'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CallKeyChannelMessage } from '../../../shared/matrix-call'

import { atumDevicePolicy } from './call-key-adapter'
import { type CallSession, type CallSessionOptions, startCallSession } from './call-session'
import {
  allowAll,
  callDevice,
  type CallTestDevice,
  CallTestServer,
  CallWorld,
  excluding,
  KEY_TYPE,
  keyContent,
  listenerCount,
  membershipContent,
  muteSdkLogs
} from './calls.test-support'

const ALICE = '@alice:calls.test'
const BOB = '@bob:calls.test'
const CAROL = '@carol:calls.test'
const open: CallSession[] = []
const WATCHED = [RoomStateEvent.Events, CryptoEvent.DevicesUpdated, ClientEvent.ReceivedToDeviceMessage] as string[]

beforeEach(muteSdkLogs)
afterEach(async () => {
  await Promise.all(open.splice(0).map(call => call.teardown()))
  vi.restoreAllMocks()
})

interface Party {
  device: CallTestDevice
  call: CallSession
  channel: CallKeyChannelMessage[]
  ended: string[]
  /** The SDK's own count of keys its handler accepted. */
  received: () => number
  keysFor: (identity: string) => Uint8Array[]
}

async function party(
  device: CallTestDevice,
  world: CallWorld,
  options: Partial<CallSessionOptions> = {}
): Promise<Party> {
  const channel: CallKeyChannelMessage[] = []
  const ended: string[] = []

  const call = await startCallSession(device.client, world.view(device.client), {
    intent: 'video',
    notification: 'ring',
    transports: [{ type: 'livekit', livekit_service_url: 'https://calls.test/livekit' }],
    devicePolicy: allowAll,
    keyChannel: message => void channel.push(message),
    onEnded: reason => void ended.push(reason),
    joinConfig: { useKeyDelay: 5 },
    ...options
  })

  open.push(call)

  return {
    device,
    call,
    channel,
    ended,
    received: () => call.session.statistics.counters.roomEventEncryptionKeysReceived,
    keysFor: identity => channel.flatMap(m => (m.type === 'key' && m.rtcBackendIdentity === identity ? [m.key] : []))
  }
}

const own = (p: Party) => p.keysFor(`${p.device.userId}:${p.device.deviceId}`).at(-1)
const remote = (p: Party, q: Party) => p.keysFor(`${q.device.userId}:${q.device.deviceId}`).at(-1)

/** Lets the SDK's timers and the adapters' queues run, then syncs each device once. */
async function round(server: CallTestServer, parties: Party[], changed: Record<string, string[]> = {}) {
  await new Promise(resolve => setTimeout(resolve, 30))
  await Promise.all(parties.map(p => p.call.adapter.idle()))
  await server.settle()

  for (const p of parties) {
    await p.device.sync(changed[p.device.deviceId] ?? [])
    await p.call.adapter.idle()
  }

  await server.settle()
}

async function room(...users: string[]) {
  const server = new CallTestServer()
  const world = new CallWorld()
  users.forEach(user => world.joined.add(user))

  return { server, world }
}

describe('a call between two people in a plain room', () => {
  it('starts, rings once with lifetime 30000 (F-7), exchanges keys both ways and leaves cleanly', async () => {
    const { server, world } = await room(ALICE, BOB)
    const bobDevice = await callDevice(server, world, BOB, 'B1')
    const alice = await party(await callDevice(server, world, ALICE, 'A1'), world)
    await round(server, [alice])

    const rings = world.timeline.filter(e => e.getType() === EventType.RTCNotification)
    expect(rings).toHaveLength(1)
    expect(rings[0]!.getContent()).toMatchObject({
      notification_type: 'ring',
      lifetime: 30_000,
      'm.call.intent': 'video'
    })

    const bob = await party(bobDevice, world)

    for (let i = 0; i < 3; i += 1) {
      await round(server, [alice, bob])
    }

    expect(remote(alice, bob)).toEqual(own(bob))
    expect(remote(bob, alice)).toEqual(own(alice))
    expect(world.timeline.filter(e => e.getType() === EventType.RTCNotification)).toHaveLength(1)
    expect(alice.call.peers()).toEqual([{ userId: BOB, deviceId: 'B1', sent: true, received: true, failed: false }])

    await expect(bob.call.teardown()).resolves.toBe(true)
    expect(world.state.get(`_${BOB}_B1_m.call`)?.getContent()).toEqual({})
    expect(bob.ended).toEqual(['hung_up'])
  })
})

describe('T2 refusals at the adapter (live call)', () => {
  it('refuses plaintext, a sibling claiming another device, a non-member, a wrong room and a store-key mismatch', async () => {
    const { server, world } = await room(ALICE, BOB)
    const bob = await callDevice(server, world, BOB, 'B1')
    const sibling = await callDevice(server, world, BOB, 'B2')
    const stranger = await callDevice(server, world, CAROL, 'C1')
    const alice = await party(await callDevice(server, world, ALICE, 'A1'), world)
    world.member(BOB, 'B1')
    await round(server, [alice])
    const before = alice.received()

    const olm = async (from: CallTestDevice, content: object) => {
      await from.client.getCrypto()!.getUserDeviceInfo([ALICE], true)
      const { ensureCallPeersReady } = await import('./call-peer-tracking')
      await ensureCallPeersReady(from.client, [{ userId: ALICE, deviceId: 'A1' }])

      const batch = await from.client
        .getCrypto()!
        .encryptToDeviceMessages(KEY_TYPE, [{ userId: ALICE, deviceId: 'A1' }], content as never)

      await from.client.queueToDevice(batch)
      await server.settle()
    }

    await bob.client.sendToDevice(KEY_TYPE, new Map([[ALICE, new Map([['A1', keyContent(world.roomId, BOB, 'B1')]])]]))
    await olm(sibling, keyContent(world.roomId, BOB, 'B1'))
    await olm(stranger, keyContent(world.roomId, CAROL, 'C1'))
    await olm(bob, keyContent('!other:calls.test', BOB, 'B1'))
    await round(server, [alice])

    expect(alice.received()).toBe(before)
    expect(alice.call.adapter.stats().refusals).toMatchObject({
      plaintext: 1,
      claimed_device_mismatch: 1,
      wrong_room: 1
    })
    // Carol is in no live membership: held (15 s), never installed.
    expect(alice.call.adapter.stats().held).toBe(1)
    expect(alice.keysFor(`${BOB}:B1`)).toHaveLength(0)

    // Identity mismatch: Bob's store key for B1 differs from the Olm sender key (Bob's B1 keys re-uploaded by an impostor).
    const real = server.of(BOB, 'B1').keys!
    const devices = await alice.device.client.getCrypto()!.getUserDeviceInfo([BOB], false)
    vi.spyOn(alice.device.client.getCrypto()!, 'getUserDeviceInfo').mockImplementation(async users => {
      const map = new Map(devices)
      const b1 = devices.get(BOB)!.get('B1')!
      map.set(
        BOB,
        new Map([
          [
            'B1',
            Object.assign(Object.create(Object.getPrototypeOf(b1)), b1, {
              getIdentityKey: () => 'not-the-olm-sender-key'
            })
          ]
        ])
      )

      return users.includes(BOB) ? map : devices
    })
    expect(real).toBeDefined()
    await olm(bob, keyContent(world.roomId, BOB, 'B1'))
    await round(server, [alice])
    expect(alice.call.adapter.stats().refusals.identity_key_mismatch).toBe(1)
    expect(alice.received()).toBe(before)
  })
})

describe('F11-4 sender device not yet in the store', () => {
  it('holds a valid key from an unknown device, installs it after tracking, and never asks with downloadUncached', async () => {
    const { server, world } = await room(ALICE, BOB)
    const aliceDevice = await callDevice(server, world, ALICE, 'A1')
    const lookups = vi.spyOn(aliceDevice.client.getCrypto()!, 'getUserDeviceInfo')
    const bob = await callDevice(server, world, BOB, 'B1')
    const alice = await party(aliceDevice, world)
    await round(server, [alice])
    // Alice tracks Bob (pre-join gate) but B2 logs in afterwards, with no device-list sync on Alice yet.
    const b2 = await callDevice(server, world, BOB, 'B2')
    world.member(BOB, 'B2')
    await round(server, [alice])
    const { ensureCallPeersReady } = await import('./call-peer-tracking')
    await ensureCallPeersReady(b2.client, [{ userId: ALICE, deviceId: 'A1' }])

    const batch = await b2.client
      .getCrypto()!
      .encryptToDeviceMessages(
        KEY_TYPE,
        [{ userId: ALICE, deviceId: 'A1' }],
        keyContent(world.roomId, BOB, 'B2') as never
      )

    await b2.client.queueToDevice(batch)
    await round(server, [alice])
    // Recorded on the pinned crypto-wasm 18.9.2 (addendum §8): the OlmMachine decrypts a pre-key
    // message from a device missing from its store, so the adapter holds it as sender_device_unknown.
    expect(alice.call.adapter.stats()).toMatchObject({ held: 1 })
    expect(alice.keysFor(`${BOB}:B2`)).toHaveLength(0)
    await round(server, [alice], { A1: [BOB] })
    expect(alice.keysFor(`${BOB}:B2`)).toHaveLength(1)
    expect(alice.call.adapter.stats().held).toBe(0)

    expect(lookups.mock.calls.every(([, downloadUncached]) => downloadUncached !== true)).toBe(true)
    expect(bob).toBeDefined()
  })
})

describe('F11-5u late device, two-way recovery (DevicesUpdated last, one MembershipsChanged only)', () => {
  async function lateDevice(variant: { lose?: boolean; exclude?: boolean; leave?: boolean } = {}) {
    const { server, world } = await room(ALICE, BOB)
    const aliceDevice = await callDevice(server, world, ALICE, 'A1')
    await callDevice(server, world, BOB, 'B1')
    const alice = await party(aliceDevice, world, variant.exclude ? { devicePolicy: excluding('B2') } : {})
    await round(server, [alice])
    const b2Device = await callDevice(server, world, BOB, 'B2')
    let dropped = 0
    server.toDevice = m => (variant.lose && m.senderDevice === 'B2' && dropped++ === 0 ? 'drop' : 'deliver')
    const memberships = vi.fn()
    alice.call.session.on('memberships_changed' as never, memberships as never)
    const b2 = await party(b2Device, world)
    // B2's first key reaches Alice in a sync with no device_lists.changed: B2 is not in her store.
    await round(server, [b2])
    await round(server, [alice])

    const branch =
      alice.call.adapter.stats().held > 0
        ? 'decrypted_and_held'
        : variant.lose
          ? 'lost_by_server'
          : 'dropped_unable_to_decrypt'

    expect(alice.keysFor(`${BOB}:B2`)).toHaveLength(0)
    expect(alice.received()).toBe(0)

    return { server, world, alice, b2, memberships, branch }
  }

  it.each([{}, { lose: true }])('recovers both ways via the key echo %o', async variant => {
    const { server, world, alice, b2, memberships, branch } = await lateDevice(variant)
    const sendsToB2 = () => server.sent.filter(m => m.recipientDevice === 'B2' && m.senderDevice === 'A1').length
    expect(sendsToB2()).toBe(0)
    expect(alice.call.peers().find(p => p.deviceId === 'B2')).toMatchObject({ sent: false, received: false })

    // Recorded branch (crypto-wasm 18.9.2): decrypted and held as sender_device_unknown; the forced-loss
    // variant has nothing to hold and depends on B2's echo.
    expect(branch).toBe(variant.lose ? 'lost_by_server' : 'decrypted_and_held')
    const { ensureCallPeersReady } = await import('./call-peer-tracking')
    expect((await ensureCallPeersReady(alice.device.client, [{ userId: BOB, deviceId: 'B2' }]))[0]!.verdict).toBe(
      'key_target_unknown'
    )

    // One sync carries device_lists.changed: [bob] → DevicesUpdated → redelivery.
    await round(server, [alice], { A1: [BOB] })
    // Redelivery sends once; a key that was decrypted and held is installed by the same flush,
    // and that first install is echoed once.
    expect(sendsToB2()).toBe(branch === 'decrypted_and_held' ? 2 : 1)

    for (let i = 0; i < 3; i += 1) {
      await round(server, [b2, alice])
    }

    expect(remote(alice, b2)).toEqual(own(b2))
    expect(remote(b2, alice)).toEqual(own(alice))
    expect(memberships).toHaveBeenCalledTimes(1)
    expect(alice.call.adapter.stats().echoMarks).toBeLessThanOrEqual(1)
    expect(b2.call.adapter.stats().echoMarks).toBeLessThanOrEqual(1)
    const settled = server.sent.length
    await round(server, [b2, alice])
    await round(server, [b2, alice])
    expect(server.sent.length).toBe(settled)
    expect(world.state.size).toBe(2)
  })

  it('an excluded B2 gets no key and no echo (F-2)', async () => {
    const { server, alice, b2 } = await lateDevice({ exclude: true })
    await round(server, [alice], { A1: [BOB] })

    for (let i = 0; i < 2; i += 1) {
      await round(server, [b2, alice])
    }

    expect(server.sent.filter(m => m.recipientDevice === 'B2' && m.senderDevice === 'A1')).toHaveLength(0)
    expect(alice.call.adapter.stats().ledger).toBe(0)
    expect(remote(b2, alice)).toBeUndefined()
  })

  it('a B2 that left before the update gets no key, installs nothing and triggers no echo', async () => {
    const { server, world, alice, b2 } = await lateDevice()
    await b2.call.teardown()
    expect(world.state.get(`_${BOB}_B2_m.call`)?.getContent()).toEqual({})
    await round(server, [alice], { A1: [BOB] })
    await round(server, [alice])
    expect(server.sent.filter(m => m.recipientDevice === 'B2' && m.senderDevice === 'A1')).toHaveLength(0)
    expect(alice.keysFor(`${BOB}:B2`)).toHaveLength(0)
    expect(alice.call.adapter.stats()).toMatchObject({ ledger: 0, echoMarks: 0 })
  })

  it('a plaintext or wrong-device key triggers no echo', async () => {
    const { server, world } = await room(ALICE, BOB)
    const bob = await callDevice(server, world, BOB, 'B1')
    const sibling = await callDevice(server, world, BOB, 'B2')
    const alice = await party(await callDevice(server, world, ALICE, 'A1'), world)
    world.member(BOB, 'B1')
    await round(server, [alice], { A1: [BOB] })
    const sentBefore = server.sent.filter(m => m.senderDevice === 'A1').length
    await bob.client.sendToDevice(KEY_TYPE, new Map([[ALICE, new Map([['A1', keyContent(world.roomId, BOB, 'B1')]])]]))
    const { ensureCallPeersReady } = await import('./call-peer-tracking')
    await ensureCallPeersReady(sibling.client, [{ userId: ALICE, deviceId: 'A1' }])

    const batch = await sibling.client
      .getCrypto()!
      .encryptToDeviceMessages(
        KEY_TYPE,
        [{ userId: ALICE, deviceId: 'A1' }],
        keyContent(world.roomId, BOB, 'B1') as never
      )

    await sibling.client.queueToDevice(batch)
    await server.settle()
    await round(server, [alice])
    await round(server, [alice])
    expect(alice.call.adapter.stats()).toMatchObject({ echoMarks: 0 })
    expect(server.sent.filter(m => m.senderDevice === 'A1').length).toBe(sentBefore)
  })
})

describe('F-2 device exclusion', () => {
  it('an excluded member gets no key on first send nor on redelivery; the raw SDK control does send to it', async () => {
    const { server, world } = await room(ALICE, BOB)
    await callDevice(server, world, BOB, 'B1')
    await callDevice(server, world, BOB, 'B2')
    const aliceDevice = await callDevice(server, world, ALICE, 'A1')
    world.member(BOB, 'B1')
    world.member(BOB, 'B2')
    const alice = await party(aliceDevice, world, { devicePolicy: excluding('B2') })
    await round(server, [alice], { A1: [BOB] })
    await alice.call.adapter.flush()
    await round(server, [alice], { A1: [BOB] })
    const toB2 = () => server.sent.filter(m => m.recipientDevice === 'B2' && m.senderDevice === 'A1').length
    expect(server.sent.filter(m => m.recipientDevice === 'B1' && m.senderDevice === 'A1').length).toBeGreaterThan(0)
    expect(toB2()).toBe(0)

    // Control: the client's own method sends to the excluded device.
    await aliceDevice.client.encryptAndSendToDevice(
      KEY_TYPE,
      [{ userId: BOB, deviceId: 'B2' }],
      keyContent(world.roomId, ALICE, 'A1') as never
    )
    await server.settle()
    expect(toB2()).toBe(1)
  })
})

describe('F11-7 tracking a call peer raises no verification prompt', () => {
  it('emits no verification request, identity change or trust change on the client', async () => {
    const { server, world } = await room(ALICE, BOB)
    const aliceDevice = await callDevice(server, world, ALICE, 'A1')
    const prompts = vi.fn()

    for (const event of [
      CryptoEvent.VerificationRequestReceived,
      CryptoEvent.UserTrustStatusChanged,
      CryptoEvent.KeysChanged
    ]) {
      aliceDevice.client.on(event as never, prompts as never)
    }

    await callDevice(server, world, BOB, 'B1')
    world.member(BOB, 'B1')
    const alice = await party(aliceDevice, world)
    await round(server, [alice], { A1: [BOB] })
    expect(alice.call.peers()[0]).toMatchObject({ sent: true })
    expect(prompts).not.toHaveBeenCalled()
  })
})

describe('F10-e exits under load', () => {
  async function loaded() {
    const { server, world } = await room(ALICE, BOB)
    const aliceDevice = await callDevice(server, world, ALICE, 'A1')
    const bob = await callDevice(server, world, BOB, 'B1')
    const baseline = Object.fromEntries(WATCHED.map(event => [event, listenerCount(aliceDevice.client, event)]))
    const queued = vi.spyOn(aliceDevice.client, 'queueToDevice')
    const alice = await party(aliceDevice, world, { joinConfig: { useKeyDelay: 5, delayedLeaveEventRestartMs: 100 } })
    // One held inbound key: Carol's device is unknown and not a member.
    const carol = await callDevice(server, world, CAROL, 'C1')
    const { ensureCallPeersReady } = await import('./call-peer-tracking')
    await ensureCallPeersReady(carol.client, [{ userId: ALICE, deviceId: 'A1' }])
    await carol.client.queueToDevice(
      await carol.client
        .getCrypto()!
        .encryptToDeviceMessages(
          KEY_TYPE,
          [{ userId: ALICE, deviceId: 'A1' }],
          keyContent(world.roomId, CAROL, 'C1') as never
        )
    )
    await server.settle()
    // One undelivered ledger entry: Bob's B2 is a member Alice's store does not know yet.
    await callDevice(server, world, BOB, 'B2')
    world.member(BOB, 'B2')
    await round(server, [alice])
    expect(alice.call.adapter.stats()).toMatchObject({ held: 1, ledger: 1 })
    expect(alice.call.adapter.status(BOB, 'B2').sent).toBe(false)

    return { server, world, alice, bob, baseline, queued }
  }

  async function common(ctx: Awaited<ReturnType<typeof loaded>>, queuedBefore: number) {
    const { server, world, alice, bob, baseline, queued } = ctx
    const received = alice.received()
    const keys = alice.channel.filter(m => m.type === 'key').length
    expect(queued.mock.calls.length).toBe(queuedBefore)
    expect(alice.call.adapter.stats()).toMatchObject({ ledger: 0, held: 0, echoMarks: 0 })

    expect(Object.fromEntries(WATCHED.map(event => [event, listenerCount(alice.device.client, event)]))).toEqual(
      baseline
    )

    // Release everything: DevicesUpdated, and one more valid key from a live member.
    world.member(BOB, 'B1')
    alice.device.client.emit(CryptoEvent.DevicesUpdated, [BOB], false)
    const { ensureCallPeersReady } = await import('./call-peer-tracking')
    await ensureCallPeersReady(bob.client, [{ userId: ALICE, deviceId: 'A1' }])
    await bob.client.queueToDevice(
      await bob.client
        .getCrypto()!
        .encryptToDeviceMessages(
          KEY_TYPE,
          [{ userId: ALICE, deviceId: 'A1' }],
          keyContent(world.roomId, BOB, 'B1') as never
        )
    )
    await server.settle()
    await alice.device.sync([BOB])
    await alice.call.adapter.idle()
    expect(queued.mock.calls.length).toBe(queuedBefore)
    expect(alice.received()).toBe(received)
    expect(alice.channel.filter(m => m.type === 'key').length).toBe(keys)
    expect(alice.channel.at(-1)).toEqual({ type: 'closed' })
    const first = alice.call.teardown()
    expect(alice.call.teardown()).toBe(first)
  }

  /** The membership manager's own fatal path: a delayed-leave restart it cannot handle (403). */
  function failMembership(ctx: Awaited<ReturnType<typeof loaded>>) {
    ctx.alice.device.client._unstable_restartScheduledDelayedEvent = (async () => {
      throw new MatrixError({ errcode: 'M_FORBIDDEN', error: 'calls_off' }, 403)
    }) as never
  }

  it('(1) a fatal MembershipManagerError tears down from the synchronous listener', async () => {
    const ctx = await loaded()
    const leave = vi.spyOn(ctx.alice.call.session, 'leaveRoomSession')
    const before = ctx.queued.mock.calls.length
    failMembership(ctx)
    await vi.waitFor(() => expect(ctx.alice.ended).toEqual(['connection_lost']), { timeout: 5000 })
    expect(leave).toHaveBeenCalledTimes(1)
    await common(ctx, before)
  })

  it('(1b) the same with teardown one tick late, after `activated` was cleared: leaveRoomSession returns false', async () => {
    const ctx = await loaded()
    const session = ctx.alice.call.session
    const emit = session.emit.bind(session) as (event: string, ...args: unknown[]) => boolean
    // Deliver the two exit signals to the wrapper's listeners one macrotask late.
    vi.spyOn(session, 'emit').mockImplementation(((event: string, ...args: unknown[]) =>
      event === 'membership_manager_error' || event === 'join_state_changed'
        ? (setTimeout(() => emit(event, ...args), 0), true)
        : emit(event, ...args)) as never)
    const leave = vi.spyOn(session, 'leaveRoomSession')
    const before = ctx.queued.mock.calls.length
    failMembership(ctx)
    await vi.waitFor(() => expect(ctx.alice.ended).toEqual(['connection_lost']), { timeout: 5000 })
    expect(leave).toHaveBeenCalledTimes(1)
    await expect(leave.mock.results[0]!.value).resolves.toBe(false)
    await common(ctx, before)
  })

  it('(2) hang-up while encryptToDeviceMessages is in flight discards the batch; the raw client control enqueues it', async () => {
    const ctx = await loaded()
    const { server, world, alice } = ctx
    let release: (() => void) | undefined
    // Held `/keys/claim`: the SDK's encryption of Alice's key for B1 cannot finish yet.
    server.keysClaim = () => new Promise<void>(resolve => (release = resolve))
    const encrypt = vi.spyOn(alice.device.client.getCrypto()!, 'encryptToDeviceMessages')
    world.member(BOB, 'B1')
    await vi.waitFor(() => expect(release).toBeDefined(), { timeout: 5000 })
    const before = ctx.queued.mock.calls.length
    void alice.call.teardown()
    server.keysClaim = undefined
    release!()
    await server.settle()
    // The SDK resolved a non-empty batch after disposal, and it was discarded.
    await expect(encrypt.mock.results.at(-1)!.value).resolves.toMatchObject({
      batch: [expect.objectContaining({ deviceId: 'B1' })]
    })
    await common(ctx, before)

    // Control: the client's own method enqueues the batch it encrypted, whatever happened meanwhile.
    let releaseControl: (() => void) | undefined
    server.keysClaim = () => new Promise<void>(resolve => (releaseControl = resolve))
    await callDevice(server, world, BOB, 'B9')
    await alice.device.sync([BOB])

    const control = alice.device.client.encryptAndSendToDevice(
      KEY_TYPE,
      [{ userId: BOB, deviceId: 'B9' }],
      keyContent(world.roomId, ALICE, 'A1') as never
    )

    await vi.waitFor(() => expect(releaseControl).toBeDefined(), { timeout: 5000 })
    void alice.call.teardown()
    releaseControl!()
    await control
    expect(ctx.queued.mock.calls.length).toBe(before + 1)
    expect(ctx.queued.mock.calls.at(-1)![0].batch).toHaveLength(1)
  })

  it('(3) hang-up while /keys/query is in flight inside the readiness check', async () => {
    const ctx = await loaded()
    const { server, world, alice } = ctx
    let release!: () => void
    server.keysQuery = requester =>
      requester.userId === ALICE ? new Promise<void>(resolve => (release = resolve)) : undefined
    // Dave is untracked: Alice's next send must track him and query.
    const dave = await callDevice(server, world, '@dave:calls.test', 'D1')
    world.joined.add(dave.userId)
    world.member(dave.userId, 'D1')
    await vi.waitFor(() => expect(release).toBeDefined(), { timeout: 5000 })
    const before = ctx.queued.mock.calls.length
    void alice.call.teardown()
    server.keysQuery = undefined
    release()
    await server.settle()
    await common(ctx, before)
  })
})

describe('§3.1 deadline', () => {
  it('a device still without keys at 15 s is failed; with nobody healthy the call ends as secure_call_failed', async () => {
    const { server, world } = await room(ALICE, BOB)
    await callDevice(server, world, BOB, 'B1')
    let skew = 0
    const alice = await party(await callDevice(server, world, ALICE, 'A1'), world, { now: () => Date.now() + skew })
    // B1 is a member that never sends a key back: Alice's key reaches it, nothing comes back.
    world.member(BOB, 'B1')
    await round(server, [alice])
    expect(alice.call.peers()).toEqual([{ userId: BOB, deviceId: 'B1', sent: true, received: false, failed: false }])
    skew = 16_000
    // Any membership change re-runs the deadline check (the timer would at 15 s).
    world.joined.add(CAROL)
    await callDevice(server, world, CAROL, 'C1')
    world.member(CAROL, 'C1')
    await vi.waitFor(() => expect(alice.ended).toEqual(['secure_call_failed']))
    expect(alice.channel.at(-1)).toEqual({ type: 'closed' })
  })

  it('one healthy device keeps the call; only the late one is shown as failed', async () => {
    const { server, world } = await room(ALICE, BOB)
    const bobDevice = await callDevice(server, world, BOB, 'B1')
    let skew = 0
    const alice = await party(await callDevice(server, world, ALICE, 'A1'), world, { now: () => Date.now() + skew })
    const bob = await party(bobDevice, world)

    for (let i = 0; i < 3; i += 1) {
      await round(server, [alice, bob])
    }

    await callDevice(server, world, BOB, 'B2')
    world.member(BOB, 'B2')
    await round(server, [alice])
    skew = 16_000
    // Any membership change re-runs the deadline check (the timer would at 15 s).
    world.joined.add(CAROL)
    world.member(CAROL, 'C1')
    await round(server, [alice, bob])
    expect(alice.ended).toEqual([])
    expect(alice.call.peers().find(p => p.deviceId === 'B2')).toMatchObject({ failed: true })
    expect(alice.channel.filter(m => m.type === 'peers').at(-1)).toMatchObject({
      peers: expect.arrayContaining([expect.objectContaining({ deviceId: 'B2', failed: true })])
    })
  })
})

describe('integration', () => {
  it('ghost cleanup: an expired membership is not a member and gets no key', async () => {
    const { server, world } = await room(ALICE, BOB)
    await callDevice(server, world, BOB, 'B1')
    const alice = await party(await callDevice(server, world, ALICE, 'A1'), world)
    world.member(BOB, 'B1', { ...membershipContent('B1'), created_ts: Date.now() - 600_000, expires: 1000 })
    await round(server, [alice], { A1: [BOB] })
    expect(alice.call.session.memberships.map(m => m.sender)).toEqual([ALICE])
    expect(server.sent.filter(m => m.recipient === BOB)).toHaveLength(0)
  })

  it('simultaneous start: both join the one session, and only the first member rings', async () => {
    const { server, world } = await room(ALICE, BOB)

    const [aliceDevice, bobDevice] = [
      await callDevice(server, world, ALICE, 'A1'),
      await callDevice(server, world, BOB, 'B1')
    ]

    const [alice, bob] = await Promise.all([party(aliceDevice, world), party(bobDevice, world)])

    for (let i = 0; i < 3; i += 1) {
      await round(server, [alice, bob])
    }

    expect(alice.call.session.memberships).toHaveLength(2)
    expect(world.timeline.filter(e => e.getType() === EventType.RTCNotification).length).toBeLessThanOrEqual(1)
    expect(remote(alice, bob)).toEqual(own(bob))
  })

  it('a group call notifies instead of ringing', async () => {
    const { server, world } = await room(ALICE, BOB, CAROL)
    await callDevice(server, world, BOB, 'B1')
    const alice = await party(await callDevice(server, world, ALICE, 'A1'), world, { notification: 'notification' })
    await round(server, [alice])
    expect(world.timeline.find(e => e.getType() === EventType.RTCNotification)?.getContent()).toMatchObject({
      notification_type: 'notification',
      lifetime: 30_000
    })
  })
})

/** A hand-made, Olm-encrypted key from `from` to Alice's A1, as another client would send it. */
async function olmKeyToAlice(server: CallTestServer, from: CallTestDevice, content: object) {
  const { ensureCallPeersReady } = await import('./call-peer-tracking')
  await ensureCallPeersReady(from.client, [{ userId: ALICE, deviceId: 'A1' }])
  const target = [{ userId: ALICE, deviceId: 'A1' }]
  await from.client.queueToDevice(
    await from.client.getCrypto()!.encryptToDeviceMessages(KEY_TYPE, target, content as never)
  )
  await server.settle()
}

const sentTo = (server: CallTestServer, deviceId: string) =>
  server.sent.filter(m => m.recipientDevice === deviceId && m.senderDevice === 'A1').length

/** Verification as the store would report it (the harness has no cross-signing). */
function verification(
  device: CallTestDevice,
  status: (deviceId: string) => { signedByOwner: boolean; verified: boolean }
) {
  vi.spyOn(device.client.getCrypto()!, 'getDeviceVerificationStatus').mockImplementation(async (_user, deviceId) => {
    const { signedByOwner, verified } = status(deviceId)

    return { signedByOwner, isVerified: () => verified } as never
  })
}

describe('P1-1 F-2 mirrors Atum’s effective device policy; unknown is pending, not excluded', () => {
  it("'signed': a late owner-signed device is sent its key after DevicesUpdated; an unsigned one is confirmed excluded", async () => {
    const { server, world } = await room(ALICE, BOB)
    await callDevice(server, world, BOB, 'B1')
    await callDevice(server, world, BOB, 'B3')
    const aliceDevice = await callDevice(server, world, ALICE, 'A1')
    verification(aliceDevice, deviceId => ({ signedByOwner: deviceId !== 'B3', verified: false }))

    const alice = await party(aliceDevice, world, {
      devicePolicy: atumDevicePolicy(aliceDevice.client, 'signed', undefined)
    })

    world.member(BOB, 'B1')
    world.member(BOB, 'B3')
    await callDevice(server, world, BOB, 'B2')
    world.member(BOB, 'B2')
    await round(server, [alice])
    expect([sentTo(server, 'B1'), sentTo(server, 'B2'), sentTo(server, 'B3')]).toEqual([1, 0, 0])
    // B2 is not in Alice's store yet: pending in the ledger, not excluded. B3 is in the store and unsigned.
    expect(alice.call.adapter.stats().ledger).toBe(2)
    expect(alice.call.adapter.concerns([BOB])).toBe(true)
    await round(server, [alice], { A1: [BOB] })
    expect([sentTo(server, 'B1'), sentTo(server, 'B2'), sentTo(server, 'B3')]).toEqual([1, 1, 0])
    expect(alice.call.peers().find(p => p.deviceId === 'B2')).toMatchObject({ sent: true })
  })

  it.each([
    ['verified', 'verified'],
    ['undefined (default)', undefined]
  ] as const)(
    "'all' with keySharing %s: unverified devices are excluded, verified ones served",
    async (_name, keySharing) => {
      const { server, world } = await room(ALICE, BOB)
      await callDevice(server, world, BOB, 'B1')
      await callDevice(server, world, BOB, 'B3')
      const aliceDevice = await callDevice(server, world, ALICE, 'A1')
      verification(aliceDevice, deviceId => ({ signedByOwner: true, verified: deviceId === 'B1' }))

      const alice = await party(aliceDevice, world, {
        devicePolicy: atumDevicePolicy(aliceDevice.client, 'all', keySharing)
      })

      world.member(BOB, 'B1')
      world.member(BOB, 'B3')
      await round(server, [alice], { A1: [BOB] })
      expect([sentTo(server, 'B1'), sentTo(server, 'B3')]).toEqual([1, 0])
      expect(alice.call.adapter.stats().ledger).toBe(1)
    }
  )

  it("'all' with keySharing 'all': every non-blocked store device is served", async () => {
    const { server, world } = await room(ALICE, BOB)
    await callDevice(server, world, BOB, 'B1')
    await callDevice(server, world, BOB, 'B3')
    const aliceDevice = await callDevice(server, world, ALICE, 'A1')
    const alice = await party(aliceDevice, world, { devicePolicy: atumDevicePolicy(aliceDevice.client, 'all', 'all') })
    world.member(BOB, 'B1')
    world.member(BOB, 'B3')
    await round(server, [alice], { A1: [BOB] })
    expect([sentTo(server, 'B1'), sentTo(server, 'B3')]).toEqual([1, 1])
  })
})

describe('P1-2 every recipient is re-authorized at the enqueue boundary', () => {
  async function heldEncryption(policy: Set<string>) {
    const { server, world } = await room(ALICE, BOB)
    await callDevice(server, world, BOB, 'B1')
    const aliceDevice = await callDevice(server, world, ALICE, 'A1')
    const queued = vi.spyOn(aliceDevice.client, 'queueToDevice')
    const encrypt = vi.spyOn(aliceDevice.client.getCrypto()!, 'encryptToDeviceMessages')

    const alice = await party(aliceDevice, world, {
      devicePolicy: async (_u, d) => (policy.has(d) ? 'excluded' : 'allowed')
    })

    let release: (() => void) | undefined
    server.keysClaim = () => new Promise<void>(resolve => (release = resolve))
    world.member(BOB, 'B1')
    await vi.waitFor(() => expect(release).toBeDefined(), { timeout: 5000 })

    const finish = async () => {
      server.keysClaim = undefined
      release!()
      await server.settle()
      await alice.call.adapter.idle()
      await server.settle()
      const first = await encrypt.mock.results[0]!.value
      expect(first.batch).toHaveLength(1)

      // The batch encrypted for the old authorization never reached the SDK's queue.
      return queued.mock.calls.flatMap(call => call[0].batch).includes(first.batch[0]!)
    }

    return { server, world, alice, finish }
  }

  it('control: nothing changed, the batch is queued', async () => {
    const { finish } = await heldEncryption(new Set())
    expect(await finish()).toBe(true)
  })

  it('the peer leaves while encryption is in flight', async () => {
    const { world, alice, finish } = await heldEncryption(new Set())
    world.member(BOB, 'B1', 'left')
    expect(await finish()).toBe(false)
    expect(alice.call.adapter.stats().ledger).toBe(0)
  })

  it('the peer becomes excluded while encryption is in flight', async () => {
    const policy = new Set<string>()
    const { alice, finish } = await heldEncryption(policy)
    policy.add('B1')
    expect(await finish()).toBe(false)
    expect(alice.call.adapter.stats().ledger).toBe(0)
  })

  it('the peer rejoins with a new membership while encryption is in flight', async () => {
    const { world, finish } = await heldEncryption(new Set())
    world.member(BOB, 'B1', { ...membershipContent('B1'), created_ts: Date.now() + 60_000 })
    expect(await finish()).toBe(false)
  })

  it('a key echo to a recipient that became excluded is not sent', async () => {
    const { server, world } = await room(ALICE, BOB)
    const bob = await callDevice(server, world, BOB, 'B1')
    const policy = new Set<string>()

    const alice = await party(await callDevice(server, world, ALICE, 'A1'), world, {
      devicePolicy: async (_u, d) => (policy.has(d) ? 'excluded' : 'allowed')
    })

    world.member(BOB, 'B1')
    await round(server, [alice], { A1: [BOB] })
    expect(sentTo(server, 'B1')).toBe(1)
    policy.add('B1')
    await olmKeyToAlice(server, bob, keyContent(world.roomId, BOB, 'B1'))
    await round(server, [alice])
    expect(alice.keysFor(`${BOB}:B1`)).toHaveLength(1)
    expect(sentTo(server, 'B1')).toBe(1)
    expect(alice.call.adapter.stats().ledger).toBe(0)
  })
})

describe('P1-3 inbound health is bound to the hold reason and the membership instance', () => {
  it('a key held for lack of a membership expires at 15 s even if the membership then appears', async () => {
    for (const late of [false, true]) {
      const { server, world } = await room(ALICE, CAROL)
      const carol = await callDevice(server, world, CAROL, 'C1')
      let skew = 0
      const alice = await party(await callDevice(server, world, ALICE, 'A1'), world, { now: () => Date.now() + skew })
      await olmKeyToAlice(server, carol, keyContent(world.roomId, CAROL, 'C1'))
      await round(server, [alice])
      expect(alice.call.adapter.stats().held).toBe(1)
      skew = late ? 16_000 : 1_000
      world.member(CAROL, 'C1')
      await round(server, [alice])
      expect(alice.keysFor(`${CAROL}:C1`)).toHaveLength(late ? 0 : 1)
      expect(alice.call.adapter.stats().refusals.no_live_membership ?? 0).toBe(late ? 1 : 0)
      await alice.call.teardown()
    }
  })

  it('a rejoin (new membership instance) is not healthy until it returns a fresh key', async () => {
    const { server, world } = await room(ALICE, BOB)
    const bob = await callDevice(server, world, BOB, 'B1')
    const alice = await party(await callDevice(server, world, ALICE, 'A1'), world)
    world.member(BOB, 'B1')
    await round(server, [alice], { A1: [BOB] })
    await olmKeyToAlice(server, bob, keyContent(world.roomId, BOB, 'B1'))
    await round(server, [alice])
    expect(alice.call.adapter.status(BOB, 'B1')).toEqual({ sent: true, received: true })
    world.member(BOB, 'B1', { ...membershipContent('B1'), created_ts: Date.now() + 60_000 })
    await round(server, [alice])
    expect(alice.call.adapter.status(BOB, 'B1').received).toBe(false)
    expect(alice.call.peers()).toEqual([expect.objectContaining({ deviceId: 'B1', received: false })])
    await olmKeyToAlice(server, bob, keyContent(world.roomId, BOB, 'B1', 1))
    await round(server, [alice])
    expect(alice.call.adapter.status(BOB, 'B1').received).toBe(true)
  })
})

describe('P1-5 tokens are bound to the acknowledged joined session', () => {
  const grant = (sub: string) => ({
    url: 'wss://sfu.calls.test',
    jwt: [
      'e30',
      Buffer.from(JSON.stringify({ sub, video: { room: '!call:calls.test' } })).toString('base64url'),
      'sig'
    ].join('.')
  })

  it('refuses before the own membership is acknowledged, then checks the SDK rtcBackendIdentity', async () => {
    const { server, world } = await room(ALICE, BOB)
    await callDevice(server, world, BOB, 'B1')
    const fetch = vi.fn(async () => new Response(JSON.stringify(grant(`${ALICE}:A1`)), { status: 200 }))

    const request = {
      homeserverUrl: server.baseUrl,
      accessToken: 'tok',
      transports: [{ type: 'livekit', url: 'wss://sfu.calls.test' }],
      sfuOrigins: ['wss://sfu.calls.test'],
      fetch
    }

    const aliceDevice = await callDevice(server, world, ALICE, 'A1')
    const write = aliceDevice.client.sendStateEvent
    let ack!: () => void
    aliceDevice.client.sendStateEvent = (async (...args: never[]) => {
      await new Promise<void>(resolve => (ack = resolve))

      return (write as (...a: never[]) => Promise<unknown>)(...args)
    }) as never
    const alice = await party(aliceDevice, world)
    await vi.waitFor(() => expect(ack).toBeDefined())
    await expect(alice.call.token(request)).rejects.toMatchObject({ reason: 'no_membership' })
    expect(fetch).not.toHaveBeenCalled()
    ack()
    await vi.waitFor(() => expect(alice.call.session.memberships.some(m => m.sender === ALICE)).toBe(true))
    await expect(alice.call.token(request)).resolves.toMatchObject({ identity: `${ALICE}:A1` })

    const own = alice.call.session.memberships.find(m => m.sender === ALICE)!
    Object.defineProperty(own, 'rtcBackendIdentity', { value: 'hashed-identity' })
    await expect(alice.call.token(request)).rejects.toMatchObject({ reason: 'invalid_token' })
    await alice.call.teardown()
    await expect(alice.call.token(request)).rejects.toMatchObject({ reason: 'no_membership' })
  })
})

describe('P1-7 a throwing callback never skips cleanup or the SDK leave', () => {
  it('runs T1–T5 although the key channel and onEnded throw', async () => {
    const { server, world } = await room(ALICE, BOB)
    await callDevice(server, world, BOB, 'B1')
    const aliceDevice = await callDevice(server, world, ALICE, 'A1')
    const baseline = Object.fromEntries(WATCHED.map(event => [event, listenerCount(aliceDevice.client, event)]))
    const errors: unknown[] = []

    const alice = await party(aliceDevice, world, {
      keyChannel: message => {
        if (message.type === 'closed') {
          throw new Error('channel_gone')
        }
      },
      onEnded: () => {
        throw new Error('ui_gone')
      },
      onError: error => void errors.push(error)
    })

    world.member(BOB, 'B1')
    await round(server, [alice])
    const leave = vi.spyOn(alice.call.session, 'leaveRoomSession')
    const stop = vi.spyOn(alice.call.session, 'stop')
    const cleared = vi.spyOn(globalThis, 'clearTimeout')
    const first = alice.call.teardown()
    expect(alice.call.teardown()).toBe(first)
    await expect(first).resolves.toBe(true)
    expect(leave).toHaveBeenCalledTimes(1)
    expect(stop).toHaveBeenCalled()
    expect(cleared).toHaveBeenCalled()
    expect(errors.map(e => (e as Error).message)).toEqual(['channel_gone', 'ui_gone'])
    expect(Object.fromEntries(WATCHED.map(event => [event, listenerCount(aliceDevice.client, event)]))).toEqual(
      baseline
    )
    expect(alice.call.peers()).toEqual([])
    expect(alice.call.adapter.stats()).toMatchObject({ ledger: 0, held: 0, echoMarks: 0 })
  })
})

describe('Sol R2 edge cases', () => {
  it('R2-1: each recipient of one batch has its own boundary; one excluded mid-pass is not queued, the other is', async () => {
    const { server, world } = await room(ALICE, BOB)
    await callDevice(server, world, BOB, 'B1')
    await callDevice(server, world, BOB, 'B2')
    const aliceDevice = await callDevice(server, world, ALICE, 'A1')
    await aliceDevice.sync([BOB])
    const { ensureCallPeersReady } = await import('./call-peer-tracking')
    await ensureCallPeersReady(aliceDevice.client, [{ userId: BOB }])

    const members = ['B1', 'B2'].map(deviceId => {
      const event = world.member(BOB, deviceId)

      return { sender: BOB, deviceId, createdTs: () => event.getTs() }
    })

    const crypto = aliceDevice.client.getCrypto()!
    const encrypt = crypto.encryptToDeviceMessages.bind(crypto)
    let armed = false
    vi.spyOn(crypto, 'encryptToDeviceMessages').mockImplementation(async (...args) => {
      const batch = await encrypt(...args)
      armed = true

      return batch
    })
    const excluded = new Set<string>()
    let first: string | undefined
    let release: (() => void) | undefined
    const { createCallKeyAdapter } = await import('./call-key-adapter')

    const adapter = createCallKeyAdapter(aliceDevice.client, {
      roomId: world.roomId,
      liveMembers: () => members,
      devicePolicy: async (_u, deviceId) => {
        if (armed && first === undefined) {
          first = deviceId
          // While this recipient's final check is pending, the other one becomes excluded.
          excluded.add(deviceId === 'B1' ? 'B2' : 'B1')
          await new Promise<void>(resolve => (release = resolve))
        }

        return excluded.has(deviceId) ? 'excluded' : 'allowed'
      }
    })

    const sending = adapter.client.encryptAndSendToDevice(KEY_TYPE, [{ userId: BOB, deviceId: 'B1' }, { userId: BOB, deviceId: 'B2' }], keyContent(world.roomId, ALICE, 'A1') as never)
    await vi.waitFor(() => expect(release).toBeDefined(), { timeout: 5000 })
    release!()
    await sending
    await server.settle()
    const other = first === 'B1' ? 'B2' : 'B1'
    expect(sentTo(server, first!)).toBe(1)
    expect(sentTo(server, other)).toBe(0)
    expect(adapter.status(BOB, other).sent).toBe(false)
  })

  it('R2-2a: a key held for an unknown device is discarded when that device rejoins with a new membership', async () => {
    const { server, world } = await room(ALICE, BOB)
    await callDevice(server, world, BOB, 'B1')
    const alice = await party(await callDevice(server, world, ALICE, 'A1'), world)
    const b2 = await callDevice(server, world, BOB, 'B2')
    world.member(BOB, 'B2')
    await round(server, [alice])
    await olmKeyToAlice(server, b2, keyContent(world.roomId, BOB, 'B2'))
    await round(server, [alice])
    expect(alice.call.adapter.stats().held).toBe(1)
    world.member(BOB, 'B2', { ...membershipContent('B2'), created_ts: Date.now() + 60_000 })
    await round(server, [alice], { A1: [BOB] })
    await round(server, [alice])
    expect(alice.keysFor(`${BOB}:B2`)).toHaveLength(0)
    expect(alice.call.adapter.stats()).toMatchObject({ held: 0, refusals: expect.objectContaining({ membership_replaced: 1 }) })
    expect(alice.call.adapter.status(BOB, 'B2').received).toBe(false)
  })

  it('R2-2b: a no-membership hold whose 15 s pass during the store read is dropped, not forwarded', async () => {
    const { server, world } = await room(ALICE, CAROL)
    const carol = await callDevice(server, world, CAROL, 'C1')
    let skew = 0
    const aliceDevice = await callDevice(server, world, ALICE, 'A1')
    const alice = await party(aliceDevice, world, { now: () => Date.now() + skew })
    await olmKeyToAlice(server, carol, keyContent(world.roomId, CAROL, 'C1'))
    await round(server, [alice])
    expect(alice.call.adapter.stats().held).toBe(1)
    skew = 10_000
    const crypto = aliceDevice.client.getCrypto()!
    const read = crypto.getUserDeviceInfo.bind(crypto)
    vi.spyOn(crypto, 'getUserDeviceInfo').mockImplementation(async (...args) => {
      const devices = await read(...args)
      skew = 16_000 // the deadline passes while the read is in flight

      return devices
    })
    world.member(CAROL, 'C1')
    await round(server, [alice])
    expect(alice.keysFor(`${CAROL}:C1`)).toHaveLength(0)
    expect(alice.received()).toBe(0)
    expect(alice.call.adapter.stats().refusals.no_live_membership).toBe(1)
  })

  it('R2-3: a stale own membership in room state never unlocks a token before this session’s write returns', async () => {
    const { server, world } = await room(ALICE, BOB)
    await callDevice(server, world, BOB, 'B1')
    const aliceDevice = await callDevice(server, world, ALICE, 'A1')
    world.member(ALICE, 'A1') // left behind by an earlier session of this device
    const write = aliceDevice.client.sendStateEvent
    let ack: (() => void) | undefined
    aliceDevice.client.sendStateEvent = (async (...args: never[]) => {
      await new Promise<void>(resolve => (ack = resolve))

      return (write as (...a: never[]) => Promise<unknown>)(...args)
    }) as never
    const sub = `${ALICE}:A1`
    const jwt = ['e30', Buffer.from(JSON.stringify({ sub, video: { room: world.roomId } })).toString('base64url'), 'sig'].join('.')
    const fetch = vi.fn(async () => new Response(JSON.stringify({ url: 'wss://sfu.calls.test', jwt }), { status: 200 }))

    const request = {
      homeserverUrl: server.baseUrl,
      accessToken: 'tok',
      transports: [{ type: 'livekit', url: 'wss://sfu.calls.test' }],
      sfuOrigins: ['wss://sfu.calls.test'],
      fetch
    }

    const alice = await party(aliceDevice, world)
    await vi.waitFor(() => expect(ack).toBeDefined(), { timeout: 5000 })
    await vi.waitFor(() => expect(alice.call.session.memberships.some(m => m.sender === ALICE)).toBe(true))
    expect(alice.call.session.isJoined()).toBe(true)
    await expect(alice.call.token(request)).rejects.toMatchObject({ reason: 'no_membership' })
    expect(fetch).not.toHaveBeenCalled()
    ack!()
    await vi.waitFor(() => {
      const own = alice.call.session.memberships.find(m => m.sender === ALICE)
      expect(alice.call.adapter.acknowledges(own?.eventId)).toBe(true)
    })
    await expect(alice.call.token(request)).resolves.toEqual({ url: 'wss://sfu.calls.test', jwt, identity: sub })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})

describe('R2 bonus: a throwing onError never escapes teardown', () => {
  it('still leaves and stops', async () => {
    const { server, world } = await room(ALICE, BOB)
    await callDevice(server, world, BOB, 'B1')

    const alice = await party(await callDevice(server, world, ALICE, 'A1'), world, {
      onEnded: () => {
        throw new Error('ui_gone')
      },
      onError: () => {
        throw new Error('reporter_gone')
      }
    })

    await round(server, [alice])
    const leave = vi.spyOn(alice.call.session, 'leaveRoomSession')
    const stop = vi.spyOn(alice.call.session, 'stop')
    let first: Promise<boolean> | undefined
    expect(() => (first = alice.call.teardown())).not.toThrow()
    await expect(first).resolves.toBe(true)
    expect(leave).toHaveBeenCalledTimes(1)
    expect(stop).toHaveBeenCalled()
  })
})

describe('R3: a failed queueToDevice write is not delivered', () => {
  it('stays unsent, is reported, does not stop the other recipient, and the next flush retries it', async () => {
    const { server, world } = await room(ALICE, BOB)
    await callDevice(server, world, BOB, 'B1')
    await callDevice(server, world, BOB, 'B2')
    const aliceDevice = await callDevice(server, world, ALICE, 'A1')
    await aliceDevice.sync([BOB])
    const { ensureCallPeersReady } = await import('./call-peer-tracking')
    await ensureCallPeersReady(aliceDevice.client, [{ userId: BOB }])

    const members = ['B1', 'B2'].map(deviceId => {
      const event = world.member(BOB, deviceId)

      return { sender: BOB, deviceId, createdTs: () => event.getTs() }
    })

    const queue = aliceDevice.client.queueToDevice.bind(aliceDevice.client)
    let failures = 0
    vi.spyOn(aliceDevice.client, 'queueToDevice').mockImplementation(async batch =>
      batch.batch[0]!.deviceId === 'B1' && failures++ === 0 ? Promise.reject(new Error('idb_write_failed')) : queue(batch)
    )
    const errors: unknown[] = []
    const { createCallKeyAdapter } = await import('./call-key-adapter')

    const adapter = createCallKeyAdapter(aliceDevice.client, {
      roomId: world.roomId,
      liveMembers: () => members,
      devicePolicy: allowAll,
      onError: error => void errors.push(error)
    })

    const targets = [{ userId: BOB, deviceId: 'B1' }, { userId: BOB, deviceId: 'B2' }]
    await adapter.client.encryptAndSendToDevice(KEY_TYPE, targets, keyContent(world.roomId, ALICE, 'A1') as never)
    await server.settle()
    expect(adapter.status(BOB, 'B1').sent).toBe(false)
    expect(adapter.status(BOB, 'B2').sent).toBe(true)
    expect(errors.map(e => (e as Error).message)).toEqual(['idb_write_failed'])
    expect([sentTo(server, 'B1'), sentTo(server, 'B2')]).toEqual([0, 1])
    expect(adapter.concerns([BOB])).toBe(true)
    await adapter.flush()
    await server.settle()
    expect(adapter.status(BOB, 'B1').sent).toBe(true)
    expect([sentTo(server, 'B1'), sentTo(server, 'B2')]).toEqual([1, 1])
  })
})

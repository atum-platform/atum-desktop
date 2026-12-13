/**
 * T8 on real livekit-client: two (or three) real `Room` instances, each with its own real
 * E2EEManager, the engine's real per-participant key provider and LiveKit's real E2EE worker
 * (FrameCryptor, AES-GCM). Only WebRTC and the SFU are stood in for (test/support/sfu.ts):
 * frames are pushed through the worker the way WebRTC's encoded transform would push them.
 */
import { randomBytes } from 'node:crypto'

import { ExternalE2EEKeyProvider, KeyProviderEvent } from 'livekit-client'
import { afterEach, describe, expect, it } from 'vitest'

import { CallEngine, PublishRefusedError } from '../src/engine'
import { KEYRING_SIZE, ParticipantKeyProvider } from '../src/key-provider'

import { NodeE2EEWorker, onWire, sameBytes, testFrames } from './support/e2ee-worker'
import { FakeCapture, FakeSfu, makeToken, realRoom, ROOM } from './support/sfu'

const ALICE = '@alice:atumplatform.com:ALICE1'
const BOB = '@bob:atumplatform.com:BOB1'
const CAROL = '@carol:atumplatform.com:CAROL1'
const cleanup: Array<() => Promise<unknown>> = []
const tick = () => new Promise(resolve => setTimeout(resolve, 0))

afterEach(async () => {
  await Promise.all(cleanup.splice(0).map(fn => fn()))
})

async function client(identity: string, sfu = new FakeSfu(), patch?: (room: ReturnType<typeof realRoom>) => void) {
  const worker = await NodeE2EEWorker.start()
  const capture = new FakeCapture()

  const engine = new CallEngine({
    createLocalTrack: capture.create,
    createRoom: (provider, w) => {
      const room = realRoom(provider, w, sfu)
      patch?.(room)

      return room
    },
    createWorker: () => worker.asWorker(),
    encryptionTimeoutMs: 1500,
    expectedIdentity: identity,
    expectedRoom: ROOM
  })

  cleanup.push(() => engine.dispose())

  return { capture, engine, sfu, worker }
}

async function call(identity: string) {
  const c = await client(identity)
  await c.engine.connect('ws://sfu.test', makeToken(identity))
  expect(c.engine.state.state).toBe('connected')

  return c
}

const key = () => new Uint8Array(randomBytes(16))

describe('T8.1 per-participant indexed key provider', () => {
  it('is LiveKit’s per-participant interface (sharedKey false), never ExternalE2EEKeyProvider', () => {
    const provider = new ParticipantKeyProvider()
    expect(provider).not.toBeInstanceOf(ExternalE2EEKeyProvider)
    expect(provider.getOptions()).toMatchObject({ keyringSize: 256, ratchetWindowSize: 0, sharedKey: false })
    expect(new ExternalE2EEKeyProvider().getOptions().sharedKey).toBe(true)
  })

  it('sets distinct keys per participant and key index, and refuses a key with no identity or out of range', async () => {
    const provider = new ParticipantKeyProvider()
    const seen: Array<[string | undefined, number | undefined]> = []
    provider.on(KeyProviderEvent.SetKey, info => seen.push([info.participantIdentity, info.keyIndex]))
    await provider.setKey(key(), ALICE, 0)
    await provider.setKey(key(), ALICE, 255)
    await provider.setKey(key(), BOB, 0)
    expect(seen).toEqual([
      [ALICE, 0],
      [ALICE, 255],
      [BOB, 0]
    ])
    expect(new Set(provider.getKeys().map(info => info.key)).size).toBe(3)
    expect(await provider.setKey(key(), '', 0)).toBe(false)
    expect(await provider.setKey(key(), ALICE, KEYRING_SIZE)).toBe(false)
    await provider.dispose()
  })

  it('a real Room’s E2EE worker decrypts a participant’s frames only with that participant’s key', async () => {
    const alice = await call(ALICE)
    const bob = await call(BOB)
    const carol = await call(CAROL)
    const aliceKey = key()
    expect(await alice.engine.installKey({ keyBytes: aliceKey.slice(), keyIndex: 0, participantIdentity: ALICE })).toBe(true)
    bob.engine.setAuthorizedIdentities([ALICE])
    expect(await bob.engine.installKey({ keyBytes: aliceKey.slice(), keyIndex: 0, participantIdentity: ALICE })).toBe(true)
    // Carol is in the call and holds a key, but only Bob's: Alice's frames must not decode for her.
    carol.engine.setAuthorizedIdentities([ALICE, BOB])
    await carol.engine.installKey({ keyBytes: key(), keyIndex: 0, participantIdentity: BOB })
    await Promise.all([alice.worker.settle(), bob.worker.settle(), carol.worker.settle()])

    const plain = testFrames(5)
    const wire = await alice.worker.encode(ALICE, plain)
    expect(wire).toHaveLength(5)
    expect(sameBytes(wire, plain.map(f => f.data))).toBe(false)
    expect(sameBytes(await bob.worker.decode(ALICE, onWire(wire, plain)), plain.map(f => f.data))).toBe(true)
    expect(await carol.worker.decode(ALICE, onWire(wire, plain))).toHaveLength(0)
    expect(carol.worker.errors.some(e => e.participantIdentity === ALICE)).toBe(true)
  })
})

describe('T8.2 own-identity check at connect (real Room)', () => {
  it('disconnects and publishes nothing when the SFU assigns an unexpected identity', async () => {
    const sfu = new FakeSfu()
    sfu.assignIdentity = '@mallory:atumplatform.com:EVIL'
    const bob = await client(BOB, sfu)
    await bob.engine.connect('ws://sfu.test', makeToken(BOB))
    expect(bob.engine.state).toMatchObject({ error: 'unexpected_own_identity', state: 'error' })
    await expect(bob.engine.setMicrophoneEnabled(true)).rejects.toBeInstanceOf(PublishRefusedError)
    await expect(bob.engine.setCameraEnabled(true)).rejects.toBeInstanceOf(PublishRefusedError)
    expect(sfu.publishLog).toEqual([])
    expect(bob.capture.tracks).toEqual([])
  })

  it('never connects with a token that names another identity or room', async () => {
    const bob = await client(BOB)
    await bob.engine.connect('ws://sfu.test', makeToken(ALICE))
    expect(bob.engine.state.error).toBe('token_identity_mismatch')
    const other = await client(BOB)
    await other.engine.connect('ws://sfu.test', makeToken(BOB, '!other:atumplatform.com'))
    expect(other.engine.state.error).toBe('token_room_mismatch')
    const bad = await client(BOB)
    await bad.engine.connect('ws://sfu.test', 'not-a-jwt')
    expect(bad.engine.state.error).toBe('token_malformed')
  })
})

describe('T8.4 F-5 encryption-before-publish gate (real Room, real worker)', () => {
  it('publishes only after the worker confirmed encryption, the identity matched and our key is installed', async () => {
    const { capture, engine, sfu } = await call(BOB)
    await expect(engine.setMicrophoneEnabled(true)).rejects.toThrow('publish_refused:no_own_key')
    expect(sfu.publishLog).toEqual([])
    expect(capture.tracks).toEqual([])
    await engine.installKey({ keyBytes: key(), keyIndex: 0, participantIdentity: BOB })
    await engine.setMicrophoneEnabled(true)
    await engine.setCameraEnabled(true)
    expect(sfu.published.map(p => [p.identity, p.kind])).toEqual([
      [BOB, 'audio'],
      [BOB, 'video']
    ])
    expect(engine.state).toMatchObject({ camera: true, microphone: true })
  })

  it('with encryption off (worker never confirms), connect fails closed and the SFU sees zero tracks', async () => {
    // Encryption explicitly off: livekit-client would pass frames through in clear.
    const { engine, sfu } = await client(BOB, new FakeSfu(), room => Object.assign(room, { setE2EEEnabled: async () => undefined }))
    await engine.installKey({ keyBytes: key(), keyIndex: 0, participantIdentity: BOB })
    await engine.connect('ws://sfu.test', makeToken(BOB))
    expect(engine.state).toMatchObject({ error: 'encryption_unconfirmed', state: 'error' })
    await expect(engine.setMicrophoneEnabled(true)).rejects.toBeInstanceOf(PublishRefusedError)
    expect(sfu.publishLog).toEqual([])
  })

  it('the real worker drops every local frame until encryption is enabled', async () => {
    const worker = await NodeE2EEWorker.start()
    cleanup.push(async () => worker.terminate())
    const provider = new ParticipantKeyProvider()
    const room = realRoom(provider, worker, new FakeSfu())
    cleanup.push(() => room.dispose())
    await provider.setKey(key(), BOB, 0)
    await worker.settle()
    expect(await worker.encode(BOB, testFrames(3))).toHaveLength(0)
  })
})

describe('T8.5 fail-closed cryptor errors with worker provenance (real worker)', () => {
  it('an own-sender cryptor error stops publishing and leaves; never continues unencrypted', async () => {
    const { engine, sfu, worker } = await call(BOB)
    await engine.installKey({ keyBytes: key(), keyIndex: 0, participantIdentity: BOB })
    await engine.setMicrophoneEnabled(true)
    expect(sfu.published).toHaveLength(1)
    // Frames under our identity that our key cannot open: the real worker reports a cryptor error.
    await worker.decode(BOB, testFrames(2), 'RX_corrupt')
    await worker.settle()
    expect(worker.errors.some(e => e.participantIdentity === BOB)).toBe(true)
    expect(engine.state).toMatchObject({ camera: false, error: 'cryptor_error', microphone: false, state: 'error' })
    expect(sfu.published).toEqual([])
    await expect(engine.setMicrophoneEnabled(true)).rejects.toBeInstanceOf(PublishRefusedError)
  })

  it('a real worker crash (worker-wide, no participant) is fatal at once, even with a capture pending', async () => {
    const { capture, engine, sfu, worker } = await call(BOB)
    await engine.installKey({ keyBytes: key(), keyIndex: 0, participantIdentity: BOB })
    capture.hold()
    const pending = engine.setMicrophoneEnabled(true)
    await tick()
    worker.raw({ data: null, kind: 'decode' }) // the worker's own handler throws: an uncaught worker error
    await worker.settle(200)
    expect(engine.state).toMatchObject({ error: 'worker_error', state: 'error' })
    expect(worker.terminated).toBe(true)
    capture.open()
    await expect(pending).rejects.toBeInstanceOf(PublishRefusedError)
    expect(sfu.publishLog).toEqual([])
    expect(capture.tracks[0].stopped).toBe(true)
  })

  it('an error for a participant never seen in the call is fatal', async () => {
    const { engine, worker } = await call(BOB)
    await worker.decode('@nobody:atumplatform.com:X', testFrames(2), 'RX_unknown')
    await worker.settle()
    expect(engine.state).toMatchObject({ error: 'cryptor_error', state: 'error' })
  })
})

describe('T8.6 key rotation and departed device (real workers)', () => {
  it('after rotation the departed device cannot decode; its keys are shredded and its late errors ignored', async () => {
    const alice = await call(ALICE)
    const bob = await call(BOB)
    const carol = await call(CAROL)
    const k0 = key()
    const carolKey = key()
    await alice.engine.installKey({ keyBytes: k0.slice(), keyIndex: 0, participantIdentity: ALICE })
    bob.engine.setAuthorizedIdentities([ALICE, CAROL])
    carol.engine.setAuthorizedIdentities([ALICE, BOB])
    alice.engine.setAuthorizedIdentities([BOB, CAROL])
    await bob.engine.installKey({ keyBytes: k0.slice(), keyIndex: 0, participantIdentity: ALICE })
    await carol.engine.installKey({ keyBytes: k0.slice(), keyIndex: 0, participantIdentity: ALICE })
    await alice.engine.installKey({ keyBytes: carolKey.slice(), keyIndex: 0, participantIdentity: CAROL })
    await carol.engine.installKey({ keyBytes: carolKey.slice(), keyIndex: 0, participantIdentity: CAROL })
    await Promise.all([alice.worker.settle(), bob.worker.settle(), carol.worker.settle()])

    const before = testFrames(3, 1)
    expect(await carol.worker.decode(ALICE, onWire(await alice.worker.encode(ALICE, before, 'TX_a'), before), 'RX_c0')).toHaveLength(3)
    const fromCarol = testFrames(3, 4)
    const carolWire = onWire(await carol.worker.encode(CAROL, fromCarol, 'TX_c'), fromCarol)
    expect(await alice.worker.decode(CAROL, carolWire, 'RX_ac0')).toHaveLength(3)

    // Carol leaves: her membership is gone from everyone's authorized set, so her keys are shredded
    // and no new key for her is accepted.
    alice.engine.setAuthorizedIdentities([BOB])
    bob.engine.setAuthorizedIdentities([ALICE])
    await alice.worker.settle()
    expect(await alice.engine.installKey({ keyBytes: key(), keyIndex: 1, participantIdentity: CAROL })).toBe(false)
    expect(alice.engine.keyProvider.hasKey(CAROL)).toBe(false)
    expect(await alice.worker.decode(CAROL, carolWire, 'RX_ac1')).toHaveLength(0)
    // The late, undecodable frames of the departed participant raise errors that never fail the call.
    expect(alice.worker.errors.some(e => e.participantIdentity === CAROL)).toBe(true)
    expect(alice.engine.state.state).toBe('connected')

    // Alice rotates to index 1, delivered to Bob only (the SDK excludes the leaver).
    const k1 = key()
    await alice.engine.installKey({ keyBytes: k1.slice(), keyIndex: 1, participantIdentity: ALICE })
    await bob.engine.installKey({ keyBytes: k1.slice(), keyIndex: 1, participantIdentity: ALICE })
    await Promise.all([alice.worker.settle(), bob.worker.settle()])
    const after = testFrames(3, 2)
    const wire = onWire(await alice.worker.encode(ALICE, after, 'TX_a'), after)
    expect(sameBytes(await bob.worker.decode(ALICE, wire, 'RX_b1'), after.map(f => f.data))).toBe(true)
    expect(await carol.worker.decode(ALICE, wire, 'RX_c1')).toHaveLength(0)
  })

  it('rotation continues past index 15 to 16 and up to 255 (MatrixRTC’s full index range)', async () => {
    const alice = await call(ALICE)
    const bob = await call(BOB)
    bob.engine.setAuthorizedIdentities([ALICE])

    for (const index of [15, 16, 255]) {
      const k = key()
      await alice.engine.installKey({ keyBytes: k.slice(), keyIndex: index, participantIdentity: ALICE })
      await bob.engine.installKey({ keyBytes: k.slice(), keyIndex: index, participantIdentity: ALICE })
      await Promise.all([alice.worker.settle(), bob.worker.settle()])
      const plain = testFrames(3, index)
      const wire = onWire(await alice.worker.encode(ALICE, plain, 'TX_rot'), plain)
      expect(sameBytes(await bob.worker.decode(ALICE, wire, `RX_rot_${index}`), plain.map(f => f.data)), `index ${index}`).toBe(true)
    }

    expect(alice.engine.state.state).toBe('connected')
    expect(bob.engine.state.state).toBe('connected')
  })

  it('shredding overwrites sparse high slots (16, 200, 255) in the real worker', async () => {
    const alice = await call(ALICE)
    const bob = await call(BOB)
    bob.engine.setAuthorizedIdentities([ALICE])
    const wires = new Map<number, ReturnType<typeof onWire>>()

    for (const index of [16, 200, 255]) {
      const k = key()
      await alice.engine.installKey({ keyBytes: k.slice(), keyIndex: index, participantIdentity: ALICE })
      await bob.engine.installKey({ keyBytes: k.slice(), keyIndex: index, participantIdentity: ALICE })
      await Promise.all([alice.worker.settle(), bob.worker.settle()])
      const plain = testFrames(2, index)
      wires.set(index, onWire(await alice.worker.encode(ALICE, plain, 'TX_sparse'), plain))
      expect(await bob.worker.decode(ALICE, wires.get(index)!, `RX_ok_${index}`)).toHaveLength(2)
    }

    bob.engine.setAuthorizedIdentities([])
    await bob.worker.settle()
    expect(bob.engine.keyProvider.hasKey(ALICE)).toBe(false)

    for (const [index, wire] of wires) {
      expect(await bob.worker.decode(ALICE, wire, `RX_shredded_${index}`), `index ${index}`).toHaveLength(0)
    }

    expect(bob.engine.state.state).toBe('connected')
  })
})

describe('T8.7 key zeroization on teardown (real Room)', () => {
  it('zeroes key bytes on install, shreds every key and terminates the worker on dispose', async () => {
    const { engine, worker } = await call(BOB)
    engine.setAuthorizedIdentities([ALICE])
    const raw = key()
    await engine.installKey({ keyBytes: raw, keyIndex: 0, participantIdentity: ALICE })
    expect(raw.every(byte => byte === 0)).toBe(true)
    await engine.installKey({ keyBytes: key(), keyIndex: 0, participantIdentity: BOB })
    const provider = engine.keyProvider
    const original = new Set(provider.getKeys().map(info => info.key))
    expect(original.size).toBe(2)
    await engine.dispose()
    expect(provider.installedIdentities()).toEqual([])
    expect(provider.getKeys()).toHaveLength(2)
    expect(provider.getKeys().every(info => !original.has(info.key))).toBe(true)
    expect(provider.listenerCount(KeyProviderEvent.SetKey)).toBe(0)
    expect(worker.terminated).toBe(true)
    expect(worker.listenerCount()).toBe(0)
    expect(engine.state).toMatchObject({ participants: [], state: 'ended' })
  })
})

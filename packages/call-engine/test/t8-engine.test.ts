/**
 * T8 engine policy against the deterministic SFU double (test/support/sfu.ts `FakeRoom`): remote
 * participants, subscriptions, reconnect and devices, which a real Room can only reach through a
 * live SFU. The key provider is the engine's real `ParticipantKeyProvider`.
 */
import { randomBytes } from 'node:crypto'

import { KeyProviderEvent, RoomEvent } from 'livekit-client'
import { describe, expect, it } from 'vitest'

import { CallEngine, type CallSnapshot, PublishRefusedError } from '../src/engine'

import { FakeCapture, FakeLocalTrack, FakeRoom, FakeSfu, FakeWorker, makeToken, ROOM } from './support/sfu'

const ALICE = '@alice:atumplatform.com:ALICE1'
const BOB = '@bob:atumplatform.com:BOB1'
const ALICE_SIBLING = '@alice:atumplatform.com:ALICE2'
const MALLORY = '@mallory:atumplatform.com:EVIL'

const key = () => new Uint8Array(randomBytes(16))
const tick = () => new Promise(resolve => setTimeout(resolve, 0))

function setup(options: { confirm?: boolean; expectedRoom?: string } = {}) {
  const sfu = new FakeSfu()
  const worker = new FakeWorker()
  const capture = new FakeCapture()
  let room!: FakeRoom

  const engine = new CallEngine({
    createLocalTrack: capture.create,
    createRoom: () => {
      room = new FakeRoom(sfu)
      room.workerConfirms = options.confirm ?? true

      return room.asRoom()
    },
    createWorker: () => worker.asWorker(),
    encryptionTimeoutMs: 100,
    expectedIdentity: BOB,
    expectedRoom: options.expectedRoom ?? ROOM
  })

  return { capture, engine, room, sfu, worker }
}

async function connected() {
  const ctx = setup()
  await ctx.engine.connect('ws://sfu.test', makeToken(BOB))
  await ctx.engine.installKey({ keyBytes: key(), keyIndex: 0, participantIdentity: BOB })

  return ctx
}

async function withAlice() {
  const ctx = await connected()
  ctx.engine.setAuthorizedIdentities([ALICE])
  await ctx.engine.installKey({ keyBytes: key(), keyIndex: 0, participantIdentity: ALICE })
  const remote = ctx.room.join(ALICE)

  return { ...ctx, publication: remote.trackPublications.get(`${ALICE}/cam`)!, remote }
}

const view = (snapshot: CallSnapshot, identity: string) => snapshot.participants.find(p => p.identity === identity)

describe('T8.1 connect refuses a token for another room', () => {
  it('a missing or mismatched expected room never connects', async () => {
    const missing = setup({ expectedRoom: '' })
    await missing.engine.connect('ws://sfu.test', makeToken(BOB))
    expect(missing.engine.state).toMatchObject({ error: 'token_room_mismatch', state: 'error' })
    expect(missing.room.disconnects).toBe(1)
    expect(missing.room.localParticipant.identity).toBe('')

    const other = setup()
    await other.engine.connect('ws://sfu.test', makeToken(BOB, '!other:atumplatform.com'))
    expect(other.engine.state.error).toBe('token_room_mismatch')
  })
})

describe('T8.3 three-way identity agreement and F-6 re-evaluation', () => {
  it('renders and decodes a remote only when authorized AND keyed for exactly that identity', async () => {
    const { engine, room, sfu } = await connected()
    room.join(ALICE)
    room.join(MALLORY)
    room.join(ALICE_SIBLING)
    expect(sfu.forwarded.size).toBe(0)
    expect(engine.state.participants).toEqual([])

    engine.setAuthorizedIdentities([ALICE, ALICE_SIBLING])
    // Authorized but unkeyed: the "waiting for encryption keys" tile, never media.
    expect(view(engine.state, ALICE)).toEqual({ identity: ALICE, status: 'waiting_for_keys', tracks: [] })
    expect(sfu.forwarded.size).toBe(0)

    await engine.installKey({ keyBytes: key(), keyIndex: 0, participantIdentity: ALICE })
    expect(view(engine.state, ALICE)?.status).toBe('ready')
    expect(view(engine.state, ALICE)?.tracks.map(t => (t as unknown as { sid: string }).sid)).toEqual([`${ALICE}/cam`])
    expect([...sfu.forwarded]).toEqual([`${ALICE}/cam`])

    // A sibling device holding a key for ALICE's identity gains nothing: it is not keyed itself.
    expect(view(engine.state, ALICE_SIBLING)?.status).toBe('waiting_for_keys')
    // Unauthorized identities are never listed, never subscribed, and never keyed.
    expect(view(engine.state, MALLORY)).toBeUndefined()
    expect(await engine.installKey({ keyBytes: key(), keyIndex: 0, participantIdentity: MALLORY })).toBe(false)
    expect(engine.keyProvider.hasKey(MALLORY)).toBe(false)
    expect(sfu.forwarded.has(`${MALLORY}/cam`)).toBe(false)
  })

  it('never subscribes a track that is not encrypted, even from an agreed participant', async () => {
    const { engine, room, sfu } = await connected()
    engine.setAuthorizedIdentities([ALICE])
    await engine.installKey({ keyBytes: key(), keyIndex: 0, participantIdentity: ALICE })
    room.join(ALICE, [{ sid: 'a/cam' }, { encrypted: false, sid: 'a/plain-mic' }])
    expect([...sfu.forwarded]).toEqual(['a/cam'])
    expect(view(engine.state, ALICE)?.tracks).toHaveLength(1)
  })

  it('a revoked membership stops decoding and playback at once, before the SFU replies', async () => {
    const { engine, publication, sfu, worker } = await withAlice()
    const track = publication.track!
    expect(view(engine.state, ALICE)?.tracks).toEqual([track])

    engine.setAuthorizedIdentities([])
    // The unsubscribe is only a request: livekit-client keeps `publication.track` until the SFU replies.
    expect(publication.track).toBe(track)
    expect(engine.state.participants).toEqual([])
    expect(track).toMatchObject({ detached: true, stopped: true })
    // Decoding stops through LiveKit's own removeTransform message to the worker's receiver cryptor.
    expect(track.mediaStreamTrack.readyState).toBe('live') // never ended: the receiver is reused on re-subscribe
    expect(worker.posted).toContainEqual({ data: { participantIdentity: ALICE, trackId: track.mediaStreamID }, kind: 'removeTransform' })
    expect(publication.isDesired).toBe(false)
    expect(sfu.forwarded.size).toBe(0)
    await tick()
    expect(engine.keyProvider.hasKey(ALICE)).toBe(false)
  })

  it('an already-subscribed publication that turns unencrypted is dropped on the participant update', async () => {
    const { engine, publication, room, worker } = await withAlice()
    const track = publication.track!
    publication.isEncrypted = false // RemoteParticipant.updateInfo → TrackPublication.updateInfo
    room.engine.emit('participantUpdate', [])
    expect(view(engine.state, ALICE)).toMatchObject({ status: 'ready', tracks: [] })
    expect(track).toMatchObject({ detached: true, stopped: true })
    expect(track.mediaStreamTrack.readyState).toBe('live') // never ended: the receiver is reused on re-subscribe
    expect(worker.posted).toContainEqual({ data: { participantIdentity: ALICE, trackId: track.mediaStreamID }, kind: 'removeTransform' })
    expect(publication.isDesired).toBe(false)
    // A stopped track is never exposed again, even if the SFU has not replied yet.
    publication.isEncrypted = true
    room.engine.emit('participantUpdate', [])
    expect(view(engine.state, ALICE)?.tracks).toEqual([])
  })

  it('F-6: nothing is decoded before the connect gate passes', async () => {
    const { engine, room, sfu } = setup()
    engine.setAuthorizedIdentities([ALICE])
    await engine.installKey({ keyBytes: key(), keyIndex: 0, participantIdentity: ALICE })
    const pending = engine.connect('ws://sfu.test', makeToken(BOB))
    room.join(ALICE) // present in the SFU room before our connect has been checked
    expect(sfu.forwarded.size).toBe(0)
    await pending
    expect(engine.state.state).toBe('connected')
    expect([...sfu.forwarded]).toEqual([`${ALICE}/cam`])
  })

  it('drops a subscription the SFU forced without our consent', async () => {
    const { room, sfu } = await connected()
    const remote = room.join(MALLORY)
    const publication = remote.trackPublications.get(`${MALLORY}/cam`)!
    publication.setSubscribed(true)
    const forced = publication.track!
    room.emit(RoomEvent.TrackSubscribed, forced, publication, remote)
    expect(sfu.forwarded.size).toBe(0)
    expect(forced.stopped).toBe(true)
  })
})

describe('T8.4 F-5 publish gate (engine policy)', () => {
  it('refuses publishing while connecting, and fails closed if encryption is never confirmed', async () => {
    const { engine, room, sfu } = setup({ confirm: false })
    await expect(engine.setMicrophoneEnabled(true)).rejects.toThrow('publish_refused:state_idle')
    await engine.connect('ws://sfu.test', makeToken(BOB))
    expect(engine.state).toMatchObject({ error: 'encryption_unconfirmed', state: 'error' })
    expect(room.disconnects).toBe(1)
    expect(sfu.publishLog).toEqual([])
  })

  it('encryption reported off after connect disconnects and refuses any further publish', async () => {
    const { engine, room, sfu } = await connected()
    await engine.setMicrophoneEnabled(true)
    expect(sfu.published).toHaveLength(1)
    room.isE2EEEnabled = false
    room.emit(RoomEvent.ParticipantEncryptionStatusChanged, false, room.localParticipant)
    expect(engine.state).toMatchObject({ error: 'encryption_disabled', microphone: false, state: 'error' })
    await tick()
    expect(room.disconnects).toBe(1)
    expect(sfu.published).toEqual([])
    await expect(engine.setCameraEnabled(true)).rejects.toBeInstanceOf(PublishRefusedError)
  })

  it('encryption off while the camera is being captured: publishTrack is never called and capture stops', async () => {
    const { capture, engine, room, sfu } = await connected()
    capture.hold()
    const pending = engine.setCameraEnabled(true)
    await tick()
    room.isE2EEEnabled = false
    room.emit(RoomEvent.ParticipantEncryptionStatusChanged, false, room.localParticipant)
    expect(engine.state.state).toBe('error')
    capture.open()
    await expect(pending).rejects.toThrow('publish_refused:state_error')
    expect(sfu.publishLog).toEqual([])
    expect(capture.tracks.every(t => t.stopped)).toBe(true)
  })

  it('teardown while the microphone is being captured: the gate is already closed, nothing is published', async () => {
    const { capture, engine, sfu } = await connected()
    capture.hold()
    const pending = engine.setMicrophoneEnabled(true)
    await tick()
    const done = engine.disconnect()
    expect(engine.state).toMatchObject({ endReason: 'client_initiated', state: 'ended' })
    capture.open()
    await expect(pending).rejects.toBeInstanceOf(PublishRefusedError)
    await done
    expect(sfu.publishLog).toEqual([])
    expect(capture.tracks[0].stopped).toBe(true)
  })

  it('a publish that finds encryption silently off disconnects instead of publishing', async () => {
    const { engine, room, sfu } = await connected()
    room.isE2EEEnabled = false
    await expect(engine.setCameraEnabled(true)).rejects.toThrow('publish_refused:encryption_unconfirmed')
    expect(sfu.publishLog).toEqual([])
    expect(engine.state.error).toBe('encryption_disabled')
  })

  it('a full reconnect that reassigns our identity publishes zero tracks before Reconnected disconnects', async () => {
    const { engine, room, sfu } = await connected()
    await engine.setMicrophoneEnabled(true)
    await engine.setCameraEnabled(true)
    expect(sfu.publishLog).toHaveLength(2)
    await room.fullReconnect(MALLORY)
    expect(sfu.publishLog.filter(entry => entry.identity === MALLORY)).toEqual([])
    expect(sfu.publishLog).toHaveLength(2)
    expect(sfu.published).toEqual([])
    expect(engine.state).toMatchObject({ error: 'unexpected_own_identity', state: 'error' })
    await tick()
    expect(room.disconnects).toBe(1)
  })

  it('a healthy full reconnect republishes only after Reconnected re-verified the call', async () => {
    const { engine, room, sfu } = await connected()
    await engine.setMicrophoneEnabled(true)
    room.emit(RoomEvent.Reconnecting)
    expect(sfu.published).toEqual([])
    expect(engine.state).toMatchObject({ microphone: true, state: 'reconnecting' })
    await expect(engine.setCameraEnabled(true)).rejects.toThrow('publish_refused:state_reconnecting')
    room.emit(RoomEvent.Reconnected)
    await tick()
    await tick()
    expect(engine.state.state).toBe('connected')
    expect(sfu.published.map(p => [p.identity, p.kind])).toEqual([[BOB, 'audio']])
  })

  it('a signal reconnect closes the gate: a publish pending on the reconnect future sends no live track, and a reassigned identity ends the call', async () => {
    const { capture, engine, room, sfu } = await connected()
    let release!: () => void
    sfu.reconnectGate = new Promise(resolve => (release = resolve))
    const pending = engine.setMicrophoneEnabled(true) // captured; publishTrack now waits on the reconnect future
    await tick()
    room.emit(RoomEvent.SignalReconnecting)
    expect(engine.state.state).toBe('reconnecting')
    expect(capture.tracks[0].stopped).toBe(true)
    // SignalRestarted: the new join response assigns another identity and releases the pending
    // publish before the Room emits Reconnected.
    room.localParticipant.identity = MALLORY
    sfu.reconnectGate = undefined
    release()
    await expect(pending).rejects.toBeInstanceOf(PublishRefusedError)
    expect(sfu.publishLog.filter(entry => entry.live)).toEqual([])
    expect(sfu.published).toEqual([])
    room.emit(RoomEvent.Reconnected)
    expect(engine.state).toMatchObject({ error: 'unexpected_own_identity', state: 'error' })
    expect(sfu.publishLog.filter(entry => entry.live)).toEqual([])
  })

  it('a capture that finishes during a signal reconnect is never published; Reconnected republishes after verifying', async () => {
    const { capture, engine, room, sfu } = await connected()
    capture.hold()
    const pending = engine.setCameraEnabled(true)
    await tick()
    room.emit(RoomEvent.SignalReconnecting)
    capture.open()
    await expect(pending).rejects.toThrow('publish_refused:state_reconnecting')
    expect(sfu.publishLog).toEqual([])
    expect(capture.tracks[0].stopped).toBe(true)
    room.emit(RoomEvent.Reconnected)
    await tick()
    await tick()
    expect(sfu.published.map(p => [p.identity, p.kind])).toEqual([[BOB, 'video']])
    expect(engine.state).toMatchObject({ camera: true, state: 'connected' })
  })

  it('takes down any local track LiveKit publishes that the engine did not publish while allowed', async () => {
    const { engine, room, sfu } = await connected()
    room.emit(RoomEvent.Reconnecting)
    const stray = new FakeLocalTrack('audio')
    await room.localParticipant.publishTrack(stray)
    expect(stray.stopped).toBe(true)
    expect(sfu.published).toEqual([])
    expect(engine.state.state).toBe('reconnecting')
  })
})

describe('T8.8 toggling a source while it is being captured or published', () => {
  for (const kind of ['microphone', 'camera'] as const) {
    const toggle = (engine: CallEngine, enabled: boolean) =>
      kind === 'microphone' ? engine.setMicrophoneEnabled(enabled) : engine.setCameraEnabled(enabled)

    it(`turning the ${kind} off during capture stops the track, publishes nothing and stays off`, async () => {
      const { capture, engine, sfu } = await connected()
      capture.hold()
      const turningOn = toggle(engine, true)
      await tick()
      await toggle(engine, false)
      capture.open()
      await turningOn
      expect(sfu.publishLog).toEqual([])
      expect(capture.tracks[0].stopped).toBe(true)
      expect(engine.state[kind]).toBe(false)
    })

    it(`turning the ${kind} off while publishTrack is pending unpublishes it and stays off`, async () => {
      const { capture, engine, sfu } = await connected()
      let release!: () => void
      sfu.reconnectGate = new Promise(resolve => (release = resolve))
      const turningOn = toggle(engine, true)
      await tick()
      await Promise.all([toggle(engine, false), (sfu.reconnectGate = undefined), release(), turningOn])
      await tick()
      expect(sfu.published).toEqual([])
      expect(capture.tracks[0].stopped).toBe(true)
      expect(engine.state[kind]).toBe(false)
    })
  }

  for (const kind of ['microphone', 'camera'] as const) {
    it(`a stale reconnect restore of the ${kind} that fails never turns off the newer live track`, async () => {
      const { capture, engine, room, sfu } = await connected()
      const toggle = (enabled: boolean) => (kind === 'microphone' ? engine.setMicrophoneEnabled(enabled) : engine.setCameraEnabled(enabled))
      await toggle(true)
      const restore = capture.holdNext()
      room.emit(RoomEvent.Reconnecting)
      room.emit(RoomEvent.Reconnected) // schedules the restore; its capture is held
      await tick()
      await toggle(false)
      await toggle(true) // a newer generation: captured and published live
      expect(engine.state[kind]).toBe(true)
      restore.reject(Object.assign(new Error('device busy'), { name: 'NotReadableError' }))
      await tick()
      await tick()
      expect(engine.state[kind]).toBe(true)
      expect(sfu.published).toHaveLength(1)
      expect(sfu.published[0].track.stopped).toBe(false)
    })
  }

  it('off then on during one capture ends with exactly one live published track', async () => {
    const { capture, engine, sfu } = await connected()
    capture.hold()
    const first = engine.setMicrophoneEnabled(true)
    await tick()
    await engine.setMicrophoneEnabled(false)
    const second = engine.setMicrophoneEnabled(true)
    capture.open()
    await Promise.all([first, second])
    expect(sfu.published).toHaveLength(1)
    expect(capture.tracks.map(t => t.stopped)).toEqual([true, false])
    expect(engine.state.microphone).toBe(true)
  })
})

describe('T8.5 fail-closed cryptor errors (engine policy, worker provenance)', () => {
  it('a known remote’s cryptor error stops only that participant; a fresh key recovers it with live media', async () => {
    const { engine, publication, remote, room, sfu, worker } = await withAlice()
    worker.emitError(ALICE)
    expect(sfu.forwarded.size).toBe(0)
    expect(publication.track?.stopped).toBe(true)
    expect(view(engine.state, ALICE)).toEqual({ identity: ALICE, status: 'encryption_error', tracks: [] })
    expect(engine.state.state).toBe('connected')
    const revoked = publication.track!
    expect(revoked.mediaStreamTrack.readyState).toBe('live')
    await engine.installKey({ keyBytes: key(), keyIndex: 1, participantIdentity: ALICE })
    // Ready, but the revoked track is never exposed again and not re-requested until the SFU drops it.
    expect(view(engine.state, ALICE)).toMatchObject({ status: 'ready', tracks: [] })
    expect(publication.isDesired).toBe(false)
    // LiveKit's real order (RemoteTrackPublication.ts setTrack): TrackUnsubscribed is emitted while
    // `publication.track` is still the revoked track, which is cleared right after.
    room.emit(RoomEvent.TrackUnsubscribed, revoked, publication, remote)
    expect(publication.isDesired).toBe(false)
    publication.serverUnsubscribed()
    await Promise.resolve()
    // The fresh subscription brings a new RemoteTrack on the reused receiver: live, playable, exposed.
    const recovered = publication.track!
    expect(recovered).not.toBe(revoked)
    expect(recovered.mediaStreamTrack).toBe(revoked.mediaStreamTrack)
    expect(recovered.mediaStreamTrack.readyState).not.toBe('ended')
    room.emit(RoomEvent.TrackSubscribed, recovered, publication, remote)
    expect(view(engine.state, ALICE)).toEqual({ identity: ALICE, status: 'ready', tracks: [recovered] })
    expect(sfu.forwarded.has(publication.trackSid)).toBe(true)
  })

  it('a TrackUnsubscribed decision deferred to a microtask never acts after the call ended', async () => {
    const { engine, publication, remote, room, worker } = await withAlice()
    worker.emitError(ALICE)
    const revoked = publication.track!
    await engine.installKey({ keyBytes: key(), keyIndex: 1, participantIdentity: ALICE })
    room.emit(RoomEvent.TrackUnsubscribed, revoked, publication, remote)
    publication.serverUnsubscribed()
    const ending = engine.disconnect() // synchronously ends the call before the microtask runs
    await Promise.resolve()
    await ending
    expect(publication.isDesired).toBe(false)
    expect(publication.track).toBeUndefined()
    expect(engine.state).toMatchObject({ participants: [], state: 'ended' })
  })

  it('a worker-wide error (no participant) is fatal at once, even with a capture pending', async () => {
    const { capture, engine, room, sfu, worker } = await withAlice()
    capture.hold()
    const pending = engine.setMicrophoneEnabled(true)
    await tick()
    worker.emitError(undefined)
    expect(engine.state).toMatchObject({ error: 'worker_error', participants: [], state: 'error' })
    expect(worker.terminated).toBe(true)
    expect(room.disconnects).toBe(1)
    capture.open()
    await expect(pending).rejects.toBeInstanceOf(PublishRefusedError)
    expect(sfu.publishLog).toEqual([])
  })

  it('a worker crash is fatal', async () => {
    const { engine, worker } = await connected()
    worker.crash()
    expect(engine.state).toMatchObject({ error: 'worker_error', state: 'error' })
  })

  it('an own-sender error and an unknown participant’s error are fatal', async () => {
    const own = await connected()
    own.worker.emitError(BOB)
    expect(own.engine.state).toMatchObject({ error: 'cryptor_error', state: 'error' })

    const unknown = await withAlice()
    unknown.worker.emitError('@nobody:atumplatform.com:X')
    expect(unknown.engine.state).toMatchObject({ error: 'cryptor_error', state: 'error' })
  })

  it('a late error from an explicitly departed participant is ignored', async () => {
    const left = await withAlice()
    left.room.leave(ALICE)
    left.worker.emitError(ALICE)
    expect(left.engine.state.state).toBe('connected')

    const removed = await withAlice()
    removed.engine.setAuthorizedIdentities([])
    removed.room.leave(ALICE)
    removed.worker.emitError(ALICE)
    expect(removed.engine.state.state).toBe('connected')
  })
})

describe('T8.6/T8.7 terminal cleanup invalidates in-flight key imports', () => {
  for (const [name, end] of [
    ['disconnect()', (ctx: Awaited<ReturnType<typeof connected>>) => ctx.engine.disconnect()],
    ['a fatal worker error', (ctx: Awaited<ReturnType<typeof connected>>) => ctx.worker.emitError(undefined)]
  ] as const) {
    it(`a first key import still in flight when ${name} ends the call is never installed`, async () => {
      const ctx = await connected()
      const { engine, room, worker } = ctx
      engine.setAuthorizedIdentities([ALICE])
      const { port1, port2 } = new MessageChannel()
      engine.consumeKeyPort(port2)
      const seen: Array<string | undefined> = []
      engine.keyProvider.on(KeyProviderEvent.SetKey, info => seen.push(info.participantIdentity))
      const subtle = globalThis.crypto.subtle
      const realImport = subtle.importKey.bind(subtle)
      let release!: () => void
      const held = new Promise<void>(resolve => (release = resolve))
      subtle.importKey = (async (...args: Parameters<SubtleCrypto['importKey']>) => {
        await held

        return realImport(...args)
      }) as SubtleCrypto['importKey']

      try {
        const install = engine.installKey({ keyBytes: key(), keyIndex: 0, participantIdentity: ALICE })
        await tick()
        const ending = end(ctx)
        const terminal = engine.state
        expect(terminal.state).not.toBe('connected')
        release()
        await ending
        expect(await install).toBe(false)
        await engine.dispose()
        expect(engine.keyProvider.hasKey(ALICE)).toBe(false)
        expect(seen).not.toContain(ALICE)
        expect(engine.state).toBe(terminal)
        expect(room.totalListeners()).toBe(0)
        expect(worker.listenerCount()).toBe(0)
        expect(worker.terminated).toBe(true)
      } finally {
        subtle.importKey = realImport
        port1.close()
      }
    })
  }
})

describe('T8.8 devices, mute and camera, reconnect, teardown', () => {
  it('enumerates and switches devices and tracks device changes and errors', async () => {
    const devices = [{ deviceId: 'mic-2', kind: 'audioinput' }] as MediaDeviceInfo[]
    const sfu = new FakeSfu()
    let room!: FakeRoom
    const capture = new FakeCapture()

    const engine = new CallEngine({
      createLocalTrack: capture.create,
      createRoom: () => (room = new FakeRoom(sfu)).asRoom(),
      createWorker: () => new FakeWorker().asWorker(),
      expectedIdentity: BOB,
      expectedRoom: ROOM,
      getLocalDevices: async kind => devices.filter(d => d.kind === kind)
    })

    expect(await engine.listDevices('audioinput')).toEqual(devices)
    expect(await engine.listDevices('videoinput')).toEqual([])
    await engine.connect('ws://sfu.test', makeToken(BOB))
    expect(await engine.switchDevice('audioinput', 'mic-2')).toBe(true)
    expect(await engine.switchDevice('audiooutput', 'speaker-1')).toBe(true)
    expect(room.switched).toEqual([
      ['audioinput', 'mic-2'],
      ['audiooutput', 'speaker-1']
    ])
    expect(engine.state.activeDevices).toEqual({ audioinput: 'mic-2', audiooutput: 'speaker-1' })
    room.emit(RoomEvent.ActiveDeviceChanged, 'videoinput', 'cam-9')
    room.emit(RoomEvent.MediaDevicesChanged)
    room.emit(RoomEvent.MediaDevicesError, Object.assign(new Error('denied'), { name: 'NotAllowedError' }))
    expect(engine.state).toMatchObject({ activeDevices: { videoinput: 'cam-9' }, deviceError: 'NotAllowedError', devicesVersion: 1 })
    await engine.dispose()
  })

  it('mutes, unmutes and toggles the camera through the gate; unmuting captures and publishes a fresh track', async () => {
    const { capture, engine, sfu } = await connected()
    await engine.setMicrophoneEnabled(true)
    await engine.setMicrophoneEnabled(false)
    await engine.setCameraEnabled(true)
    await engine.setCameraEnabled(false)
    await engine.setMicrophoneEnabled(true)
    expect(sfu.publishLog.map(p => p.kind)).toEqual(['audio', 'video', 'audio'])
    expect(sfu.published.map(p => p.kind)).toEqual(['audio'])
    expect(capture.tracks.map(t => t.stopped)).toEqual([true, true, false])
    expect(engine.state).toMatchObject({ camera: false, microphone: true })
  })

  it('shows reconnecting with media kept, re-checks identity on reconnect, and ends on disconnect', async () => {
    const { engine, room, sfu } = await withAlice()
    const states: string[] = []
    engine.subscribe(snapshot => states.push(snapshot.state))
    room.emit(RoomEvent.Reconnecting)
    expect(engine.state.state).toBe('reconnecting')
    expect(sfu.forwarded.size).toBe(1)
    room.emit(RoomEvent.Reconnected)
    expect(engine.state.state).toBe('connected')
    room.emit(RoomEvent.Reconnecting)
    room.localParticipant.identity = MALLORY
    room.emit(RoomEvent.Reconnected)
    expect(engine.state).toMatchObject({ error: 'unexpected_own_identity', state: 'error' })
    expect(states).toContain('reconnecting')

    const other = await connected()
    other.room.emit(RoomEvent.Disconnected, 'SERVER_SHUTDOWN')
    expect(other.engine.state).toMatchObject({ endReason: 'SERVER_SHUTDOWN', state: 'ended' })
    await other.engine.dispose()
    expect(other.engine.keyProvider.installedIdentities()).toEqual([])
  })

  it('dispose during a slow connect never reaches connected and leaves no listener', async () => {
    const { engine, room, worker } = setup()
    let release!: () => void
    room.connectGate = new Promise(resolve => (release = resolve))
    const pending = engine.connect('ws://sfu.test', makeToken(BOB))
    await tick()
    const disposed = engine.dispose()
    expect(engine.state.state).toBe('ended')
    release()
    await Promise.all([pending, disposed])
    await new Promise(resolve => setTimeout(resolve, 150))
    expect(engine.state.state).toBe('ended')
    expect(room.totalListeners()).toBe(0)
    expect(worker.listenerCount()).toBe(0)
  })

  it('a disconnect while connecting reports connect_failed, not an ended call', async () => {
    const { engine, room } = setup()
    let release!: () => void
    room.connectGate = new Promise(resolve => (release = resolve))
    const pending = engine.connect('ws://sfu.test', makeToken(BOB))
    await tick()
    room.emit(RoomEvent.Disconnected, 'SIGNAL_CLOSE')
    release()
    await pending
    expect(engine.state).toMatchObject({ error: 'connect_failed', state: 'error' })
  })

  it('dispose leaves no listener on the room or worker, closes the key port and is idempotent', async () => {
    const { engine, room, worker } = await connected()
    const { port1, port2 } = new MessageChannel()
    const handle = engine.consumeKeyPort(port2)
    expect(room.totalListeners()).toBeGreaterThan(0)
    let notified = 0
    engine.subscribe(() => notified++)
    const first = engine.dispose()
    const second = engine.dispose()
    await Promise.all([first, second])
    expect(room.totalListeners()).toBe(0)
    expect(worker.listenerCount()).toBe(0)
    expect(worker.terminated).toBe(true)
    expect(room.disposed).toBe(true)
    expect(engine.state).toMatchObject({ participants: [], state: 'ended' })
    expect(engine.keyProvider.listenerCount(KeyProviderEvent.SetKey)).toBe(0)
    port1.postMessage({ identities: [ALICE], kind: 'members' })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(handle.dropped).toBe(0)
    const after = notified
    room.emit(RoomEvent.Reconnecting)
    expect(notified).toBe(after)
    await expect(engine.connect('ws://sfu.test', makeToken(BOB))).rejects.toThrow('call_engine_not_idle')
    port1.close()
  })
})

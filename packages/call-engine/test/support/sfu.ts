/**
 * Test support: the transport seam. Headless Node has no WebRTC and no SFU, so two things are
 * stood in for: the SFU's signalling (which identity it assigns, who else is in the room, what it
 * forwards) and media capture/publishing (recorded as "tracks the SFU sees").
 *
 * - `realRoom` keeps livekit-client's real `Room`, real E2EEManager, the engine's real
 *   per-participant key provider and LiveKit's real E2EE worker; only `connect`,
 *   `localParticipant.publishTrack/unpublishTrack` and capture are replaced.
 * - `FakeRoom` is a deterministic Room double for remote-participant, reconnect and device
 *   scenarios that a real Room can only reach through a live SFU. Its local publications and its
 *   remote publications follow livekit-client 2.26.2 where the engine depends on the detail:
 *   `unpublishTrack` drops the publication before its first await (LocalParticipant.ts), a full
 *   reconnect republishes existing publications before `Reconnected` (CoreRoom.ts:1833-1867), and
 *   `setSubscribed(false)` only requests an unsubscribe while `track` stays attached
 *   (RemoteTrackPublication.ts:54-78).
 */
import { EventEmitter } from 'node:events'

import type { LocalTrack } from 'livekit-client'
import { Room, RoomEvent } from 'livekit-client'

import type { EngineRoom, MediaKind } from '../../src/engine'
import type { ParticipantKeyProvider } from '../../src/key-provider'

import type { NodeE2EEWorker } from './e2ee-worker'

export const ROOM = '!room:atumplatform.com'

export class FakeSfu {
  /** Tracks currently published to the SFU. */
  readonly published: Array<{ identity: string; kind: string; track: FakeLocalTrack }> = []
  /** Every publish the SFU ever received, in order; `live` is false for a track already stopped. */
  readonly publishLog: Array<{ identity: string; kind: string; live: boolean }> = []
  /** While set, a publish waits like LiveKit's does on its reconnect future (LocalParticipant.ts:1010). */
  reconnectGate?: Promise<void>
  /** When set, the SFU assigns this identity instead of the token's. */
  assignIdentity?: string
  /** Remote tracks the SFU forwards to the local client (subscriptions it has acted on). */
  readonly forwarded = new Set<string>()
}

export class FakeLocalTrack {
  stopped = false
  readonly stop = () => {
    this.stopped = true
  }

  constructor(readonly kind: string) {}

  asTrack() {
    return this as unknown as LocalTrack
  }
}

/** Capture that can be held open, to race teardown against getUserMedia. */
export class FakeCapture {
  readonly tracks: FakeLocalTrack[] = []
  private gate?: Promise<void>
  private release?: () => void

  hold() {
    this.gate = new Promise(resolve => (this.release = resolve))
  }

  open() {
    this.release?.()
    this.gate = undefined
  }

  private next?: { promise: Promise<void>; reject: (error: Error) => void; resolve: () => void }

  /** Holds only the next capture; the handle resolves or fails (e.g. NotReadableError) that one. */
  holdNext() {
    let resolve!: () => void
    let reject!: (error: Error) => void
    const promise = new Promise<void>((res, rej) => ((resolve = res), (reject = rej)))
    this.next = { promise, reject, resolve }

    return { reject, resolve }
  }

  readonly create = async (kind: MediaKind) => {
    const next = this.next
    this.next = undefined
    await next?.promise
    await this.gate
    const track = new FakeLocalTrack(kind === 'microphone' ? 'audio' : 'video')
    this.tracks.push(track)

    return track.asTrack()
  }
}

/** Web-Worker-shaped double for engine-policy tests: records listeners, emits worker errors. */
export class FakeWorker {
  terminated = false
  onmessage: unknown = null
  onerror: unknown = null
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>()

  addEventListener(type: string, listener: (event: unknown) => void) {
    this.listeners.set(type, (this.listeners.get(type) ?? new Set()).add(listener))
  }

  removeEventListener(type: string, listener: (event: unknown) => void) {
    this.listeners.get(type)?.delete(listener)
  }

  /** Messages the engine posted to the worker (e.g. LiveKit's `removeTransform`). */
  readonly posted: unknown[] = []

  postMessage(message: unknown) {
    this.posted.push(message)
  }

  terminate() {
    this.terminated = true
  }

  /** A cryptor error as LiveKit's worker posts it; no identity is a worker-wide error. */
  emitError(participantIdentity?: string) {
    for (const listener of this.listeners.get('message') ?? []) {
      listener({ data: { data: { error: { message: 'InvalidKey' }, participantIdentity }, kind: 'error' } })
    }
  }

  crash() {
    for (const listener of this.listeners.get('error') ?? []) {
      listener({ type: 'error' })
    }
  }

  listenerCount() {
    return [...this.listeners.values()].reduce((sum, set) => sum + set.size, 0)
  }

  asWorker() {
    return this as unknown as Worker
  }
}

const tokenSub = (token: string) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sub as string

export function makeToken(sub: string, room = ROOM) {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')

  return `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub, video: { room, roomJoin: true } })}.sig`
}

/** E2EE needs the insertable-streams API that WebRTC provides in Chromium/Electron. */
export function installInsertableStreamsShim() {
  const g = globalThis as Record<string, unknown>
  g.window ??= { RTCRtpSender: class { createEncodedStreams() {} } }
}

/** Local publishing recorded by the SFU; publications drop synchronously on unpublish. */
function recordPublishing(local: { identity: string; trackPublications: Map<string, unknown> }, sfu: FakeSfu, emit: (pub: unknown) => void) {
  return {
    publishTrack: async (track: FakeLocalTrack) => {
      await Promise.resolve()
      await sfu.reconnectGate
      const publication = { kind: track.kind, track, trackSid: `TR_${sfu.publishLog.length}` }
      local.trackPublications.set(publication.trackSid, publication)
      sfu.published.push({ identity: local.identity, kind: track.kind, track })
      sfu.publishLog.push({ identity: local.identity, kind: track.kind, live: !track.stopped })
      emit(publication)

      return publication
    },
    unpublishTrack: async (track: FakeLocalTrack) => {
      for (const [sid, publication] of local.trackPublications) {
        if ((publication as { track: unknown }).track === track) {
          local.trackPublications.delete(sid)
        }
      }

      const index = sfu.published.findIndex(entry => entry.track === track)

      if (index >= 0) {
        sfu.published.splice(index, 1)
      }

      await Promise.resolve()
    }
  }
}

export function realRoom(keyProvider: ParticipantKeyProvider, worker: NodeE2EEWorker | Worker, sfu: FakeSfu): Room {
  installInsertableStreamsShim()
  const room = new Room({ encryption: { keyProvider, worker: worker as Worker } })
  const local = room.localParticipant

  Object.assign(room, {
    connect: async (_url: string, token: string) => {
      local.identity = sfu.assignIdentity ?? tokenSub(token)
      room.emit(RoomEvent.Connected)
    }
  })
  Object.assign(
    local,
    recordPublishing(local as unknown as { identity: string; trackPublications: Map<string, unknown> }, sfu, publication =>
      room.emit(RoomEvent.LocalTrackPublished, publication as never, local)
    )
  )

  return room
}

export class FakeRemoteTrack {
  detached = false
  stopped = false
  readonly mediaStreamID: string
  /** The receiver's MediaStreamTrack; LiveKit's RemoteTrack.stop() only disables it. */
  readonly mediaStreamTrack: { readyState: 'ended' | 'live'; stop(): void }
  readonly detach = () => {
    this.detached = true
  }

  readonly stop = () => {
    this.stopped = true
  }

  /** `receiver` is reused when WebRTC reuses the transceiver for a later subscription. */
  constructor(
    readonly sid: string,
    receiver?: FakeRemoteTrack['mediaStreamTrack']
  ) {
    this.mediaStreamID = `MS_${sid}`
    this.mediaStreamTrack = receiver ?? {
      readyState: 'live',
      stop() {
        this.readyState = 'ended'
      }
    }
  }
}

export class FakePublication {
  isDesired = false
  track?: FakeRemoteTrack
  private receiver?: FakeRemoteTrack['mediaStreamTrack']

  constructor(
    private readonly sfu: FakeSfu,
    readonly trackSid: string,
    public isEncrypted = true
  ) {}

  get isSubscribed() {
    return this.isDesired && this.track !== undefined
  }

  /** Like livekit-client: a request to the SFU; on unsubscribe the track stays until it replies. */
  setSubscribed(subscribed: boolean) {
    this.isDesired = subscribed

    if (subscribed) {
      this.sfu.forwarded.add(this.trackSid)
      this.track ??= new FakeRemoteTrack(this.trackSid, this.receiver)
      this.receiver = this.track.mediaStreamTrack
    } else {
      this.sfu.forwarded.delete(this.trackSid)
    }
  }

  /** The SFU's unsubscribe reply arrives. */
  serverUnsubscribed() {
    this.track = undefined
  }
}

export class FakeRemote {
  readonly trackPublications = new Map<string, FakePublication>()

  constructor(readonly identity: string) {}
}

interface FakeLocal {
  identity: string
  isE2EEEnabled: boolean
  publishTrack: (track: FakeLocalTrack) => Promise<unknown>
  trackPublications: Map<string, { track: FakeLocalTrack }>
  unpublishTrack: (track: FakeLocalTrack) => Promise<void>
}

export class FakeRoom extends EventEmitter {
  isE2EEEnabled = false
  /** false: the worker never confirms encryption. */
  workerConfirms = true
  /** The RTC engine: its participant-update event is how publication info changes arrive. */
  readonly engine = new EventEmitter()
  readonly remoteParticipants = new Map<string, FakeRemote>()
  readonly switched: Array<[MediaDeviceKind, string]> = []
  readonly active: Partial<Record<MediaDeviceKind, string>> = {}
  disconnects = 0
  disposed = false
  /** When set, `connect` waits for it: a slow SFU. */
  connectGate?: Promise<void>
  readonly localParticipant: FakeLocal

  constructor(readonly sfu: FakeSfu) {
    super()
    const local = { identity: '', isE2EEEnabled: false, trackPublications: new Map() } as FakeLocal
    Object.assign(local, recordPublishing(local, sfu, publication => this.emit(RoomEvent.LocalTrackPublished, publication, local)))
    this.localParticipant = local
  }

  async setE2EEEnabled(enabled: boolean) {
    this.localParticipant.isE2EEEnabled = enabled

    if (this.workerConfirms) {
      queueMicrotask(() => {
        this.isE2EEEnabled = enabled
        this.emit(RoomEvent.ParticipantEncryptionStatusChanged, enabled, this.localParticipant)
      })
    }
  }

  async connect(_url: string, token: string) {
    await this.connectGate
    this.localParticipant.identity = this.sfu.assignIdentity ?? tokenSub(token)
  }

  async disconnect() {
    this.disconnects += 1

    for (const { track } of [...this.sfu.published]) {
      await this.localParticipant.unpublishTrack(track)
    }
  }

  async dispose() {
    this.disposed = true
  }

  async switchActiveDevice(kind: MediaDeviceKind, deviceId: string) {
    this.switched.push([kind, deviceId])
    this.active[kind] = deviceId

    return true
  }

  getActiveDevice(kind: MediaDeviceKind) {
    return this.active[kind]
  }

  /**
   * A full reconnect as CoreRoom.ts:1833-1867 runs it: `Reconnecting`, the new join response (which
   * may assign another identity), every existing publication republished, then `Reconnected`.
   */
  async fullReconnect(assignedIdentity = this.localParticipant.identity) {
    this.emit(RoomEvent.Reconnecting)
    this.localParticipant.identity = assignedIdentity

    for (const { track } of [...this.localParticipant.trackPublications.values()]) {
      await this.localParticipant.unpublishTrack(track)
      await this.localParticipant.publishTrack(track)
    }

    this.emit(RoomEvent.Reconnected)
  }

  /** A participant joins the SFU room and publishes tracks. */
  join(identity: string, tracks: Array<{ encrypted?: boolean; sid: string }> = [{ sid: `${identity}/cam` }]) {
    const remote = new FakeRemote(identity)

    for (const track of tracks) {
      remote.trackPublications.set(track.sid, new FakePublication(this.sfu, track.sid, track.encrypted ?? true))
    }

    this.remoteParticipants.set(identity, remote)
    this.emit(RoomEvent.ParticipantConnected, remote)

    for (const publication of remote.trackPublications.values()) {
      this.emit(RoomEvent.TrackPublished, publication, remote)
    }

    return remote
  }

  leave(identity: string) {
    const remote = this.remoteParticipants.get(identity)
    this.remoteParticipants.delete(identity)

    for (const publication of remote?.trackPublications.values() ?? []) {
      this.sfu.forwarded.delete(publication.trackSid)
    }

    this.emit(RoomEvent.ParticipantDisconnected, remote)
  }

  totalListeners() {
    const count = (emitter: EventEmitter) => emitter.eventNames().reduce((sum, name) => sum + emitter.listenerCount(name), 0)

    return count(this) + count(this.engine)
  }

  asRoom(): EngineRoom {
    return this as unknown as EngineRoom
  }
}

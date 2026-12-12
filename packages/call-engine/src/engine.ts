/**
 * The call engine of the UI window (plan §3.1, §3.8, §5.1; addendum §6 F-5/F-6). It owns one
 * livekit-client Room, its E2EE worker and its key provider, and enforces:
 *
 * - F-5: a track is captured, then published only if, at that synchronous moment, the call is
 *   connected, the SFU-assigned identity is the expected one, the E2EE worker has confirmed local
 *   encryption and our own key is installed. Anything that flips while publishing takes the track
 *   down. LiveKit republishes existing tracks on a full reconnect before `Reconnected`
 *   (CoreRoom.ts:1833-1867), so local tracks are unpublished on `Reconnecting` and republished only
 *   after `Reconnected` passes the same checks.
 * - Three-way identity agreement + F-6: a remote track is subscribed (so decoded) and exposed only
 *   while its participant's SFU identity is authorized, keyed for exactly that identity, and the
 *   publication is encrypted. Losing any of them stops and detaches the local track at once (the
 *   unsubscribe itself is only a request to the SFU, RemoteTrackPublication.ts:54-78).
 * - Fail closed: worker-wide, own-sender and unknown-participant cryptor errors are fatal; a known
 *   remote's error stops that remote; only a participant that has explicitly departed is ignored.
 * - One terminal path for hang-up, every fatal error and dispose: the gate closes synchronously, key
 *   ingress closes, every listener detaches, in-flight key imports are invalidated, the worker is
 *   terminated and every key shredded.
 *
 * No Matrix runtime code: keys and authorized identities arrive through `installKey` and
 * `setAuthorizedIdentities` (or the MessagePort consumer in key-channel.ts).
 */
import {
  createLocalAudioTrack,
  createLocalVideoTrack,
  type LocalTrack,
  type LocalTrackPublication,
  type RemoteTrack,
  type RemoteTrackPublication,
  Room,
  RoomEvent
} from 'livekit-client'

import { identitiesAgree, readTokenClaims } from './identity'
import { consumeKeyPort, type KeyChannelHandle, type KeyPort, type KeyUpdate } from './key-channel'
import { ParticipantKeyProvider } from './key-provider'

/** The part of livekit-client's `Room` the engine uses. A real `Room` satisfies it. */
export type EngineRoom = Pick<
  Room,
  | 'connect'
  | 'disconnect'
  | 'dispose'
  | 'engine'
  | 'getActiveDevice'
  | 'isE2EEEnabled'
  | 'localParticipant'
  | 'off'
  | 'on'
  | 'remoteParticipants'
  | 'setE2EEEnabled'
  | 'switchActiveDevice'
>

export type CallState = 'connected' | 'connecting' | 'ended' | 'error' | 'idle' | 'reconnecting'

export type CallErrorReason =
  | 'connect_failed'
  | 'cryptor_error'
  | 'encryption_disabled'
  | 'encryption_unconfirmed'
  | 'token_identity_mismatch'
  | 'token_malformed'
  | 'token_room_mismatch'
  | 'unexpected_own_identity'
  | 'worker_error'

/** `waiting_for_keys` is the "waiting for encryption keys" tile; it never carries media. */
export type ParticipantStatus = 'encryption_error' | 'ready' | 'waiting_for_keys'

export interface ParticipantView {
  identity: string
  status: ParticipantStatus
  /** Only for `ready` participants, and only encrypted tracks. */
  tracks: RemoteTrack[]
}

export interface CallSnapshot {
  activeDevices: Partial<Record<MediaDeviceKind, string>>
  camera: boolean
  /** Bumped whenever the system's media devices change, so device menus re-enumerate. */
  devicesVersion: number
  deviceError?: string
  endReason?: string
  error?: CallErrorReason
  microphone: boolean
  /** Authorized participants only; anyone else in the SFU room is never listed or decoded. */
  participants: ParticipantView[]
  state: CallState
}

export type MediaKind = 'camera' | 'microphone'

export class PublishRefusedError extends Error {
  constructor(readonly reason: string) {
    super(`publish_refused:${reason}`)
    this.name = 'PublishRefusedError'
  }
}

export interface CallEngineOptions {
  /** Captures a local track; defaults to livekit-client's createLocal{Audio,Video}Track. */
  createLocalTrack?: (kind: MediaKind, deviceId: string | undefined) => Promise<LocalTrack>
  /** Builds the Room around the engine's key provider and worker; defaults to `createLiveKitRoom`. */
  createRoom?: (keyProvider: ParticipantKeyProvider, worker: Worker) => EngineRoom
  /** LiveKit's E2EE worker, built the way the bundler requires (`livekit-client/e2ee-worker`). */
  createWorker: () => Worker
  /** How long the E2EE worker may take to confirm encryption after connect. */
  encryptionTimeoutMs?: number
  /** The participant identity the gate issued for this device: `MXID:deviceID`. */
  expectedIdentity: string
  /** The LiveKit room the token must grant (the Matrix room ID in `direct` mode). */
  expectedRoom: string
  getLocalDevices?: (kind: MediaDeviceKind, requestPermissions: boolean) => Promise<MediaDeviceInfo[]>
}

/** The production Room: frame encryption through the per-participant provider and LiveKit's worker. */
export function createLiveKitRoom(keyProvider: ParticipantKeyProvider, worker: Worker): Room {
  return new Room({ adaptiveStream: true, dynacast: true, encryption: { keyProvider, worker } })
}

type Handler = (...args: never[]) => void
type Outcome = { endReason: string } | { error: CallErrorReason }
const LIVE: ReadonlySet<CallState> = new Set(['connected', 'reconnecting'])
const DEVICE: Record<MediaKind, MediaDeviceKind> = { camera: 'videoinput', microphone: 'audioinput' }
const BREACH: Record<string, CallErrorReason> = { encryption_unconfirmed: 'encryption_disabled', unexpected_own_identity: 'unexpected_own_identity' }

export class CallEngine {
  readonly keyProvider = new ParticipantKeyProvider()
  private readonly worker: Worker
  private readonly room: EngineRoom
  private readonly listeners = new Set<(snapshot: CallSnapshot) => void>()
  private readonly detachers: Array<() => void> = []
  private authorized = new Set<string>()
  private readonly errored = new Set<string>()
  private readonly departed = new Set<string>()
  private readonly ownTracks: Partial<Record<MediaKind, LocalTrack>> = {}
  // What the user last asked for per source, and a generation that every toggle bumps: a capture or
  // publish started for an older generation never publishes or turns the source back on.
  private readonly desired: Record<MediaKind, boolean> = { camera: false, microphone: false }
  private readonly desiredGen: Record<MediaKind, number> = { camera: 0, microphone: 0 }
  private readonly inFlight: Partial<Record<MediaKind, number>> = {}
  private readonly stopped = new WeakSet<object>()
  private snapshot: CallSnapshot = { activeDevices: {}, camera: false, devicesVersion: 0, microphone: false, participants: [], state: 'idle' }
  private channel?: KeyChannelHandle
  private cancelWait?: () => void
  private untapEngine?: () => void
  private tappedEngine?: unknown
  private terminating?: Promise<void>

  constructor(private readonly options: CallEngineOptions) {
    this.worker = options.createWorker()
    this.room = (options.createRoom ?? createLiveKitRoom)(this.keyProvider, this.worker)
    this.attach()
  }

  get state(): CallSnapshot {
    return this.snapshot
  }

  subscribe(listener: (snapshot: CallSnapshot) => void): () => void {
    this.listeners.add(listener)

    return () => this.listeners.delete(listener)
  }

  async connect(url: string, token: string): Promise<void> {
    if (this.snapshot.state !== 'idle') {
      throw new Error('call_engine_not_idle')
    }

    this.update({ state: 'connecting' })
    const claims = readTokenClaims(token)

    if (!claims) {
      return this.terminate({ error: 'token_malformed' })
    }

    if (claims.sub !== this.options.expectedIdentity) {
      return this.terminate({ error: 'token_identity_mismatch' })
    }

    if (!this.options.expectedRoom || claims.room !== this.options.expectedRoom) {
      return this.terminate({ error: 'token_room_mismatch' })
    }

    try {
      await this.room.setE2EEEnabled(true)
      await this.room.connect(url, token, { autoSubscribe: false })
    } catch {
      return this.terminate({ error: 'connect_failed' })
    }

    if (this.current() !== 'connecting') {
      return
    }

    if (!this.ownIdentityOk()) {
      return this.terminate({ error: 'unexpected_own_identity' })
    }

    const confirmed = await this.waitForEncryption()

    if (this.current() !== 'connecting') {
      return
    }

    if (!confirmed) {
      return this.terminate({ error: 'encryption_unconfirmed' })
    }

    this.tapEngine()
    this.update({ state: 'connected' })
    this.evaluate()
  }

  /** Accepts the authorized live-membership identities; anyone dropped loses their keys. */
  setAuthorizedIdentities(identities: readonly string[]): void {
    if (this.terminating) {
      return
    }

    const next = new Set(identities)

    for (const identity of this.authorized) {
      if (!next.has(identity) && identity !== this.options.expectedIdentity) {
        this.errored.delete(identity)
        this.departed.add(identity)
        void this.keyProvider.shred(identity)
      }
    }

    for (const identity of next) {
      this.departed.delete(identity)
    }

    this.authorized = next
    this.evaluate()
  }

  /** Installs a key only for our own identity or an authorized one; zeroes the bytes either way. */
  async installKey({ keyBytes, keyIndex, participantIdentity }: KeyUpdate): Promise<boolean> {
    const own = participantIdentity === this.options.expectedIdentity

    if (this.terminating || (!own && !this.authorized.has(participantIdentity))) {
      keyBytes.fill(0)

      return false
    }

    const installed = await this.keyProvider.setKey(keyBytes, participantIdentity, keyIndex)

    if (installed && !own && !this.authorized.has(participantIdentity)) {
      await this.keyProvider.shred(participantIdentity)

      return false
    }

    if (installed) {
      // A fresh key lets a participant whose decryption failed be tried again, still encrypted.
      this.errored.delete(participantIdentity)
      this.evaluate()
    }

    return installed
  }

  /** Reads keys and memberships from the SDK window's MessagePort until the call ends. */
  consumeKeyPort(port: KeyPort): KeyChannelHandle {
    this.channel?.close()
    this.channel = consumeKeyPort(port, this)

    if (this.terminating) {
      this.channel.close()
    }

    return this.channel
  }

  setMicrophoneEnabled(enabled: boolean): Promise<void> {
    return this.setMedia('microphone', enabled)
  }

  setCameraEnabled(enabled: boolean): Promise<void> {
    return this.setMedia('camera', enabled)
  }

  listDevices(kind: MediaDeviceKind, requestPermissions = false): Promise<MediaDeviceInfo[]> {
    const list = this.options.getLocalDevices ?? ((k, request) => Room.getLocalDevices(k, request))

    return list(kind, requestPermissions)
  }

  async switchDevice(kind: MediaDeviceKind, deviceId: string): Promise<boolean> {
    const switched = await this.room.switchActiveDevice(kind, deviceId)
    this.update({ activeDevices: { ...this.snapshot.activeDevices, [kind]: this.room.getActiveDevice(kind) ?? deviceId } })

    return switched
  }

  /** Hangs up through the terminal path. Idempotent. */
  disconnect(): Promise<void> {
    return this.terminate({ endReason: 'client_initiated' })
  }

  /** Hangs up if needed, then forgets every subscriber. Idempotent. */
  async dispose(): Promise<void> {
    await this.disconnect()
    this.listeners.clear()
  }

  // --- internals ---

  /** The live state, read through a call so TypeScript does not narrow it across awaits. */
  private current(): CallState {
    return this.snapshot.state
  }

  private ownIdentityOk() {
    return this.room.localParticipant.identity === this.options.expectedIdentity
  }

  private encryptionConfirmed() {
    // `room.isE2EEEnabled` is set only when the E2EE worker acknowledges `enable`.
    return this.room.isE2EEEnabled && this.room.localParticipant.isE2EEEnabled
  }

  private publishRefusal(): string | undefined {
    if (this.snapshot.state !== 'connected') {
      return `state_${this.snapshot.state}`
    }

    if (!this.ownIdentityOk()) {
      return 'unexpected_own_identity'
    }

    if (!this.encryptionConfirmed()) {
      return 'encryption_unconfirmed'
    }

    return this.keyProvider.hasKey(this.options.expectedIdentity) ? undefined : 'no_own_key'
  }

  /** Throws when publishing is not allowed now; an identity or encryption breach ends the call. */
  private assertPublishable() {
    const refusal = this.publishRefusal()

    if (refusal && BREACH[refusal]) {
      void this.terminate({ error: BREACH[refusal] })
    }

    if (refusal) {
      throw new PublishRefusedError(refusal)
    }
  }

  private setMedia(kind: MediaKind, enabled: boolean): Promise<void> {
    if (enabled && this.desired[kind] && (this.ownTracks[kind] || this.inFlight[kind] === this.desiredGen[kind])) {
      return Promise.resolve()
    }

    this.desired[kind] = enabled
    this.desiredGen[kind] += 1

    return enabled ? this.publish(kind) : this.unpublish(kind, true)
  }

  private async publish(kind: MediaKind) {
    const generation = this.desiredGen[kind]
    // A user toggle bumps the generation (silently superseding this publish); the call ending does
    // not, so that case still reaches the gate and is refused.
    const superseded = () => this.desiredGen[kind] !== generation

    try {
      this.assertPublishable()
    } catch (error) {
      if (!superseded()) {
        this.desired[kind] = false
      }

      throw error
    }

    this.inFlight[kind] = generation
    let track: LocalTrack

    try {
      const deviceId = this.snapshot.activeDevices[DEVICE[kind]]
      track = await (this.options.createLocalTrack?.(kind, deviceId) ??
        (kind === 'microphone' ? createLocalAudioTrack({ deviceId }) : createLocalVideoTrack({ deviceId })))
    } finally {
      if (this.inFlight[kind] === generation) {
        delete this.inFlight[kind]
      }
    }

    // Toggled while capturing (or already published again): never publish this track.
    if (superseded() || this.ownTracks[kind]) {
      track.stop()

      return
    }

    try {
      // No await between this check and publishTrack: nothing can flip in between.
      this.assertPublishable()
    } catch (error) {
      track.stop()
      throw error
    }

    this.ownTracks[kind] = track

    try {
      await this.room.localParticipant.publishTrack(track)
    } catch (error) {
      await this.unpublish(kind, false, track)
      throw error
    }

    if (superseded()) {
      await this.unpublish(kind, false, track)

      return
    }

    const refusal = this.ownTracks[kind] === track ? this.publishRefusal() : 'call_changed_during_publish'

    if (refusal) {
      await this.unpublish(kind, false, track)
      throw new PublishRefusedError(refusal)
    }

    this.update({ [kind]: true })
  }

  private async unpublish(kind: MediaKind, byUser: boolean, track = this.ownTracks[kind]) {
    if (byUser) {
      this.update({ [kind]: false })
    }

    if (this.ownTracks[kind] === track) {
      delete this.ownTracks[kind]
    }

    if (track) {
      track.stop()
      // LiveKit drops the publication synchronously, before its first await (LocalParticipant.ts).
      await this.room.localParticipant.unpublishTrack(track, true).catch(() => undefined)
    }
  }

  private waitForEncryption(): Promise<boolean> {
    if (this.encryptionConfirmed()) {
      return Promise.resolve(true)
    }

    return new Promise(resolve => {
      const finish = (confirmed: boolean) => {
        clearTimeout(timer)
        this.room.off(RoomEvent.ParticipantEncryptionStatusChanged, onStatus)
        this.cancelWait = undefined
        resolve(confirmed)
      }

      const onStatus = () => this.encryptionConfirmed() && finish(true)
      const timer = setTimeout(() => finish(false), this.options.encryptionTimeoutMs ?? 5000)
      this.room.on(RoomEvent.ParticipantEncryptionStatusChanged, onStatus)
      this.cancelWait = () => finish(false)
    })
  }

  /**
   * Worker errors carry the participant identity; livekit-client drops it when that participant has
   * left (E2eeManager.ts onWorkerMessage), so the engine reads the worker's own messages.
   */
  private onCryptorError(identity: unknown) {
    const remote = typeof identity === 'string' && identity !== '' && identity !== this.options.expectedIdentity

    // Known: in the SFU room, or an authorized membership (its track may not be listed yet).
    if (remote && (this.room.remoteParticipants.has(identity) || this.authorized.has(identity))) {
      this.errored.add(identity)
      this.evaluate()
    } else if (!(remote && this.departed.has(identity))) {
      void this.terminate({ error: identity ? 'cryptor_error' : 'worker_error' })
    }
  }

  private attach() {
    const on = (event: RoomEvent, handler: Handler) => {
      this.room.on(event as RoomEvent.Connected, handler as () => void)
      this.detachers.push(() => this.room.off(event as RoomEvent.Connected, handler as () => void))
    }

    const onWorkerMessage = (event: MessageEvent) => {
      const message = event.data as { data?: { participantIdentity?: unknown }; kind?: string } | undefined

      if (message?.kind === 'error') {
        this.onCryptorError(message.data?.participantIdentity)
      }
    }

    const onWorkerCrash = () => void this.terminate({ error: 'worker_error' })
    this.worker.addEventListener('message', onWorkerMessage)
    this.worker.addEventListener('error', onWorkerCrash)
    this.worker.addEventListener('messageerror', onWorkerCrash)
    this.detachers.push(() => {
      this.worker.removeEventListener('message', onWorkerMessage)
      this.worker.removeEventListener('error', onWorkerCrash)
      this.worker.removeEventListener('messageerror', onWorkerCrash)
    })

    on(RoomEvent.ParticipantEncryptionStatusChanged, ((enabled: boolean, participant?: { identity: string }) => {
      if (!enabled && participant?.identity === this.room.localParticipant.identity && LIVE.has(this.snapshot.state)) {
        void this.terminate({ error: 'encryption_disabled' })
      }
    }) as Handler)
    on(RoomEvent.ParticipantDisconnected, ((participant?: { identity: string }) => {
      if (participant && participant.identity !== this.options.expectedIdentity && this.authorized.has(participant.identity)) {
        this.departed.add(participant.identity)
      }

      this.evaluate()
    }) as Handler)

    for (const event of [
      RoomEvent.ParticipantConnected,
      RoomEvent.TrackPublished,
      RoomEvent.TrackUnpublished,
      RoomEvent.TrackSubscribed,
      RoomEvent.TrackUnsubscribed
    ]) {
      on(event, () => this.evaluate())
    }

    // LiveKit emits TrackUnsubscribed before it clears `publication.track` (RemoteTrackPublication.ts
    // setTrack): decide again once it is cleared, so a revoked track can be re-requested.
    on(RoomEvent.TrackUnsubscribed, () => queueMicrotask(() => !this.terminating && this.evaluate()))

    // Only tracks this engine published while allowed may stay up, e.g. never LiveKit's republish.
    on(RoomEvent.LocalTrackPublished, ((publication: LocalTrackPublication) => {
      const track = publication.track
      const refusal = this.publishRefusal()

      if (track && (refusal || !Object.values(this.ownTracks).includes(track))) {
        track.stop()
        void this.room.localParticipant.unpublishTrack(track, true).catch(() => undefined)
      }

      if (refusal && BREACH[refusal]) {
        void this.terminate({ error: BREACH[refusal] })
      }
    }) as Handler)

    // A signal resume or restart releases pending publishes (LocalParticipant.ts:277-298, :1010)
    // before the Room emits `Reconnected`, so the gate closes on either kind of reconnect.
    const reconnecting = () => {
      if (this.snapshot.state === 'connected') {
        this.update({ state: 'reconnecting' })

        for (const kind of Object.keys(this.ownTracks) as MediaKind[]) {
          void this.unpublish(kind, false)
        }
      }
    }

    on(RoomEvent.Reconnecting, reconnecting)
    on(RoomEvent.SignalReconnecting, reconnecting)
    on(RoomEvent.Reconnected, () => {
      if (this.snapshot.state !== 'reconnecting') {
        return
      }

      if (!this.ownIdentityOk()) {
        void this.terminate({ error: 'unexpected_own_identity' })
      } else if (!this.encryptionConfirmed()) {
        void this.terminate({ error: 'encryption_disabled' })
      } else {
        this.tapEngine()
        this.update({ state: 'connected' })
        this.evaluate()

        for (const kind of ['microphone', 'camera'] as const) {
          const generation = this.desiredGen[kind]

          if (this.desired[kind] && !this.ownTracks[kind] && this.inFlight[kind] !== generation) {
            // A failed restore turns the source off only if no newer toggle has superseded it.
            this.publish(kind).catch(() => this.desiredGen[kind] === generation && this.update({ [kind]: false }))
          }
        }
      }
    })
    on(RoomEvent.Disconnected, ((reason?: unknown) => {
      void this.terminate(this.snapshot.state === 'connecting' ? { error: 'connect_failed' } : { endReason: String(reason ?? 'unknown') })
    }) as Handler)
    on(RoomEvent.MediaDevicesChanged, () => this.update({ devicesVersion: this.snapshot.devicesVersion + 1 }))
    on(RoomEvent.ActiveDeviceChanged, ((kind: MediaDeviceKind, deviceId: string) =>
      this.update({ activeDevices: { ...this.snapshot.activeDevices, [kind]: deviceId } })) as Handler)
    on(RoomEvent.MediaDevicesError, ((error: Error) => this.update({ deviceError: error?.name || 'media_device_error' })) as Handler)
  }

  /**
   * A publication's encryption flag changes only inside `RemoteParticipant.updateInfo`
   * (RemoteParticipant.ts:347-368), which emits no room event; the engine's participant-update
   * event (applied by the Room's own handler first) is the only signal, so decisions re-run on it.
   */
  private tapEngine() {
    const engine = this.room.engine as unknown as { off(e: string, l: () => void): void; on(e: string, l: () => void): void } | undefined

    if (!engine?.on || engine === this.tappedEngine) {
      return
    }

    this.untapEngine?.()
    const onUpdate = () => this.evaluate()
    engine.on('participantUpdate', onUpdate)
    this.tappedEngine = engine
    this.untapEngine = () => engine.off('participantUpdate', onUpdate)
  }

  /** F-6: re-decides subscription and rendering for every remote participant and track. */
  private evaluate() {
    const live = LIVE.has(this.snapshot.state)
    const participants: ParticipantView[] = []

    for (const participant of this.room.remoteParticipants.values()) {
      const identity = participant.identity
      const agreed = identitiesAgree(identity, this.authorized, id => this.keyProvider.hasKey(id))
      const errored = this.errored.has(identity)
      const allowed = live && agreed && !errored
      const tracks: RemoteTrack[] = []

      for (const publication of participant.trackPublications.values()) {
        if (!(allowed && publication.isEncrypted)) {
          this.dropRemote(publication, identity)
        } else {
          // A revoked track is re-subscribed only after the SFU dropped it (TrackUnsubscribed), so the
          // new subscription brings a fresh RemoteTrack whose receiver transform LiveKit sets up again.
          if (!publication.isDesired && !(publication.track && this.stopped.has(publication.track))) {
            publication.setSubscribed(true)
          }

          if (publication.track && !this.stopped.has(publication.track)) {
            tracks.push(publication.track)
          }
        }
      }

      if (this.authorized.has(identity) && !this.terminating) {
        const status: ParticipantStatus = errored ? 'encryption_error' : agreed ? 'ready' : 'waiting_for_keys'
        participants.push({ identity, status, tracks: status === 'ready' ? tracks : [] })
      }
    }

    this.update({ participants })
  }

  /**
   * Revocation, synchronously and before the SFU confirms the unsubscribe: the E2EE worker's receiver
   * cryptor for the track is unassigned with LiveKit's own `removeTransform` message (the worker then
   * drops every frame, FrameCryptor decodeFunction), and the track is detached and disabled
   * (`RemoteTrack.stop()`, RemoteTrack.ts:64-68). The receiver's MediaStreamTrack is deliberately not
   * ended: WebRTC reuses the receiver for a later subscription and LiveKit rejects an ended track
   * (RemoteParticipant.ts:259-265), which would leave a recovered participant without media.
   */
  private dropRemote(publication: RemoteTrackPublication, identity: string) {
    const track = publication.track

    if (track && !this.stopped.has(track)) {
      this.stopped.add(track)
      this.worker.postMessage({ data: { participantIdentity: identity, trackId: track.mediaStreamID }, kind: 'removeTransform' })
      track.detach()
      track.stop()
    }

    if (publication.isDesired || publication.isSubscribed) {
      publication.setSubscribed(false)
    }
  }

  /**
   * The one terminal path. Synchronously: the publish gate closes (state leaves `connected`), key
   * ingress closes, in-flight key imports are invalidated, listeners detach, local capture and remote
   * media stop. Then, without waiting on any pending capture or publish: the worker is terminated, the
   * Room disconnected and disposed, and every key shredded.
   */
  private terminate(outcome: Outcome): Promise<void> {
    if (this.terminating) {
      return this.terminating
    }

    this.cancelWait?.()
    this.keyProvider.close()
    this.channel?.close()
    this.update({ ...outcome, camera: false, microphone: false, participants: [], state: 'error' in outcome ? 'error' : 'ended' })
    this.terminating = this.finish()

    return this.terminating
  }

  private async finish() {
    for (const detach of this.detachers.splice(0)) {
      detach()
    }

    this.untapEngine?.()
    this.desired.camera = this.desired.microphone = false

    // Stops capture and drops each publication synchronously; nothing here waits on it.
    for (const kind of Object.keys(this.ownTracks) as MediaKind[]) {
      void this.unpublish(kind, false)
    }

    for (const participant of this.room.remoteParticipants.values()) {
      for (const publication of participant.trackPublications.values()) {
        this.dropRemote(publication, participant.identity)
      }
    }

    this.worker.terminate()
    await this.room.disconnect().catch(() => undefined)
    await this.room.dispose().catch(() => undefined)
    await this.keyProvider.dispose()
    this.authorized.clear()
    this.errored.clear()
    this.departed.clear()
  }

  private update(patch: Partial<CallSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch }

    for (const listener of this.listeners) {
      listener(this.snapshot)
    }
  }
}

# Call engine (`@atum/call-engine`)

The media half of human voice and video calls (`REQ-CALLS-VIDEO-MATRIX-RTC-01`, Phase 1 slice
D2). It runs in the desktop UI window, owns one `livekit-client` `Room`, and turns the keys and
authorized identities the SDK window sends into encrypted media. It has **no Matrix runtime code**:
signalling, MatrixRTC sessions and the Olm-authenticated key adapter live in
`apps/desktop/src/matrix/calls/` (slice D1); the call screens live in `apps/desktop/src/calls/`
(slice D3).

## Native pieces it stands on (livekit-client 2.26.2, Apache-2.0)

| Need | livekit-client primitive |
|---|---|
| Per-participant frame keys | `BaseKeyProvider` with `sharedKey: false` and a 256-slot keyring (MatrixRTC rotates through indexes 0-255) (`onSetEncryptionKey(key, identity, index)`); `createKeyMaterialFromBuffer` (HKDF import). `ExternalE2EEKeyProvider` is shared-key and is never used |
| Frame encryption | LiveKit's own E2EE worker (`livekit-client/e2ee-worker`) via `Room({ encryption: { keyProvider, worker } })` |
| Encryption confirmed | `room.isE2EEEnabled`, set only when the worker acknowledges `enable` |
| Cryptor failures | The E2EE worker's own `message` (`kind: 'error'`, with `participantIdentity`) and `error` events, read directly because livekit-client drops the identity once a participant has left |
| Capture and publish | `createLocalAudioTrack` / `createLocalVideoTrack`, `localParticipant.publishTrack` / `unpublishTrack` |
| Selective decode | `connect(..., { autoSubscribe: false })` + `RemoteTrackPublication.setSubscribed`, `isEncrypted` |
| Devices, reconnect | `Room.getLocalDevices`, `switchActiveDevice`, `RoomEvent.Reconnecting/Reconnected/MediaDevicesChanged/ActiveDeviceChanged/MediaDevicesError` |

The custom code is only the policy LiveKit cannot know: which identity is ours, which remote
identities are authorized, and when publishing or decoding is allowed.

## Invariants

- **F-5 publish gate.** `setMicrophoneEnabled(true)` / `setCameraEnabled(true)` capture a track and
  publish it only if, with no await in between, the call is `connected`, the SFU-assigned
  `localParticipant.identity` equals the expected `MXID:deviceID`, the worker has confirmed
  encryption, and our own key is installed; anything that flips during the publish takes the track
  down. The token's `sub` and `video.room` (`expectedRoom` is required) are checked before
  connecting. LiveKit republishes existing tracks on a full reconnect before `Reconnected`
  (`CoreRoom.ts:1833-1867`), so local tracks are unpublished on `Reconnecting` and republished only
  after `Reconnected` re-verifies identity, encryption and our key. Any local track LiveKit publishes
  that the engine did not publish while allowed is taken down. An identity mismatch or encryption
  off ends the call.
- **Three-way identity agreement + F-6.** A remote track is subscribed (so decoded) and exposed only
  when its participant's SFU identity is in the authorized set, a key is installed for exactly that
  identity, and the track itself is encrypted. This is re-decided after connect, on reconnect, and on
  every key or membership change, and on the RTC engine's participant updates (the only signal that
  an existing publication's encryption changed). Losing any condition removes the track from the
  snapshot and stops and detaches it at once, because `setSubscribed(false)` is only a request to the
  SFU. Others are never listed, keyed, subscribed or rendered.
- **Fail closed.** A worker-wide error or crash, our own sender's error, an error for a participant
  never seen in the call, or encryption turning off ends the call (`error`). A known remote's error
  (in the room or authorized) stops only that participant (`encryption_error`); a fresh key for it
  may retry, still encrypted. Only an error from a participant that has explicitly departed (left
  the room or the authorized set) is ignored.
- **One terminal path.** Hang-up (`disconnect()`), every fatal error and `dispose()` share it:
  synchronously the publish gate closes (state leaves `connected`), the key port closes, in-flight key
  imports are invalidated, listeners on the room, the worker and the RTC engine detach, and local
  capture and remote media stop; then, without waiting on any pending capture or publish, the worker
  is terminated, the Room disconnected and disposed, and every key shredded.
- **Keys in memory only.** Raw key bytes are zeroed right after import (the imported key is not
  extractable). A participant who leaves the authorized set has every key slot overwritten with random
  key material (LiveKit has no delete), and no new key for them is accepted. Disconnect and `dispose()`
  shred every key, terminate the worker, close the key port and detach every listener. Nothing logs or
  persists a key.

## Use (D3 wiring)

```ts
import { CallEngine } from '@atum/call-engine'

const engine = new CallEngine({
  createWorker: () => new Worker(new URL('livekit-client/e2ee-worker', import.meta.url), { type: 'module' }),
  expectedIdentity: `${userId}:${deviceId}`,
  expectedRoom: matrixRoomId
})
engine.consumeKeyPort(port) // { kind: 'members', identities } | { kind: 'key', participantIdentity, keyIndex, keyBytes }
engine.subscribe(snapshot => render(snapshot)) // state, error, participants[{ identity, status, tracks }], devices
await engine.connect(sfuUrl, jwt)
await engine.setMicrophoneEnabled(true)
// …
await engine.disconnect() // hang up; dispose() also forgets subscribers
```

## Tests

`npm run check --workspace packages/call-engine` (typecheck, eslint, vitest). The T8 suite runs
real `livekit-client` `Room` instances with their real E2EEManager, the real key provider and
LiveKit's real E2EE worker in Node worker threads; only WebRTC and the SFU are stood in for
(`test/support/sfu.ts`), and frames are pushed through the worker the way WebRTC's encoded
transform would. Remote-participant, reconnect and device scenarios use the deterministic
`FakeRoom` double. The live-SFU and packaged-Electron legs are Phase 0 evidence (T1, T8, T9).

# MatrixRTC Phase 1 slice D2 — call engine (`REQ-CALLS-VIDEO-MATRIX-RTC-01`)

Date: 2026-12-10 · Branch `feat/rtc-phase1-d2-call-engine` off `origin/main` `d262458b`. Plan: Rev 3
§3.1, §3.8, §4 (D2 row), §5.1, §7 and the F-11 addendum Rev 3 §6 (`F-5`, `F-6`). Part of the single
desktop calls PR together with D1, D3 and D4; this slice is not separately mergeable product.

## What changed

- **New workspace `packages/call-engine/`** (`@atum/call-engine`; 548 production lines at R0, 682 after R1, 711 after R2, 717 after R3, 718 after R4, budget 650):
  - `key-provider.ts` — `ParticipantKeyProvider`, LiveKit's `BaseKeyProvider` with `sharedKey: false`,
    ratchet window 0, keyring 16; one ordered queue for installs and removals; raw bytes zeroed after
    HKDF import; `shred(identity)` overwrites every slot a participant had with random key material
    (LiveKit has no delete); `dispose()` refuses further installs, shreds all, drops listeners.
  - `engine.ts` — `CallEngine` over one `Room`: token `sub`/`video.room` check before connect;
    `setE2EEEnabled(true)` then `connect(..., { autoSubscribe: false })`; own-identity check; waits for
    the worker's encryption acknowledgement (5 s default) or disconnects; the F-5 publish gate (connected
    + identity + confirmed encryption + own key); the F-6 `evaluate()` that subscribes only agreed,
    keyed, encrypted remote tracks and re-runs on every relevant event; fail-closed cryptor handling;
    reconnect states that re-check identity and encryption; device listing and switching; idempotent
    `dispose()` that detaches every listener, closes the key port, disposes the Room (terminating the
    worker) and shreds every key. State snapshot covers the §5.1 media states (connecting, connected,
    waiting for keys, encryption error, reconnecting, ended, error reasons).
  - `key-channel.ts` — MessagePort consumer and validator for `{ kind: 'members', identities }` and
    `{ kind: 'key', participantIdentity, keyIndex, keyBytes }`; malformed or refused messages are dropped
    and counted, refused key bytes zeroed.
  - `identity.ts` — token claim reader and the identity-agreement predicate.
- **`livekit-client` 2.26.2** pinned exactly (the plan's §1.1 version, proved in Phase 0). Workspace added
  to the root `package.json`; lockfile adds only `livekit-client` and its new dependencies.
- **`.npmrc`**: a dated `min-release-age-exclude[]=livekit-client` (2.26.2 was released 2026-12-02; the
  repo gate is 14 days). Its dependencies stay under the gate. Remove after 2026-12-16.
- **Open-source notices**: `third-party-notices.mjs` gains `npmLicenseFiles` (catalog-supplied licence
  text for an npm package that ships none and whose licence names a holder, keyed by exact
  `name@version`); `app-components.json` (and the `THIRD-PARTY.json` mirror) records
  `@bufbuild/protobuf@1.10.1` → `licenses/npm/bufbuild-protobuf-1.10.1.txt` (its Apache-2.0 header and
  the Google BSD-3-Clause notice, copied verbatim from the package's published files). Without this the
  notice generator would refuse the package the moment D3 makes `apps/desktop` depend on the engine.

## Decisions and why

| Decision | Alternative rejected | Why |
|---|---|---|
| `autoSubscribe: false` + explicit `setSubscribed` | Subscribe all, hide tiles | An unauthorized or unkeyed participant's media never reaches the decoder at all |
| Never subscribe a publication whose `isEncrypted` is false | Trust the room-wide flag | The worker's decoder passes frames through when the track is marked unencrypted |
| Publish also requires our own key installed | Gate on worker confirmation only | Without a key the encoder drops frames and raises a local cryptor error, which is fatal |
| A local cryptor error, or encryption turning off, ends the call (`error` + disconnect) | Stay connected without media | One rule for every fatal reason; "retry" is a new engine |
| A remote cryptor error blocks only that participant; a fresh key may retry it | Block forever / fail the whole call | Rotation can briefly race frames; retrying is still encrypted-only |
| An error livekit-client cannot attribute (participant already gone) only re-runs decisions | Treat as local, fatal | A departed peer's late frames, undecodable once its keys are shredded, must not end the call (found by the T8.6 test) |
| Shred by overwriting key slots with random material | Leave departed keys installed | LiveKit exposes no key deletion; overwriting removes the key from the provider and the worker |
| `createRoom` is injected; `createLiveKitRoom(keys, worker)` is the production factory | Construct the worker inside the package | Worker construction is bundler-specific (D3 owns the Vite wiring) |

## Verification (MacBook Air, Node 24.21, no Docker)

- (R0, superseded by the R1 numbers below) `npm run check --workspace packages/call-engine`: typecheck
  clean, eslint clean, **34/34 tests** in 4 files, stable over 5 consecutive runs.
  - Real `livekit-client` (`t8-real-livekit.test.ts`, 11): real `Room` ×2–3 with real E2EEManager, real
    `ParticipantKeyProvider`, LiveKit's unmodified E2EE worker bundle in Node worker threads. Stood in:
    WebRTC/SFU signalling (`Room.connect`) and capture/publish (`set{Microphone,Camera}Enabled`), plus a
    one-line insertable-streams capability shim. Covers T8.1, T8.2, T8.4, T8.5 (real worker error →
    real `RoomEvent.EncryptionError`), T8.6 (rotation + departed device on real cryptors), T8.7 (teardown).
  - Engine policy on the deterministic `FakeRoom` (`t8-engine.test.ts`, 15): T8.3 + F-6, T8.4, T8.5,
    T8.8 (devices, mute/camera, reconnect, dispose during connect, listener baseline).
  - `key-channel.test.ts` (4): T8.7 over a real `MessageChannel`, no key material in any console output
    or snapshot, zeroization, port close.
  - `source.test.ts` (4): T8.9 no `matrix-js-sdk` runtime import, exact pin, no logging/persistence,
    never the shared-key provider.
- `apps/desktop/scripts/third-party-notices.test.mjs`: 36 passed, 1 failed. The failure ("reads the exact
  archive from the lockfile for the shipped noVNC") is environmental and pre-existing: it reads the real
  repo's installed `apps/desktop/node_modules`, which this worktree does not have; it fails identically
  with `origin/main`'s files (34 passed, 1 failed). The 2 new tests pass.
- Licence closure of `packages/call-engine` through the repo's own `collectNpmPackages`: 15 packages,
  all Apache-2.0 / MIT / BSD-3-Clause / 0BSD, no refusal.
- eslint on the changed desktop scripts: clean.

## Not covered here / follow-ups

- A live SFU and real WebRTC: Phase 0 proved them (T1 live seam, T8 live, packaged T9). D2 adds no
  network or window-policy surface; D4 owns CSP and permissions.
- D3 wires the engine (worker construction, tiles from `participants[].tracks`, the §5.1 copy) and adds
  `@atum/call-engine` to `apps/desktop`; the notice generator then lists the 15 packages above.
- D1 sends `members` (the `rtcBackendIdentity` of every live, authorized membership) and Olm-authenticated
  `key` messages on the MessagePort, including our own key.
- Remove the `.npmrc` livekit-client exclusion after 2026-12-16.

## Sol R1 (`HOLD 312a10b6`) — fixes

Five P1 blockers and one P2, all fixed in the follow-up commit. livekit-client citations are to the
installed 2.26.2 source.

| Finding | Fix | Where | Tests |
|---|---|---|---|
| P1-1 F-5 gated intent, not publication; full reconnect republishes before `Reconnected` (`CoreRoom.ts:1833-1867`) | `expectedRoom` required. The engine captures the track itself (`createLocal{Audio,Video}Track`), checks the gate with no await before `publishTrack`, re-checks after and takes the track down if anything flipped. The terminal path closes the gate synchronously. On `Reconnecting` every local track is unpublished (LiveKit drops the publication before its first await), intent is kept, and tracks are republished only after `Reconnected` re-verifies identity, worker-confirmed encryption and our key. A `LocalTrackPublished` guard takes down any track the engine did not publish while allowed | `engine.ts` `connect`, `publish`, `unpublish`, `attach` (Reconnecting/Reconnected/LocalTrackPublished), `terminate` | missing/mismatched `expectedRoom`; encryption off and teardown during capture never call `publishTrack`; a full reconnect that reassigns our identity publishes zero tracks; a healthy one republishes only after `Reconnected`; a stray LiveKit publish is taken down |
| P1-2 F-6 left stale media (`setSubscribed(false)` is a request, `RemoteTrackPublication.ts:54-78`; encryption flips inside `RemoteParticipant.updateInfo`, `:347-368`, with no room event) | A track that loses authorization, key or encryption leaves the snapshot and is stopped and detached at once, then unsubscribed; a stopped track is never exposed again. Decisions also re-run on the RTC engine's `participantUpdate` (applied by the Room's handler first), the only signal of an encryption change | `engine.ts` `evaluate`, `dropRemote`, `tapEngine` | the fake publication keeps `track` after `setSubscribed(false)` like the real one: snapshot drops it and it is stopped/detached synchronously; a subscribed publication that turns unencrypted is dropped on the participant update |
| P1-3 worker failures masked (no-participant errors treated as departed peers) | The engine reads the worker's own `message`/`error`/`messageerror` events (identity preserved; `E2eeManager` drops it for absent participants). Worker-wide, crash, own-sender and unknown-participant errors are fatal and tear down at once; a known remote (in the room or authorized) is blocked; only an explicitly departed identity is ignored | `engine.ts` `onCryptorError`, `attach` | real worker crash with a capture pending → `worker_error`, nothing published; real own-sender error → fatal; real error for a never-seen identity → fatal; real late error from a departed participant → ignored; fake-worker equivalents |
| P1-4 rotation stopped at index 16 | Keyring 256 (MatrixRTC indexes 0-255); the channel accepts 0-255 | `key-provider.ts` `KEYRING_SIZE`; `key-channel.ts` (uses it) | real workers: rotation 15 → 16 → 255; sparse slots 16, 200, 255 shredded |
| P1-5 key import could outlive a terminal disconnect | One terminal path for `disconnect()`, fatal errors, identity mismatch and `dispose()`: synchronously the provider is closed (an import in flight is dropped after its await and never reaches provider or worker), the key port closes, listeners detach and the terminal snapshot (with its reason) is set; then the worker is terminated and the Room disconnected without waiting on capture, and every key shredded | `engine.ts` `terminate`/`finish`; `key-provider.ts` `close`, `setKey` | a held first import across `disconnect()` and across a fatal worker error: never installed, no SetKey, port/listeners/worker closed, terminal snapshot preserved |
| P2 bind `npmLicenseFiles` to the declared licence | Each entry is `{ license, files }`; the catalog requires `license`, and the generator refuses when the package's declared licence differs | `third-party-notices.mjs` `readAppCatalog`, `collectNpmPackages`; `app-components.json`; `THIRD-PARTY.json` | mismatched declared licence; entry without `license` |

**Budget.** Production code is 682 lines (budget 650, 1.05×; the plan stops a slice only past 1.5×).
The R1 fixes added the capture/publish path, the reconnect republish gate, worker provenance and
the single terminal path.

**R1 verification (MacBook Air, Node 24.21).** `npm run check --workspace packages/call-engine`:
typecheck and eslint clean, **51/51 tests** (15 on real livekit-client, 28 engine policy, 4 key
channel, 4 source), three consecutive runs. `third-party-notices.test.mjs`: 36 passed, 1 failed (the
same pre-existing environmental noVNC case as above). eslint on the changed desktop scripts clean.
Licence closure: 15 packages, no refusal.

## Sol R2 (`HOLD 43541610`) — fixes

R2 closed P1-3, P1-4, P1-5 and the P2. Three P1 items remained, all fixed in the follow-up commit.

| Finding | Fix | Where | Tests |
|---|---|---|---|
| F-5 gate stayed open during `SignalReconnecting`; LiveKit releases a pending publish on `SignalResumed`/`SignalRestarted` (`LocalParticipant.ts:277-298`, the publish waits on `reconnectFuture` at `:1010`) before the Room emits `Reconnected` | `SignalReconnecting` is handled exactly like `Reconnecting`: state leaves `connected` (gate closed), every local track (including one whose `publishTrack` is still pending) is stopped and unpublished, intent kept. A publish released early completes with an already stopped track (no media), is taken down by the post-publish check and the `LocalTrackPublished` guard, and the call reopens only on `Reconnected` after identity, encryption and own key are re-verified | `engine.ts` `attach` (`reconnecting` handler on both events), `publish` | a publish pending on the reconnect future across `SignalReconnecting` → `SignalRestarted` with a reassigned identity publishes no live track and ends at `Reconnected`; a capture finishing during a signal reconnect is never published and is republished after `Reconnected` |
| A mute or camera-off during capture was overridden when the capture finished | Per-source `desired` + `desiredGen`; every toggle bumps the generation. A capture or publish for an older generation stops (and unpublishes if needed) its track and leaves the snapshot off; the call ending does not bump it, so that case is still refused by the gate | `engine.ts` `setMedia`, `publish` | mute/camera-off during capture and while `publishTrack` is pending (both sources); off → on during one capture leaves exactly one live track |
| F-6 revocation stopped playback, not decoding (`RemoteTrack.stop()` only disables, `RemoteTrack.ts:64-68`) | On revocation, synchronously: LiveKit's own E2EE worker message `removeTransform` unassigns the track's receiver cryptor (the worker then drops every frame for it, `FrameCryptor.ts` decodeFunction "unassigned cryptor"), then `detach()`, `stop()` and `mediaStreamTrack.stop()`, then `setSubscribed(false)`; on membership revocation the participant's keys are also shredded | `engine.ts` `dropRemote` | revocation and an encryption flip post `removeTransform` for that track and stop the MediaStreamTrack synchronously, before the SFU replies |

(R3 removed the MediaStreamTrack stop again; see below.)

**Budget.** 711 production lines (budget 650, 1.09×; under the plan's 1.5× stop rule).

**R2 verification (MacBook Air, Node 24.21).** `npm run check --workspace packages/call-engine`:
typecheck and eslint clean, **58/58 tests** (15 on real livekit-client, 35 engine policy, 4 key
channel, 4 source), three consecutive runs.

## Sol R3 (`HOLD 5ac3ef35`) — fixes

R3 closed F-5 (`SignalReconnecting` and the restore checks) and confirmed the `removeTransform`
payload matches livekit-client 2.26.2. Two P1 regressions from R2, both fixed:

| Finding | Fix | Where | Tests |
|---|---|---|---|
| A failed reconnect restore could turn a source off after a newer toggle had published a live track | The restore captures the source's generation when it is scheduled; its failure turns the source off only if that generation is still current | `engine.ts` `attach` (`Reconnected` restore) | microphone and camera: restore held, user toggles off and on (new live track), restore fails → snapshot stays on and the new track stays live; negative control (without the check both fail) |
| `mediaStreamTrack.stop()` broke recovery: WebRTC reuses the receiver and LiveKit rejects an ended track (`RemoteParticipant.ts:259-265`) | Revocation keeps `removeTransform` (worker decode stops at once), `detach()`, `stop()` (playback disabled), the snapshot drop, `setSubscribed(false)` and key shredding, and no longer ends the receiver's MediaStreamTrack. A revoked track is re-requested only after the SFU drops it (`TrackUnsubscribed`, now watched), so the new subscription brings a fresh RemoteTrack whose receiver transform LiveKit sets up again | `engine.ts` `dropRemote`, `evaluate`, `attach` | revocation leaves the receiver `live`; a remote cryptor error recovers with a fresh key: after the SFU's unsubscribe the publication is re-subscribed and a new track on the same, still-live receiver is back in `participants[].tracks` |

**R3 verification.** `npm run check --workspace packages/call-engine`: typecheck and eslint clean,
**60/60 tests** (15 on real livekit-client, 37 engine policy, 4 key channel, 4 source), three
consecutive runs. Production code 717 lines (1.10× the 650 budget).

## Sol R4 (`HOLD 9e346f49`) — fix

R4 closed the restore-generation fix. One ordering bug remained in the recovery path: LiveKit emits
`TrackUnsubscribed` from `RemoteTrackPublication.setTrack` before `super.setTrack(undefined)` clears
`publication.track`, so a synchronous decision still saw the revoked track and never re-requested
it. The engine now also re-decides in a microtask after `TrackUnsubscribed` (skipped once the call is
terminating), when `publication.track` has been cleared (`engine.ts` `attach`). The revoked track is
deliberately not un-marked inside the handler: during the emit it is still `publication.track` and
would briefly be exposed.

Tests: the recovery test now follows LiveKit's order (emit, then clear, then a microtask) and the
fresh track on the reused live receiver returns to `participants[].tracks`; without the microtask it
fails (negative control). A new test ends the call between the emit and the microtask: nothing is
re-subscribed and the terminal snapshot stays. **61/61 tests** (15 real livekit-client, 38 engine
policy, 4 key channel, 4 source), three consecutive runs; production code 718 lines.

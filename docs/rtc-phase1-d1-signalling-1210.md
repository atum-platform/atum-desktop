# MatrixRTC Phase 1 — `D1` call signalling (REQ-CALLS-VIDEO-MATRIX-RTC-01) — 2026-12-10

Desktop SDK-window signalling for human-to-human calls, built to the locked plan Rev 3
(`plan-calls-video-matrixrtc-20261208.md`) and the Astra-approved addendum Rev 3
(`plan-calls-video-matrixrtc-f11-addendum-20261210.md`, which overrides Rev 3 §3.6 step 3, §3.8, §3.10 and
the `D1` acceptance row). **Default off:** nothing registers unless the SDK host passes an enabled `calls`
configuration, which no shipped host does yet (D4 wires it). Chat behaviour is unchanged.

## What is in this slice

| File | Role |
|---|---|
| `apps/desktop/shared/matrix-call.ts` | Shared contract for D2/D3/D4: every §5.1 state, commands/events, key-channel messages, peer verdicts, key refusals, token/transport types, constants (30 s ring lifetime, 15 s key deadline, token and enable paths). Types only. |
| `src/matrix/calls/call-peer-tracking.ts` | Contract `C-F11`. The **only** file that names `olmMachine` / `outgoingRequestsManager`. `assertCallPeerTrackingContract` (sync, before join) and `ensureCallPeersReady` (per-device verdict `ready` / `keys_unavailable` / `key_target_unknown` / `contract_broken`, judged only from `getUserDeviceInfo(users, false)`). |
| `src/matrix/calls/call-key-adapter.ts` | The authenticated to-device adapter (§3.8, addendum §3.1): the SDK's key handler is never attached to the raw client; inbound keys need an Olm decryption result whose sender device holds a live membership, matches `claimed_device_id`, the room, and the **store** identity key (store-only read). Unknown store device → held (`sender_device_unknown`) while the membership lives; no membership → held 15 s; cap 32. Outbound: F-2 exclusion first, ledger (in memory, never logged), `C-F11` readiness, `getCrypto().encryptToDeviceMessages` → disposal re-check → `queueToDevice` in the same tick (never `client.encryptAndSendToDevice`). One-time key echo per `(user, device, membership created_ts)`. Redelivery flush on `DevicesUpdated` (for concerned users) and every `MembershipsChanged`. One promise queue for send/flush/echo/inbound. |
| `src/matrix/calls/call-session.ts` | `startCallSession` (F-10): adapter + `MatrixRTCSession`, contract check, pre-join gate (refuses `keys_unavailable` only when other joined humans exist and **every** one has an empty device map; zero other joined humans is not refused here), synchronous listeners (`RoomStateEvent.Events` → `_onRTCSessionMemberUpdate`, `DevicesUpdated`, `MembershipsChanged`, `EncryptionKeyChanged`, `MembershipManagerError`, `JoinStateChanged(false)`), `joinRTCSession` with `manageMediaKeys: true` and `notificationLifetimeMs: 30000`. Idempotent `teardown()`: T1–T3 synchronous, T4 `leaveRoomSession(5000)`, T5 `session.stop()` in `finally`. 15 s deadline with a single re-armed timer. |
| `src/matrix/calls/call-token.ts` | F-3 token client: `POST /_synapse/client/atum/rtc/v1/get_token`, device Bearer token, `member: {id, claimed_device_id}` body, `reason ?? error`, `device_unverified` terminal, `no_membership` 3 retries over 2 s, `503` (`registry_unknown` / `signer_unavailable` / `synapse_unavailable`) and `429` backoff on `Retry-After` capped at 5 s (5 s when absent), at most 3 attempts. Grant checks: JWT `sub` = `MXID:deviceID` = session identity, `video.room` = room ID, URL origin on the compiled allowlist **and** advertised in `rtc_transports`. |
| `src/matrix/calls/call-rules.ts` | Client copies of §3.2 (call-start and enablement rules → `not_eligible` / `not_enabled_for_account` / `calls_off`), the "Turn on calls" resource caller (`/_synapse/client/atum/rtc/v1/enable`; never writes `m.room.power_levels`), decline (`org.matrix.msc4310.rtc.decline` reference), §3.7 ring validation (six checks, outcomes `ring` / `missed` / `silent` / `none` / `neutral`, 30 s cap, duplicate, cancelled, answered/declined elsewhere, simultaneous start, busy), §5.1 failure-code → state mapping. |
| `src/matrix/calls/index.ts` | `registerMatrixCalls(client, configuration)` — returns `undefined` and attaches nothing unless `configuration.calls.enabled`. When enabled: F-2 exclusion via `atumDevicePolicy` (the effective room-key device policy: isolation + key sharing), `roomCreated` (called by `createConversation`), and a small controller (`transports`, `turnOnCalls`, `start`, `token`) reached by D3/D4 through `matrixCallsFor(client)`. |
| `src/matrix/sdk.ts` | One import and one call (`registerMatrixCalls(client, configuration)`) after device-isolation setup. |

`src/matrix/conversations.ts` gains only the post-`createRoom` `roomCreated` call (R1 P1-4): no power-level
write, no `events` override. Not touched: `electron/matrix/main.ts` (D4), `packages/call-engine/` (D2),
`src/calls/` (D3), `package.json` / lockfile, any `node_modules` file.

## Design notes for review

- **Recorded OlmMachine branch (addendum §8 open question).** With `matrix-sdk-crypto-wasm 18.9.2`, a
  first key from a device missing from the receiver's store is **decrypted** (the pre-key message carries
  the sender keys) and the adapter **holds** it as `sender_device_unknown`; it is installed by the flush
  that follows `DevicesUpdated`. F11-4 and F11-5u pin this branch; the forced-loss variant proves the echo
  path when nothing reaches the receiver.
- **Echo count in the held branch.** On the `DevicesUpdated` flush Alice first redelivers to B2 (ledger),
  then installs B2's held key and echoes once — two identical Olm messages to B2. B2 accepts the duplicate
  idempotently. Bound unchanged: ≤ 1 echo per membership instance per side; message count then constant.
- **Deadline "healthy".** A remote device is healthy when both directions work (`sent && received`). The
  call ends with `secure_call_failed` when at least one device is past 15 s and **no** device is healthy.
  Ledger entries survive the deadline so a later `DevicesUpdated` can still heal a device.
- **Adapter disposal covers T1 and T3.** `adapter.dispose()` (T1) also clears the ledger, held keys and
  echo marks (T3) in the same synchronous step; `teardown()` then detaches the wrapper listeners (T2),
  closes the key channel, clears the deadline timer and drops its session reference.
- **Enqueue never rejects to the SDK.** A failed task (e.g. `encryptToDeviceMessages` throwing) is reported
  through `onError` and the entries stay undelivered for the next flush — never thrown, because the SDK
  swallows send errors and marks targets served.
- **F-2 policy mapping (revised in R1).** Media keys follow Atum's *effective* room-key device policy
  (`device-isolation.ts:12-16`): `signed` → owner-signed devices only; otherwise unverified devices are
  excluded unless key sharing is `all`; blocked devices always excluded. A device not yet in the local
  store is `unknown` and stays pending in the ledger (retried on `DevicesUpdated`); only a store device
  that fails the policy is confirmed excluded and dropped. Product consequence to note: under the default
  (`all` + `verified`) a call key reaches only verified devices, exactly as room keys do today.
- **Creation-time enable (revised in R1).** `createConversation` calls `matrixCallsFor(client)?.roomCreated`
  right after its own successful `createRoom`, for direct and group rooms only, with the original invite
  list; agent invitees skip it; the request never fails creation. Room discovery (initial sync, rooms made
  elsewhere) never enables calls. No `m.room.power_levels` write and no `events` override.
- **Contract check timing.** `assertCallPeerTrackingContract` runs after constructing the session (writes
  nothing) and before `joinRTCSession`; F11-1 proves `sendStateEvent` and delayed sends are never called
  when any of the three members is missing.

## Sol R1 (`HOLD 286041de`) fixes

| Finding | Fix |
|---|---|
| P1-1 F-2 bypassed the default policy, dropped late devices | `atumDevicePolicy` (tri-state `allowed` / `excluded` / `unknown`) in `call-key-adapter.ts`; registration passes `deviceIsolation` + `keySharing`; unknown stays pending |
| P1-2 delivery could outlive authorization | Ledger entries bind the recipient's membership instance (`created_ts`); first sends, retries and echoes share `deliver`; after `encryptToDeviceMessages` every recipient is re-checked for F-2, then disposal, same membership instance and newest payload in the same tick as `queueToDevice`; stripped recipients are never queued |
| P1-3 stale inbound keys could satisfy the deadline | Held keys keep their original reason; a `no_live_membership` hold expires 15 s after receipt even if a membership appears; `received`/`sent` and the deadline's first-seen map are keyed by membership instance |
| P1-4 discovery could enable calls in an existing room | `ClientEvent.Room` hook removed; enablement only from the local `createRoom` path |
| P1-5 token not bound to the joined session | `call.token()` refuses until the session is joined and its own membership has an event ID, and checks the grant against that membership's SDK `rtcBackendIdentity` |
| P1-6 ring dedupe on a mutable event ID | Ring validation resolves the referenced membership to its start identity `(sender, device, created_ts)` (`callStartKey`), stable across SDK refreshes |
| P1-7 throwing callback skipped leave/stop | `teardown()` sets its guard first, runs T1–T3, then calls each external callback isolated (errors to `onError`), and always runs `leaveRoomSession(5000)` then `session.stop()` |
| P2 JWT envelope | Exactly three non-empty base64url segments; payload decoded as strict UTF-8 |

## Sol R2 (`HOLD e6fcc127`) fixes

| Finding | Fix |
|---|---|
| R1 #2 one recipient's verdict reused across another's await | After encryption each recipient gets its own boundary: its final F-2 verdict, then synchronously disposal, the same membership instance and the newest payload, and a single-recipient `queueToDevice` call in the same tick |
| R1 #3a held key credited to a rejoined membership | A `sender_device_unknown` hold stores the membership instance (`created_ts`) it arrived under; a changed instance discards it (`membership_replaced`) |
| R1 #3b 15 s expiry checked only before the store read | The `no_live_membership` expiry is re-checked after the awaited store lookup, immediately before forwarding |
| R1 #5 a stale own membership could unlock `call.token()` | The adapter records the event IDs returned for this session's own non-empty membership writes (cleared on leave and disposal); `token()` requires the live own membership to be one of them |
| R1 #6 `started` trusted without `m.relates_to` | `checkRing` requires `m.relates_to.event_id` to equal the fetched membership event's ID (`started.eventId`); a missing or mismatched reference never rings |
| Bonus | `teardown()` guards `onError` too, so nothing escapes synchronously |

**Sol R3 (`2355dc45`):** a ledger entry is marked delivered only after its `queueToDevice` write resolves
(and only if the adapter is live and the entry is still the newest); a rejected write is reported through
`onError`, stays undelivered for the next flush, and does not stop the remaining recipients.

## Verification (MacBook Air, no Docker)

- New suites (`src/matrix/calls/`, real `RustCrypto` + one real `OlmMachine` per device, faked HTTP, sync
  driven through the SDK's own `processSyncCryptoChanges` → `processSyncChanges` → `receiveSyncChanges`):
  **6 files, 143 tests, all pass** (104 at `286041de`, 30 R1, 8 R2 and 1 R3 regressions). Covers F11-1, F11-2, F11-3, F11-4, F11-5u (+ forced loss, excluded,
  left, plaintext/wrong-device), F11-6, F11-7, F10-e cases 1, 1b (one tick late, `leaveRoomSession` →
  `false`), 2 (with raw-client control), 3; §5 (b) listener baselines and (c) source test; T2 refusals;
  F-2 first send + redelivery with control; F-3 every shape; F-7 `lifetime: 30000`; §3.7 every check and
  outcome; §5.1 mapping; integration (start, join, leave, simultaneous start, group notification, ghost
  cleanup, decline, answered/declined elsewhere via ring validation); registration default-off.
- Existing Matrix/SDK suites: `sdk*`, `device-isolation*`, `conversations*`, `device-trust*` → 17 files,
  517 pass, 2 skipped. Full `src/matrix` run: 482 files pass; 11 fail for environment reasons unrelated to
  this change (10 cannot resolve `@assistant-ui/react-streamdown` from the shared `node_modules`;
  `message-time` expects `Thứ 2` but Node ICU 77.1 formats `Th 2`).
- `tsc -p .` clean apart from the same pre-existing `@assistant-ui/react-streamdown` gap in untouched files;
  `tsc -p tsconfig.consumer-browser.json` and `tsc -p tsconfig.electron.json` clean; client boundary passed;
  eslint 0 errors / 0 warnings on new files (sdk.ts: 144 pre-existing warnings, same as `origin/main`).
- Not run here (by design): the F11-5 / §5 (a) real-Synapse legs on the Mac mini after D1–D4 assemble.

## Budget

Production code (non-blank, non-comment lines, tests and test support excluded): **~858** after the Sol
R2 fixes (744 at `286041de`, ~830 after R1; includes `conversations.ts` +7) against the 600 budget
(≈ 1.43×, under the 1.5× stop). The addendum's estimate of ~120 lines for `C-F11` covered the
tracking file; the per-device ledger, held queue, key echo, redelivery flush, two-step send cutoff,
idempotent five-step teardown with deadline, and the F-3 bounded-retry client together account for the
overrun. Nothing speculative was added; candidates to trim if required: the `index.ts` controller (D3/D4
could call the modules directly) and the shared `CallEvent`/`CallCommand` types (move to D3).

## Deferred / next

- D4: pass `calls` in the SDK host configuration, key channel `MessagePort`, teardown on sign-out and
  window close (`matrixCallsFor(client)` → active session `teardown()`).
- D3: room facts from `Room` for `callRoomState`, ring presentation from `checkRing`, state rendering.
- Mac mini: F11-5 and §5 (a) (real Synapse, including the redaction case) after D1–D4 assemble.
- Upstream `matrix-js-sdk` issue/PR to retire `C-F11` (addendum §3.6).

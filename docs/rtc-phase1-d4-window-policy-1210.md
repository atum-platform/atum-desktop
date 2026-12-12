# MatrixRTC Phase 1 `D4` — Desktop window policy (2026-12-10)

Requirement `REQ-CALLS-VIDEO-MATRIX-RTC-01`, plan Rev 3 §3.8 (desktop key path), §3.9 (window
policy), §4 row `D4`, risks R9/R10. Built on `feat/rtc-phase1-d4-window-policy` off `main`
`d262458b`. It ships in the one desktop calls PR with `D1`–`D3`. Calls stay **off by default**: an
account that never reports call eligibility sees no change at all.

## What changed

| Area | File | Behaviour |
|---|---|---|
| Policy module | `apps/desktop/electron/matrix/call-permissions.ts` (new) | CSP builder, compiled SFU allowlist, call media rule, `MatrixCallWindowPolicy` (eligibility, transport check, key channel, power-save blocker) |
| Call sites | `apps/desktop/electron/matrix/main.ts` | CSP header via `matrixWindowCsp`; both permission handlers via `bindMatrixMediaPermissions`; four IPC handlers; main-document readiness for both windows; synchronous holds on hide, sign-out and quit; teardown when either window closes, reloads or crashes |
| Hide menu | `apps/desktop/electron/matrix/app-menu.ts` | Optional `hide` action: ⌘H runs main's synchronous call teardown, then `app.hide()` (macOS app-hide has no Electron event) |
| Proof marker | `scripts/build-matrix-candidate.mjs`, `matrix-release-builder.json`, `scripts/audit-matrix-ship-artifact.mjs` | `matrix-rtc-proof-build.json` is written only with `ATUM_RTC_PROOF_BUILD=1`; the release builder excludes it; the ship audit refuses it (`rtc_proof_marker_packaged`) |
| Entitlements | `electron/entitlements.mac.plist`, `electron/entitlements.mac.inherit.plist` | `com.apple.security.device.camera` added beside `audio-input` (release build; the candidate build is not hardened and has no entitlements) |
| Usage sentences | `scripts/matrix-usage-descriptions.mjs`, `assets/macos/*.lproj/InfoPlist.strings`, both builder JSONs | Microphone and camera sentences now name voice and video calls as well as the assistant, in all five locales |

### CSP (§3.9, T9)

- `matrixWindowCsp(host, serverOrigin, callSources)` reproduces the pre-D4 header byte for byte.
  Only the UI window's `connect-src` varies; the SDK window ignores `callSources`, so its CSP is
  identical whether calls are on or off.
- Calls off (default) → UI `connect-src 'none'`. Calls on → UI `connect-src` lists only the compiled
  origins, each as its websocket origin and its HTTP(S) twin (LiveKit's `/rtc/validate`).
- `RTC_PRODUCTION_SFU_ORIGINS` is **empty until O1** names the LiveKit project host (exact `wss://`
  origin, never `*.livekit.cloud`). With no production origin, an eligible production session still
  keeps `'none'`.
- `RTC_DEV_SFU_ORIGINS` (`ws://127.0.0.1:7880`) applies only to unpackaged builds, or a packaged
  build that has **all three**: the build-time marker `matrix-rtc-proof-build.json` in its app
  bundle, `ATUM_RTC_PROOF=1` at launch, and a loopback homeserver. A release package has no marker:
  the release builder's `files` excludes it, and the ship-artifact audit fails any artifact that
  contains it. So the env flag and an operator config pointing at loopback are not enough.
- A document's CSP changes only on load. On an eligibility change, main reloads the UI window
  **only if** the latest served `connect-src` differs from the desired one, so default-off
  accounts never reload. Disabling ends any call first; UI readiness drops before the reload starts.

### Permissions: one media purpose at a time (§3.9, R10)

Electron cannot tell an assistant microphone request from a call request (same frame, same
details), so OR-ing the two rules would let one grant satisfy the other. Instead the UI main frame
has exactly one purpose: `matrixMediaPurpose` returns `call` while a call is active, else
`assistant` while assistant consent holds, else `none`.

- `bindMatrixMediaPermissions` installs both `setPermissionRequestHandler` and
  `setPermissionCheckHandler` on each window's session, and both answer from the same purpose.
  - `assistant`: the unchanged `matrixVoiceFramePermission` (audio only).
  - `call`: `callFramePermission`, meaning `media`, main frame, `requestingUrl === UI_URL`, audio
    and/or video.
  - `none`: deny. The SDK window's purpose is always `none`.
- Mutual exclusion is enforced in main, in both directions:
  - **Call → assistant:** the assistant microphone IPC refuses consent during a call (before and
    after the macOS prompt). A successful start clears assistant consent, so after a call the
    assistant asks again.
  - **Assistant → call:** a call is refused with `assistant_mic_active` while an assistant consent
    request is in flight, or while a capture main granted is still held (`AssistantMicGate`).
- With no call active, assistant answers are identical to the shipped rule with calls on or off.

#### Assistant microphone lifecycle (main's view)

Two renderer flows use it: voice notes (`src/matrix/voice-note/composer.tsx`) and assistant
dictation (`src/matrix/voice.tsx`). Before R2, neither told main when a capture ended. Main's
consent (`microphoneConsent`) stayed set until the room, account or binding changed.

1. **Request.** `matrix:voice:microphone(roomId, mode)` counts as in flight
   (`assistantMic.request()`) from entry until it settles, whether granted, refused or failed.
2. **Grant.** `microphoneConsent = isCurrent` records the consented room. `assistantMic.granted(roomId)`
   holds one capture **for that room**. A held capture counts even after its consent goes stale
   (for example `anyOperation()`): stale consent refuses *new* access, but the tracks may still be
   live.
3. **Release.** When the capture ends, the renderer sends `microphone(roomId, 'release')` for the
   room it was granted.
   - **Voice note:** sends it from `start`'s `finally` (recording finished, discarded, failed or
     superseded).
   - **Dictation:** sends it as soon as the recorder stops, before the remote transcript is
     awaited. It also sends it after cancel, unmount, disable and error, and when a grant arrives
     after the dictation was already cancelled, unmounted or disabled.
   - Each flow sends it only for a consent that was granted.
   - Main frees one capture held **for that room only**. It clears consent only when the consented
     room holds no capture any more.
4. **Backstops for a missed release.** A held capture stops counting:
   - after the longest assistant recording plus 10 s (130 s);
   - immediately on `assistantMic.reset()`: the UI main frame navigates, crashes or is destroyed,
     or the person signs out. Requests that settle after a reset cannot push the count below zero.
5. **Result.** A finished voice note never blocks a later call, and an assistant capture never
   runs under a call or receives a call's grant.
### Admission (race-free against reloads)

`begin` is admitted only when all of these hold:

- calls are on and no hold is in force;
- the room is joined;
- **both** windows' current main documents have finished loading (`did-finish-load`);
- the UI window **committed** the `connect-src` calls need now.

Supporting rules:

- `navigationStarted` runs synchronously on main-frame `did-start-navigation` (both windows) and
  right before main reloads the UI. It drops readiness and ends any call on that window.
- Each UI main-frame navigation (and main's own reload) bumps a **navigation generation** and
  clears the pending CSP.
- The protocol handler reads the generation and the call sources **before** awaiting the file.
  `uiDocumentServed(connect, generation)` ignores a response from an older generation, so a
  redirected, aborted or late response cannot overwrite or commit.
- `documentLoaded` commits only the current generation's pending CSP.
- A main-frame `did-fail-load` clears the pending CSP and readiness (`navigationFailed`).

### Holds: hide, sign-out and quit

`hold(reason)` closes admission and ends the call in the same tick:

- **Hidden:** UI window `hide`, plus the ⌘H / Hide menu item. Lifts on `show` or `focus`.
- **Signing out:** the first statement of `case 'signOut'`, before any `await`. Lifts in that
  operation's `finally`. By then `stopHost('human')` has turned calls off, or the sign-out failed
  and the session is unchanged.
- **Quitting:** the first statement of the first synchronous `before-quit` handler, and of the
  async quit closure. If quit preparation fails (`afterClose(false)` → `retry`), the app stays open
  and the hold lifts, so calls are admitted again. A quit that goes ahead keeps it.

Hiding the app or window ends an active call. This is deliberate: no camera behind a hidden window.

### Key channel (§3.8) and power

- `begin(roomId)` (UI window only, a room the person has joined, calls on) creates one
  `MessageChannelMain`. `port1` goes to the human SDK window and `port2` to the UI window on
  `matrix-call:key-port` with `{ roomId }`. Main never listens on, starts, reads or logs a port.
- One `createKeepAwake(powerSaveBlocker, 'prevent-display-sleep')` (existing `power-save.ts`,
  idempotent) is held only while a call is active.
- `end(reason)` is idempotent. It revokes the grant, closes both ports, releases the blocker and
  sends `matrix-call:ended` `{ roomId, reason }` to both windows. Triggers: hang-up, calls off,
  refused transport, the holds above, human host stop, the UI window's `close`, and either
  window's main-frame navigation, renderer crash or destruction.

### IPC contract for D1/D3 (preloads are not part of D4)

| Channel | Direction | Caller check | Payload → result |
|---|---|---|---|
| `matrix-call:policy` | invoke | human SDK window main frame | `boolean` eligible → calls on |
| `matrix-call:transport` | invoke | human SDK window main frame | SFU URL from the token response → approved; unapproved turns calls off |
| `matrix-call:begin` | invoke | UI window main frame | `roomId` → `'started'`, or a refusal: `not_joined`, `calls_off`, `held`, `invalid_room`, `assistant_mic_active`, `not_ready`, `relay_failed` |
| `matrix-call:end` | invoke | UI window or human SDK window | — |
| `matrix-call:key-port` | main → renderer | — | `{ roomId }` + one `MessagePort` |
| `matrix-call:ended` | main → renderer | — | `{ roomId, reason }`; close the port, stop tracks |

Assembly may move these names into `shared/matrix-call.ts` (`D1`). The renderers must stop their
`getUserMedia` tracks on `ended`: Electron cannot stop a live track from main. Revoking the grant
blocks new captures, and closing or reloading a window ends its tracks.

## Sol R1 (`HOLD 6d6058dd`) → fixes

| # | Blocker | Fix |
|---|---|---|
| P1 #1 | A production package could enable the loopback SFU | Build-time proof marker, required with the env flag and a loopback server. Excluded from the release builder and refused by the ship audit |
| P1 #2 | OR-ed rules merged assistant and call microphone grants | One purpose at a time through both real handlers. The assistant IPC refuses during a call, and `begin` clears assistant consent |
| P1 #3 | `begin` could race a reload of either window | Per-window main-document readiness. The UI CSP is served (pending), then committed on load. Readiness drops before reloads |
| P1 #4 | Hide, sign-out and quit tore down late | Synchronous holds at each first entry, including ⌘H through main |

## Sol R2 (`HOLD 0095074c`) → fixes

| # | Finding | Fix |
|---|---|---|
| P1 #2 | An existing or pending voice-note capture could overlap a call or receive its grant | `AssistantMicGate`: the call is refused while assistant consent is in flight or a capture is held. Renderers release captures when they end, with bounded backstops |
| P1 #4 | A failed quit left calls blocked until restart | The `'quitting'` hold lifts on the quit-retry path |
| R1 #3 polish | A stale or failed load could commit its CSP | Navigation generation captured before the fetch. `did-fail-load` clears the pending CSP and readiness |

## Sol R3 (`HOLD 829e1b19`) → fixes

| # | Finding | Fix |
|---|---|---|
| R2 #2a | Stale consent dropped a live hold, and `release` ignored `roomId` | Captures are held per room, independent of consent. A release frees only its own room. Sign-out resets the gate |
| R2 #2b | Dictation held the grant through transcription and leaked a late grant | Released as soon as the recorder stops. A grant that arrives after cancel, unmount or disable is released at once |

**Sol R4 (`HOLD d148b389`):** a late grant from a superseded dictation attempt could clear the
newer attempt's grant. Each attempt now owns its grant object. A stale attempt releases its late
grant directly and never writes or clears the shared one, and an attempt's `finally` releases only
its own grant.

## Verification (MacBook Air, local)

- `electron/matrix/call-permissions.test.ts` covers:
  - the CSP matrix and the proof-marker gate;
  - the 128-input permission truth table (window × media × call active × assistant consent × calls
    enabled);
  - purpose exclusion through the real request and check handlers, in both directions, with
    assistant behaviour unchanged;
  - readiness races (UI and SDK reload pending, between headers and commit);
  - holds (hide, sign-out, quit) and the ⌘H menu item;
  - lifecycle (blocker, ports, every teardown path);
  - `main.ts` wiring, entitlements and usage sentences.
- R2 tests:
  - a call is refused while assistant consent is in flight or a capture is held, and starts after
    release;
  - overlapping captures, and every backstop for a missed release;
  - during a call the assistant microphone refuses and neither handler grants assistant audio;
  - quit preparation failure releases the hold, and a completed quit keeps it (through the real
    `createMatrixQuitHandler`);
  - failed or stale UI loads commit nothing;
  - the voice-note and dictation renderers release only granted captures.
- Mutation check: breaking the purpose order, holds, readiness, committed-CSP, navigation
  generation, assistant-mic gate (including its reset epoch and time bound) or proof-marker
  checks makes tests fail.
- `scripts/audit-matrix-ship-artifact.test.mjs`: an artifact carrying the proof marker fails the
  audit, and the release builder excludes it.
- Existing `voice-binding`, `power-save`, `matrix-usage-descriptions`, `matrix-after-pack`,
  `matrix-app-name` and `audit-matrix-ship-artifact` tests pass.
- Full electron project: the only failures are environmental (no `.venv` python or Python `dotenv`
  in the worktree, a launchctl throwaway identity, one notices check on symlinked `node_modules`).
  None of those files touch D4.
- Not run here: the packaged T9 proof (signed, hardened build with the shipped CSP and
  entitlements). It runs on the Mac mini after `D1`–`D4` assembly.

## Open items

- **Copy lock:** the new microphone and camera sentences are drafts by the builder. Per routing
  policy, user-facing copy is locked by the copy owner before release.
- **O1:** add the exact LiveKit project host to `RTC_PRODUCTION_SFU_ORIGINS`, plus any regional
  hosts recorded at the cutover rehearsal (exact hosts only).
- **Preloads:** `ui-preload.ts` and `sdk-preload.ts` forward the channels above in `D1`/`D3`.
- **Proof builds:** build with `ATUM_RTC_PROOF_BUILD=1` and package with the candidate builder (or
  a proof-only override of the release builder), then launch with `ATUM_RTC_PROOF=1` against the
  loopback stack. Such an artifact fails the ship audit by design.

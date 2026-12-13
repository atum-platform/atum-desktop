# MatrixRTC Phase 1 `D3` — Call experience UI (2026-12-13)

Requirement `REQ-CALLS-VIDEO-MATRIX-RTC-01`, plan Rev 3 §4 row `D3`, §5.1 (call state matrix).
Built on `feat/desktop-rtc-d3-ui-1213` off the integrated `D1`+`D2`+`D4` checkpoint `9e5eb8c9`. It
ships in the one desktop calls PR with `D1`, `D2` and `D4`. Calls stay **off by default**: without a
call source every surface below renders nothing, so the chat window is unchanged.

## What changed

| Area | File | Behaviour |
|---|---|---|
| Copy | `apps/desktop/src/calls/copy.ts` (new) | All 71 lines of the Neon copy lock (2026-12-13) in `en`, `vi`, `ja`, `zh`, `zh-hant`, verbatim and NFC, generated from the lock's tables. `formatCallCopy` (`{count}`, `{duration}`), `formatCallDuration` (digits only), and the fixed macOS System Settings privacy panes (microphone, camera, screen recording) |
| Port | `apps/desktop/src/calls/model.ts` (new) | `CallExperienceSource`: the snapshot the UI reads (per-room `D1` availability, the one active call, the ring, one notice) and every action it asks for. `CALL_STATE_SURFACES` maps every `CALL_STATES` row to where it appears; `callNoticeContent` and `callTimelineContent` map states and `CallEndReason`s to locked copy and actions |
| Context | `apps/desktop/src/calls/context.tsx` (new) | `CallExperienceProvider`; `useCallExperience()` returns `undefined` without a source, and every component then renders `null` |
| Header | `apps/desktop/src/calls/header-controls.tsx` (new) | Voice call / Video call only when `D1` says the room may call (`availability === null`); disabled with "Calls are off in this chat" for `calls_off`, plus the explicit "Turn on calls" action only for `reason: 'can_turn_on'` (calls `D1`'s server resource; never writes power levels). Nothing for `not_eligible`, `not_enabled_for_account` or an undescribed room |
| Ring | `apps/desktop/src/calls/ring-panel.tsx` (new) | Caller name and face, voice/video badge, Accept, Audio only (video rings), Decline. A not-yet-validated ring is a neutral line with no answer buttons. Answered or declined elsewhere: `D1` withdraws the ring and the panel goes away |
| Call view | `apps/desktop/src/calls/call-view.tsx` (new) | Full stage and mini view: ringing out (callee, elapsed, Cancel), connecting (spinner, Cancel, `connectTimedOut` + Retry after 20 s), tiles with the lock indicator, the "waiting for encryption keys" placeholder (never media), in-call encryption error (Retry / Leave call), reconnecting banner with usable controls, permission banners (listen-only microphone, camera, screen recording) with Open System Settings, mute/camera toggles, device menus, screen share when offered (`D5`), End call vs Leave call by group size |
| Devices | `apps/desktop/src/calls/device-menu.tsx` (new) | Microphone, camera and speaker menus; System default first (empty device ID); "No device found" when the list is empty |
| Join banner | `apps/desktop/src/calls/join-banner.tsx` (new) | "Call in progress" + "{count} in call" + Join, only in an eligible room this device is not already in the call of |
| Timeline | `apps/desktop/src/calls/timeline-card.tsx` (new) | Running (with Join), missed voice/video, declined here, ended with length, and each `CallEndReason`. A running call shows only where this person may join it |
| Host | `apps/desktop/src/calls/host.tsx` (new) | Window-level layer: ring, the call (full over its own chat, mini elsewhere; Minimize lasts for that call), the current notice. "Return to call" opens the call's chat through `onOpenRoom` |
| Glyphs | `apps/desktop/src/calls/icons.tsx` (new) | Handset, handset down, video camera (on/off) and screen share, drawn to sit beside Phosphor Light; the Kit's set has none of them |
| Mount points | `apps/desktop/src/matrix/app.tsx` | Three guarded one-liners: `CallHeaderControls` in the conversation header (not for assistant, Team Space channel or conversation, or Chief of Staff rooms), `CallJoinBanner` at the top of the status stack (same exclusions), `CallExperienceHost` in the shell layer (inert under modal settings). No provider is mounted, so all three render nothing |

## §5.1 coverage

| Row | Where | Copy |
|---|---|---|
| `not_eligible` | nothing | — |
| `not_enabled_for_account` | nothing; notice if reached anyway | `callsNotEnabledForAccount` |
| `calls_off` | disabled header buttons; Turn on calls for an authorised member | `callsOffTitle`, `turnOnCalls`, `turningOnCalls` |
| `ringing_out` | call view | `ringingOutVoice` / `ringingOutVideo`, `cancel` |
| `ringing_in` | ring panel | `incomingVoiceCall` / `incomingVideoCall`, `accept`, `acceptVoiceOnly`, `decline` |
| `incoming_unvalidated` | neutral ring line | `incomingUnvalidatedNotification` |
| `ring_failed_validation`, `busy` | missed-call timeline item only, silent | `timelineMissedVoiceCall` / `timelineMissedVideoCall` |
| `connecting` | call view; 20 s deadline | `connecting`, `connectTimedOut`, `retry` |
| `connected` | tiles, controls, lock | `encryptedBadge`, `mute`/`unmute`, `cameraOn`/`cameraOff`, `hangUp`/`leaveCall`, device labels |
| `waiting_for_keys` | tile placeholder | `waitingForKeys` |
| `encryption_error` | in-call card; notice after | `encryptionError`, `retry`, `leaveCall` |
| `reconnecting` | banner, controls usable | `reconnectingBanner` |
| `ended` | notice; timeline | `endedHungUp`, `endedDeclined`, `endedNoAnswer`, `endedConnectionLost`, `endedSecureCallFailed` |
| `removed` | notice | `removedFromCall` |
| `microphone_denied`, `camera_denied`, `screen_recording_denied` | in-call banner or notice, Settings link | `*DeniedDesktop`, `openSystemSettings` |
| `token_refused`, `service_unavailable`, `turn_on_failed`, `sfu_unreachable`, `quota_exhausted`, `call_full` | notice (retry where the plan allows it) | matching lock lines |
| `D4` `assistant_mic_active` | notice; nothing starts | `assistantMicActive` |

An error is never an empty call: every drawn surface carries its words (asserted per row).

## Decisions

- **A port, not a second state machine.** The UI never computes eligibility, validates rings or
  touches keys. It renders `D1`'s `callRoomState` result, `D1`'s validated rings, `D2`'s
  `CallSnapshot` and `D4`'s admission result as the source gives them.
- **Copy generated from the lock.** The five tables were converted mechanically, so every string is
  byte-for-byte the lock (straight apostrophes as locked). The lock's phone-only lines are kept so
  `M1` reads one table.
- **No answered-elsewhere string.** The lock has none: the ring simply disappears, and the timeline
  shows the call as it ended.
- **Inline glyphs.** Adding Phosphor glyphs means editing and rebuilding `packages/atum-kit`; the
  five call glyphs stay local to `src/calls/icons.tsx` until the Kit carries them.

## Sol R1 fixes (HOLD on `8d5fc21c`, three P1s)

1. **Fail closed on current eligibility.** The host draws a ring or a call only while `D1` says its
   room may call now (`callRoomEligible`). When the room stops being eligible (not eligible, calls
   turned off, or no longer described), the ring panel and call controls go at once and a call this
   device is in is hung up once, never left running without controls. A notice's "Turn on calls"
   and a failed turn-on's Retry show only while the room's *current* view still allows turning calls
   on (`callRoomMayTurnOn`), not the notice's stale reason.
2. **Full view only over the chat on screen.** `app.tsx` passes the chat actually visible
   (`railDestination === 'chat'`, conversation shell visible, no app destination), not
   `snapshot.roomId`, which stays set behind Work, Drive, Discover and Team Space. Return to call
   goes through the window's own navigation (`goToNav({ screen: 'chat', roomId })`), leaving any
   screen for the call's chat.
3. **One connect deadline per attempt.** The host times each attempt from the first frame it sees
   `connecting` (ringing time and a carried-over `since` never count) and hands `timedOut` to both
   views, so Minimize, Expand or opening another chat never restarts it. No `source` object is
   spread or detached any more: the timed-out card takes `onDismiss`, and `useCallExperience` calls
   `subscribe`/`getSnapshot` as methods, so a class-instance source works.

Regression tests: `src/calls/call-guards.test.tsx` (13 of its 15 tests fail on `8d5fc21c`) and the
Work test in `src/matrix/app.test.tsx` (fails on `8d5fc21c`).

## Deferred (next slice: the call source adapter)

The adapter that builds a `CallExperienceSource` from the windows is not part of this change. It
needs: UI/SDK preload wiring for `MATRIX_CALL_WINDOW_IPC` (`D4` notes this lands with `D1`/`D3`),
a projection of `D1` room availability, rings and call timeline events into the UI snapshot, the
`CallEngine` lifecycle in the UI window (token grant, key port, remote audio playback), `camera` in
`MatrixPermission` so the camera pane opens through the existing permissions bridge, and the
`CallTimelineCard` mount in the message list once call events are projected. Until then no provider
is mounted and calls stay off.

## Verification (local)

- After the Sol R1 fixes: `vitest run --project ui src/calls/ src/matrix/app.test.tsx`: 5 files, 716
  tests. Before them: `vitest run --project ui src/calls/`: 3 files, 110 tests (every §5.1 row in `vi` and `en`, all
  five locales complete and NFC, ineligible rooms, actions, device menus, mini view, ring,
  connect deadline, `assistant_mic_active`, timeline outcomes).
- `vitest run --project ui src/matrix/app.test.tsx` after the mount points.
- `eslint --quiet` on every new and changed file; `tsc -p tsconfig.json --noEmit`;
  `tsc -p tsconfig.electron.json --noEmit`; `npm run check:boundary`; the public guard.

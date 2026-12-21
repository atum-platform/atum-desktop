# Desktop lazy members (human client) & split `MatrixSnapshot` delivery (M-C2)

Date: 2026-12-10 · Wave 1 P0 `M-C2` of the whole-system lean pass, under the binding Astra R1
amendment #3. Sources: `F-T1-C3`, `F-T1-C4`, `N-T1-C1`, `N-T1-C2`.

**Sync protocol churn: none.** Classic `/sync` stays; MSC4186 Sliding Sync is deferred to a measured
prototype with parity evidence. `initialSyncLimit` stays 50 until cold-start tests prove 20.
**Server payload churn: none. Roster cache churn: none.**

## What changed

### 1. `lazyLoadMembers` on the person's own SDK only

- `electron/matrix/sdk-host.ts` `boundSdkConfiguration` adds `lazyLoadMembers: true` for
  `role === 'human'` only, beside `threadSupport`. Agent, `agent:<principal>`, `app:<slug>` and
  controller engines never get it, because they decide things from who is in a room. `sdk.ts` also
  honours the flag only outside app-bot mode (`lazyMembers`), so a stray flag cannot reach a hidden
  engine.
- `src/matrix/lazy-members.ts` is a thin layer over the SDK's own `room.loadMembersIfNeeded()`:
  - `matrixMembersComplete(room)`: `room.membersLoaded()` only. A member count proves nothing; see
    Sol R1 fix 1.
  - `matrixLazyMemberLoader`: runs at most 3 loads at a time, with the open room first. Joined
    rooms of up to 64 people (DMs, assistant chats, groups) load in the background. Larger Team Space
    channels stay lazy until opened. A failed load waits 30 s before the next try, so it never loops.
- In the projection, a joined room whose members are incomplete carries `membersPartial: true`
  (`shared/matrix.ts` `MatrixRoom`) until its members arrive. Checks that count members fail
  closed while it is set:
  - `isAssistantRoom` (`shared/matrix-assistant-room.ts`) returns false. Two loaded members are
    not "a private two-person chat" while a silent third may be missing.
  - `matrixGroupTurnInvalidated` (`electron/matrix/group-turns.ts`) ends a *meeting* turn.
    A shared group is unaffected, because main re-reads the room from the server before posting.
- Places that need the full member list:
  - Open room member list, `@`-mention picker and read ticks (`members`, `readBy`): the loader
    completes the open room first, whatever its size.
  - Forward (`sdk.ts` `forward`): `await memberLoader.complete(target)` runs first. The "own
    assistant" scope exception also requires `matrixMembersComplete`.
  - Peer identity review (`peer-identity.ts`): loads members before it walks the joined members.
  - Group turns (`readGroupRoom`): already read full state from the server
    (`client.roomState`), so lazy loading does not affect them.
  - Megolm key sharing: the SDK's `getEncryptionTargetMembers()` already calls
    `loadMembersIfNeeded()`.
  - DM/group participant counts and DM peer detection: these rooms are 64 people or fewer, so the
    background loader completes them.

### 2. Split snapshot delivery: `roster` / `open-room` / `ephemeral`

`shared/matrix-snapshot-lanes.ts` defines the wire envelope:
`{ kind: 'full', generation, sequence, snapshot }` or
`{ kind: 'delta', generation, sequence, roster?, openRoom?, ephemeral? }`.

- The SDK still projects one `MatrixSnapshot`; only *delivery* is split. `MATRIX_OPEN_ROOM_KEYS`
  (timeline, members, typing, pins, threads, selection, `localTurns`, …) go on `openRoom`. Every
  other top-level key goes on `roster`. Unchanged keys are not sent.
- **Ephemeral lane.** In `sdk.ts`, `RoomMemberEvent.Typing` and other people's `RoomEvent.Receipt`
  no longer call `changed()` / `snapshot()`. `publishEphemeral` computes only the changed per-room
  typing, the open room's typing, and the open room's own-message `readBy` (the same
  `publicReaderLookup`). It patches the last projection and calls `publish(snapshot, ephemeral)`.
  Main applies the patch to its state and forwards the ephemeral lane, and the window patches its
  copy. Nothing rebuilds the roster or clones the open timeline. An **own** receipt (any device)
  still runs a full pass, because it moves unread state and previews.
- **Generation fencing.** Every update carries the sender's generation:
  - SDK → main: one generation per engine start, minted in `sdk-host-serve.ts`.
  - Main → UI: a new generation on every full snapshot.

  A receiver applies a delta only on top of the full snapshot of the same generation, in sequence.
  A stale account/session, a gap, or a delta with no base (a reloaded window) is dropped, and the
  receiver asks for a fresh full snapshot:
  - Main sends the `snapshotFull` host command; the seam re-sends its last snapshot, not the SDK.
  - The window calls `snapshotResync`.
- **A full snapshot is sent on:**
  - engine start and SDK recovery (the first update of every generation);
  - account or device change (main's UI encoder compares the identity);
  - window load or reload (the window asks on subscribe);
  - any refused delta.
- **Hop by hop:**
  - SDK → main (`sdk-host-serve.ts`, new `sdkSnapshotUpdate` channel): diffs by content, keeping
    each key's last JSON in the hidden SDK renderer. Main decodes per host (`Host.lanes`) and passes
    the merged snapshot to the **unchanged** existing `sdkSnapshot` handler through `ipcMain.emit`.
    An ephemeral-only update skips that handler (`publishEphemeral`). The legacy `sdkSnapshot`
    channel still accepts whole snapshots.
  - Main → UI (`sendUiSnapshot`, existing `matrix:snapshot` channel now carrying envelopes): diffs
    by reference, comparing arrays element by element one level deep. Main's projections re-spread
    rooms without touching their contents, so an untouched lane compares equal without serialising.
  - UI (`src/matrix/snapshot-subscription.ts`): merges in the window's own world, so only the
    changed lane crosses the context bridge. Untouched rooms and messages keep their object
    identity for React. `ui-preload.ts` keeps `subscribe` (whole snapshots, merged in the preload)
    for any other listener. Bridges without `subscribeUpdates` (tests, mocks) fall back to it.
- App-bot display enrichment no longer loses a repaint to a typing tick:
  `ephemeralOrigin` + `carryMatrixEphemeral`.

### 3. Roster cache invariants: unchanged

`electron/matrix/roster-snapshot-cache.ts` is untouched. Encrypted-room preview text and sender
are still stripped (`:37`), and sign-out, session end, device revocation and domain revocation
still clear it (`cachedRosterView`). `cachedRoster` now travels on the roster lane. Its existing
tests pass.

## Sol R1 fixes (HOLD `d6a07a0b`, 5 × P1 + 2 × P2)

1. **Membership is complete only when the SDK says so.** `matrixMembersComplete` is now just
   `room.membersLoaded()`. Without a server summary the SDK falls back to counting the members it
   already holds, so owner + assistant read as "2 of 2" and passed the private-room check. A zero
   or stale summary passed too. Membership counts are no longer trusted at all. Peer review also
   refuses when the load resolves but the room is still not loaded. Because every room is partial
   at launch until it loads, two more changes prevent a flap:
   - **Start gate:** the person's SDK reports `connecting` (and not `cacheOnly`) until its joined
     rooms of 64 people or fewer have loaded, at most `MATRIX_MEMBER_GATE_MS` = 8 s. Assistant and
     bot chats load first. A returning account therefore never reads as having no assistant or
     bot chats.
   - **Partial is "unknown" for turn invalidation:** `assistantRoomInvalidated` no longer ends a
     turn in a room that is still loading its members. Someone joining arrives through sync as a
     member event, so a running turn still ends on them.
   - **Admission still fails closed:** `isAssistantRoom` is false for a partial room, and so is the
     Forward scope exception.
2. **Delete chat hydrates first.** `forgetRoom` loads the full member list before choosing between
   hiding and leave+forget for a chat with an official bot marker. If the load fails it refuses
   with the existing closed code `matrix_app_bot_syncing` and never leaves or forgets.
3. **Stalled `/members` cannot block other rooms.**
   - `boundedMatrixFetch` gives `/members` a 20 s deadline (`MATRIX_MEMBERS_TIMEOUT_MS`), so a hung
     request rejects and the SDK clears its member-load promise.
   - The open room, Forward, Delete chat and peer review load through `complete()`, outside the
     three background slots.
   - Background requests now skip a room that is already loading.
4. **A steady `SYNCING → SYNCING` no longer rebuilds.** matrix-js-sdk emits it after every
   `/sync`, including typing-only and receipt-only responses. The handler now rebuilds only on a
   real transition: sync state, health, first live sync, cache, selection, or the start gate. It
   also rebuilds when the server's unread counts moved, using a per-room digest, because those
   arrive without a re-emitted event. The other sync listeners now call `changed()` only when
   their own state moves: starter onboarding, first-run onboarding and founder chat compare their
   synced state, and notes-self compares its converged view.
5. **The silent-unlock retry has its own timer.** A failed unlock arms a 30 s timer that retries
   directly through the shared `ownerUnlockDue` check, without waiting for a snapshot. It does
   nothing if the human host was replaced, the account signed out, or the app is quitting. It is
   cleared when the next attempt starts and when the host is replaced.

P2s:
- **Generations only move forward:** a generation is now `<source>#<n>`. A delayed full snapshot
  or delta from an older generation of the same sender is ignored (`undefined`) without dropping
  the current base.
- **The window's resync latch lapses:** it resets when the ask fails or after 5 s with no full
  snapshot.
- **Main decodes inside its `try`,** and the envelope guard now validates each lane's shape.

## Sol R2 fixes (HOLD `3e6c4855`, 4 × P1)

1. **A partial room that already shows a third person is invalidated.** `assistantRoomInvalidated`
   treats a `membersPartial` room as unknown only while its loaded members could still be the
   owner + assistant private chat (`partialRoomMayBePrivate`). It returns invalidated at once for:
   - anyone else loaded as joined or invited;
   - the assistant loaded as gone;
   - any other `isAssistantRoom` property failing.
2. **A failing `/members` on the open room no longer loops.**
   - The passive `complete()` call from the projection honours the room's 30 s failure cooldown.
   - A failed load does not call `changed()`, so it cannot trigger another projection.
   - Forward and Delete chat pass `{ force: true }`: they try inside the cooldown and fail closed.
     Peer review already loads directly.
3. **`RoomEvent.UnreadNotifications` republishes only on a moved count.** The pinned sync
   processor emits it on typing-only and receipt-only responses with counts unchanged (0 → 0).
   The thread-room listener now compares a per-room digest of room and per-thread total/highlight
   counts. The regression test drives the real `SyncApi.processSyncResponse`, and fails with the
   old listener.
4. **A replacement host never inherits a silent-unlock cooldown.** `resetOwnerUnlockRetry` cancels
   the timer and clears the cooldown. It runs when a human host registers, on sign-out, and on
   both quit paths. A failure that settles after its host was replaced arms no cooldown and no
   timer for the successor.

P2s:
- **Foreground loads count in the start gate:** the gate check includes foreground in-flight rooms,
  and a settling foreground load re-checks it.
- **Lanes own their keys:** the envelope guard rejects a roster patch that touches open-room keys,
  and the reverse.

## Sol R3 fixes (HOLD `40bc6fa2`, 2 × P1)

1. **A departed assistant ends the run even while members load.** Assistant rooms drop left and
   banned members from `participants`. A partial room's projection now also carries
   `departedMembers`: the members the SDK already holds as `leave` or `ban`, sent only with
   `membersPartial`, so `participants` and the UI are unchanged. `partialRoomMayBePrivate` treats
   a departed assistant as proof the room is not private, so `assistantRoomInvalidated` returns
   true.
2. **Unlock handoff and quit ordering.**
   - **Handoff:** when an unlock settles and a *different* human host is now current and due,
     because its ready trigger was absorbed by the in-flight unlock, it is unlocked at once and
     arms its own retry if that fails.
   - **Quit:** the quit handler calls `resetOwnerUnlockRetry(true)` as its first statement, before
     any await. That cancels the timer and sets `ownerUnlockQuitting`, so no unlock starts,
     re-arms or retries during the asynchronous drain.

## Deferred (recorded, not built)

- **Preview cache collapse** (`N-T1-C2` step 2: `preview-summary-store` / `preview-reconciliation`
  into `IndexedDBStore` plus a `safeStorage` roster cache). It is not clean or verifiable in this
  slice without risking blank encrypted DMs or plaintext on disk, so it is deferred per the
  amendment.
- `initialSyncLimit: 20`, which needs cold-start evidence first.
- MSC4186 Sliding Sync, which needs a measured prototype.
- Per-room roster patches: a roster change still resends the whole `rooms` array, but only when
  rooms actually changed.
- A `MessagePortMain` single-hop channel.
- Large-channel roster counts: `roster-conversations.tsx` and `person-info-panel.tsx` show the
  loaded joined count until the channel is opened. The company directory's `memberCount` is
  unaffected.

## Verification (2026-12-10, local)

New tests:
- `shared/matrix-snapshot-lanes.test.ts`
- `src/matrix/lazy-members.test.ts`
- `src/matrix/sdk-host-serve.test.ts`
- `src/matrix/snapshot-subscription.test.ts`
- `electron/matrix/main-snapshot-lanes.test.ts`: the real `main.ts` callbacks, extracted.
- `src/matrix/sdk-plain-rooms.test.ts` › "split delivery and lazy members": a real js-sdk client.
  It checks that typing and other people's receipts produce ephemeral updates and zero rebuilds,
  that lazy loading is human-only, and the partial → complete flow for small rooms and opened
  channels.
- Extended `sdk-host.test.ts`, `shared/matrix-assistant-room.test.ts` and `group-turns.test.ts`.

See the commit and the Sol R1 review brief for exact counts and typecheck/lint/public-guard results.

## Incremental projection and sync gaps (2026-12-21)

The SDK reuses unchanged room rows and message objects within one engine. Only rows
with cached upgrade links need to recheck those links against the other room before
reuse. A successor can arrive without the expected backlink, and a hidden predecessor
can lose its tombstone. In both cases the changed room can no longer identify the
cached row that needs its navigation action withdrawn.

Public receipt changes also update the selected transcript retained for limited sync
gaps. Replacing the private entry's message preserves the previous published snapshot
and the event IDs used to filter redactions. The lane envelope and generation rules
stay unchanged. Three regression cases in `sdk-room-projection.test.ts` failed before
the fix and passed with the SDK and room upgrade suites (27 tests).

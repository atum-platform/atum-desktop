# App-bot read receipts and the chips wake signal (2026-12-11)

Two bot-side engine commands for app-bot SDK sessions, and the person-side listener that turns
the second one into a chips read within seconds. Requested by Platform for two owner asks: a
"seen" signal on app-bot DMs, and chips that appear right after the bot publishes them.
App-agnostic throughout: no app slug, name or id appears in this code.

Code: `apps/desktop/src/matrix/app-bots/bot-room-signals.ts` (both commands, the projection
reader), wired in `apps/desktop/src/matrix/sdk.ts` (`case 'appBotRead'`, `case 'appBotState'`,
room projection `chatChipsRevision`), types in `apps/desktop/shared/matrix.ts`, listener in
`apps/desktop/src/matrix/app-bots/chat-chips.ts`.

## `appBotRead`

```ts
{ kind: 'appBotRead'; roomId: string; eventId: string }  // resolves to eventId
```

- App-bot SDK sessions only.
- Room id must be canonical (`isCanonicalMatrixRoomId`); event id `$` + printable ASCII, 2..1024.
- The bot must be joined to the room (local membership).
- The event is fetched by id from the server (`GET /rooms/{roomId}/event/{eventId}`); its
  `room_id` must equal `roomId`. The live timeline is never consulted (an app-bot client drops
  plaintext events from it, which is why `agentSeen` never fires for plain DMs; it is not reused).
- Sends exactly `POST /rooms/{roomId}/receipt/m.read/{eventId}` with body `{}`: public,
  unthreaded `m.read`, as the bot, on exactly that event. No retargeting, no group branch, no
  `m.fully_read`, no account data, roster or classification writes.
- **Older than the current receipt is a no-op success** (decided with Platform): the event id is
  returned and nothing is sent. "Current" is the bot's synced unthreaded `m.read` receipt and the
  last receipt this session sent (covers the gap before the sync echo). Order is compared by the
  events' `origin_server_ts`; a request for the current event itself is also a no-op. When the
  current receipt's timestamp cannot be learned, the receipt is sent (Synapse itself ignores an
  unthreaded receipt older than the stored one).

Closed error codes (`MatrixAppBotReadFailure`):

| Code | When |
| --- | --- |
| `matrix_app_bot_mode_required` | not an app-bot session |
| `matrix_app_bot_read_invalid` | malformed room or event id |
| `matrix_app_bot_read_not_joined` | bot not joined, or the receipt POST answered `M_FORBIDDEN` |
| `matrix_app_bot_read_event_not_found` | event fetch `M_NOT_FOUND`/`M_FORBIDDEN`, event in another room, or receipt POST `M_NOT_FOUND` |
| `matrix_app_bot_read_unavailable` | anything else (network, rate limit, 5xx) |

## `appBotState`

```ts
{ kind: 'appBotState'; roomId: string; type: 'io.atum.chat_chips'; stateKey: ''; content: { revision: number } }
// resolves to the state event id
```

- Allowlist, not a generic state writer: type exactly `io.atum.chat_chips`, state key exactly
  `''`, content exactly `{ revision }` (no other keys).
- `revision`: positive safe integer, `1 <= revision <= 2^31 - 1` (`APP_BOT_CHAT_CHIPS_MAX_REVISION`).
- App-bot session only; canonical room id; bot joined.
- Power is checked locally first (`RoomState.maySendStateEvent`); a server `M_FORBIDDEN` maps to the
  same code. Power levels are never changed.
- Sends one state event; content sent is exactly `{ revision }`.

Closed error codes (`MatrixAppBotStateFailure`):

| Code | When |
| --- | --- |
| `matrix_app_bot_mode_required` | not an app-bot session |
| `matrix_app_bot_state_invalid` | wrong type, state key, content shape, revision, or bad room id |
| `matrix_app_bot_state_not_joined` | bot not joined |
| `matrix_app_bot_state_forbidden` | bot's power below what the room requires for this type |
| `matrix_app_bot_state_unavailable` | anything else |

All nine new codes are in the SDK seam's closed vocabulary (`src/matrix/sdk-error-code.ts`).

## Power-level finding

Matrix rule: a state event type not listed in `power_levels.events` needs `state_default`.
Synapse's `private_chat` preset writes `users: {creator: 100}`, `users_default: 0`,
`state_default: 50`, and an `events` map listing only standard `m.room.*` types. So
`io.atum.chat_chips` needs **50** in a default private DM.

How app-bot DMs are created in this repo (both via `createConversation`,
`src/matrix/conversations.ts`, `preset: private_chat`, no `power_level_content_override` for
these paths):

| Creation path | Creator | Bot's level | Can the bot send `io.atum.chat_chips` in existing rooms? |
| --- | --- | --- | --- |
| Person-created (Desktop `createAppBotRoom`, `sdk.ts`; used when the platform answers `create` or is unavailable) | person | 0 (`users_default`) | **No** (`matrix_app_bot_state_forbidden`) |
| Bot-created (bot-side `appBotDirectRoomWith`, `sdk.ts`) | bot | 100 | **Yes** |
| Platform-named canonical rooms (`bot/start` answers `ready`) | created outside this repo | depends on who created it | Yes only if the bot created it, or the room's power levels give it >= 50 / list the type at <= its level |

On room version 12 (creators are privileged by the create event rather than `users`), the answer
is the same: the creator can, an invited bot at `users_default` 0 cannot.

Options for Platform (no migration done here):

1. New rooms: set the level at creation. Caveat: Synapse merges `power_level_content_override`
   **shallowly**, so an `events` key replaces the preset's whole `events` map. Pass the full map,
   e.g. the preset's defaults plus `"io.atum.chat_chips": 0`, not just the new entry. For
   person-created rooms this override belongs in Desktop's `createAppBotRoom`; that is a separate
   change, not made here.
2. A non-state timeline signal. Note: Desktop already reads chips (debounced) after any new
   message from the bot (`latestBotMessageId`), so a visible bot message already triggers a read; a
   custom non-message event type would need its own projection (follow-up).

## Desktop listener

- Projection: for a joined room the SDK recognises as an official bot's chat
  (`appBotDmRooms`, the account's marker + current members), the room snapshot gets
  `chatChipsRevision` from the `io.atum.chat_chips` state (key `''`) only when its sender is that
  room's declared `appBot.botUserId` and the revision is valid. Absent otherwise.
- `useAppBotChatChips` gains an optional `stateRevision` (wired in `app.tsx` only for the
  chips-eligible room whose declared bot is the catalog bot). When it is above the revision held
  from the last Shell read, one read runs after `CHAT_CHIPS_REVISION_DEBOUNCE_MS` (250 ms), so a
  burst coalesces. Same or lower does nothing. Before the first read lands nothing extra happens.
  Each revision asks at most once, so a Shell that lags the signal is not polled; the next
  revision asks again. No new polling.
- The state is a wake signal only; chips stay authoritative in the Shell. If the state never
  exists in a room (the forbidden case above), behaviour is exactly as before.

## Verification

Focused vitest (`sdk-plain-rooms.test.ts` "an official bot's read receipt and chips signal",
`chat-chips.test.tsx` "the bot's chips revision in room state"): 15 of the 17 new tests fail on
`origin/main` (the 2 that pass there are negative cases: state from a non-bot sender or invalid
revision is not projected; no extra read when the first read already carries the revision).
`npm run typecheck`, eslint on changed files, `scripts/public_guard.py` pass.
